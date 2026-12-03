import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isMfaSatisfied, isSuperSpas1MfaSatisfied } from "../_shared/mfa.ts";

type SupabaseClientInstance = SupabaseClient<any, any, any, any, any>;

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

async function getUnreadCount(adminClient: SupabaseClientInstance, userId: string) {
  const { data: readState, error: readError } = await adminClient
    .from("spas1_admin_internal_chat_reads")
    .select("last_read_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (readError) throw new Error("Status pesan baru tidak dapat dimuat.");

  const { count, error: countError } = await adminClient
    .from("spas1_admin_internal_chat_messages")
    .select("id", { count: "exact", head: true })
    .neq("sender_id", userId)
    .gt("created_at", readState?.last_read_at || "1970-01-01T00:00:00.000Z");
  if (countError) throw new Error("Jumlah pesan baru tidak dapat dimuat.");
  return count || 0;
}

async function markChatRead(adminClient: SupabaseClientInstance, userId: string) {
  const { error } = await adminClient
    .from("spas1_admin_internal_chat_reads")
    .upsert({ user_id: userId, last_read_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw new Error("Status pesan dibaca tidak dapat disimpan.");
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

    const metadata = user.app_metadata || {};
    const isSuperSpas1 = metadata.role === "admin" && metadata.super_spas1 === true;
    const isPlatformAdmin = metadata.role === "admin" && metadata.platform_admin === true;
    if (!isSuperSpas1 && !isPlatformAdmin) {
      throw new RequestError("Chat internal hanya tersedia untuk SUPER ADMIN dan SUPER SPAS1.", 403);
    }
    const mfaSatisfied = isSuperSpas1
      ? await isSuperSpas1MfaSatisfied(adminClient, user.id, token)
      : await isMfaSatisfied(adminClient, user.id, token);
    if (!mfaSatisfied) {
      throw new RequestError("Selesaikan verifikasi 2FA sebelum menggunakan chat internal.", 403);
    }

    const action = text(input.action);
    if (action === "unreadCount") {
      return jsonResponse({
        status: "success",
        unreadCount: await getUnreadCount(adminClient, user.id),
      }, 200, origin);
    }

    if (action === "list") {
      const { data, error } = await adminClient
        .from("spas1_admin_internal_chat_messages")
        .select("id,sender_id,sender_role,sender_name,content,created_at")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw new Error("Riwayat chat tidak dapat dimuat.");
      await markChatRead(adminClient, user.id);
      const messages = (data || []).reverse().map((message) => ({
        ...message,
        isMine: message.sender_id === user.id,
      }));
      return jsonResponse({ status: "success", messages }, 200, origin);
    }

    if (action === "send") {
      const content = typeof input.content === "string" ? input.content.trim() : "";
      if (!content || content.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(content)) {
        throw new RequestError("Pesan harus berisi 1 sampai 2.000 karakter teks.", 400);
      }
      const role = isSuperSpas1 ? "super_spas1" : "platform_admin";
      const metadataName = text(user.user_metadata?.full_name);
      const emailName = text(user.email).split("@")[0];
      const senderName = (metadataName || emailName || role.toUpperCase()).slice(0, 120);
      const { data, error } = await adminClient
        .from("spas1_admin_internal_chat_messages")
        .insert({
          sender_id: user.id,
          sender_role: role,
          sender_name: senderName,
          content,
        })
        .select("id,sender_id,sender_role,sender_name,content,created_at")
        .single();
      if (error || !data) throw new Error("Pesan tidak dapat dikirim.");
      return jsonResponse({
        status: "success",
        message: { ...data, isMine: true },
      }, 200, origin);
    }

    throw new RequestError("Aksi chat tidak dikenal.", 400);
  } catch (error) {
    if (error instanceof RequestError) return jsonResponse({ error: error.message }, error.status, origin);
    console.error("Internal admin chat failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonResponse({ error: error instanceof Error ? error.message : "Permintaan chat gagal." }, 500, origin);
  }
});
