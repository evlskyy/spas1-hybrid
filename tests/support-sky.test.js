const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.join(__dirname, '..');

test('homepage support buttons open the first-party Support Sky page', function() {
  for (const relativePath of ['index.html', 'dist/index.html']) {
    const html = fs.readFileSync(path.join(root, relativePath), 'utf8');
    assert.match(html, /<a href="\/support-sky\/" class="trakteer-link" title="Support Sky" aria-label="Support Sky">/);
    assert.match(html, /<a href="\/support-sky\/" aria-label="Support Sky"><i class="fa-solid fa-heart/);
    assert.doesNotMatch(html, /data-social-key="trakteer"[^>]*href="https:\/\/trakteer\.id/);
    assert.match(html, /\{key:'trakteer',label:'Support Sky',url:'https:\/\/spas1\.my\.id\/support-sky\//);
  }
});

test('Support Sky page collects a named one-time amount with the requested minimum', function() {
  const sourcePage = fs.readFileSync(path.join(root, 'support-sky/index.html'), 'utf8');
  const publishedPage = fs.readFileSync(path.join(root, 'dist/support-sky/index.html'), 'utf8');
  assert.equal(publishedPage, sourcePage);
  assert.match(sourcePage, /class="close-button" href="\/" aria-label="Tutup halaman Support Sky"/);
  assert.match(sourcePage, /class="profile-avatar" src="\.\.\/assets\/skyyabout\.jpeg" alt="Foto profil Sky"/);
  assert.match(sourcePage, /href="https:\/\/www\.instagram\.com\/evlskyy\/"[\s\S]*@evlskyy/);
  assert.match(sourcePage, /class="profile-cover-brand"[\s\S]*src="\.\.\/assets\/spas1-mark\.png" alt="Logo SPAS1"[\s\S]*<strong>SPAS1 HYBRID<\/strong>/);
  assert.doesNotMatch(sourcePage, /<header class="topbar">/);
  assert.match(sourcePage, /Hi, saya sky ! 👋[\s\S]*SPAS1-V2[\s\S]*Fullstack Developer &amp; Open Source Enthusiast/);
  assert.match(sourcePage, /profile-skills[\s\S]*HTML &amp; CSS &amp; JavaScript[\s\S]*Full-Stack Developer[\s\S]*Open Source[\s\S]*SPAS1-V2/);
  assert.match(sourcePage, /profile-avatar[\s\S]*aria-label="Perbesar foto profil Sky"/);
  assert.match(sourcePage, /profile-avatar-preview[\s\S]*left: calc\(100% \+ 12px\)[\s\S]*top: 0[\s\S]*width: 160px[\s\S]*height: 160px/);
  assert.match(sourcePage, /spas1_admin_appearance[\s\S]*spas1_main_theme[\s\S]*addEventListener\('storage'/);
  assert.match(sourcePage, /body\.ui-theme-terminal[\s\S]*--appearance-accent:#137A36[\s\S]*font-family: "SFMono-Regular"/);
  assert.match(sourcePage, /profile-avatar-frame\.is-expanded \.profile-avatar \{ filter: blur\(3px\); \}/);
  assert.match(sourcePage, /GitHub · @evlskyy/);
  assert.match(sourcePage, /hallosky@spas1\.my\.id/);
  assert.doesNotMatch(sourcePage, /profile-social-links[\s\S]*aria-label="Support Sky"|>Support Sky<\/span>/);
  assert.match(sourcePage, /<details id="supportDetails" class="support-details">[\s\S]*<summary id="supportToggle" class="support-cta" aria-controls="supportForm" aria-expanded="false">[\s\S]*<form id="supportForm" class="form">/);
  assert.match(sourcePage, /\.profile-social-link \{ box-sizing: border-box; display: inline-flex; height: 32px; min-height: 32px/);
  assert.match(sourcePage, /\.support-cta \{ box-sizing: border-box; display: flex; width: min\(100%, 320px\); max-width: 100%; min-width: 0; min-height: 40px;[\s\S]*margin: 14px auto 0/);
  assert.match(sourcePage, /\.support-details:not\(\[open\]\) > \.support-cta \{ margin-bottom: 12px; \}/);
  assert.match(sourcePage, /@media \(max-width: 480px\)[\s\S]*\.support-cta \{ min-height: 38px; gap: 6px; padding: 5px 8px; \}[\s\S]*\.support-cta-copy small \{ font-size: 8px; \}/);
  assert.match(sourcePage, /supportDetails\.addEventListener\('toggle'[\s\S]*setAttribute\('aria-expanded', String\(supportDetails\.open\)\)[\s\S]*form\.scrollIntoView/);
  assert.match(sourcePage, /\.profile-avatar-frame \{ position: relative; z-index: 1;/);
  assert.match(sourcePage, /id="supportName"[^>]*required/);
  assert.match(sourcePage, /id="supportMessage"[^>]*maxlength="500"/);
  assert.match(sourcePage, /id="supportAmount"[^>]*min="20000"[^>]*step="1"/);
  assert.doesNotMatch(sourcePage, /id="supportAmount"[^>]*\bmax=/);
  assert.match(sourcePage, /Transfer Bank \/ VA[\s\S]*DANA[\s\S]*QRIS/);
  assert.match(sourcePage, /Batas maksimum mengikuti metode pembayaran dan ketentuan gateway/);
  assert.match(sourcePage, /\/functions\/v1\/support-sky/);
  assert.doesNotMatch(sourcePage, /MIDTRANS_SERVER_KEY|Mid-server-[A-Za-z0-9]/);

  let inlineScriptCount = 0;
  for (const match of sourcePage.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (/\bsrc\s*=/.test(match[1])) continue;
    new vm.Script(match[2], { filename: `support-sky-inline-${++inlineScriptCount}` });
  }
  assert.equal(inlineScriptCount, 2);
});

test('Support Sky checkout is server-verified and donation records are private', function() {
  const functionSource = fs.readFileSync(path.join(root, 'supabase/functions/support-sky/index.ts'), 'utf8');
  const migration = fs.readFileSync(path.join(root, 'supabase/support_sky_migration.sql'), 'utf8');
  const config = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');
  assert.match(functionSource, /midtransSignature/);
  assert.match(functionSource, /constantTimeEqual/);
  assert.match(functionSource, /MIDTRANS_SIGNATURE_SECRET_KEY[\s\S]*MIDTRANS_SERVER_KEY/);
  assert.match(functionSource, /midtransSignature\(input, signatureSecretKey\)/);
  assert.match(functionSource, /TURNSTILE_SECRET_KEY/);
  assert.match(functionSource, /spas1_support_allow_checkout/);
  assert.match(functionSource, /transactionStatus === "settlement"/);
  assert.match(functionSource, /transactionStatus === "capture"[\s\S]*fraud_status/);
  assert.match(functionSource, /app\.sandbox\.midtrans\.com\/snap\/v1\/transactions/);
  assert.match(functionSource, /app\.midtrans\.com\/snap\/v1\/transactions/);
  assert.match(migration, /alter table public\.spas1_support_payments enable row level security/i);
  assert.match(migration, /revoke all on public\.spas1_support_payments from public, anon, authenticated/i);
  assert.match(migration, /grant select, insert, update on public\.spas1_support_payments to service_role/i);
  assert.match(config, /\[functions\.support-sky\]\s+verify_jwt = false/);
});

test('Support Sky page is listed in both public sitemaps', function() {
  for (const relativePath of ['sitemap.xml', 'dist/sitemap.xml']) {
    const sitemap = fs.readFileSync(path.join(root, relativePath), 'utf8');
    assert.match(sitemap, /<loc>https:\/\/spas1\.my\.id\/support-sky\/<\/loc>/);
  }
});
