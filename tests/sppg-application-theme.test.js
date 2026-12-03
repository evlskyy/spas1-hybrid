const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
const deployedHtml = fs.readFileSync(path.join(root, 'dist/app/index.html'), 'utf8');
const registration = fs.readFileSync(path.join(root, 'daftar-sppg/index.html'), 'utf8');

test('home background does not render the children illustration', function() {
  assert.doesNotMatch(html, /#view-home::before/);
  assert.doesNotMatch(html, /maintenance-children\.jpg/);
});

test('home CTA installs SPAS1 while SPPG registration stays on its dedicated page', function() {
  for (const page of [html, deployedHtml]) {
    assert.match(page, /<button id="btnDownloadApp" type="button" onclick="installSpas1App\(\)"/);
    assert.doesNotMatch(page, /id="btnApplySppg"/);
    assert.doesNotMatch(page, /<form id="sppgApplicationForm"/);
  }
  assert.match(registration, /<form id="sppgRegistrationForm"/);
  assert.match(registration, /color-scheme: dark/);
  assert.match(registration, /font-family: "SFMono-Regular", Consolas, "Liberation Mono", monospace/);
});

test('SPPG registration includes a visible link back to the public landing page', function() {
  assert.match(registration, /class="landing-return" href="\/" aria-label="Kembali ke landing page"/);
});

test('SPAS1 project identity explains each icon beside its meaning', function() {
  for (const page of [html, deployedHtml]) {
    assert.match(page, /<p class="home-project-mark-legend-item"><img data-spas1-logo="true"[^>]*alt=""[^>]*><span><strong>Ikon S:<\/strong> huruf S menandai identitas SPAS1\.<\/span><\/p>/);
    assert.match(page, /<p class="home-project-mark-legend-item"><i class="fa-solid fa-comment-dots" aria-hidden="true"><\/i><span><strong>Balon percakapan:<\/strong> melambangkan komunikasi dan koordinasi kerja tim SPPG\.<\/span><\/p>/);
    assert.match(page, /home-project-color-swatch-white[^>]*aria-hidden="true"><\/span><span><strong>Warna putih pada huruf S:<\/strong> melambangkan kejelasan dan keterbukaan informasi\./);
    assert.match(page, /home-project-color-swatch-turquoise[^>]*aria-hidden="true"><\/span><span><strong>Warna toska pada balon percakapan:<\/strong> melambangkan komitmen terhadap gizi sehat dan pelayanan yang bermanfaat bagi masyarakat\./);
  }
});

test('sponsor 404 keeps its original ASCII title font responsive and keeps generated hybrid art in the footer', function() {
  assert.match(html, /\.sponsor-404-panel \{[^}]*width: min\(640px, 100%\);/);
  assert.match(html, /body:has\(#view-sponsor:not\(\.hidden\)\) #view-sponsor \.sponsor-404-panel \{[^}]*background: #0B1C10 !important/);
  assert.match(html, /body:has\(#view-sponsor:not\(\.hidden\)\) \{ background: #06120A !important/);
  assert.match(html, /\.sponsor-404-ascii \{[^}]*font-size: clamp\(2px, \.7vw, 8px\);[^}]*white-space: pre;/);
  assert.match(html, /<h1 class="sponsor-404-code" aria-label="ERROR 404 NOT FOUND"><span class="sponsor-404-ascii" aria-hidden="true">/);
  assert.ok(html.includes(String.raw`$$$$$$$\   $$$$$$\ $$$$$$\         $$ /  \__|$$$$$$\  $$\   $$\ $$$$$$$\   $$$$$$$ |`));
  assert.doesNotMatch(html, /class="sponsor-404-status"|class="sponsor-404-brand"|class="sponsor-404-message"|class="sponsor-404-name-art"|aria-label="spas1-hybrid"|Halaman Ini Sedang Dalam Pencarian/);
  const ending = html.match(/<\/body>\n<!--\n([\s\S]+?)\n-->\n<\/html>\s*$/);
  assert.ok(ending);
  const expectedLogo = String.raw`
                                          $$\         $$\                 $$\                 $$\       $$\
                                        $$$$ |        $$ |                $$ |                \__|      $$ |
 $$$$$$$\  $$$$$$\   $$$$$$\   $$$$$$$\ \_$$ |        $$$$$$$\  $$\   $$\ $$$$$$$\   $$$$$$\  $$\  $$$$$$$ |
$$  _____|$$  __$$\  \____$$\ $$  _____|  $$ |$$$$$$\ $$  __$$\ $$ |  $$ |$$  __$$\ $$  __$$\ $$ |$$  __$$ |
\$$$$$$\  $$ /  $$ | $$$$$$$ |\$$$$$$\    $$ |\______|$$ |  $$ |$$ |  $$ |$$ |  $$ |$$ |  \__|$$ |$$ /  $$ |
 \____$$\ $$ |  $$ |$$  __$$ | \____$$\   $$ |        $$ |  $$ |$$ |  $$ |$$ |  $$ |$$ |      $$ |$$ |  $$ |
$$$$$$$  |$$$$$$$  |\$$$$$$$ |$$$$$$$  |$$$$$$\       $$ |  $$ |\$$$$$$$ |$$$$$$$  |$$ |      $$ |\$$$$$$$ |
\_______/ $$  ____/  \_______|\_______/ \______|      \__|  \__| \____$$ |\_______/ \__|      \__| \_______|
          $$ |                                                  $$\   $$ |
          $$ |                                                  \$$$$$$  |
          \__|                                                   \______/
`.slice(1, -1);
  assert.equal(ending[1], expectedLogo);
});

test('Sponsor button follows light and dark application themes', function() {
  for (const page of [html, deployedHtml]) {
    assert.match(page, /body\.app-light-mode #view-home h1, body\.app-light-mode #view-home h3, body\.app-light-mode #view-home p, body\.app-light-mode #view-home span \{ color: #111827 !important; \}/);
    assert.match(page, /html body\[class\] #view-home \.home-footer-layout :is\([\s\S]*?#btnProjectInfo,#btnDownloadApp,#btnAboutUs,\.home-live-demo-button,\.trakteer-link,#btnSponsor[\s\S]*?\):is\(:hover,:focus-visible\) \{\s*border: 2px solid var\(--appearance-border\) !important;\s*border-style: var\(--appearance-card-border-style\) !important;\s*border-radius: var\(--appearance-card-radius\) !important;/);
    assert.doesNotMatch(page, /#view-home \.home-footer-layout #btnSponsor(?:\:is\([^)]*\))? \{[^}]*\b(?:background|color|box-shadow):/);
  }
});

test('mobile home controls have usable touch targets and wrap without overflowing', function() {
  for (const page of [html, deployedHtml]) {
    assert.match(page, /#view-home #btnToggleTheme \{ min-height: 44px;/);
    assert.ok(page.includes('#view-home .home-footer-layout :is('));
    assert.match(page, /min-height: 44px;/);
    assert.match(page, /\.home-footer-powered \{[^}]*flex-wrap: wrap !important;/);
    assert.match(page, /\.home-footer-powered a \{ width: 44px; height: 44px; min-width: 44px; flex: 0 0 44px; \}/);
    assert.match(page, /\.home-footer-powered img \{ width: 18px; height: 18px; flex: 0 0 18px; \}/);

    for (const moduleId of ['modul-absensi', 'modul-menu', 'modul-stok', 'modul-joblist']) {
      assert.ok(page.includes(`<div role="button" tabindex="0" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click();}" onclick="bukaModul('${moduleId}')`));
    }

    assert.match(page, /foto dan lokasi bukan verifikasi identitas/);
    assert.doesNotMatch(page, /GPS dan wajah diverifikasi/);
  }
});
