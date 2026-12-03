const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.join(__dirname, '..');

test('homepage support buttons open the first-party Support Sky page', function() {
  for (const relativePath of ['app/index.html', 'dist/app/index.html']) {
    const html = fs.readFileSync(path.join(root, relativePath), 'utf8');
    assert.match(html, /<a href="\/support-sky\/\?from=app" class="trakteer-link" title="Support Sky" aria-label="Support Sky">/);
    assert.match(html, /<a href="\/support-sky\/\?from=app" aria-label="Support Sky"><i class="fa-solid fa-heart/);
    assert.doesNotMatch(html, /data-social-key="trakteer"[^>]*href="https:\/\/trakteer\.id/);
    assert.match(html, /\{key:'trakteer',label:'Support Sky',url:'https:\/\/spas1\.my\.id\/support-sky\//);
  }
});

test('Support Sky displays only the verified manual transfer destinations', function() {
  const sourcePage = fs.readFileSync(path.join(root, 'support-sky/index.html'), 'utf8');
  const publishedPage = fs.readFileSync(path.join(root, 'dist/support-sky/index.html'), 'utf8');
  assert.equal(publishedPage, sourcePage);
  assert.match(sourcePage, /class="close-button" data-support-return href="\/" aria-label="Tutup halaman Support Sky"/);
  assert.doesNotMatch(sourcePage, /← Kembali ke SPAS1 Hybrid/);
  assert.match(sourcePage, /new URLSearchParams\(window\.location\.search\)\.get\('from'\) === 'app' \? '\/app\/' : '\/'/);
  assert.match(sourcePage, /querySelectorAll\('\[data-support-return\]'\)/);
  assert.match(sourcePage, /class="profile-avatar" src="\.\.\/assets\/skyyabout\.jpeg" alt="Foto profil Sky"/);
  assert.match(sourcePage, /href="https:\/\/www\.instagram\.com\/evlskyy\/"[\s\S]*@evlskyy/);
  assert.match(sourcePage, /\.profile-social-links \{ display: flex; flex-wrap: wrap;/);
  assert.match(sourcePage, /@media \(min-width: 600px\) and \(max-width: 960px\)[\s\S]*?\.profile-social-link \{ gap: 5px; padding: 0 6px; font-size: 10px; \}/);
  assert.match(sourcePage, /class="profile-cover-brand"[\s\S]*src="\.\.\/assets\/spas1-mark\.png" alt="Logo SPAS1"[\s\S]*<strong>SPAS1 HYBRID<\/strong>/);
  assert.doesNotMatch(sourcePage, /<header class="topbar">/);
  assert.match(sourcePage, /Hi, saya sky ! 👋[\s\S]*SPAS1-V2[\s\S]*Fullstack Developer &amp; Open Source Enthusiast/);
  assert.match(sourcePage, /profile-skills[\s\S]*HTML &amp; CSS &amp; JavaScript[\s\S]*Full-Stack Developer[\s\S]*Open Source[\s\S]*SPAS1-V2/);
  assert.match(sourcePage, /profile-avatar[\s\S]*aria-label="Perbesar foto profil Sky"/);
  assert.match(sourcePage, /profile-avatar-preview[\s\S]*left: calc\(100% \+ 12px\)[\s\S]*top: 0[\s\S]*width: 160px[\s\S]*height: 160px/);
  assert.match(sourcePage, /\.support-cta \{[^}]*margin: 20px auto;/);
  assert.match(sourcePage, /\.hint \{ margin: 10px 0 0;/);
  assert.match(sourcePage, /spas1_admin_appearance[\s\S]*spas1_main_theme[\s\S]*addEventListener\('storage'/);
  assert.match(sourcePage, /body\.ui-theme-terminal[\s\S]*--appearance-accent:#137A36[\s\S]*font-family: "SFMono-Regular"/);
  assert.match(sourcePage, /appearanceThemes\.includes\(appearance\.theme\) \? appearance\.theme : 'terminal'/);
  assert.match(sourcePage, /profile-avatar-frame\.is-expanded \.profile-avatar \{ filter: blur\(3px\); \}/);
  assert.match(sourcePage, /GitHub · @evlskyy/);
  assert.match(sourcePage, /hallosky@spas1\.my\.id/);
  assert.doesNotMatch(sourcePage, /profile-social-links[\s\S]*aria-label="Support Sky"|>Support Sky<\/span>/);
  assert.match(sourcePage, /<a class="support-cta" href="#transferOptions" aria-controls="transferOptions" aria-expanded="false">/);
  assert.match(sourcePage, /<aside class="support-report-note" aria-label="Informasi laporan Support Sky"><p>Admin SPPG yang ingin mencatat laporan sukarela[\s\S]*href="\/app\/"[\s\S]*Laporan Support Sky[\s\S]*Laporan ini bukan verifikasi transaksi/);
  assert.match(sourcePage, /\.support-report-note \{[^}]*max-width: 500px;[^}]*padding: 11px 12px;/);
  assert.match(sourcePage, /<dialog id="transferOptions" class="transfer-panel" aria-labelledby="transferHeading">/);
  assert.match(sourcePage, /\.transfer-panel::backdrop \{[^}]*backdrop-filter: blur\(8px\);/);
  assert.match(sourcePage, /function revealTransferOptions\(\) \{\s*if \(!transferPanel\.open\) \{\s*transferPanel\.showModal\(\);\s*transferPanel\.scrollTop = 0;/);
  assert.match(sourcePage, /transferCta\.addEventListener\('click', function\(event\) \{\s*event\.preventDefault\(\);\s*revealTransferOptions\(\);/);
  assert.match(sourcePage, /transferCloseButton\.addEventListener\('click'[\s\S]*?transferPanel\.close\(\);/);
  assert.match(sourcePage, /window\.location\.hash === '#transferOptions'[\s\S]*?window\.history\.replaceState\(null, '', window\.location\.pathname \+ window\.location\.search\);\s*revealTransferOptions\(\);/);
  assert.match(sourcePage, /\.profile-avatar-frame \{ position: relative; z-index: 1;/);
  assert.match(sourcePage, /transfer-bank transfer-bank-bni[\s\S]*src="\.\.\/assets\/bni-logo\.svg" alt=""[\s\S]*BNI[\s\S]*Bank Negara Indonesia[\s\S]*2057424769/);
  assert.match(sourcePage, /transfer-bank transfer-bank-bri[\s\S]*src="\.\.\/assets\/bri-logo\.svg" alt=""[\s\S]*BRI[\s\S]*Bank Rakyat Indonesia[\s\S]*365601012060503/);
  assert.match(sourcePage, /transfer-bank transfer-bank-dana[\s\S]*src="\.\.\/assets\/dana-logo\.svg" alt=""[\s\S]*DANA[\s\S]*E-Wallet[\s\S]*0813 7800 4808/);
  assert.match(sourcePage, /\.transfer-bank-icon \{[^}]*width: 36px; height: 36px;[^}]*overflow: hidden;/);
  const briLogo = fs.readFileSync(path.join(root, 'assets/bri-logo.svg'), 'utf8');
  assert.match(briLogo, /viewBox="0 0 192 192"/);
  assert.equal((sourcePage.match(/class="transfer-owner">Atas nama <strong>Setiawan<\/strong><\/span>/g) || []).length, 3);
  assert.match(sourcePage, /\.transfer-owner strong \{ color: #000; font-weight: 850; \}/);
  assert.match(sourcePage, /body:not\(\.app-light-mode\) \.transfer-owner strong \{ color: var\(--appearance-text\); \}/);
  assert.match(sourcePage, /<aside class="support-warning" aria-labelledby="supportWarningTitle">[\s\S]*<h3 class="support-warning-heading" id="supportWarningTitle">[\s\S]*Perhatian<\/h3>/);
  assert.match(sourcePage, /tidak pernah menunjuk pihak mana pun[\s\S]*Tidak ada biaya atau donasi wajib[\s\S]*Dukungan di halaman ini bersifat sukarela/);
  assert.match(sourcePage, /class="support-warning-links"[\s\S]*href="https:\/\/www\.instagram\.com\/evlskyy\/"[\s\S]*Instagram · @evlskyy[\s\S]*href="https:\/\/github\.com\/evlskyy\/spas1-v2"[\s\S]*GitHub · @evlskyy/);
  assert.match(sourcePage, /permintaan pembayaran lain[\s\S]*patut dianggap <strong>penipuan<\/strong>/);
  assert.match(sourcePage, /Domain resmi:<\/strong> <a href="https:\/\/spas1\.my\.id\/"[\s\S]*>spas1\.my\.id<\/a>[\s\S]*Waspadai domain palsu:<\/strong> spas1\.xyz/);
  assert.doesNotMatch(sourcePage, /\bBCA\b/);
  assert.doesNotMatch(sourcePage, /QRIS belum tersedia|QRIS statis resmi/);
  assert.match(sourcePage, /navigator\.clipboard\.writeText/);
  assert.equal((sourcePage.match(/data-copy-type="Nomor rekening"/g) || []).length, 2);
  assert.equal((sourcePage.match(/data-copy-type="Nomor HP"/g) || []).length, 1);
  assert.match(sourcePage, /class="transfer-message" role="status" aria-live="polite" hidden/);
  assert.match(sourcePage, /\.transfer-message \{ position: fixed; z-index: 20; top: 50%; left: 50%;[^}]*transform: translate\(-50%, -50%\);/);
  assert.match(sourcePage, /function showCopyMessage\(message\) \{[\s\S]*?copyMessage\.hidden = false;[\s\S]*?copyMessageTimer = window\.setTimeout\(function\(\) \{\s*copyMessage\.hidden = true;\s*\}, 4000\);/);
  assert.match(sourcePage, /showCopyMessage\(button\.dataset\.copyType \+ ' berhasil disalin\.'/);
  assert.doesNotMatch(sourcePage, /Midtrans|supportForm|turnstile|order_id|functions\/v1\/support-sky/i);

  let inlineScriptCount = 0;
  for (const match of sourcePage.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (/\bsrc\s*=/.test(match[1])) continue;
    new vm.Script(match[2], { filename: `support-sky-inline-${++inlineScriptCount}` });
  }
  assert.equal(inlineScriptCount, 1);
});

test('Support Sky close button returns to the correct app entry point', function() {
  const sourcePage = fs.readFileSync(path.join(root, 'support-sky/index.html'), 'utf8');
  const returnLogic = sourcePage.match(/const returnPath = new URLSearchParams\(window\.location\.search\)[\s\S]*?querySelectorAll\('\[data-support-return\]'\)\.forEach\(function\(link\) \{\s*link\.setAttribute\('href', returnPath\);\s*\}\);/);
  assert.ok(returnLogic, 'Support Sky should initialize explicit return links');

  for (const [search, expected] of [['?from=app', '/app/'], ['', '/']]) {
    const links = [{ href: '' }];
    vm.runInNewContext(returnLogic[0], {
      URLSearchParams,
      window: { location: { search } },
      document: {
        querySelectorAll: function(selector) {
          assert.equal(selector, '[data-support-return]');
          return links.map(function(link) {
            return { setAttribute: function(name, value) { link[name] = value; } };
          });
        }
      }
    });
    assert.deepEqual(links.map(function(link) { return link.href; }), [expected]);
  }
});

test('Midtrans checkout function and database tables are removed by migration', function() {
  const migration = fs.readFileSync(path.join(root, 'supabase/support_sky_remove_midtrans.sql'), 'utf8');
  const config = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');
  assert.match(migration, /drop function if exists public\.spas1_support_allow_checkout\(text\)/i);
  assert.match(migration, /drop table if exists public\.spas1_support_payments/i);
  assert.match(migration, /drop table if exists public\.spas1_support_checkout_rate_limits/i);
  assert.doesNotMatch(config, /\[functions\.support-sky\]/);
  assert.equal(fs.existsSync(path.join(root, 'supabase/functions/support-sky/index.ts')), false);
});

test('Support Sky page is listed in both public sitemaps', function() {
  for (const relativePath of ['sitemap.xml', 'dist/sitemap.xml']) {
    const sitemap = fs.readFileSync(path.join(root, relativePath), 'utf8');
    assert.match(sitemap, /<loc>https:\/\/spas1\.my\.id\/support-sky\/<\/loc>/);
  }
});
