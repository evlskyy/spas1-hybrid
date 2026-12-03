import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isMfaSatisfied, jwtAssuranceLevel } from "../_shared/mfa.ts";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const pageSize = 500;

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

async function loadAllPages<T>(
  loadPage: (from: number, to: number) => Promise<{ data: T[] | null; error: unknown }>,
  errorMessage: string,
) {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await loadPage(from, from + pageSize - 1);
    if (error) throw new Error(errorMessage);
    const page = Array.isArray(data) ? data : [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

async function requireSuperSpas1(
  adminClient: ReturnType<typeof createClient>,
  user: { id: string; app_metadata?: Record<string, unknown> },
  token: string,
) {
  if (user.app_metadata?.role !== "admin" || user.app_metadata?.super_spas1 !== true) {
    throw new RequestError("Dashboard hanya tersedia untuk akun SUPER SPAS1.", 403);
  }
  const { data, error } = await adminClient
    .from("spas1_mfa_enforced_users")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new Error("Status 2FA akun SUPER SPAS1 tidak dapat diperiksa.");
  if (!data || !await isMfaSatisfied(adminClient, user.id, token) ||
      jwtAssuranceLevel(token) !== "aal2") {
    throw new RequestError("Aktifkan dan verifikasi 2FA Google Authenticator sebelum membuka dashboard SUPER SPAS1.", 403);
  }
}

async function requireActiveReporter(
  adminClient: ReturnType<typeof createClient>,
  user: { id: string; app_metadata?: Record<string, unknown> },
  token: string,
  requestedSppgId: string,
) {
  if (user.app_metadata?.role !== "admin") {
    throw new RequestError("Hanya akun admin yang dapat mengirim laporan sukarela.", 403);
  }
  if (!await isMfaSatisfied(adminClient, user.id, token)) {
    throw new RequestError("Verifikasi kode Google Authenticator diperlukan untuk akun ini.", 403);
  }

  let sppgId = "";
  if (user.app_metadata?.platform_admin === true) {
    if (!uuidPattern.test(requestedSppgId)) {
      throw new RequestError("Pilih SPPG yang akan dilaporkan.", 400);
    }
    sppgId = requestedSppgId.toLowerCase();
  } else {
    const claimedSppgId = text(user.app_metadata?.sppg_id);
    if (!uuidPattern.test(claimedSppgId)) {
      throw new RequestError("Akun ini belum terhubung ke SPPG aktif.", 403);
    }
    const { data: membership, error: membershipError } = await adminClient
      .from("spas1_memberships")
      .select("sppg_id,member_role,status")
      .eq("user_id", user.id)
      .maybeSingle();
    if (membershipError) throw new Error("Keanggotaan SPPG tidak dapat diperiksa.");
    if (!membership || membership.status !== "active" || membership.member_role !== "admin" ||
        String(membership.sppg_id).toLowerCase() !== claimedSppgId.toLowerCase()) {
      throw new RequestError("Keanggotaan admin SPPG aktif diperlukan untuk mengirim laporan.", 403);
    }
    sppgId = claimedSppgId.toLowerCase();
  }

  const { data: organization, error: organizationError } = await adminClient
    .from("spas1_organizations")
    .select("id,status")
    .eq("id", sppgId)
    .maybeSingle();
  if (organizationError) throw new Error("Status SPPG tidak dapat diperiksa.");
  if (!organization || organization.status !== "active") {
    throw new RequestError("Laporan hanya tersedia untuk SPPG yang aktif.", 403);
  }
  return sppgId;
}

async function getDashboard(adminClient: ReturnType<typeof createClient>) {
  const [organizations, memberships, enforcedUsers, reports] = await Promise.all([
    loadAllPages(
      (from, to) => adminClient.from("spas1_organizations")
        .select("id,name,status").order("name", { ascending: true }).range(from, to),
      "Daftar SPPG tidak dapat dimuat.",
    ),
    loadAllPages(
      (from, to) => adminClient.from("spas1_memberships")
        .select("sppg_id,user_id").eq("member_role", "admin").eq("status", "active").range(from, to),
      "Keanggotaan admin SPPG tidak dapat dimuat.",
    ),
    loadAllPages(
      (from, to) => adminClient.from("spas1_mfa_enforced_users")
        .select("user_id,enabled_at").range(from, to),
      "Status 2FA admin tidak dapat dimuat.",
    ),
    loadAllPages(
      (from, to) => adminClient.from("spas1_support_reports")
        .select("sppg_id,reported_at").range(from, to),
      "Laporan Support Sky tidak dapat dimuat.",
    ),
  ]);

  const activeAdminsBySppg = new Map<string, string[]>();
  for (const membership of memberships) {
    const sppgId = String(membership.sppg_id || "").toLowerCase();
    const userId = String(membership.user_id || "").toLowerCase();
    if (!sppgId || !userId) continue;
    const admins = activeAdminsBySppg.get(sppgId) || [];
    admins.push(userId);
    activeAdminsBySppg.set(sppgId, admins);
  }
  const enforcedByUser = new Map<string, string>();
  for (const entry of enforcedUsers) {
    const userId = String(entry.user_id || "").toLowerCase();
    if (userId) enforcedByUser.set(userId, String(entry.enabled_at || ""));
  }
  const reportBySppg = new Map<string, string>();
  for (const report of reports) {
    const sppgId = String(report.sppg_id || "").toLowerCase();
    if (sppgId) reportBySppg.set(sppgId, String(report.reported_at || ""));
  }

  const items = organizations.map((organization) => {
    const id = String(organization.id || "").toLowerCase();
    const admins = activeAdminsBySppg.get(id) || [];
    const mfaCount = admins.filter((userId) => enforcedByUser.has(userId)).length;
    const reportedAt = reportBySppg.get(id) || "";
    return {
      id,
      name: String(organization.name || "SPPG tanpa nama"),
      status: String(organization.status || "unknown"),
      activeAdminCount: admins.length,
      mfaAdminCount: mfaCount,
      mfaStatus: admins.length === 0 ? "no_admin" : mfaCount === admins.length ? "all" : mfaCount > 0 ? "partial" : "none",
      supportReported: Boolean(reportedAt),
      supportReportedAt: reportedAt || null,
    };
  });

  return {
    status: "success",
    summary: {
      totalOrganizations: items.length,
      activeOrganizations: items.filter((item) => item.status === "active").length,
      organizationsWithAllAdminsOnMfa: items.filter((item) => item.activeAdminCount > 0 && item.mfaStatus === "all").length,
      supportReports: items.filter((item) => item.supportReported).length,
    },
    organizations: items,
    supportDataNote: "Status Support Sky adalah laporan sukarela yang belum diverifikasi. Tidak ada laporan berarti belum dilaporkan, bukan bukti belum mendukung.",
  };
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
    if (new TextEncoder().encode(body).length > 4000) {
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

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const { data: { user }, error: userError } = await userClient.auth.getUser(token);
    if (userError || !user) throw new RequestError("Sesi login tidak valid.", 401);

    const action = text(input.action);
    if (action === "dashboard") {
      await requireSuperSpas1(adminClient, user, token);
      return jsonResponse(await getDashboard(adminClient), 200, origin);
    }

    if (action === "listOrganizations") {
      if (user.app_metadata?.role !== "admin" || user.app_metadata?.platform_admin !== true) {
        throw new RequestError("Daftar SPPG hanya tersedia untuk SUPER ADMIN platform.", 403);
      }
      if (!await isMfaSatisfied(adminClient, user.id, token)) {
        throw new RequestError("Verifikasi kode Google Authenticator diperlukan untuk akun ini.", 403);
      }
      const organizations = await loadAllPages(
        (from, to) => adminClient.from("spas1_organizations")
          .select("id,name,status").order("name", { ascending: true }).range(from, to),
        "Daftar SPPG tidak dapat dimuat.",
      );
      return jsonResponse({
        status: "success",
        organizations: organizations.map((organization) => ({
          id: String(organization.id || ""),
          name: String(organization.name || "SPPG tanpa nama"),
          status: String(organization.status || "unknown"),
        })),
      }, 200, origin);
    }

    if (["supportStatus", "submitSupportReport", "withdrawSupportReport"].includes(action)) {
      const sppgId = await requireActiveReporter(
        adminClient,
        user,
        token,
        text(input.sppgId),
      );
      if (action === "supportStatus") {
        const { data: report, error } = await adminClient
          .from("spas1_support_reports")
          .select("reported_at")
          .eq("sppg_id", sppgId)
          .maybeSingle();
        if (error) throw new Error("Status laporan Support Sky tidak dapat dimuat.");
        return jsonResponse({
          status: "success",
          reported: Boolean(report),
          reportedAt: report?.reported_at || null,
        }, 200, origin);
      }

      if (action === "submitSupportReport") {
        const { error } = await adminClient.from("spas1_support_reports").upsert({
          sppg_id: sppgId,
          reported_at: new Date().toISOString(),
          reported_by: user.id,
        }, { onConflict: "sppg_id" });
        if (error) throw new Error("Laporan sukarela Support Sky belum dapat disimpan.");
        return jsonResponse({ status: "success", reported: true }, 200, origin);
      }

      const { error } = await adminClient.from("spas1_support_reports").delete().eq("sppg_id", sppgId);
      if (error) throw new Error("Laporan Support Sky belum dapat dibatalkan.");
      return jsonResponse({ status: "success", reported: false }, 200, origin);
    }

    throw new RequestError("Aksi SUPER SPAS1 tidak dikenal.", 400);
  } catch (error) {
    if (error instanceof RequestError) return jsonResponse({ error: error.message }, error.status, origin);
    console.error("SUPER SPAS1 request failed:", error);
    return jsonResponse({ error: error instanceof Error ? error.message : "Permintaan SUPER SPAS1 gagal diproses." }, 500, origin);
  }
});
