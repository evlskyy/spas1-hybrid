const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('all SPAS1 pages use the shared yellow text-selection theme', function() {
  const pages = [
    'index.html', 'app/index.html', 'support-sky/index.html', 'daftar-sppg/index.html',
    'masuk/index.html', 'aboutsky.html', 'demo.html', 'maintenance.html', 'offline.html',
    'dist/index.html', 'dist/app/index.html', 'dist/support-sky/index.html',
    'dist/daftar-sppg/index.html', 'dist/masuk/index.html', 'dist/aboutsky.html',
    'dist/demo.html', 'dist/maintenance.html', 'dist/offline.html'
  ];
  for (const page of pages) {
    assert.match(read(page), /href="\/assets\/site-selection\.css"/, page);
  }
  const selectionCss = read('assets/site-selection.css');
  assert.match(selectionCss, /::selection\s*\{\s*color: #172033;\s*background: #FACC15;/);
  assert.match(selectionCss, /::-moz-selection\s*\{\s*color: #172033;\s*background: #FACC15;/);
  assert.equal(selectionCss, read('dist/assets/site-selection.css'));
});

test('public homepage presents the product and routes users to registration or the existing login portal', function() {
  const homepage = read('index.html');
  assert.match(homepage, /<title>Spas1_Hybrid - Sistem Aplikasi Operasional Multi SPPG<\/title>/);
  assert.match(homepage, /href="\/daftar-sppg\/"/);
  assert.match(homepage, /href="\/login\/"/);
  assert.match(homepage, /id="fitur"/);
  assert.match(homepage, /id="alur"/);
  assert.match(homepage, /\.brand img \{ display: block; flex: 0 0 auto; width: 38px; height: 38px; object-fit: contain; \}/);
  assert.doesNotMatch(homepage, /\.brand img \{[^}]*border-radius/);
  assert.match(homepage, /@media \(max-width: 400px\)/);
  const mobileFooter = homepage.slice(homepage.indexOf('@media (max-width: 620px)'), homepage.indexOf('@media (max-width: 400px)'));
  assert.match(mobileFooter, /\.footer-row \{[^}]*grid-template-columns: minmax\(0, 1fr\) auto;/);
  assert.match(mobileFooter, /\.footer-row > \.brand \{[^}]*grid-column: 1[^}]*grid-row: 1/);
  assert.match(mobileFooter, /\.footer-utilities \{[^}]*grid-column: 1 \/ -1;[^}]*grid-row: 2;[^}]*width: 100%/);
  assert.match(mobileFooter, /\.footer-powered \{[^}]*justify-content: center;[^}]*width: 100%/);
  assert.match(mobileFooter, /\.footer-contact \{[^}]*grid-column: 2;[^}]*grid-row: 1;[^}]*text-align: right/);
  assert.match(homepage, /body \{ margin: 0; min-width: 0;/);
  assert.doesNotMatch(homepage, /transform:\s*rotate\(1deg\)/);
  assert.match(homepage, /:root\[data-theme="light"\]/);
  assert.match(homepage, /data-theme-toggle/);
  assert.match(homepage, /localStorage\.setItem\('spas1-landing-theme', nextTheme\)/);
  assert.match(homepage, /localStorage\.setItem\('spas1_main_theme', nextTheme\)/);
  assert.match(homepage, /const appTheme = localStorage\.getItem\('spas1_main_theme'\)/);
  assert.match(homepage, /document\.documentElement\.dataset\.theme = savedTheme === 'light' \|\| \(savedTheme !== 'dark' && customTheme === 'light'\) \? 'light' : 'dark'/);
  assert.match(homepage, /document\.documentElement\.dataset\.theme = 'dark'/);
  assert.match(homepage, /font-family: "SFMono-Regular", Consolas, "Liberation Mono", monospace/);
  assert.match(homepage, /--mint: #00d563/);
  assert.match(homepage, /--muted: #244f2e/);
  assert.match(homepage, /--copy-muted: #244f2e/);
  assert.match(homepage, /--preview-status: #137a36/);
  assert.match(homepage, /\.button-primary \{[^}]*color: var\(--button-text\)/);
  assert.match(homepage, /:root:not\(\[data-theme="light"\]\) \.footer-powered a\[aria-label="GitHub"\] \{ padding: 2px; \}/);
  assert.match(homepage, /:root:not\(\[data-theme="light"\]\) \.footer-powered a\[aria-label="GitHub"\] img \{ width: 18px; height: 18px; \}/);
  assert.match(homepage, /\.quick-link-copy small \{[^}]*font-size: 11px; font-weight: 600/);
  const closingSection = homepage.slice(homepage.indexOf('<section class="section" id="tentang">'), homepage.indexOf('<section class="section" aria-labelledby="quickLinksTitle">'));
  assert.match(closingSection, /class="closing-actions"[\s\S]*href="\/daftar-sppg\/"[\s\S]*>Mulai pendaftaran SPPG[\s\S]*href="\/app\/#info-proyek"[\s\S]*>Read Info Project/);
  assert.doesNotMatch(homepage, /class="quick-link" href="\/app\/#info-proyek"/);
  for (const [label, href] of [
    ['Live Demo Aplikasi', '/demo.html'],
    ['Support Sky', '/support-sky/'],
    ['Sponsor', '/app/#sponsor'],
    ['Hubungi kami', 'mailto:hallosky@spas1.my.id']
  ]) {
    assert.match(homepage, new RegExp('<a class="quick-link" href="' + href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[\\s\\S]*?<strong>' + label + '<\\/strong>'));
  }
  const footer = homepage.slice(homepage.indexOf('<footer>'));
  assert.doesNotMatch(footer, /href="\/masuk\/"|href="\/daftar-sppg\/"|href="\/support-sky\/"/);
  assert.doesNotMatch(footer, /mailto:hallosky@spas1\.my\.id|Hubungi kami/);
  for (const [label, image] of [
    ['Visual Studio Code', 'visualstudiocode.svg'],
    ['Supabase', 'supabase.svg'],
    ['Gatsby', 'gatsby.svg'],
    ['GitHub', 'github.svg'],
    ['GitHub Copilot', 'copilot.svg'],
    ['Cloudflare Pages', 'cloudflare.svg']
  ]) {
    assert.match(footer, new RegExp('aria-label="' + label + '"[\\s\\S]*?src="/assets/(?:powered/)?' + image + '"'));
  }
  assert.doesNotMatch(homepage, /id="spas1-webapp-root"/);
});

test('version welcome actions show the nudge dialog, link to GitHub actions, and list the requested features', function() {
  for (const file of ['app/index.html', 'dist/app/index.html']) {
    const app = read(file);
    const welcome = app.slice(app.indexOf('<div class="version-welcome-overlay"'), app.indexOf('</div>\n<script>\n(function() {\n  const overlay = document.getElementById(\'versionWelcomeOverlay\')'));
    assert.match(welcome, /<button class="version-welcome-link[^"]*" type="button" data-version-welcome-nudge>[\s\S]*?LIVE APP/);
    assert.match(welcome, /<button class="version-welcome-link[^"]*" type="button" data-version-welcome-nudge>[\s\S]*?DEMO/);
    assert.match(app, /<div id="versionWelcomeNudge" class="version-welcome-nudge" role="dialog" aria-modal="true" aria-hidden="true"[\s\S]*?<button id="versionWelcomeNudgeClose"[^>]*aria-label="Tutup pop-up"[\s\S]*?Nyasar ya\? Balik gih 😏/);
    assert.match(app, /nudgeDialog\.classList\.add\('show'\)/);
    assert.match(app, /nudgeCloseButton\.addEventListener\('click', function\(\) \{\s*nudgeDialog\.classList\.remove\('show'\)/);
    assert.match(app, /\.version-welcome-nudge\s*\{[^}]*display: none;[^}]*position: fixed;[^}]*inset: 0;[^}]*z-index: 2147483647;[^}]*place-items: center;[^}]*background: rgba\(2, 6, 23, 0\.72\);[^}]*backdrop-filter: blur\(6px\);/);
    assert.match(app, /\.version-welcome-nudge\.show \{ display: grid; \}/);
    assert.match(app, /\.version-welcome-nudge-panel\s*\{[^}]*display: grid;[^}]*grid-template-columns: minmax\(0, 1fr\) auto;[^}]*overflow: visible;[^}]*width: min\(360px, calc\(100vw - 32px\)\);/);
    assert.match(app, /\.version-welcome-nudge p\s*\{[^}]*text-align: center;/);
    assert.match(app, /\.version-welcome-nudge-close\s*\{[^}]*z-index: 1;[^}]*top: -2px;[^}]*right: 2px;[^}]*transform: translate\(50%, -50%\);[^}]*width: 24px;[^}]*height: 24px;[^}]*background: #111827;/);
    assert.match(app, /nudgeDialog\.addEventListener\('keydown', function\(event\) \{\s*if \(event\.key === 'Escape'\) event\.preventDefault\(\)/);
    assert.doesNotMatch(app, /nudgeDialog\.addEventListener\('click'/);
    assert.match(welcome, /href="https:\/\/github\.com\/evlskyy\/spas1-v2" target="_self">GitHub Stars/);
    assert.match(welcome, /href="https:\/\/github\.com\/evlskyy\/spas1-v2\/fork" target="_self">GitHub Forks/);
    for (const [icon, feature] of [
      ['fa-utensils', 'Perencanaan menu dan informasi gizi.'],
      ['fa-user-check', 'Absensi dan administrasi relawan.'],
      ['fa-boxes-stacked', 'Pengelolaan stok serta logistik dapur.'],
      ['fa-truck-fast', 'Persiapan, distribusi, anggaran, dan HACCP.'],
      ['fa-file-lines', 'Pelaporan LPDH dan LPJ.'],
      ['fa-robot', 'Assistant Sky (Generative Ai).'],
      ['fa-comments', 'Super Chat (Private).']
    ]) {
      assert.ok(welcome.includes('<li><i class="fa-solid ' + icon + '" aria-hidden="true"></i><span>' + feature + '</span></li>'), file + ' is missing icon or feature ' + feature);
    }
  }
});

test('project information, tutorial, and README document the recent Assistant Sky and Super Chat updates', function() {
  const readme = read('README.md');
  assert.match(readme, /Super Chat \(Private\)[\s\S]*panel mengambang/);
  assert.match(readme, /pratinjau peta sebelum lokasi dibagikan/);
  assert.match(readme, /pratinjau nada melalui \*\*Coba suara\*\*/);

  for (const file of ['app/index.html', 'dist/app/index.html']) {
    const app = read(file);
    const projectInfoStart = app.indexOf('<div id="view-project-info"');
    const tutorialStart = app.indexOf('<div id="view-tutorial"');
    const sponsorStart = app.indexOf('<div id="view-sponsor"');
    const projectInfo = app.slice(projectInfoStart, tutorialStart);
    const tutorial = app.slice(tutorialStart, sponsorStart);
    assert.match(projectInfo, /Assistant Sky \(Generative AI\)/);
    assert.match(projectInfo, /Super Chat \(Private\)/);
    assert.match(projectInfo, /panel mengambang/);
    assert.match(tutorial, /9\. Assistant Sky dan Super Chat \(Private\)/);
    assert.match(tutorial, /Coba suara/);
    assert.match(tutorial, /Lihat Google Maps/);
    assert.match(tutorial, /Mulai bagikan live/);
  }
});

test('registration page follows the shared light/dark theme while retaining its dark Terminal default', function() {
  const registration = read('daftar-sppg/index.html');
  assert.match(registration, /color-scheme: dark/);
  assert.match(registration, /font-family: "SFMono-Regular", Consolas, "Liberation Mono", monospace/);
  assert.match(registration, /--surface: #0B1C10/);
  assert.match(registration, /:root\[data-app-theme="light"\] \{ color-scheme: light;/);
  assert.match(registration, /const appTheme = localStorage\.getItem\('spas1_main_theme'\)/);
  assert.match(registration, /localStorage\.getItem\('spas1-landing-theme'\)/);
  assert.match(registration, /addEventListener\('storage'/);
  assert.match(registration, /themeColor\.setAttribute\('content', isLight \? '#F7FAF7' : '#06120a'\)/);
  assert.match(registration, /Sudah punya akun\?<\/span> <strong>Masuk<\/strong>/);
  assert.match(registration, /\.back strong \{ color: var\(--mint\); \}/);
});

test('the login route leads into the protected application at /app', function() {
  const app = read('app/index.html');
  const deployedApp = read('dist/app/index.html');
  const login = read('masuk/index.html');
  assert.match(app, /id="spas1-webapp-root"/);
  assert.match(app, /id="loginPortal"/);
  assert.match(app, /name="robots" content="noindex, nofollow"/);
  assert.match(app, /rel="canonical" href="https:\/\/spas1\.my\.id\/app\/"/);
  assert.match(app, /Admin SPPG gunakan email yang menerima undangan/);
  assert.match(app, /class="modal-card spas1-login-card"/);
  assert.match(app, /class="login-visual-panel"/);
  assert.match(app, /<button id="btnDownloadApp" type="button" onclick="installSpas1App\(\)"/);
  assert.match(app, /id="portalLoginSubmit" class="btn btn-emerald login-submit-button" onclick="handleLogin\(\)"/);
  assert.match(app, /id="portalAdminLoginSubmit" class="btn login-admin-submit-button" onclick="handleLogin\(true\)"/);
  assert.match(app, /id="btnLoginBack" class="login-back-button" aria-label="Kembali ke landing page"/);
  assert.doesNotMatch(app, /window\.location\.hash === '#login'\) setTimeout\(\(\) => bukaModul/);
  assert.match(app, /else if \(window\.location\.hash === '#info-proyek'\) setTimeout\(bukaInfoProyek, 0\)/);
  assert.match(app, /else if \(window\.location\.hash === '#sponsor'\) setTimeout\(bukaSponsor, 0\)/);
  assert.match(app, /onclick="kembaliKeHomeDariHalamanPublik\('#info-proyek'\)"/);
  assert.match(app, /onclick="kembaliKeHomeDariHalamanPublik\('#sponsor'\)"/);
  assert.match(app, /function kembaliKeHomeDariHalamanPublik\(routeHash\) \{\s*if \(window\.location\.hash === routeHash\) \{\s*window\.location\.assign\('\/'\);\s*return;\s*\}\s*kembaliKeHome\(\);\s*\}/);
  assert.match(app, /function showMainDashboardAfterPortalLogin\(\) \{[\s\S]*?'modul-joblist'[\s\S]*?document\.getElementById\('view-home'\)\.classList\.remove\('hidden'\);[\s\S]*?document\.body\.classList\.add\('home-screen-active'\);/);
  const appLoginHandler = app.slice(app.indexOf('window.handleLogin = function(loginAsAdmin)'), app.indexOf('window.handleLogout = function()'));
  assert.match(appLoginHandler, /if \(res && res\.status === 'success' && res\.sessionToken\) \{[\s\S]*?showMainDashboardAfterPortalLogin\(\);/);
  assert.doesNotMatch(appLoginHandler, /if \(adminLogin\) showMainDashboardAfterPortalLogin/);
  assert.match(deployedApp, /id="spas1-webapp-root"/);
  assert.match(deployedApp, /id="loginPortal"/);
  assert.match(deployedApp, /name="robots" content="noindex, nofollow"/);
  assert.match(deployedApp, /rel="canonical" href="https:\/\/spas1\.my\.id\/app\/"/);
  assert.match(deployedApp, /Admin SPPG gunakan email yang menerima undangan/);
  assert.match(deployedApp, /class="modal-card spas1-login-card"/);
  assert.match(deployedApp, /class="login-visual-panel"/);
  assert.match(deployedApp, /<button id="btnDownloadApp" type="button" onclick="installSpas1App\(\)"/);
  assert.match(deployedApp, /id="portalLoginSubmit" class="btn btn-emerald login-submit-button" onclick="handleLogin\(\)"/);
  assert.match(deployedApp, /id="portalAdminLoginSubmit" class="btn login-admin-submit-button" onclick="handleLogin\(true\)"/);
  assert.match(deployedApp, /id="btnLoginBack" class="login-back-button" aria-label="Kembali ke landing page"/);
  assert.doesNotMatch(deployedApp, /window\.location\.hash === '#login'\) setTimeout\(\(\) => bukaModul/);
  assert.match(deployedApp, /else if \(window\.location\.hash === '#info-proyek'\) setTimeout\(bukaInfoProyek, 0\)/);
  assert.match(deployedApp, /else if \(window\.location\.hash === '#sponsor'\) setTimeout\(bukaSponsor, 0\)/);
  assert.match(deployedApp, /onclick="kembaliKeHomeDariHalamanPublik\('#info-proyek'\)"/);
  assert.match(deployedApp, /onclick="kembaliKeHomeDariHalamanPublik\('#sponsor'\)"/);
  assert.match(deployedApp, /function kembaliKeHomeDariHalamanPublik\(routeHash\) \{\s*if \(window\.location\.hash === routeHash\) \{\s*window\.location\.assign\('\/'\);\s*return;\s*\}\s*kembaliKeHome\(\);\s*\}/);
  assert.match(deployedApp, /function showMainDashboardAfterPortalLogin\(\) \{[\s\S]*?'modul-joblist'[\s\S]*?document\.getElementById\('view-home'\)\.classList\.remove\('hidden'\);[\s\S]*?document\.body\.classList\.add\('home-screen-active'\);/);
  const deployedLoginHandler = deployedApp.slice(deployedApp.indexOf('window.handleLogin = function(loginAsAdmin)'), deployedApp.indexOf('window.handleLogout = function()'));
  assert.match(deployedLoginHandler, /if \(res && res\.status === 'success' && res\.sessionToken\) \{[\s\S]*?showMainDashboardAfterPortalLogin\(\);/);
  assert.doesNotMatch(deployedLoginHandler, /if \(adminLogin\) showMainDashboardAfterPortalLogin/);
  assert.match(login, /window\.location\.replace\('\/login\/'\)/);
  assert.match(login, /href="\/login\/"/);
  for (const loginPage of [app, deployedApp]) {
    assert.match(loginPage, /id="publicAttendanceLoginLink"[^>]*href="\/absensi\/"[^>]*>[\s\S]*?<strong>Absensi Relawan &amp; Registrasi Relawan<\/strong><small>Masuk dengan ID dan PIN relawan<\/small>/);
    assert.match(loginPage, /Akses terbatas untuk akun terdaftar · ©2026 CraftedSkyy with ❤️/);
    const loginFieldsTable = loginPage.slice(loginPage.indexOf('<table class="login-fields-table"'), loginPage.indexOf('</table>', loginPage.indexOf('<table class="login-fields-table"')) + '</table>'.length);
    assert.match(loginPage, /#spas1-webapp-root #loginPortal \.login-fields-table \{ width: 100%;[^}]*border: 1px solid/);
    assert.equal((loginFieldsTable.match(/<tr>/g) || []).length, 2);
    assert.match(loginFieldsTable, /id="loginUsername"[\s\S]*class="form-label" for="loginUsername"/);
    assert.match(loginFieldsTable, /id="loginPassword"[\s\S]*class="form-label" for="loginPassword"/);
    assert.match(loginFieldsTable, /floating-label-field login-field/);
    assert.match(loginPage, /<body[^>]*>\s*<script>\s*document\.body\.classList\.add\('ui-theme-terminal', 'ui-font-linux'\);[\s\S]*?localStorage\.getItem\('spas1_admin_appearance'\)[\s\S]*?<\/script>/);
    assert.match(loginPage, /localStorage\.getItem\('spas1_main_theme'\) \|\| localStorage\.getItem\('spas1-landing-theme'\)/);
    assert.match(loginPage, /localStorage\.setItem\('spas1-landing-theme', currentTheme\)/);
    assert.ok(loginPage.indexOf("classList.add('ui-theme-terminal', 'ui-font-linux')") < loginPage.indexOf('id="loginPortal"'));
    assert.match(loginPage, /\['\/login', '\/login\/', '\/superspas1', '\/superspas1\/'\]\.includes\(publicLoginPath\) \|\| window\.location\.hash === '#login'/);
    assert.match(loginPage, /function redirectUnauthenticatedAppRoute\(\)/);
    assert.match(loginPage, /else if \(window\.location\.hash === '#info-proyek'\) document\.documentElement\.classList\.add\('public-project-info-route'\);/);
    assert.match(loginPage, /else if \(window\.location\.hash === '#sponsor'\) document\.documentElement\.classList\.add\('public-sponsor-route'\);/);
    assert.ok(loginPage.indexOf("classList.add('public-project-info-route')") < loginPage.indexOf('</head>'));
    assert.ok(loginPage.indexOf("classList.add('public-sponsor-route')") < loginPage.indexOf('</head>'));
    assert.match(loginPage, /html\.public-project-info-route body > \*:not\(#view-project-info\),\s*html\.public-sponsor-route body > \*:not\(#view-sponsor\) \{ display: none !important; \}/);
    assert.match(loginPage, /html\.public-project-info-route #view-project-info,\s*html\.public-sponsor-route #view-sponsor \{ display: flex !important; \}/);
    assert.match(loginPage, /html\.public-login-route #view-home,[\s\S]*?#view-admin \{ display: none !important; \}/);
    assert.match(loginPage, /html\.public-login-route #spas1-webapp-root #loginPortal \{[^}]*display: flex !important/);
    assert.match(loginPage, /loadAuthenticatedSppgIdentityStatus\(\);\s*exitPublicLoginRoute\(\);/);
    assert.match(loginPage, /function exitPublicLoginRoute\(destination\) \{ if \(!document\.documentElement\.classList\.contains\('public-login-route'\)\) return; document\.documentElement\.classList\.remove\('public-login-route'\); history\.replaceState\(null, document\.title, destination \|\| '\/app\/#App'\); \}/);
    assert.match(loginPage, /exitPublicLoginRoute\('\/SuperSpas1'\);\s*enterSuperSpas1Portal\(\);/);
    assert.doesNotMatch(loginPage, /login-dashboard-preview \{[^}]*transform:\s*rotate/);
    assert.match(loginPage, /login-visual-copy h2 \{[^}]*color: #fff !important/);
    assert.match(loginPage, /login-visual-copy p \{[^}]*color: rgba\(255,255,255,\.88\) !important/);
    assert.match(loginPage, /class="login-preview-welcome">OPERASIONAL HARIAN/);
    assert.match(loginPage, /class="login-preview-title">Semua alur, dalam satu tempat\./);
    assert.match(loginPage, /body\.ui-theme-terminal #spas1-webapp-root #loginPortal :not\(i\):not\(\[class\*="fa-"\]\) \{ font-family: "SFMono-Regular", Consolas, "Liberation Mono", monospace !important/);
    assert.match(loginPage, /#spas1-webapp-root #loginPortal \.login-field\.floating-label-field \{ position: relative/);
    assert.match(loginPage, /#spas1-webapp-root #loginPortal \.login-field:focus-within > label/);
    assert.match(loginPage, /#spas1-webapp-root #loginPortal \.login-field > input:not\(:placeholder-shown\) \+ label/);
    assert.match(loginPage, /#spas1-webapp-root #loginPortal \.login-field > \.password-toggle-wrap:has\(> input:not\(:placeholder-shown\)\) \+ label/);
    assert.match(loginPage, /html\.public-login-route body\[class\*="ui-theme-"\] #spas1-webapp-root #loginPortal \{ background: var\(--appearance-page\) !important/);
    assert.match(loginPage, /html\.public-login-route body\[class\*="ui-theme-"\] #spas1-webapp-root #loginPortal \.login-visual-panel \{ background: linear-gradient\(145deg, var\(--appearance-page\), var\(--appearance-surface\) 55%, var\(--appearance-muted\)\)/);
    assert.match(loginPage, /html\.public-login-route body\[class\*="ui-theme-"\] #spas1-webapp-root #loginPortal \.login-dashboard-preview \{[^}]*background: var\(--appearance-surface\)/);
    assert.match(loginPage, /html\.public-login-route body\[class\*="ui-theme-"\] #spas1-webapp-root #loginPortal \.login-preview-title,[\s\S]*?\.login-preview-tile strong \{ color: var\(--appearance-text\) !important/);
    assert.match(loginPage, /html\.public-sponsor-route body\[class\*="ui-theme-"\],\s*html\.public-sponsor-route body:not\(\[class\*="ui-theme-"\]\) \{ background: #06120A !important;[^}]*color-scheme: dark !important/);
    assert.match(loginPage, /html\.public-sponsor-route body #view-sponsor \.sponsor-404-panel \{[^}]*background: #0B1C10 !important/);
    assert.match(loginPage, /body\[class\*="ui-theme-"\] #view-home \.home-footer-layout :is\([\s\S]*?#btnSponsor[\s\S]*?\)\s*\{\s*background: var\(--appearance-surface\) !important;[\s\S]*?color: var\(--appearance-text\) !important;/);
    assert.match(loginPage, /class="login-preview-tile"><span class="login-preview-icon">M<\/span><strong>Bank Menu &amp; Gizi/);
    assert.match(loginPage, /class="login-preview-tile"><span class="login-preview-icon module-stock">S<\/span><strong>Stok Logistik/);
    assert.match(loginPage, /class="login-preview-tile"><span class="login-preview-icon module-volunteer">R<\/span><strong>Relawan/);
    assert.match(loginPage, /class="login-preview-tile"><span class="login-preview-icon module-distribution">D<\/span><strong>Persiapan &amp; Distribusi/);
    assert.match(loginPage, /Modul operasional terhubung<\/span><b>SPAS1 v2/);
    assert.doesNotMatch(loginPage, /Ringkasan operasional/);
    assert.match(loginPage, /@media \(max-height: 700px\) and \(min-width: 761px\)[\s\S]*?login-back-button \{ min-height: 36px/);
    assert.match(loginPage, /@media \(max-height: 700px\) and \(min-width: 761px\)[\s\S]*?login-preview-tile \{ flex-direction: row; align-items: center; gap: 7px/);
    assert.match(loginPage, /login-visual-footnote \{ display: none; \}/);
    assert.match(loginPage, /#loginPortal \.spas1-login-card \{[^}]*grid-template-rows: minmax\(0, 1fr\)/);
    assert.match(loginPage, /#loginPortal \.login-form-panel \{[^}]*min-height: 0;[^}]*overflow-y: auto/);
  }
});

test('SPPG registration uses the existing region proxy, Turnstile verification, and organization invitation flow', function() {
  const page = read('daftar-sppg/index.html');
  const script = read('sppg-registration.js');
  const edgeFunction = read('supabase/functions/volunteer-registration/index.ts');
  const manifest = JSON.parse(read('manifest.webmanifest'));

  for (const id of ['sppgName', 'sppgSlug', 'sppgProvince', 'sppgRegency', 'sppgDistrict', 'contactName', 'contactEmail', 'contactPhone']) {
    assert.match(page, new RegExp('id="' + id + '"'));
  }
  assert.match(script, /fetch\('\/api\/regions\?/);
  assert.match(script, /turnstile\.render/);
  assert.match(script, /action: 'submitOrganizationRequest'/);
  assert.match(script, /functions\/v1\/volunteer-registration/);
  assert.match(edgeFunction, /redirectTo: new URL\("\/app\/", origin\)\.toString\(\)/);
  assert.equal(manifest.start_url, '/app/');
});

test('direct app routes require a live login while public pages and auth callbacks remain reachable', function() {
  for (const appPath of ['app/index.html', 'dist/app/index.html']) {
    const app = read(appPath);
    const start = app.indexOf('function redirectUnauthenticatedAppRoute()');
    const end = app.indexOf('\nfunction initApp()', start);
    assert.notEqual(start, -1, appPath + ' is missing its route guard');
    assert.notEqual(end, -1, appPath + ' is missing its route guard boundary');
    const guard = app.slice(start, end) + '\nthis.redirectResult = redirectUnauthenticatedAppRoute();';
    const runGuard = (pathname, hash, authenticated) => {
      let destination = '';
      const context = {
        URLSearchParams,
        window: {
          location: { pathname, hash, replace: (value) => { destination = value; } },
          SPAS1_SUPABASE_SESSION: authenticated ? 'session' : '',
          SPAS1_AUTH_TOKEN: authenticated ? 'session' : '',
          SPAS1_AUTH_ROLE: authenticated ? 'admin' : ''
        }
      };
      vm.runInNewContext(guard, context);
      return { result: context.redirectResult, destination };
    };

    assert.deepEqual(runGuard('/app/', '#App', false), { result: true, destination: '/login/' }, appPath);
    assert.deepEqual(runGuard('/App/', '#App', false), { result: true, destination: '/login/' }, appPath);
    assert.deepEqual(runGuard('/app/', '#App', true), { result: false, destination: '' }, appPath);
    assert.deepEqual(runGuard('/app/', '#info-proyek', false), { result: false, destination: '' }, appPath);
    assert.deepEqual(runGuard('/app/', '#type=invite&access_token=token', false), { result: false, destination: '' }, appPath);
    assert.deepEqual(runGuard('/app/', '#login', false), { result: true, destination: '/login/' }, appPath);
    assert.deepEqual(runGuard('/login/', '', false), { result: false, destination: '' }, appPath);
  }
});

test('source and published portal routes are synchronized', function() {
  for (const [source, deployed] of [
    ['index.html', 'dist/index.html'],
    ['daftar-sppg/index.html', 'dist/daftar-sppg/index.html'],
    ['masuk/index.html', 'dist/masuk/index.html'],
    ['sppg-registration.js', 'dist/sppg-registration.js']
  ]) {
    assert.equal(read(source), read(deployed), source + ' should match ' + deployed);
  }
});
