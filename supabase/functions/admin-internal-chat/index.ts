import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isMfaSatisfied, isSuperSpas1MfaSatisfied } from "../_shared/mfa.ts";

type SupabaseClientInstance = SupabaseClient<any, any, any, any, any>;
type ChatActor =
  | { kind: "super_spas1" }
  | { kind: "sppg_admin"; sppgId: string; sppgName: string };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const chatMediaBucket = "spas1-admin-internal-chat";
const maxChatAttachmentBytes = 25 * 1024 * 1024;
const maxChatVoiceBytes = 50 * 1024 * 1024;
const chatAttachmentExtensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/heif": "heif",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/aac": "aac",
};
const defaultChatSettings = { sound_notifications: true, auto_download_media: true };

const corsHeaders = (origin: string) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});

const jsonResponse = (body: unknown, status: number, origin: string) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json; charset=utf-8" },
  });

class RequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function allowedOrigins() {
  const configured = Deno.env.get("APP_ALLOWED_ORIGINS") ||
    "https://spas1-hybrid.pages.dev,https://spas1.my.id";
  const origins = configured.split(",").map((origin) => origin.trim()).filter(Boolean);
  return origins.length ? origins : ["https://spas1-hybrid.pages.dev", "https://spas1.my.id"];
}

function isLocalDevelopmentOrigin(origin: string) {
  try {
    const url = new URL(origin);
    return url.origin === origin &&
      ["http:", "https:"].includes(url.protocol) &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function validChatMediaPath(path: unknown, sppgId: string, ownerId?: string) {
  if (typeof path !== "string") return false;
  const parts = path.split("/");
  return parts.length === 3 &&
    parts[0] === sppgId &&
    uuidPattern.test(parts[1]) &&
    (!ownerId || parts[1] === ownerId) &&
    new RegExp(`^${uuidPattern.source.slice(1, -1)}\\.(?:${Object.values(chatAttachmentExtensions).join("|")})$`, "i")
      .test(parts[2]);
}

function safeChatFilename(value: unknown) {
  const name = text(value).replace(/[\\/\u0000-\u001f\u007f]/g, "_").slice(0, 180);
  return name || "Lampiran";
}

function chatCoordinates(input: Record<string, unknown>) {
  const latitude = typeof input.latitude === "number" ? input.latitude : Number.NaN;
  const longitude = typeof input.longitude === "number" ? input.longitude : Number.NaN;
  const accuracy = typeof input.accuracy === "number" ? input.accuracy : Number.NaN;
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new RequestError("Koordinat lokasi tidak valid.", 400);
  }
  return {
    latitude,
    longitude,
    accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? Math.min(accuracy, 100000) : null,
  };
}

async function getChatActor(
  adminClient: SupabaseClientInstance,
  user: { id: string; app_metadata?: Record<string, unknown> },
  token: string,
): Promise<ChatActor> {
  const metadata = user.app_metadata || {};
  if (metadata.role === "admin" && metadata.super_spas1 === true) {
    if (!await isSuperSpas1MfaSatisfied(adminClient, user.id, token)) {
      throw new RequestError("Selesaikan verifikasi 2FA SUPER SPAS1 untuk membuka Super Chat.", 403);
    }
    return { kind: "super_spas1" };
  }

  if (metadata.role !== "admin") {
    throw new RequestError("Super Chat hanya tersedia untuk admin SPPG aktif dan SUPER SPAS1.", 403);
  }

  const claimedSppgId = text(metadata.sppg_id);
  if (!uuidPattern.test(claimedSppgId)) {
    throw new RequestError("Akun ini tidak terhubung ke SPPG aktif.", 403);
  }

  const { data: membership, error: membershipError } = await adminClient
    .from("spas1_memberships")
    .select("sppg_id,member_role,status")
    .eq("user_id", user.id)
    .eq("sppg_id", claimedSppgId)
    .maybeSingle();
  if (membershipError) throw new Error("Keanggotaan SPPG tidak dapat diperiksa.");
  if (!membership || membership.status !== "active" || membership.member_role !== "admin" ||
      String(membership.sppg_id).toLowerCase() !== claimedSppgId.toLowerCase()) {
    throw new RequestError("Super Chat hanya tersedia untuk SUPER ADMIN dengan keanggotaan SPPG aktif.", 403);
  }

  const { data: organization, error: organizationError } = await adminClient
    .from("spas1_organizations")
    .select("id,name,status")
    .eq("id", membership.sppg_id)
    .maybeSingle();
  if (organizationError) throw new Error("Status SPPG tidak dapat diperiksa.");
  if (!organization || organization.status !== "active") {
    throw new RequestError("Hanya SUPER ADMIN dari SPPG aktif yang dapat memakai Super Chat.", 403);
  }
  if (!await isMfaSatisfied(adminClient, user.id, token)) {
    throw new RequestError("Selesaikan verifikasi 2FA sebelum menggunakan Super Chat.", 403);
  }

  return {
    kind: "sppg_admin",
    sppgId: String(organization.id),
    sppgName: String(organization.name),
  };
}

async function resolveThread(
  adminClient: SupabaseClientInstance,
  actor: ChatActor,
  requestedSppgId: unknown,
) {
  if (actor.kind === "sppg_admin") {
    return { sppgId: actor.sppgId, sppgName: actor.sppgName };
  }

  const sppgId = text(requestedSppgId);
  if (!uuidPattern.test(sppgId)) throw new RequestError("Pilih percakapan SPPG yang valid.", 400);
  const { data: organization, error } = await adminClient
    .from("spas1_organizations")
    .select("id,name,status")
    .eq("id", sppgId)
    .maybeSingle();
  if (error) throw new Error("Status SPPG tidak dapat diperiksa.");
  if (!organization || organization.status !== "active") {
    throw new RequestError("Percakapan hanya tersedia untuk SPPG yang aktif.", 404);
  }
  return { sppgId: String(organization.id), sppgName: String(organization.name) };
}

async function getUnreadCount(
  adminClient: SupabaseClientInstance,
  userId: string,
  sppgId: string,
) {
  const { data, error } = await adminClient.rpc("spas1_admin_internal_chat_unread_count", {
    p_user_id: userId,
    p_sppg_id: sppgId,
  });
  if (error) throw new Error("Jumlah pesan baru tidak dapat dimuat.");
  if (data === null || data === undefined) throw new Error("Respons jumlah pesan baru tidak valid.");
  const count = Number(data);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error("Respons jumlah pesan baru tidak valid.");
  }
  return count;
}

async function getSuperSpas1Inbox(adminClient: SupabaseClientInstance, userId: string) {
  const { data, error } = await adminClient.rpc("spas1_admin_internal_chat_inbox", {
    p_user_id: userId,
  });
  if (error) throw new Error("Inbox Super Chat tidak dapat dimuat.");
  const rows = data || [];
  const { data: readRows, error: readError } = await adminClient
    .from("spas1_admin_internal_chat_reads")
    .select("sppg_id,is_archived")
    .eq("user_id", userId);
  if (readError) throw new Error("Status arsip Super Chat tidak dapat dimuat.");
  const archivedSppgIds = new Set((readRows || [])
    .filter((state: Record<string, unknown>) => state.is_archived === true)
    .map((state: Record<string, unknown>) => String(state.sppg_id || "")));
  const sppgIds = rows.map((thread: Record<string, unknown>) => String(thread.sppg_id || ""));
  let onlineSppgIds = new Set<string>();
  if (sppgIds.length) {
    const { data: presenceRows, error: presenceError } = await adminClient
      .from("spas1_admin_internal_chat_presence")
      .select("sppg_id")
      .eq("participant_role", "sppg_admin")
      .in("sppg_id", sppgIds)
      .gt("last_seen_at", new Date(Date.now() - 60_000).toISOString());
    if (presenceError) throw new Error("Status online admin SPPG tidak dapat dimuat.");
    onlineSppgIds = new Set((presenceRows || []).map((presence: Record<string, unknown>) =>
      String(presence.sppg_id || "")));
  }
  return rows.map((thread: Record<string, unknown>) => ({
    sppgId: String(thread.sppg_id || ""),
    sppgName: String(thread.sppg_name || "SPPG"),
    sppgStatus: String(thread.sppg_status || "unknown"),
    lastMessageAt: String(thread.last_message_at || ""),
    unreadCount: Number(thread.unread_count || 0),
    sppgAdminOnline: onlineSppgIds.has(String(thread.sppg_id || "")),
    isArchived: archivedSppgIds.has(String(thread.sppg_id || "")),
  }));
}

async function purgeExpiredChatMessages(adminClient: SupabaseClientInstance) {
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  let purgedMessages = 0;
  for (;;) {
    const { data, error } = await adminClient
      .from("spas1_admin_internal_chat_messages")
      .select("id,sppg_id,metadata")
      .lt("created_at", cutoff)
      .order("created_at", { ascending: true })
      .limit(100);
    if (error) throw new Error("Pesan chat kedaluwarsa tidak dapat dimuat untuk dihapus.");
    const rows = data || [];
    if (!rows.length) break;
    const objectPaths = rows.flatMap((message: Record<string, unknown>) => {
      const metadata = message.metadata && typeof message.metadata === "object"
        ? message.metadata as Record<string, unknown>
        : {};
      const path = metadata.attachment_path;
      if (!path) return [];
      if (!validChatMediaPath(path, String(message.sppg_id || ""))) {
        throw new Error("Lampiran kedaluwarsa memiliki path yang tidak valid; pesan dipertahankan.");
      }
      return [path as string];
    });
    if (objectPaths.length) {
      const { error: storageError } = await adminClient.storage.from(chatMediaBucket).remove(objectPaths);
      if (storageError) throw new Error("Lampiran kedaluwarsa gagal dihapus dari Storage.");
    }
    const ids = rows.map((message: Record<string, unknown>) => String(message.id || ""));
    const { error: deleteError } = await adminClient
      .from("spas1_admin_internal_chat_messages")
      .delete()
      .in("id", ids);
    if (deleteError) throw new Error("Pesan kedaluwarsa gagal dihapus dari database.");
    purgedMessages += rows.length;
  }

  const { error: readError } = await adminClient
    .from("spas1_admin_internal_chat_reads")
    .delete()
    .lt("last_read_at", cutoff);
  if (readError) throw new Error("Status baca chat kedaluwarsa gagal dihapus.");
  const { error: presenceError } = await adminClient
    .from("spas1_admin_internal_chat_presence")
    .delete()
    .lt("last_seen_at", cutoff);
  if (presenceError) throw new Error("Status kehadiran chat kedaluwarsa gagal dihapus.");
  return { purgedMessages };
}

async function markChatRead(
  adminClient: SupabaseClientInstance,
  userId: string,
  sppgId: string,
  readerRole: "sppg_admin" | "super_spas1",
) {
  const { error } = await adminClient
    .from("spas1_admin_internal_chat_reads")
    .upsert({
      user_id: userId,
      sppg_id: sppgId,
      reader_role: readerRole,
      last_read_at: new Date().toISOString(),
    }, { onConflict: "user_id,sppg_id" });
  if (error) throw new Error("Status pesan dibaca tidak dapat disimpan.");
}

async function getOtherRoleReadAt(
  adminClient: SupabaseClientInstance,
  sppgId: string,
  readerRole: "sppg_admin" | "super_spas1",
) {
  const { data, error } = await adminClient
    .from("spas1_admin_internal_chat_reads")
    .select("last_read_at")
    .eq("sppg_id", sppgId)
    .eq("reader_role", readerRole)
    .order("last_read_at", { ascending: false })
    .limit(1);
  if (error) throw new Error("Status read receipt Super Chat tidak dapat dimuat.");
  return data?.[0]?.last_read_at ? String(data[0].last_read_at) : "";
}

async function isRoleOnline(
  adminClient: SupabaseClientInstance,
  role: "sppg_admin" | "super_spas1",
  sppgId?: string,
) {
  let query = adminClient
    .from("spas1_admin_internal_chat_presence")
    .select("user_id")
    .eq("participant_role", role)
    .gt("last_seen_at", new Date(Date.now() - 60_000).toISOString());
  if (sppgId) query = query.eq("sppg_id", sppgId);
  const { data, error } = await query.limit(1);
  if (error) throw new Error("Status online Super Chat tidak dapat dimuat.");
  return Boolean(data?.length);
}

Deno.serve(async (request) => {
  const originHeader = request.headers.get("Origin") || "";
  const origins = allowedOrigins();
  const originAllowed = origins.includes(originHeader) || isLocalDevelopmentOrigin(originHeader);
  const origin = originAllowed ? originHeader : origins[0];

  if (request.method === "OPTIONS") {
    if (!originAllowed) return new Response(null, { status: 403 });
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405, origin);
  if (originHeader && !originAllowed) return jsonResponse({ error: "Origin is not allowed." }, 403, origin);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: "Server authentication is not configured." }, 500, origin);
  }

  let input: Record<string, unknown>;
  try {
    const body = await request.text();
    if (new TextEncoder().encode(body).length > 6000) {
      return jsonResponse({ error: "Permintaan terlalu besar." }, 413, origin);
    }
    const parsed: unknown = JSON.parse(body);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "Format request tidak valid." }, 400, origin);
    }
    input = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Format JSON tidak valid." }, 400, origin);
  }

  const action = text(input.action);
  if (!originHeader && action !== "purgeExpired") {
    return jsonResponse({ error: "Origin is not allowed." }, 403, origin);
  }
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (!token) return jsonResponse({ error: "Login diperlukan." }, 401, origin);

  const adminClient = createClient<any>(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const userClient = createClient<any>(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  try {
    if (action === "purgeExpired") {
      const { data: cleanupSecret, error: secretError } = await adminClient
        .from("spas1_admin_internal_chat_cleanup_secrets")
        .select("secret")
        .eq("id", "media-purge")
        .maybeSingle();
      if (secretError) throw new Error("Token cleanup terjadwal tidak dapat diperiksa.");
      if (!cleanupSecret || cleanupSecret.secret !== token) {
        throw new RequestError("Token cleanup tidak valid.", 401);
      }
      return jsonResponse({ status: "success", ...await purgeExpiredChatMessages(adminClient) }, 200, origin);
    }

    const { data: { user }, error: userError } = await userClient.auth.getUser(token);
    if (userError || !user) throw new RequestError("Sesi login tidak valid.", 401);
    const actor = await getChatActor(adminClient, user, token);

    if (action === "heartbeat") {
      const participantRole = actor.kind === "sppg_admin" ? "sppg_admin" : "super_spas1";
      const { error } = await adminClient
        .from("spas1_admin_internal_chat_presence")
        .upsert({
          user_id: user.id,
          sppg_id: actor.kind === "sppg_admin" ? actor.sppgId : null,
          participant_role: participantRole,
          last_seen_at: new Date().toISOString(),
        }, { onConflict: "user_id" });
      if (error) throw new Error("Status online Super Chat tidak dapat disimpan.");
      return jsonResponse({ status: "success" }, 200, origin);
    }

    if (action === "getGoogleDriveConfig") {
      const clientId = Deno.env.get("GOOGLE_DRIVE_OAUTH_CLIENT_ID") || "";
      if (clientId && !/^[0-9]+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(clientId)) {
        throw new Error("ID klien OAuth Google Drive tidak valid.");
      }
      return jsonResponse({
        status: "success",
        configured: Boolean(clientId),
        clientId: clientId || null,
      }, 200, origin);
    }

    if (action === "listThreads") {
      if (actor.kind !== "super_spas1") {
        throw new RequestError("Inbox semua SPPG hanya tersedia untuk SUPER SPAS1.", 403);
      }
      const threads = await getSuperSpas1Inbox(adminClient, user.id);
      return jsonResponse({
        status: "success",
        threads,
        unreadCount: threads.reduce((total: number, thread: { unreadCount: number }) =>
          total + thread.unreadCount, 0),
      }, 200, origin);
    }

    if (action === "unreadCount") {
      if (actor.kind === "super_spas1") {
        const threads = await getSuperSpas1Inbox(adminClient, user.id);
        return jsonResponse({
          status: "success",
          unreadCount: threads.reduce((total: number, thread: { unreadCount: number }) =>
            total + thread.unreadCount, 0),
        }, 200, origin);
      }
      return jsonResponse({
        status: "success",
        unreadCount: await getUnreadCount(adminClient, user.id, actor.sppgId),
      }, 200, origin);
    }

    if (action === "setArchived") {
      const thread = await resolveThread(adminClient, actor, input.sppgId);
      if (typeof input.archived !== "boolean") {
        throw new RequestError("Status arsip chat tidak valid.", 400);
      }
      const { error } = await adminClient
        .from("spas1_admin_internal_chat_reads")
        .upsert({
          user_id: user.id,
          sppg_id: thread.sppgId,
          reader_role: actor.kind,
          is_archived: input.archived,
          archived_at: input.archived ? new Date().toISOString() : null,
        }, { onConflict: "user_id,sppg_id" });
      if (error) throw new Error("Status arsip chat tidak dapat disimpan.");
      return jsonResponse({ status: "success", isArchived: input.archived }, 200, origin);
    }

    if (action === "deleteForMe") {
      const thread = await resolveThread(adminClient, actor, input.sppgId);
      const messageId = text(input.messageId);
      if (!uuidPattern.test(messageId)) throw new RequestError("ID pesan tidak valid.", 400);
      const { data: message, error: messageError } = await adminClient
        .from("spas1_admin_internal_chat_messages")
        .select("id")
        .eq("id", messageId)
        .eq("sppg_id", thread.sppgId)
        .maybeSingle();
      if (messageError) throw new Error("Pesan chat tidak dapat diperiksa.");
      if (!message) throw new RequestError("Pesan chat tidak ditemukan.", 404);
      const { error } = await adminClient
        .from("spas1_admin_internal_chat_hidden_messages")
        .upsert({
          user_id: user.id,
          message_id: messageId,
          hidden_at: new Date().toISOString(),
        }, { onConflict: "user_id,message_id" });
      if (error) throw new Error("Pesan gagal dihapus dari tampilan akun ini.");
      return jsonResponse({ status: "success", messageId }, 200, origin);
    }

    if (action === "retractForEveryone") {
      const thread = await resolveThread(adminClient, actor, input.sppgId);
      const messageId = text(input.messageId);
      if (!uuidPattern.test(messageId)) throw new RequestError("ID pesan tidak valid.", 400);
      const { data: message, error: messageError } = await adminClient
        .from("spas1_admin_internal_chat_messages")
        .select("id,sender_id,created_at,message_type,metadata,retracted_at")
        .eq("id", messageId)
        .eq("sppg_id", thread.sppgId)
        .maybeSingle();
      if (messageError) throw new Error("Pesan chat tidak dapat dimuat untuk ditarik.");
      if (!message) throw new RequestError("Pesan chat tidak ditemukan.", 404);
      if (message.sender_id !== user.id) {
        throw new RequestError("Anda hanya dapat menarik pesan yang Anda kirim.", 403);
      }
      if (message.retracted_at) throw new RequestError("Pesan ini sudah ditarik.", 409);
      const createdAt = Date.parse(String(message.created_at || ""));
      const retractCutoff = Date.now() - 2 * 24 * 60 * 60 * 1000;
      if (!Number.isFinite(createdAt) || createdAt < retractCutoff) {
        throw new RequestError("Pesan hanya dapat ditarik dalam 2 hari setelah dikirim.", 409);
      }
      const metadata = message.metadata && typeof message.metadata === "object"
        ? message.metadata as Record<string, unknown>
        : {};
      const attachmentPath = metadata.attachment_path;
      if (attachmentPath) {
        if (!validChatMediaPath(attachmentPath, thread.sppgId, user.id)) {
          throw new Error("Path lampiran pesan tidak valid; pesan tidak dapat ditarik.");
        }
        const { error: storageError } = await adminClient.storage
          .from(chatMediaBucket)
          .remove([attachmentPath as string]);
        if (storageError) throw new Error("File gagal dihapus dari penyimpanan; pesan belum ditarik.");
      }
      const { data: retractedMessage, error: updateError } = await adminClient
        .from("spas1_admin_internal_chat_messages")
        .update({
          content: "Pesan ini ditarik",
          metadata: {},
          retracted_at: new Date().toISOString(),
          retracted_by: user.id,
        })
        .eq("id", messageId)
        .eq("sppg_id", thread.sppgId)
        .eq("sender_id", user.id)
        .is("retracted_at", null)
        .gte("created_at", new Date(retractCutoff).toISOString())
        .select("id,retracted_at")
        .maybeSingle();
      if (updateError) throw new Error("Pesan gagal ditarik untuk semua peserta.");
      if (!retractedMessage) throw new RequestError("Pesan sudah berubah atau melewati batas waktu tarik.", 409);
      return jsonResponse({
        status: "success",
        messageId,
        retractedAt: retractedMessage.retracted_at,
      }, 200, origin);
    }

    if (action === "getSettings") {
      const { data, error } = await adminClient
        .from("spas1_admin_internal_chat_settings")
        .select("settings")
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) throw new Error("Pengaturan chat tidak dapat dimuat.");
      return jsonResponse({
        status: "success",
        settings: data?.settings || defaultChatSettings,
      }, 200, origin);
    }

    if (action === "saveSettings") {
      const settings = input.settings;
      if (!settings || typeof settings !== "object" || Array.isArray(settings) ||
          typeof (settings as Record<string, unknown>).sound_notifications !== "boolean" ||
          typeof (settings as Record<string, unknown>).auto_download_media !== "boolean") {
        throw new RequestError("Pengaturan chat tidak valid.", 400);
      }
      const normalizedSettings = {
        sound_notifications: (settings as Record<string, boolean>).sound_notifications,
        auto_download_media: (settings as Record<string, boolean>).auto_download_media,
      };
      const { error } = await adminClient
        .from("spas1_admin_internal_chat_settings")
        .upsert({ user_id: user.id, settings: normalizedSettings, updated_at: new Date().toISOString() }, {
          onConflict: "user_id",
        });
      if (error) throw new Error("Pengaturan chat tidak dapat disimpan.");
      return jsonResponse({ status: "success", settings: normalizedSettings }, 200, origin);
    }

    if (action === "createUpload") {
      const thread = await resolveThread(adminClient, actor, input.sppgId);
      const mimeType = text(input.mimeType).toLowerCase().split(";")[0];
      const extension = chatAttachmentExtensions[mimeType];
      const size = input.size;
      const messageType = text(input.messageType);
      const maxBytes = messageType === "voice" ? maxChatVoiceBytes : maxChatAttachmentBytes;
      if (!extension || typeof size !== "number" || !Number.isInteger(size) ||
          size < 1 || size > maxBytes) {
        throw new RequestError(messageType === "voice"
          ? "Format voice note tidak didukung atau ukurannya melebihi 50 MB."
          : "Format file tidak didukung atau ukurannya melebihi 25 MB.", 400);
      }
      if (!["image", "file", "voice"].includes(messageType) ||
          (messageType === "image" && !mimeType.startsWith("image/")) ||
          (messageType === "voice" && !mimeType.startsWith("audio/")) ||
          (messageType === "file" && (mimeType.startsWith("image/") || mimeType.startsWith("audio/")))) {
        throw new RequestError("Jenis lampiran tidak cocok dengan format file.", 400);
      }
      const path = `${thread.sppgId}/${user.id}/${crypto.randomUUID()}.${extension}`;
      const { data, error } = await adminClient.storage
        .from(chatMediaBucket)
        .createSignedUploadUrl(path, { upsert: false });
      if (error || !data?.signedUrl || !data.token) {
        throw new Error("URL unggah lampiran Super Chat tidak dapat dibuat.");
      }
      return jsonResponse({ status: "success", path, signedUrl: data.signedUrl, token: data.token }, 200, origin);
    }

    if (action === "getAttachmentUrl") {
      const thread = await resolveThread(adminClient, actor, input.sppgId);
      const messageId = text(input.messageId);
      if (!uuidPattern.test(messageId)) throw new RequestError("ID pesan lampiran tidak valid.", 400);
      const { data: message, error } = await adminClient
        .from("spas1_admin_internal_chat_messages")
        .select("sppg_id,message_type,metadata,retracted_at")
        .eq("id", messageId)
        .eq("sppg_id", thread.sppgId)
        .maybeSingle();
      if (error) throw new Error("Lampiran chat tidak dapat dimuat.");
      if (!message || !["image", "file", "voice"].includes(String(message.message_type))) {
        throw new RequestError("Lampiran chat tidak ditemukan.", 404);
      }
      if (message.retracted_at) throw new RequestError("File ini sudah ditarik.", 410);
      const metadata = message.metadata && typeof message.metadata === "object"
        ? message.metadata as Record<string, unknown>
        : {};
      const path = metadata.attachment_path;
      if (!validChatMediaPath(path, thread.sppgId)) {
        throw new Error("Path lampiran chat tidak valid.");
      }
      const filename = safeChatFilename(metadata.file_name);
      const downloadOptions = message.message_type === "file" ? { download: filename } : undefined;
      const { data: signed, error: signedError } = await adminClient.storage
        .from(chatMediaBucket)
        .createSignedUrl(path as string, 300, downloadOptions);
      if (signedError || !signed?.signedUrl) throw new Error("Tautan lampiran privat tidak dapat dibuat.");
      return jsonResponse({ status: "success", signedUrl: signed.signedUrl }, 200, origin);
    }

    if (action === "exportPage") {
      const thread = await resolveThread(adminClient, actor, input.sppgId);
      const page = typeof input.page === "number" && Number.isInteger(input.page) ? input.page : 0;
      if (page < 0 || page > 1000) throw new RequestError("Halaman ekspor tidak valid.", 400);
      const pageSize = 500;
      const { data, error } = await adminClient.rpc("spas1_admin_internal_chat_visible_messages", {
        p_user_id: user.id,
        p_sppg_id: thread.sppgId,
        p_offset: page * (pageSize + 1),
        p_limit: pageSize + 1,
        p_newest_first: false,
      });
      if (error) throw new Error("Riwayat untuk ekspor chat tidak dapat dimuat.");
      const rows = data || [];
      const hasMore = rows.length > pageSize;
      const messages = rows.slice(0, pageSize);
      return jsonResponse({
        status: "success",
        sppgName: thread.sppgName,
        messages,
        hasMore,
      }, 200, origin);
    }

    if (action === "updateLiveLocation" || action === "stopLiveLocation") {
      const thread = await resolveThread(adminClient, actor, input.sppgId);
      const messageId = text(input.messageId);
      if (!uuidPattern.test(messageId)) throw new RequestError("ID lokasi live tidak valid.", 400);
      const { data: message, error: loadError } = await adminClient
        .from("spas1_admin_internal_chat_messages")
        .select("id,sender_id,message_type,metadata")
        .eq("id", messageId)
        .eq("sppg_id", thread.sppgId)
        .maybeSingle();
      if (loadError) throw new Error("Sesi lokasi live tidak dapat dimuat.");
      if (!message || message.message_type !== "live_location") {
        throw new RequestError("Sesi lokasi live tidak ditemukan.", 404);
      }
      if (message.sender_id !== user.id) {
        throw new RequestError("Hanya pengirim yang dapat mengubah atau menghentikan lokasi live.", 403);
      }
      const metadata = message.metadata && typeof message.metadata === "object"
        ? message.metadata as Record<string, unknown>
        : {};
      if (metadata.is_live !== true || (typeof metadata.expires_at === "string" &&
          Date.parse(metadata.expires_at) <= Date.now())) {
        throw new RequestError("Berbagi lokasi ini sudah dihentikan atau kedaluwarsa.", 409);
      }
      const nextMetadata = action === "stopLiveLocation"
        ? { ...metadata, is_live: false, stopped_at: new Date().toISOString() }
        : { ...metadata, ...chatCoordinates(input), updated_at: new Date().toISOString() };
      const { error: updateError } = await adminClient
        .from("spas1_admin_internal_chat_messages")
        .update({ metadata: nextMetadata })
        .eq("id", messageId)
        .eq("sppg_id", thread.sppgId)
        .eq("sender_id", user.id);
      if (updateError) throw new Error("Lokasi live tidak dapat diperbarui.");
      return jsonResponse({ status: "success", metadata: nextMetadata }, 200, origin);
    }

    if (action === "list") {
      const thread = await resolveThread(adminClient, actor, input.sppgId);
      const otherRole = actor.kind === "super_spas1" ? "sppg_admin" : "super_spas1";
      const counterpartOnline = await isRoleOnline(
        adminClient,
        otherRole,
        actor.kind === "super_spas1" ? thread.sppgId : undefined,
      );
      const { data, error } = await adminClient.rpc("spas1_admin_internal_chat_visible_messages", {
        p_user_id: user.id,
        p_sppg_id: thread.sppgId,
        p_offset: 0,
        p_limit: 101,
        p_newest_first: true,
      });
      if (error) throw new Error("Riwayat Super Chat tidak dapat dimuat.");
      const { data: readState, error: readError } = await adminClient
        .from("spas1_admin_internal_chat_reads")
        .select("is_archived")
        .eq("user_id", user.id)
        .eq("sppg_id", thread.sppgId)
        .maybeSingle();
      if (readError) throw new Error("Status arsip chat tidak dapat dimuat.");
      const threadAdmin: Record<string, unknown> = {
        ...thread,
        counterpartOnline,
        isArchived: readState?.is_archived === true,
      };
      await markChatRead(adminClient, user.id, thread.sppgId, actor.kind);
      const otherRoleReadAt = await getOtherRoleReadAt(adminClient, thread.sppgId, otherRole);
      const messages = (data || []).slice(0, 100).reverse().map((message: Record<string, unknown>) => ({
        ...message,
        isMine: message.sender_id === user.id,
        readByRecipient: message.sender_id === user.id &&
          Boolean(otherRoleReadAt) &&
          Date.parse(otherRoleReadAt) >= Date.parse(String(message.created_at)),
      }));
      return jsonResponse({
        status: "success",
        thread: threadAdmin,
        messages,
      }, 200, origin);
    }

    if (action === "send") {
      const thread = await resolveThread(adminClient, actor, input.sppgId);
      const messageType = text(input.messageType) || "text";
      if (!["text", "image", "file", "voice", "location", "live_location"].includes(messageType)) {
        throw new RequestError("Jenis pesan Super Chat tidak didukung.", 400);
      }
      let content = typeof input.content === "string" ? input.content.trim() : "";
      let metadata: Record<string, unknown> = {};
      if (messageType === "text") {
        if (!content || content.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(content)) {
          throw new RequestError("Pesan harus berisi 1 sampai 2.000 karakter teks.", 400);
        }
      } else if (messageType === "location" || messageType === "live_location") {
        metadata = {
          ...chatCoordinates(input),
          is_live: messageType === "live_location",
          updated_at: new Date().toISOString(),
        };
        if (messageType === "live_location") {
          metadata.expires_at = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        }
        content = messageType === "live_location" ? "Lokasi live dibagikan" : "Lokasi dibagikan";
      } else {
        const rawMetadata = input.metadata;
        if (!rawMetadata || typeof rawMetadata !== "object" || Array.isArray(rawMetadata)) {
          throw new RequestError("Informasi lampiran tidak valid.", 400);
        }
        const attachment = rawMetadata as Record<string, unknown>;
        const path = attachment.attachment_path;
        const mimeType = text(attachment.mime_type).toLowerCase().split(";")[0];
        const size = attachment.file_size;
        const duration = attachment.duration_seconds;
        const maxBytes = messageType === "voice" ? maxChatVoiceBytes : maxChatAttachmentBytes;
        if (!chatAttachmentExtensions[mimeType] || !validChatMediaPath(path, thread.sppgId, user.id) ||
            typeof size !== "number" || !Number.isInteger(size) || size < 1 || size > maxBytes) {
          throw new RequestError(messageType === "voice"
            ? "Informasi voice note tidak valid atau ukurannya melebihi 50 MB."
            : "Informasi file tidak valid atau ukuran melebihi 25 MB.", 400);
        }
        if ((messageType === "image" && !mimeType.startsWith("image/")) ||
            (messageType === "voice" && (!mimeType.startsWith("audio/") ||
              typeof duration !== "number" || duration <= 0 || duration > 1800)) ||
            (messageType === "file" && (mimeType.startsWith("image/") || mimeType.startsWith("audio/")))) {
          throw new RequestError("Jenis lampiran tidak cocok atau durasi voice note melebihi 30 menit.", 400);
        }
        const pathParts = (path as string).split("/");
        const { data: storedFiles, error: storageListError } = await adminClient.storage
          .from(chatMediaBucket)
          .list(`${thread.sppgId}/${user.id}`, { search: pathParts[2], limit: 5 });
        if (storageListError) throw new Error("File yang diunggah tidak dapat diverifikasi.");
        const storedFile = storedFiles?.find((file) => file.name === pathParts[2]);
        const storedMetadata = storedFile?.metadata && typeof storedFile.metadata === "object"
          ? storedFile.metadata as Record<string, unknown>
          : {};
        const storedSize = Number(storedMetadata.size);
        const storedMimeType = text(storedMetadata.mimetype).toLowerCase().split(";")[0];
        if (!storedFile || storedSize !== size || storedSize > maxBytes || storedMimeType !== mimeType) {
          throw new RequestError("File belum selesai diunggah ke penyimpanan privat.", 400);
        }
        metadata = {
          attachment_path: path,
          file_name: safeChatFilename(attachment.file_name),
          mime_type: mimeType,
          file_size: size,
        };
        if (messageType === "voice") metadata.duration_seconds = duration;
        if (!content) content = messageType === "image" ? "Foto" : messageType === "voice" ? "Pesan suara" : "Lampiran";
      }
      if (!content || content.length > 2000) throw new RequestError("Keterangan pesan terlalu panjang.", 400);
      const senderRole = actor.kind === "sppg_admin" ? "sppg_admin" : "super_spas1";
      const senderName = actor.kind === "sppg_admin"
        ? `Super Admin SPPG ${thread.sppgName}`
        : "SUPER SPAS1";
      const { data, error } = await adminClient
        .from("spas1_admin_internal_chat_messages")
        .insert({
          sppg_id: thread.sppgId,
          sender_id: user.id,
          sender_role: senderRole,
          sender_name: senderName,
          content,
          message_type: messageType,
          metadata,
        })
        .select("id,sppg_id,sender_id,sender_role,sender_name,content,message_type,metadata,created_at")
        .single();
      if (error || !data) throw new Error("Pesan Super Chat tidak dapat dikirim.");
      return jsonResponse({
        status: "success",
        message: { ...data, isMine: true },
      }, 200, origin);
    }

    throw new RequestError("Aksi Super Chat tidak dikenal.", 400);
  } catch (error) {
    if (error instanceof RequestError) return jsonResponse({ error: error.message }, error.status, origin);
    console.error("Internal admin chat failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonResponse({ error: error instanceof Error ? error.message : "Permintaan Super Chat gagal." }, 500, origin);
  }
});
