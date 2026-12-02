import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isMfaSatisfied } from "../_shared/mfa.ts";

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

function allowedOrigins() {
  const builtInOrigins = ["https://spas1-hybrid.pages.dev", "https://spas1.my.id"];
  const configuredOrigins = (Deno.env.get("APP_ALLOWED_ORIGINS") || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  return Array.from(new Set(builtInOrigins.concat(configuredOrigins)));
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

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Permintaan testimoni gagal diproses.";
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonResponse({ error: "Invalid JSON request." }, 400, origin);
    }
    input = body as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid JSON request." }, 400, origin);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  if (input.action === "list") {
    const { data, error } = await adminClient.rpc("spas1_public_testimonials");
    if (error) {
      console.error("Could not load public SPPG testimonials:", error.message);
      return jsonResponse({ error: "Testimoni publik belum dapat dimuat." }, 500, origin);
    }
    return jsonResponse({ status: "success", data: Array.isArray(data) ? data : [] }, 200, origin);
  }

  try {
    const authorization = request.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "");
    if (!token) return jsonResponse({ error: "Login admin SPPG diperlukan." }, 401, origin);

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser(token);
    const user = userData.user;
    if (userError || !user) return jsonResponse({ error: "Sesi login tidak valid. Silakan login kembali." }, 401, origin);
    if (user.app_metadata?.role !== "admin") {
      return jsonResponse({ error: "Fitur ini hanya tersedia untuk admin SPPG." }, 403, origin);
    }
    if (!await isMfaSatisfied(adminClient, user.id, token)) {
      return jsonResponse({ error: "Verifikasi kode Google Authenticator diperlukan untuk akun ini." }, 403, origin);
    }

    const sppgId = String(user.app_metadata?.sppg_id || "");
    if (!uuidPattern.test(sppgId)) return jsonResponse({ error: "Identitas SPPG pada akun tidak valid." }, 403, origin);

    const { data: membership, error: membershipError } = await adminClient
      .from("spas1_memberships")
      .select("sppg_id, member_role, status")
      .eq("user_id", user.id)
      .maybeSingle();
    if (membershipError) throw new Error("Status keanggotaan SPPG tidak dapat diperiksa.");
    if (!membership || membership.status !== "active" || membership.member_role !== "admin" ||
        String(membership.sppg_id).toLowerCase() !== sppgId.toLowerCase()) {
      return jsonResponse({ error: "Akun ini tidak memiliki akses admin aktif ke SPPG tersebut." }, 403, origin);
    }

    const { data: organization, error: organizationError } = await adminClient
      .from("spas1_organizations")
      .select("id, name, status")
      .eq("id", sppgId)
      .maybeSingle();
    if (organizationError) throw new Error("Status SPPG tidak dapat diperiksa.");
    if (!organization || organization.status !== "active") {
      return jsonResponse({ error: "Testimoni hanya dapat dikirim oleh SPPG yang aktif." }, 403, origin);
    }

    if (input.action === "getMine") {
      const { data: testimonial, error } = await adminClient
        .from("spas1_testimonials")
        .select("author_user_id, quote, public_consent, updated_at")
        .eq("sppg_id", sppgId)
        .maybeSingle();
      if (error) throw new Error("Testimoni SPPG tidak dapat dimuat.");
      return jsonResponse({
        status: "success",
        data: {
          organizationName: organization.name,
          quote: testimonial?.quote || "",
          publicConsent: testimonial?.public_consent === true,
          canEdit: !testimonial || testimonial.author_user_id === user.id,
          emailVerified: Boolean(user.email_confirmed_at),
        },
      }, 200, origin);
    }

    if (input.action === "delete") {
      const { error } = await adminClient
        .from("spas1_testimonials")
        .delete()
        .eq("sppg_id", sppgId)
        .eq("author_user_id", user.id);
      if (error) throw new Error("Testimoni tidak dapat dihapus.");
      return jsonResponse({ status: "success", message: "Testimoni SPPG berhasil dicabut." }, 200, origin);
    }

    if (input.action !== "save") return jsonResponse({ error: "Aksi testimoni tidak dikenal." }, 400, origin);
    const quote = typeof input.quote === "string" ? input.quote.trim() : "";
    if (quote.length < 1 || quote.length > 800) {
      return jsonResponse({ error: "Pesan testimoni wajib diisi dan maksimal 800 karakter." }, 400, origin);
    }
    if (input.publicConsent !== true) {
      return jsonResponse({ error: "Persetujuan publikasi diperlukan sebelum testimoni dikirim." }, 400, origin);
    }

    const { data: existing, error: existingError } = await adminClient
      .from("spas1_testimonials")
      .select("author_user_id")
      .eq("sppg_id", sppgId)
      .maybeSingle();
    if (existingError) throw new Error("Testimoni SPPG tidak dapat diperiksa.");
    if (existing && existing.author_user_id !== user.id) {
      return jsonResponse({ error: "Testimoni SPPG ini dikelola oleh admin lain." }, 409, origin);
    }

    const testimonialData = {
      sppg_id: sppgId,
      author_user_id: user.id,
      quote,
      public_consent: true,
      updated_at: new Date().toISOString(),
    };
    const saveResult = existing
      ? await adminClient
        .from("spas1_testimonials")
        .update({
          quote: testimonialData.quote,
          public_consent: testimonialData.public_consent,
          updated_at: testimonialData.updated_at,
        })
        .eq("sppg_id", sppgId)
        .eq("author_user_id", user.id)
        .select("sppg_id")
        .maybeSingle()
      : await adminClient
        .from("spas1_testimonials")
        .insert(testimonialData)
        .select("sppg_id")
        .single();
    if (saveResult.error || !saveResult.data) throw new Error("Testimoni SPPG tidak dapat disimpan.");

    const isPublic = Boolean(user.email_confirmed_at);
    return jsonResponse({
      status: "success",
      data: { organizationName: organization.name, quote, public: isPublic },
      message: isPublic
        ? "Testimoni tersimpan dan telah diterbitkan secara publik."
        : "Testimoni tersimpan. Testimoni akan terbit otomatis setelah email admin diverifikasi.",
    }, 200, origin);
  } catch (error) {
    console.error("SPPG testimonial request failed:", errorMessage(error));
    return jsonResponse({ error: errorMessage(error) }, 500, origin);
  }
});
