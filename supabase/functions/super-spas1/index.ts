import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isMfaSatisfied, isSuperSpas1MfaSatisfied } from "../_shared/mfa.ts";

type SupabaseClientInstance = SupabaseClient<any, any, any, any, any>;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const pageSize = 500;
const landingSections = {
  main: ["brand", "modules", "testimonials"],
  footer: ["adminLogin", "news", "projectActions", "about", "supportSponsor", "socialLinks", "copyright"],
};
const defaultLandingConfig = {
  mainOrder: landingSections.main,
  footerOrder: landingSections.footer,
  visible: Object.fromEntries([...landingSections.main, ...landingSections.footer].map((key) => [key, true])),
};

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

function validateLandingConfig(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new RequestError("Pengaturan landing page tidak valid.", 400);
  }
  const config = value as Record<string, unknown>;
  const isExactOrder = (order: unknown, expected: string[]) =>
    Array.isArray(order) &&
    order.length === expected.length &&
    order.every((key) => typeof key === "string" && expected.includes(key)) &&
    new Set(order).size === expected.length;
  const visible = config.visible;
  const visibleKeys = [...landingSections.main, ...landingSections.footer];
  if (!isExactOrder(config.mainOrder, landingSections.main) ||
      !isExactOrder(config.footerOrder, landingSections.footer) ||
      !visible || typeof visible !== "object" || Array.isArray(visible) ||
      Object.keys(visible).length !== visibleKeys.length ||
      visibleKeys.some((key) => typeof (visible as Record<string, unknown>)[key] !== "boolean")) {
    throw new RequestError("Urutan atau status tampilan section landing page tidak lengkap.", 400);
  }
  return {
    mainOrder: (config.mainOrder as string[]).slice(),
    footerOrder: (config.footerOrder as string[]).slice(),
    visible: Object.fromEntries(visibleKeys.map((key) => [key, (visible as Record<string, boolean>)[key]])),
  };
}

function safeYoutubeUrl(value: unknown) {
  const candidate = text(value);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    const validHost = ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "www.youtu.be", "youtube-nocookie.com", "www.youtube-nocookie.com"].includes(host);
    const videoId = host.endsWith("youtu.be")
      ? url.pathname.slice(1)
      : url.pathname === "/watch"
      ? url.searchParams.get("v") || ""
      : url.pathname.match(/^\/(?:embed|shorts)\/([A-Za-z0-9_-]{11})$/)?.[1] || "";
    if (!validHost || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function landingImagePath(value: unknown) {
  const path = text(value);
  if (!path) return null;
  return /^global\/landing\/[0-9a-f-]{36}\.(?:png|jpe?g|webp)$/i.test(path) ? path : null;
}

async function loadAllPages<T>(
  loadPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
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
  adminClient: SupabaseClientInstance,
  user: { id: string; app_metadata?: Record<string, unknown> },
  token: string,
) {
  if (user.app_metadata?.role !== "admin" || user.app_metadata?.super_spas1 !== true) {
    throw new RequestError("Dashboard hanya tersedia untuk akun SUPER SPAS1.", 403);
  }
  if (!await isSuperSpas1MfaSatisfied(adminClient, user.id, token)) {
    throw new RequestError("Aktifkan dan verifikasi 2FA Google Authenticator sebelum membuka dashboard SUPER SPAS1.", 403);
  }
}

async function requireActiveReporter(
  adminClient: SupabaseClientInstance,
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

async function getDashboard(adminClient: SupabaseClientInstance) {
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
    if (new TextEncoder().encode(body).length > 20000) {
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
  });

  try {
    const { data: { user }, error: userError } = await userClient.auth.getUser(token);
    if (userError || !user) throw new RequestError("Sesi login tidak valid.", 401);

    const action = text(input.action);
    if ([
      "listPublicSiteUpdates",
      "savePublicSiteUpdate",
      "deletePublicSiteUpdate",
      "getLandingConfig",
      "saveLandingConfig",
      "createLandingMediaUpload",
      "deleteLandingMedia",
    ].includes(action)) {
      await requireSuperSpas1(adminClient, user, token);
    }

    if (action === "listPublicSiteUpdates") {
      const { data, error } = await adminClient
        .from("spas1_public_updates")
        .select("id,title,category,summary,content,image_path,video_url,status,published_at,created_at,updated_at")
        .order("updated_at", { ascending: false })
        .limit(100);
      if (error) throw new Error("Daftar pembaruan publik tidak dapat dimuat.");
      return jsonResponse({ status: "success", updates: data || [] }, 200, origin);
    }

    if (action === "savePublicSiteUpdate") {
      const id = text(input.id);
      if (id && !uuidPattern.test(id)) throw new RequestError("ID pembaruan tidak valid.", 400);
      const title = text(input.title);
      const category = text(input.category);
      const summary = text(input.summary);
      const content = text(input.content);
      const status = text(input.status);
      const imagePath = landingImagePath(input.imagePath);
      const videoUrl = safeYoutubeUrl(input.videoUrl);
      if (!title || title.length > 140 || !category || category.length > 60 ||
          !summary || summary.length > 320 || !content || content.length > 8000) {
        throw new RequestError("Judul, kategori, ringkasan, dan isi wajib diisi serta tidak boleh melebihi batas karakter.", 400);
      }
      if (!["draft", "published"].includes(status)) {
        throw new RequestError("Status pembaruan harus Draft atau Published.", 400);
      }
      if (text(input.imagePath) && !imagePath) {
        throw new RequestError("Lokasi foto pembaruan tidak valid.", 400);
      }
      if (text(input.videoUrl) && !videoUrl) {
        throw new RequestError("Tautan video harus berupa URL video YouTube yang valid.", 400);
      }
      const record = {
        title,
        category,
        summary,
        content,
        image_path: imagePath,
        video_url: videoUrl,
        status,
        published_at: status === "published" ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      };
      const query = id
        ? adminClient.from("spas1_public_updates").update(record).eq("id", id)
        : adminClient.from("spas1_public_updates").insert(record);
      const { data, error } = await query
        .select("id,title,category,summary,content,image_path,video_url,status,published_at,created_at,updated_at")
        .maybeSingle();
      if (error) throw new Error("Pembaruan publik tidak dapat disimpan.");
      if (!data) throw new RequestError("Pembaruan tidak ditemukan.", 404);
      return jsonResponse({ status: "success", update: data }, 200, origin);
    }

    if (action === "deletePublicSiteUpdate") {
      const id = text(input.id);
      if (!uuidPattern.test(id)) throw new RequestError("ID pembaruan tidak valid.", 400);
      const { data: existing, error: loadError } = await adminClient
        .from("spas1_public_updates")
        .select("id,image_path")
        .eq("id", id)
        .maybeSingle();
      if (loadError) throw new Error("Pembaruan yang akan dihapus tidak dapat dimuat.");
      if (!existing) throw new RequestError("Pembaruan tidak ditemukan.", 404);
      const { error: deleteError } = await adminClient.from("spas1_public_updates").delete().eq("id", id);
      if (deleteError) throw new Error("Pembaruan publik tidak dapat dihapus.");
      const imagePath = landingImagePath(existing.image_path);
      if (imagePath) {
        const { data: references, error: referenceError } = await adminClient
          .from("spas1_public_updates")
          .select("id")
          .eq("image_path", imagePath)
          .limit(1);
        if (referenceError) throw new Error("Referensi foto pembaruan tidak dapat diperiksa.");
        if (!references?.length) {
          const { error: storageError } = await adminClient.storage.from("spas1-media").remove([imagePath]);
          if (storageError) throw new Error("Pembaruan dihapus, tetapi foto di Storage gagal dihapus.");
        }
      }
      return jsonResponse({ status: "success" }, 200, origin);
    }

    if (action === "getLandingConfig") {
      const { data, error } = await adminClient
        .from("spas1_public_site_config")
        .select("config")
        .eq("id", "landing")
        .maybeSingle();
      if (error) throw new Error("Pengaturan landing page tidak dapat dimuat.");
      return jsonResponse({
        status: "success",
        config: data ? validateLandingConfig(data.config) : defaultLandingConfig,
      }, 200, origin);
    }

    if (action === "saveLandingConfig") {
      const config = validateLandingConfig(input.config);
      const { error } = await adminClient.from("spas1_public_site_config").upsert({
        id: "landing",
        config,
        updated_at: new Date().toISOString(),
      }, { onConflict: "id" });
      if (error) throw new Error("Pengaturan landing page tidak dapat disimpan.");
      return jsonResponse({ status: "success", config }, 200, origin);
    }

    if (action === "createLandingMediaUpload") {
      const mimeType = text(input.mimeType).toLowerCase();
      const extensionByMimeType: Record<string, string> = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
      };
      const extension = extensionByMimeType[mimeType];
      if (!extension) throw new RequestError("Foto harus berformat JPG, PNG, atau WebP.", 400);
      const path = `global/landing/${crypto.randomUUID()}.${extension}`;
      const { data, error } = await adminClient.storage.from("spas1-media").createSignedUploadUrl(path);
      if (error || !data?.signedUrl || !data.token) {
        throw new Error("URL unggah foto landing page tidak dapat dibuat.");
      }
      return jsonResponse({ status: "success", path, signedUrl: data.signedUrl, token: data.token }, 200, origin);
    }

    if (action === "deleteLandingMedia") {
      const path = landingImagePath(input.path);
      if (!path) throw new RequestError("Lokasi foto landing page tidak valid.", 400);
      const { data: references, error: referenceError } = await adminClient
        .from("spas1_public_updates")
        .select("id")
        .eq("image_path", path)
        .limit(1);
      if (referenceError) throw new Error("Referensi foto landing page tidak dapat diperiksa.");
      if (references?.length) throw new RequestError("Foto masih dipakai oleh pembaruan publik.", 409);
      const { error } = await adminClient.storage.from("spas1-media").remove([path]);
      if (error) throw new Error("Foto landing page tidak dapat dihapus dari Storage.");
      return jsonResponse({ status: "success" }, 200, origin);
    }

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
