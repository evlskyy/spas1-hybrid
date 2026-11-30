import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type JsonRecord = Record<string, unknown>;

const corsHeaders = (origin: string) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});

const jsonResponse = (body: unknown, status: number, origin = "") =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...(origin ? corsHeaders(origin) : {}),
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
    },
  });

function allowedOrigins() {
  const builtInOrigins = [
    "https://spas1.my.id",
    "https://spas1-hybrid.pages.dev",
    "https://spas1.pages.dev",
  ];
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

function getClientIp(request: Request) {
  return request.headers.get("cf-connecting-ip")?.trim() || "";
}

async function hashIp(ip: string, secret: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(ip)),
  );
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function verifyTurnstileToken(token: string, request: Request, origin: string) {
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  if (!secret) return { error: "Verifikasi keamanan belum dikonfigurasi.", status: 503 };
  if (!token) return { error: "Selesaikan verifikasi keamanan terlebih dahulu.", status: 400 };

  const body = new URLSearchParams({ secret, response: token });
  const remoteIp = request.headers.get("cf-connecting-ip");
  if (remoteIp) body.set("remoteip", remoteIp);
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) throw new Error("Verifikasi Cloudflare gagal dijangkau.");
  const verification = await response.json() as { success?: boolean; hostname?: string };
  const originHostname = new URL(origin).hostname;
  const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
  const testMode = Deno.env.get("TURNSTILE_TEST_MODE") === "true";
  if (testMode && !localHosts.has(originHostname)) {
    return { error: "Mode uji Turnstile hanya boleh dipakai dari aplikasi lokal.", status: 403 };
  }
  const expectedHostname = testMode ? "example.com" : originHostname;
  if (verification.success !== true || verification.hostname !== expectedHostname) {
    return { error: "Verifikasi keamanan gagal atau sudah kedaluwarsa. Silakan coba lagi.", status: 400 };
  }
  return null;
}

function constantTimeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

async function midtransSignature(input: JsonRecord, serverKey: string) {
  const value = [
    String(input.order_id || ""),
    String(input.status_code || ""),
    String(input.gross_amount || ""),
    serverKey,
  ].join("");
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-512", new TextEncoder().encode(value)),
  );
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function createAdminClient() {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Supabase server credentials are not configured.");
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function markPaymentFailed(
  adminClient: ReturnType<typeof createAdminClient>,
  orderId: string,
) {
  const { error } = await adminClient
    .from("spas1_support_payments")
    .update({ status: "failed" })
    .eq("order_id", orderId);
  if (error) console.error("Could not mark support payment as failed:", error.message);
}

async function handleNotification(input: JsonRecord) {
  const signatureSecretKey = Deno.env.get("MIDTRANS_SIGNATURE_SECRET_KEY") ||
    Deno.env.get("MIDTRANS_SERVER_KEY");
  if (!signatureSecretKey) return jsonResponse({ error: "Payment gateway is not configured." }, 503);
  const suppliedSignature = String(input.signature_key || "").toLowerCase();
  if (!suppliedSignature || !constantTimeEqual(
    suppliedSignature,
    await midtransSignature(input, signatureSecretKey),
  )) {
    return jsonResponse({ error: "Invalid payment notification signature." }, 403);
  }

  const orderId = String(input.order_id || "");
  if (!/^SUP-[0-9a-f-]{36}$/i.test(orderId)) {
    return jsonResponse({ error: "Unknown order." }, 404);
  }
  let adminClient: ReturnType<typeof createAdminClient>;
  try {
    adminClient = createAdminClient();
  } catch (error) {
    console.error("Support notification storage is not configured:", error instanceof Error ? error.message : "Unknown error");
    return jsonResponse({ error: "Payment storage is not configured." }, 503);
  }
  const { data: payment, error: paymentError } = await adminClient
    .from("spas1_support_payments")
    .select("amount, status")
    .eq("order_id", orderId)
    .maybeSingle();
  if (paymentError) {
    console.error("Support payment lookup failed:", paymentError.message);
    return jsonResponse({ error: "Payment record could not be checked." }, 500);
  }
  if (!payment || Number(input.gross_amount) !== Number(payment.amount)) {
    return jsonResponse({ error: "Payment does not match the recorded order." }, 400);
  }
  if (payment.status === "paid") return jsonResponse({ status: "success" }, 200);

  const transactionStatus = String(input.transaction_status || "");
  const statusCode = String(input.status_code || "");
  let nextStatus: "pending" | "paid" | "failed" | "expired" | null = null;
  if (statusCode === "200" && transactionStatus === "settlement") {
    nextStatus = "paid";
  } else if (statusCode === "200" && transactionStatus === "capture" &&
      String(input.fraud_status || "") === "accept") {
    nextStatus = "paid";
  } else if (transactionStatus === "expire") {
    nextStatus = "expired";
  } else if (transactionStatus === "cancel" || transactionStatus === "deny") {
    nextStatus = "failed";
  } else if (transactionStatus === "pending") {
    nextStatus = "pending";
  }
  if (!nextStatus) return jsonResponse({ status: "ignored" }, 200);
  if (payment.status !== "pending" && nextStatus !== "paid") {
    return jsonResponse({ status: "ignored" }, 200);
  }

  const update: JsonRecord = { status: nextStatus };
  if (nextStatus === "paid") update.paid_at = new Date().toISOString();
  if (typeof input.transaction_id === "string") {
    update.midtrans_transaction_id = input.transaction_id;
  }
  let updateRequest = adminClient
    .from("spas1_support_payments")
    .update(update)
    .eq("order_id", orderId);
  updateRequest = nextStatus === "paid"
    ? updateRequest.neq("status", "paid")
    : updateRequest.eq("status", "pending");
  const { error: updateError } = await updateRequest;
  if (updateError) {
    console.error("Support payment update failed:", updateError.message);
    return jsonResponse({ error: "Payment status could not be saved." }, 500);
  }
  return jsonResponse({ status: "success" }, 200);
}

async function handleCreate(input: JsonRecord, request: Request, origin: string) {
  const serverKey = Deno.env.get("MIDTRANS_SERVER_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serverKey || !serviceRoleKey) {
    return jsonResponse({ error: "Pembayaran belum dikonfigurasi. Silakan coba lagi nanti." }, 503, origin);
  }

  const donorName = typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ") : "";
  const donorMessage = typeof input.message === "string"
    ? input.message.trim().replace(/\s+/g, " ")
    : "";
  const amount = input.amount;
  if (
    donorName.length < 1 || donorName.length > 120 ||
    donorMessage.length > 500 ||
    !Number.isSafeInteger(amount) || Number(amount) < 20000 ||
    String(input.website || "").trim()
  ) {
    return jsonResponse({ error: "Periksa nama, pesan, dan nominal minimal Rp20.000." }, 400, origin);
  }

  const turnstileError = await verifyTurnstileToken(
    typeof input.turnstileToken === "string" ? input.turnstileToken : "",
    request,
    origin,
  );
  if (turnstileError) {
    return jsonResponse({ error: turnstileError.error }, turnstileError.status, origin);
  }

  const clientIp = getClientIp(request);
  if (!clientIp) {
    return jsonResponse({ error: "Verifikasi jaringan belum tersedia. Coba lagi nanti." }, 503, origin);
  }
  const adminClient = createAdminClient();
  const ipHash = await hashIp(clientIp, serviceRoleKey);
  const { data: allowed, error: rateLimitError } = await adminClient.rpc(
    "spas1_support_allow_checkout",
    { p_ip_hash: ipHash },
  );
  if (rateLimitError) {
    console.error("Support checkout rate-limit check failed:", rateLimitError.message);
    return jsonResponse({ error: "Pembayaran belum dapat diproses. Silakan coba lagi nanti." }, 503, origin);
  }
  if (allowed !== true) {
    return jsonResponse({ error: "Terlalu banyak percobaan. Coba lagi dalam satu jam." }, 429, origin);
  }

  const orderId = `SUP-${crypto.randomUUID()}`;
  const { error: insertError } = await adminClient
    .from("spas1_support_payments")
    .insert({
      order_id: orderId,
      donor_name: donorName,
      donor_message: donorMessage,
      amount,
      status: "pending",
    });
  if (insertError) {
    console.error("Support payment record creation failed:", insertError.message);
    return jsonResponse({ error: "Tagihan belum dapat dibuat. Silakan coba lagi nanti." }, 500, origin);
  }

  const isProduction = Deno.env.get("MIDTRANS_IS_PRODUCTION") === "true";
  const endpoint = isProduction
    ? "https://app.midtrans.com/snap/v1/transactions"
    : "https://app.sandbox.midtrans.com/snap/v1/transactions";
  let gatewayResponse: Response;
  try {
    gatewayResponse = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Accept": "application/json",
        "Authorization": `Basic ${btoa(`${serverKey}:`)}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        transaction_details: { order_id: orderId, gross_amount: amount },
        item_details: [{
          id: "support-sky",
          price: amount,
          quantity: 1,
          name: "Dukungan Support Sky",
        }],
        customer_details: { first_name: donorName },
        callbacks: { finish: `${origin}/support-sky/?order_id=${encodeURIComponent(orderId)}` },
      }),
    });
  } catch (error) {
    console.error("Midtrans checkout request failed:", error instanceof Error ? error.message : "Unknown error");
    await markPaymentFailed(adminClient, orderId);
    return jsonResponse({ error: "Gateway pembayaran tidak dapat dihubungi. Silakan coba lagi." }, 502, origin);
  }

  let gatewayBody: JsonRecord;
  try {
    const parsed: unknown = await gatewayResponse.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Unexpected Midtrans response.");
    }
    gatewayBody = parsed as JsonRecord;
  } catch (error) {
    console.error("Midtrans returned an invalid response:", error instanceof Error ? error.message : "Unknown error");
    await markPaymentFailed(adminClient, orderId);
    return jsonResponse({ error: "Respons gateway pembayaran tidak valid. Silakan coba lagi." }, 502, origin);
  }

  const redirectUrl = typeof gatewayBody.redirect_url === "string" ? gatewayBody.redirect_url : "";
  let redirectHost = "";
  try {
    redirectHost = new URL(redirectUrl).hostname;
  } catch {
    redirectHost = "";
  }
  if (!gatewayResponse.ok || !redirectUrl ||
      !["app.midtrans.com", "app.sandbox.midtrans.com"].includes(redirectHost)) {
    console.error("Midtrans could not create checkout:", gatewayResponse.status, gatewayBody.status_message || "No status message");
    await markPaymentFailed(adminClient, orderId);
    return jsonResponse({ error: "Gateway menolak pembuatan pembayaran. Periksa nominal atau metode merchant." }, 502, origin);
  }

  return jsonResponse({ status: "success", redirectUrl }, 200, origin);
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
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 12000) return jsonResponse({ error: "Permintaan terlalu besar." }, 413, origin);

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return jsonResponse({ error: "Request tidak dapat dibaca." }, 400, origin);
  }
  if (new TextEncoder().encode(rawBody).length > 12000) {
    return jsonResponse({ error: "Permintaan terlalu besar." }, 413, origin);
  }

  let input: JsonRecord;
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "Format request tidak valid." }, 400, origin);
    }
    input = parsed as JsonRecord;
  } catch {
    return jsonResponse({ error: "Format JSON tidak valid." }, 400, origin);
  }

  if (typeof input.order_id === "string" && typeof input.signature_key === "string") {
    return await handleNotification(input);
  }
  if (!originHeader || !originAllowed) {
    return jsonResponse({ error: "Origin is not allowed." }, 403, origin);
  }

  if (input.action === "status") {
    const orderId = typeof input.orderId === "string" ? input.orderId : "";
    if (!/^SUP-[0-9a-f-]{36}$/i.test(orderId)) {
      return jsonResponse({ error: "Nomor pembayaran tidak valid." }, 400, origin);
    }
    let adminClient;
    try {
      adminClient = createAdminClient();
    } catch (error) {
      console.error("Support status lookup is not configured:", error instanceof Error ? error.message : "Unknown error");
      return jsonResponse({ error: "Status pembayaran belum dapat diperiksa." }, 503, origin);
    }
    const { data, error } = await adminClient
      .from("spas1_support_payments")
      .select("status")
      .eq("order_id", orderId)
      .maybeSingle();
    if (error) {
      console.error("Support status lookup failed:", error.message);
      return jsonResponse({ error: "Status pembayaran belum dapat diperiksa." }, 500, origin);
    }
    if (!data) return jsonResponse({ error: "Pembayaran tidak ditemukan." }, 404, origin);
    return jsonResponse({ status: data.status }, 200, origin);
  }

  if (input.action !== "create") {
    return jsonResponse({ error: "Aksi pembayaran tidak dikenal." }, 400, origin);
  }
  try {
    return await handleCreate(input, request, origin);
  } catch (error) {
    console.error("Support checkout failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonResponse({ error: "Pembayaran gagal disiapkan. Silakan coba lagi nanti." }, 500, origin);
  }
});
