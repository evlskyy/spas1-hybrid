import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isMfaSatisfied, jwtAssuranceLevel } from "../_shared/mfa.ts";

type JsonRecord = Record<string, unknown>;
type SupabaseClientInstance = SupabaseClient<any, any, any, any, any>;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const codePattern = /^\d{6}$/;

class RequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const corsHeaders = (origin: string) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});

const jsonResponse = (body: unknown, status: number, origin: string) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
    },
  });

function allowedOrigins() {
  return (Deno.env.get("APP_ALLOWED_ORIGINS") ||
    "https://spas1.my.id,https://spas1-hybrid.pages.dev,https://spas1.pages.dev")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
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

function createClients(token: string): { adminClient: SupabaseClientInstance; userClient: SupabaseClientInstance } {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    throw new Error("Server authentication is not configured.");
  }
  const adminClient = createClient<any>(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const userClient = createClient<any>(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  return { adminClient, userClient };
}

async function setUserSession(userClient: SupabaseClientInstance, token: string, refreshToken: string) {
  if (!refreshToken || refreshToken.length > 4096) {
    throw new RequestError("Sesi autentikasi tidak valid. Silakan login kembali.", 401);
  }
  const { data, error } = await userClient.auth.setSession({
    access_token: token,
    refresh_token: refreshToken,
  });
  if (error || !data.session) {
    throw new RequestError("Sesi autentikasi tidak dapat diverifikasi. Silakan login kembali.", 401);
  }
  return data.session;
}

async function getActiveSppgAdmin(
  adminClient: SupabaseClientInstance,
  user: { id: string; app_metadata?: Record<string, unknown> },
) {
  const sppgId = text(user.app_metadata?.sppg_id);
  if (user.app_metadata?.role !== "admin" || user.app_metadata?.platform_admin === true ||
      !uuidPattern.test(sppgId)) {
    throw new RequestError("2FA Google Authenticator hanya tersedia untuk admin SPPG.", 403);
  }
  const { data: membership, error: membershipError } = await adminClient
    .from("spas1_memberships")
    .select("sppg_id,member_role,status")
    .eq("user_id", user.id)
    .maybeSingle();
  if (membershipError) throw new Error("Status keanggotaan SPPG tidak dapat diperiksa.");
  if (!membership || membership.status !== "active" || membership.member_role !== "admin" ||
      String(membership.sppg_id).toLowerCase() !== sppgId.toLowerCase()) {
    throw new RequestError("Keanggotaan admin SPPG aktif diperlukan untuk mengatur 2FA.", 403);
  }
  const { data: organization, error: organizationError } = await adminClient
    .from("spas1_organizations")
    .select("id,status")
    .eq("id", sppgId)
    .maybeSingle();
  if (organizationError) throw new Error("Status SPPG tidak dapat diperiksa.");
  if (!organization || organization.status !== "active") {
    throw new RequestError("Hanya admin SPPG aktif yang dapat mengatur 2FA.", 403);
  }
}

async function requireMfaAdministrator(
  adminClient: SupabaseClientInstance,
  user: { id: string; app_metadata?: Record<string, unknown> },
) {
  if (user.app_metadata?.role === "admin" && user.app_metadata?.super_spas1 === true) return;
  await getActiveSppgAdmin(adminClient, user);
}

async function isEnforced(adminClient: SupabaseClientInstance, userId: string) {
  const { data, error } = await adminClient
    .from("spas1_mfa_enforced_users")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("Status 2FA akun tidak dapat diperiksa.");
  return Boolean(data);
}

async function getTotpFactors(userClient: SupabaseClientInstance) {
  const { data, error } = await userClient.auth.mfa.listFactors();
  if (error) throw new RequestError("Metode autentikator tidak dapat dimuat.", 502);
  return data.totp || [];
}

async function getCurrentSession(userClient: SupabaseClientInstance) {
  const { data, error } = await userClient.auth.getSession();
  if (error || !data.session || !data.session.access_token || !data.session.refresh_token) {
    throw new RequestError("Sesi hasil verifikasi tidak tersedia. Silakan login ulang.", 502);
  }
  return data.session;
}

async function getSession(userClient: SupabaseClientInstance) {
  const session = await getCurrentSession(userClient);
  if (jwtAssuranceLevel(session.access_token) !== "aal2") {
    throw new RequestError("Supabase Auth belum menerbitkan sesi 2FA yang valid.", 502);
  }
  return session;
}

async function handleAction(
  input: JsonRecord,
  token: string,
  user: { id: string; app_metadata?: Record<string, unknown> },
  adminClient: SupabaseClientInstance,
  userClient: SupabaseClientInstance,
) {
  const action = text(input.action);
  const session = await setUserSession(userClient, token, text(input.refreshToken));
  if (action === "loginChallenge") {
    if (!await isEnforced(adminClient, user.id)) {
      return { status: "success", mfaRequired: false, session };
    }
    await requireMfaAdministrator(adminClient, user);
    const factor = (await getTotpFactors(userClient)).find((candidate) =>
      candidate.status === "verified"
    );
    if (!factor) {
      throw new RequestError("2FA akun belum siap. Hubungi pengelola untuk pemulihan akses.", 403);
    }
    const { data, error } = await userClient.auth.mfa.challenge({ factorId: factor.id });
    if (error || !data.id) throw new RequestError("Tantangan 2FA tidak dapat dibuat. Coba login kembali.", 502);
    return { status: "success", mfaRequired: true, factorId: factor.id, challengeId: data.id, session };
  }

  if (action === "verifyLogin") {
    if (!await isEnforced(adminClient, user.id)) {
      throw new RequestError("Akun ini tidak memerlukan tantangan 2FA.", 400);
    }
    await requireMfaAdministrator(adminClient, user);
    const factorId = text(input.factorId);
    const challengeId = text(input.challengeId);
    const code = text(input.code);
    if (!uuidPattern.test(factorId) || !uuidPattern.test(challengeId) || !codePattern.test(code)) {
      throw new RequestError("Masukkan kode Google Authenticator 6 digit yang valid.", 400);
    }
    const factor = (await getTotpFactors(userClient)).find((candidate) =>
      candidate.id === factorId && candidate.status === "verified"
    );
    if (!factor) throw new RequestError("Faktor 2FA tidak valid. Silakan mulai login kembali.", 400);
    const { error } = await userClient.auth.mfa.verify({ factorId, challengeId, code });
    if (error) {
      return {
        status: "invalid_code",
        message: "Kode Google Authenticator salah atau kedaluwarsa.",
        session: await getCurrentSession(userClient),
      };
    }
    return { status: "success", session: await getSession(userClient) };
  }

  await requireMfaAdministrator(adminClient, user);

  if (action === "status") {
    const enabled = await isEnforced(adminClient, user.id);
    const factor = (await getTotpFactors(userClient)).find((candidate) =>
      candidate.status === "verified"
    );
    return { status: "success", enabled, factorReady: Boolean(factor), session };
  }

  if (action === "enroll") {
    if (await isEnforced(adminClient, user.id)) {
      throw new RequestError("Google Authenticator sudah aktif di akun ini.", 409);
    }
    const factors = await getTotpFactors(userClient);
    if (factors.some((factor) => factor.status === "verified")) {
      throw new RequestError("Akun sudah memiliki faktor TOTP yang belum terhubung ke pengaturan SPAS1. Hubungi pengelola.", 409);
    }
    for (const factor of factors.filter((item) => item.status !== "verified")) {
      const { error } = await userClient.auth.mfa.unenroll({ factorId: factor.id });
      if (error) throw new RequestError("Pendaftaran autentikator sebelumnya belum dapat dibersihkan.", 502);
    }
    const friendlyName = `Google Authenticator - SPAS1 ${crypto.randomUUID()}`;
    const { data, error } = await userClient.auth.mfa.enroll({
      factorType: "totp",
      friendlyName,
      issuer: "SPAS1",
    });
    if (error) {
      const diagnosticId = crypto.randomUUID();
      console.error("TOTP enrollment failed:", {
        diagnosticId,
        code: error.code,
        status: error.status,
        message: error.message,
      });
      throw new RequestError(
        `QR autentikator tidak dapat dibuat. Referensi: ${diagnosticId}. Jika berulang, hubungi pengelola.`,
        502,
      );
    }
    if (!data?.id || !data.totp?.qr_code || !data.totp?.secret) {
      const diagnosticId = crypto.randomUUID();
      console.error("TOTP enrollment returned an incomplete response:", {
        diagnosticId,
        hasFactorId: Boolean(data?.id),
        hasQrCode: Boolean(data?.totp?.qr_code),
        hasSecret: Boolean(data?.totp?.secret),
      });
      throw new RequestError(
        `QR autentikator tidak dapat dibuat. Referensi: ${diagnosticId}. Jika berulang, hubungi pengelola.`,
        502,
      );
    }
    return {
      status: "success",
      factorId: data.id,
      qrCode: data.totp.qr_code,
      secret: data.totp.secret,
      session,
    };
  }

  if (action === "cancelEnrollment") {
    if (await isEnforced(adminClient, user.id)) {
      throw new RequestError("Google Authenticator sudah aktif di akun ini.", 409);
    }
    const factorId = text(input.factorId);
    if (!uuidPattern.test(factorId)) {
      throw new RequestError("Faktor autentikator tidak valid.", 400);
    }
    const factor = (await getTotpFactors(userClient)).find((candidate) =>
      candidate.id === factorId
    );
    if (!factor) return { status: "success", alreadyCancelled: true, session };
    if (factor.status === "verified") {
      throw new RequestError("Faktor autentikator sudah diverifikasi dan tidak dapat dibatalkan dari formulir pendaftaran.", 409);
    }
    const { error } = await userClient.auth.mfa.unenroll({ factorId });
    if (error) throw new RequestError("Pendaftaran autentikator belum dapat dibatalkan.", 502);
    return { status: "success", session };
  }

  if (action === "completeEnrollment") {
    if (await isEnforced(adminClient, user.id)) {
      throw new RequestError("Google Authenticator sudah aktif di akun ini.", 409);
    }
    const factorId = text(input.factorId);
    const code = text(input.code);
    if (!uuidPattern.test(factorId) || !codePattern.test(code)) {
      throw new RequestError("Masukkan kode Google Authenticator 6 digit yang valid.", 400);
    }
    const { data: challenge, error: challengeError } = await userClient.auth.mfa.challenge({ factorId });
    if (challengeError || !challenge?.id) {
      const diagnosticId = crypto.randomUUID();
      console.error("TOTP enrollment challenge failed:", {
        diagnosticId,
        code: challengeError?.code,
        status: challengeError?.status,
        message: challengeError?.message,
        hasChallengeId: Boolean(challenge?.id),
      });
      throw new RequestError(
        `Autentikator tidak dapat diverifikasi. Referensi: ${diagnosticId}. Jika berulang, hubungi pengelola.`,
        502,
      );
    }
    const { error: verifyError } = await userClient.auth.mfa.verify({
      factorId,
      challengeId: challenge.id,
      code,
    });
    if (verifyError) throw new RequestError("Kode Google Authenticator salah atau kedaluwarsa.", 401);
    const verifiedSession = await getSession(userClient);
    const { error: insertError } = await adminClient
      .from("spas1_mfa_enforced_users")
      .insert({ user_id: user.id });
    if (insertError) {
      const { error: cleanupError } = await userClient.auth.mfa.unenroll({ factorId });
      if (cleanupError) {
        console.error("Could not remove unregistered TOTP factor after database error:", cleanupError.message);
      }
      console.error("Could not enable MFA for SPPG admin:", insertError.message);
      throw new RequestError("Autentikator terverifikasi, tetapi pengaturan 2FA gagal disimpan. Silakan coba lagi.", 503);
    }
    return { status: "success", enabled: true, session: verifiedSession };
  }

  if (action === "disable") {
    if (!await isEnforced(adminClient, user.id)) {
      throw new RequestError("Google Authenticator belum aktif.", 409);
    }
    if (jwtAssuranceLevel(token) !== "aal2") {
      throw new RequestError("Verifikasi kode Google Authenticator diperlukan sebelum menonaktifkan 2FA.", 403);
    }
    const factor = (await getTotpFactors(userClient)).find((candidate) =>
      candidate.status === "verified"
    );
    if (!factor) throw new RequestError("Faktor autentikator tidak ditemukan. Hubungi pengelola untuk pemulihan.", 409);
    const { error: unenrollError } = await userClient.auth.mfa.unenroll({ factorId: factor.id });
    if (unenrollError) throw new RequestError("Faktor 2FA belum dapat dinonaktifkan.", 502);
    const { error: deleteError } = await adminClient
      .from("spas1_mfa_enforced_users")
      .delete()
      .eq("user_id", user.id);
    if (deleteError) {
      console.error("Could not clear MFA enforcement after TOTP removal:", deleteError.message);
      throw new RequestError("Faktor dihapus tetapi status 2FA belum dapat diperbarui. Hubungi pengelola.", 503);
    }
    return { status: "success", enabled: false, session };
  }

  throw new RequestError("Aksi keamanan akun tidak dikenal.", 400);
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
  if (Number(request.headers.get("content-length") || 0) > 8000) {
    return jsonResponse({ error: "Permintaan terlalu besar." }, 413, origin);
  }

  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (!token || token.length > 8192) return jsonResponse({ error: "Login diperlukan." }, 401, origin);

  let input: JsonRecord;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "Format request tidak valid." }, 400, origin);
    }
    input = parsed as JsonRecord;
  } catch {
    return jsonResponse({ error: "Format JSON tidak valid." }, 400, origin);
  }

  try {
    const { adminClient, userClient } = createClients(token);
    const { data: userData, error: userError } = await userClient.auth.getUser(token);
    if (userError || !userData.user) throw new RequestError("Sesi autentikasi tidak valid.", 401);
    const result = await handleAction(input, token, userData.user, adminClient, userClient);
    return jsonResponse(result, 200, origin);
  } catch (error) {
    if (error instanceof RequestError) return jsonResponse({ error: error.message }, error.status, origin);
    console.error("Account security request failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonResponse({ error: "Pengaturan keamanan akun gagal diproses." }, 500, origin);
  }
});
