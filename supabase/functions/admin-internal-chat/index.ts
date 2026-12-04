import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isMfaSatisfied, isSuperSpas1MfaSatisfied } from "../_shared/mfa.ts";

type SupabaseClientInstance = SupabaseClient<any, any, any, any, any>;
type ChatActor =
  | { kind: "super_spas1" }
  | { kind: "sppg_admin"; sppgId: string; sppgName: string };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
  const { data: readState, error: readError } = await adminClient
    .from("spas1_admin_internal_chat_reads")
    .select("last_read_at")
    .eq("user_id", userId)
    .eq("sppg_id", sppgId)
    .maybeSingle();
  if (readError) throw new Error("Status Super Chat tidak dapat dimuat.");

  const { count, error: countError } = await adminClient
    .from("spas1_admin_internal_chat_messages")
    .select("id", { count: "exact", head: true })
    .eq("sppg_id", sppgId)
    .neq("sender_id", userId)
    .gt("created_at", readState?.last_read_at || "1970-01-01T00:00:00.000Z");
  if (countError) throw new Error("Jumlah pesan baru tidak dapat dimuat.");
  return count || 0;
}

async function getSuperSpas1Inbox(adminClient: SupabaseClientInstance, userId: string) {
  const { data, error } = await adminClient.rpc("spas1_admin_internal_chat_inbox", {
    p_user_id: userId,
  });
  if (error) throw new Error("Inbox Super Chat tidak dapat dimuat.");
  const rows = data || [];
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
  }));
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
  if (!originHeader || !originAllowed) return jsonResponse({ error: "Origin is not allowed." }, 403, origin);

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
    const { data: { user }, error: userError } = await userClient.auth.getUser(token);
    if (userError || !user) throw new RequestError("Sesi login tidak valid.", 401);
    const actor = await getChatActor(adminClient, user, token);
    const action = text(input.action);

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

    if (action === "list") {
      const thread = await resolveThread(adminClient, actor, input.sppgId);
      const otherRole = actor.kind === "super_spas1" ? "sppg_admin" : "super_spas1";
      const counterpartOnline = await isRoleOnline(
        adminClient,
        otherRole,
        actor.kind === "super_spas1" ? thread.sppgId : undefined,
      );
      const { data, error } = await adminClient
        .from("spas1_admin_internal_chat_messages")
        .select("id,sppg_id,sender_id,sender_role,sender_name,content,created_at")
        .eq("sppg_id", thread.sppgId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw new Error("Riwayat Super Chat tidak dapat dimuat.");
      const threadAdmin: Record<string, unknown> = {
        ...thread,
        counterpartOnline,
      };
      await markChatRead(adminClient, user.id, thread.sppgId, actor.kind);
      const otherRoleReadAt = await getOtherRoleReadAt(adminClient, thread.sppgId, otherRole);
      const messages = (data || []).reverse().map((message) => ({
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
      const content = typeof input.content === "string" ? input.content.trim() : "";
      if (!content || content.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(content)) {
        throw new RequestError("Pesan harus berisi 1 sampai 2.000 karakter teks.", 400);
      }
      const thread = await resolveThread(adminClient, actor, input.sppgId);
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
        })
        .select("id,sppg_id,sender_id,sender_role,sender_name,content,created_at")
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
