const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com https://cdn.jsdelivr.net https://www.googletagmanager.com https://challenges.cloudflare.com https://xss.spas1.my.id https://accounts.google.com",
  "style-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com https://cdnjs.cloudflare.com https://fonts.googleapis.com",
  "font-src 'self' data: https://cdnjs.cloudflare.com https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://blogger.googleusercontent.com https://edge-cdn.trakteer.id https://www.google-analytics.com https://stats.g.doubleclick.net",
  "media-src 'self' blob: https://kgmmbjcpztioelowwdra.supabase.co",
  "connect-src 'self' https://kgmmbjcpztioelowwdra.supabase.co https://challenges.cloudflare.com https://xss.spas1.my.id https://www.google-analytics.com https://region1.google-analytics.com https://analytics.google.com https://stats.g.doubleclick.net https://accounts.google.com https://oauth2.googleapis.com https://www.googleapis.com",
  "frame-src 'self' https://challenges.cloudflare.com https://accounts.google.com https://maps.google.com https://www.google.com https://www.google.co.id",
  "upgrade-insecure-requests"
].join("; ");

const blockedPathPrefixes = [
  "/.git/",
  "/.env",
  "/.vscode/",
  "/.wrangler/",
  "/supabase/.temp/",
  "/functions/"
];

const blockedPathnames = new Set([
  "/readme.md",
  "/.gitignore",
  "/.env",
  "/.env.example",
  "/SECURITY.md",
  "/supabase_migration.sql",
  "/supabase_stock_conversion_migration.sql",
  "/supabase_bank_menu_sppg_import.sql"
]);

const maintenanceAssets = new Set([
  "/assets/maintenance-children.svg",
  "/assets/spas1-mark.png"
]);

function isSpas1Hostname(hostname) {
  return hostname === "spas1.my.id" ||
    hostname === "spas1.pages.dev" ||
    hostname.endsWith(".spas1.pages.dev") ||
    hostname === "spas1-hybrid.pages.dev" ||
    hostname.endsWith(".spas1-hybrid.pages.dev");
}

function addSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", contentSecurityPolicy);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Permissions-Policy", "camera=(self), geolocation=(self), microphone=(self), payment=(), usb=()");
  headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  headers.set("Cross-Origin-Embedder-Policy", "credentialless");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export async function onRequest({ request, env, next }) {
  const hostname = new URL(request.url).hostname.toLowerCase();
  if (!isSpas1Hostname(hostname)) return next();

  const maintenanceMode = env?.MAINTENANCE_MODE;
  const maintenanceEnabled = maintenanceMode === undefined ||
    String(maintenanceMode).trim().toLowerCase() !== "false";
  const pathname = new URL(request.url).pathname;
  let normalizedPath = pathname;
  try {
    normalizedPath = decodeURIComponent(pathname).toLowerCase();
  } catch (_) {
    normalizedPath = pathname.toLowerCase();
  }
  if (blockedPathnames.has(normalizedPath) ||
      blockedPathPrefixes.some((prefix) => normalizedPath.startsWith(prefix))) {
    return addSecurityHeaders(new Response("Not Found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    }));
  }
  if (maintenanceEnabled && maintenanceAssets.has(pathname)) {
    return addSecurityHeaders(await next());
  }
  if (!maintenanceEnabled) {
    if ((request.method === "GET" || request.method === "HEAD") &&
        ["/login", "/login/", "/superspas1", "/superspas1/", "/absensi", "/absensi/"].includes(normalizedPath)) {
      const appUrl = new URL(request.url);
      appUrl.pathname = "/app/";
      return addSecurityHeaders(await next(new Request(appUrl, request)));
    }
    return addSecurityHeaders(await next());
  }

  const maintenanceRequest = new Request(new URL("/maintenance", request.url));
  const page = await next(maintenanceRequest);
  const headers = new Headers(page.headers);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return addSecurityHeaders(new Response(page.body, {
    status: 503,
    statusText: "Service Unavailable",
    headers
  }));
}
