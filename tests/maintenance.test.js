const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const maintenanceHtml = fs.readFileSync(path.join(root, 'maintenance.html'), 'utf8');
const deployedMaintenanceHtml = fs.readFileSync(path.join(root, 'dist', 'maintenance.html'), 'utf8');
const middlewareSource = fs.readFileSync(path.join(root, 'functions', '_middleware.js'), 'utf8')
  .replace('export async function onRequest', 'async function onRequest') +
  '\nglobalThis.onRequest = onRequest;';
const context = { URL, Headers, Request, Response };
vm.runInNewContext(middlewareSource, context);

test('maintenance middleware serves the standalone page with HTTP 503', async function() {
  let forwardedUrl;
  const response = await context.onRequest({
    request: new Request('https://spas1.my.id/dashboard', { method: 'POST' }),
    env: { MAINTENANCE_MODE: 'true' },
    next: async (request) => {
      forwardedUrl = new URL(request.url);
      return new Response(maintenanceHtml, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    }
  });

  assert.equal(forwardedUrl.pathname, '/maintenance');
  assert.equal(response.status, 503);
  assert.equal(response.statusText, 'Service Unavailable');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('Content-Type'), 'text/html; charset=utf-8');
  assert.ok(response.headers.get('Content-Security-Policy'));
  assert.match(await response.text(), /Sistem Sedang Dalam Pemeliharaan/);
});

test('maintenance middleware lets the maintenance page image assets load normally', async function() {
  for (const [pathname, contentType] of [
    ['/assets/maintenance-children.svg', 'image/svg+xml'],
    ['/assets/spas1-mark.png', 'image/png']
  ]) {
    const response = await context.onRequest({
      request: new Request('https://spas1.my.id' + pathname),
      env: { MAINTENANCE_MODE: 'true' },
      next: async () => new Response('image data', {
        headers: { 'Content-Type': contentType }
      })
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), contentType);
    assert.equal(await response.text(), 'image data');
  }
});

test('maintenance page uses the supplied licensed vector and SPAS1 logo assets', function() {
  const vectorPath = path.join(root, 'assets', 'maintenance-children.svg');
  const vector = fs.readFileSync(vectorPath, 'utf8');
  assert.match(maintenanceHtml, /src="assets\/maintenance-children\.svg"/);
  assert.ok(fs.existsSync(vectorPath));
  assert.match(vector, /<svg\b[^>]*viewBox="0 0 1376 768"/);
  assert.match(vector, /<image width="1376" height="768" href="data:image\/png;base64,/);
  assert.doesNotMatch(vector, /<rect\b/);
  assert.match(maintenanceHtml, /src="assets\/spas1-mark\.png"/);
  assert.doesNotMatch(maintenanceHtml, /anak-mbg\.png|googleusercontent\.com/);
  assert.match(maintenanceHtml, /prefers-reduced-motion/);
  assert.match(maintenanceHtml, /Sistem Sedang Dalam Pemeliharaan Terjadwal/);
  assert.match(maintenanceHtml, /aria-valuenow="85"/);
  assert.match(maintenanceHtml, /https:\/\/wa\.me\/6281378004808/);
  assert.match(maintenanceHtml, /Iamsky/);
  assert.doesNotMatch(maintenanceHtml, /mailto:/);
});

test('maintenance page matches the default terminal landing theme in source and deploy output', function() {
  for (const page of [maintenanceHtml, deployedMaintenanceHtml]) {
    assert.match(page, /<meta name="theme-color" content="#06120a">/);
    assert.match(page, /color-scheme: dark;\s*font-family: "SFMono-Regular", Consolas, "Liberation Mono", monospace;/);
    assert.match(page, /background:\s*#06120a/);
    assert.match(page, /background:\s*#00d563/);
    assert.doesNotMatch(page, /fonts\.googleapis\.com|#a9e8dd|#c0f1e8/);
  }
});

test('only the maintenance illustration panel uses the cream surface', function() {
  for (const page of [maintenanceHtml, deployedMaintenanceHtml]) {
    assert.match(page, /figure \{\s*overflow: hidden;\s*margin: 0;\s*padding: 10px 12px 12px;\s*border: 1px solid #d8c9a7;\s*border-radius: 18px;\s*background: #f8f1df;/);
    assert.match(page, /figcaption \{[\s\S]*?background: #fffdf7;\s*color: #153a23;/);
    assert.match(page, /\.maintenance-card \{[\s\S]*?background: linear-gradient\(145deg, #0b1c10, #102516\);/);
    assert.match(page, /\.button-primary \{ border-color: transparent; background: #00d563; color: #06120a; \}/);
  }
});

test('security middleware blocks repository files and adds browser hardening headers', async function() {
  for (const pathname of ['/README.md', '/.gitignore', '/.env', '/supabase_migration.sql', '/.git/config']) {
    const response = await context.onRequest({
      request: new Request('https://spas1.my.id' + pathname),
      env: { MAINTENANCE_MODE: 'false' },
      next: async () => new Response('should not be reached')
    });
    assert.equal(response.status, 404);
  }

  const response = await context.onRequest({
    request: new Request('https://spas1.my.id/app/index.html'),
    env: { MAINTENANCE_MODE: 'false' },
    next: async () => new Response('<html></html>')
  });
  assert.equal(response.headers.get('Strict-Transport-Security'), 'max-age=31536000; includeSubDomains; preload');
  assert.equal(response.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(response.headers.get('Permissions-Policy'), 'camera=(self), geolocation=(self), microphone=(self), payment=(), usb=()');
  assert.match(response.headers.get('Content-Security-Policy'), /media-src 'self' blob: https:\/\/kgmmbjcpztioelowwdra\.supabase\.co/);
  assert.match(response.headers.get('Content-Security-Policy'), /frame-src[^;]*https:\/\/maps\.google\.com[^;]*https:\/\/www\.google\.com/);
  assert.doesNotMatch(response.headers.get('Content-Security-Policy'), /https:\/\/www\.openstreetmap\.org/);
  assert.equal(response.headers.get('Cross-Origin-Opener-Policy'), 'same-origin-allow-popups');
  assert.match(response.headers.get('Content-Security-Policy'), /https:\/\/accounts\.google\.com/);
  assert.match(response.headers.get('Content-Security-Policy'), /https:\/\/www\.googleapis\.com/);
  assert.equal(response.headers.get('Cross-Origin-Embedder-Policy'), 'credentialless');
  assert.equal(response.headers.get('Cross-Origin-Resource-Policy'), 'same-origin');
});

test('index uses pinned external assets and retains the custom XSS origin', function() {
  const indexHtml = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
  assert.match(indexHtml, /https:\/\/xss\.spas1\.my\.id/);
  assert.match(indexHtml, /src="https:\/\/cdn\.jsdelivr\.net\/[^"]+"[^>]*integrity="sha384-/);
  assert.match(indexHtml, /href="https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/font-awesome\/[^"]+"[^>]*integrity="sha384-/);
  assert.doesNotMatch(indexHtml, /src="https:\/\/cdn\.tailwindcss\.com"[^>]*(?:integrity|crossorigin)=/);
  assert.match(indexHtml, /src="https:\/\/cdn\.tailwindcss\.com"/);
});

test('maintenance middleware bypasses the static page when disabled', async function() {
  const request = new Request('https://spas1.my.id/dashboard');
  const response = await context.onRequest({
    request,
    env: { MAINTENANCE_MODE: 'false' },
    next: async (forwardedRequest) => {
      assert.equal(forwardedRequest, undefined);
      return new Response('application online');
    }
  });

  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'application online');
});

test('public login, SUPER SPAS1, and attendance routes rewrite to the app document while preserving the browser URL', async function() {
  for (const pathname of ['/login', '/login/', '/SuperSpas1', '/superspas1/', '/Absensi', '/absensi/']) {
    let forwardedUrl;
    const response = await context.onRequest({
      request: new Request('https://spas1.my.id' + pathname + '?source=landing'),
      env: { MAINTENANCE_MODE: 'false' },
      next: async (request) => {
        forwardedUrl = new URL(request.url);
        return new Response('app login document');
      }
    });

    assert.equal(forwardedUrl.pathname, '/app/');
    assert.equal(forwardedUrl.search, '?source=landing');
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'app login document');
  }
});
