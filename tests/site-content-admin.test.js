const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'app/index.html'), 'utf8');

test('SUPER ADMIN site content editor is removed without deleting public content', function() {
  for (const fragment of [
    'id="nav-tab-content"',
    'id="tab-content"',
    'id="siteContentForm"',
    'saveAdminSiteContent',
    'renderAdminSocialLinks',
    'id="adminSocialLinks"'
  ]) {
    assert.doesNotMatch(html, new RegExp(fragment));
  }
  assert.match(html, /function applySiteContent\(content\)/);
  assert.match(html, /case 'fetchPublicSiteContent'/);

  const start = html.indexOf("const ABOUTSKY_PUBLIC_URL =");
  const end = html.indexOf('\nconst previousProjectContentPatterns', start);
  const defaultsSource = html.slice(start, end);
  const context = {};
  vm.runInNewContext(defaultsSource + '\nthis.publicDefaults = defaultSiteContent;', context);

  assert.ok(context.publicDefaults.aboutTitle);
  assert.ok(context.publicDefaults.projectTitle);
  assert.ok(context.publicDefaults.socials.length > 0);
});

test('WhatsApp admin editor is removed while Assistant Sky keeps its configured handoff', function() {
  for (const relativePath of ['app/index.html', 'dist/app/index.html']) {
    const appHtml = fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
    const start = appHtml.indexOf('<section id="tab-settings"');
    const end = appHtml.indexOf('</section>', start);
    const settingsSection = appHtml.slice(start, end);
    assert.doesNotMatch(settingsSection, /WhatsApp|siteWhatsappSettings|settingsWhatsapp/, relativePath);
    assert.doesNotMatch(appHtml, /loadAdminWhatsappSettings|saveAdminWhatsappSettings|adminWhatsappSettingsMessage/, relativePath);
    assert.match(appHtml, /id="assistantSkyWhatsapp"/, relativePath);
    assert.doesNotMatch(appHtml, /id="whatsappFloat"/, relativePath);
    assert.match(appHtml, /currentSiteContent\.whatsappEnabled === true/, relativePath);
    assert.match(appHtml, /whatsappEnabled: true/, relativePath);
  }
});

test('global identity editor only exposes Yayasan branding and keeps SPAS1 mark fixed', function() {
  for (const relativePath of ['app/index.html', 'dist/app/index.html']) {
    const appHtml = fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
    const start = appHtml.indexOf('<section id="tab-settings"');
    const end = appHtml.indexOf('</section>', start);
    const section = appHtml.slice(start, end);
    assert.match(section, /id="foundationNameInput"/, relativePath);
    assert.match(section, /id="sppgNameInput"/, relativePath);
    assert.match(section, /Logo Yayasan/, relativePath);
    assert.doesNotMatch(section, /siteMarkInput|siteMarkUpload|Upload Logo SPAS1/, relativePath);
    assert.doesNotMatch(appHtml, /siteMarkInput|siteMarkUpload|uploadSiteMark|resetSiteMark|markFileId|markUrl/, relativePath);
    assert.match(appHtml, /const DEFAULT_SPAS1_MARK_URL = '\/assets\/spas1-mark\.png';/, relativePath);
    assert.match(appHtml, /const DEFAULT_SITE_LOGO_URL = '\/assets\/yayasan-placeholder\.svg';/, relativePath);
    assert.match(appHtml, /data-brand-logo="true"[^>]*src="\/assets\/yayasan-placeholder\.svg"/, relativePath);
    assert.doesNotMatch(appHtml, /data-brand-logo="true"[^>]*src="https:\/\/blogger/, relativePath);
  }
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'yayasan-placeholder.svg')));

  const sourceStart = html.indexOf('let currentSiteSettings =');
  const sourceEnd = html.indexOf('\nfunction applyModuleLoginLogo', sourceStart);
  const source = html.slice(sourceStart, sourceEnd);
  const markImage = { src: '' };
  const brandImage = { src: '' };
  const context = {
    window: { SPAS1_MODULE_LOGO_OVERRIDE: '' },
    document: {
      title: '',
      querySelectorAll: function(selector) {
        if (selector === '[data-spas1-logo="true"]') return [markImage];
        if (selector === '[data-brand-logo="true"]') return [brandImage];
        return [];
      },
      getElementById: function() { return null; }
    },
    applyModuleLoginLogo: function() {}
  };
  vm.runInNewContext(source + '\nthis.run = applySiteSettings; this.getState = () => currentSiteSettings;', context);
  context.run({
    foundationName: 'Yayasan Baru',
    sppgName: 'SPPG Baru',
    logoUrl: 'https://example.com/yayasan.png',
    markFileId: 'legacy-file',
    markUrl: 'https://example.com/legacy-mark.png'
  });

  assert.equal(markImage.src, '/assets/spas1-mark.png');
  assert.equal(brandImage.src, 'https://example.com/yayasan.png');
  assert.equal(context.getState().markUrl, undefined);
});

test('empty organization identity is the default across the app and can be saved', function() {
  for (const relativePath of ['app/index.html', 'dist/app/index.html']) {
    const appHtml = fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
    assert.match(appHtml, /foundationName: '',\s*sppgName: ''/, relativePath);
    assert.doesNotMatch(appHtml, /YAYASAN KAMU|SPPG KAMU|Logo Yayasan Kamu/, relativePath);
    assert.match(appHtml, /id="foundationNameInput"[^>]*placeholder="Kosongkan jika belum ingin ditampilkan"/, relativePath);
    assert.match(appHtml, /id="sppgNameInput"[^>]*placeholder="Kosongkan jika belum ingin ditampilkan"/, relativePath);
    assert.doesNotMatch(appHtml, /id="(?:foundationNameInput|sppgNameInput)"[^>]*required/, relativePath);
    assert.match(appHtml, /#spas1-webapp-root \[data-brand-field\]\[hidden\] \{ display: none !important; \}/, relativePath);
    assert.match(appHtml, /teamTitle: 'Manajemen'/, relativePath);
  }
  const placeholderLogo = fs.readFileSync(path.join(__dirname, '..', 'assets/yayasan-placeholder.svg'), 'utf8');
  assert.doesNotMatch(placeholderLogo, /KAMU|<text\b/);
});

test('global identity updates branded modules and ignores invalid names', function() {
  const start = html.indexOf('let currentSiteSettings =');
  const end = html.indexOf('\nfunction applyModuleLoginLogo', start);
  const source = html.slice(start, end);
  const foundation = [{ textContent: '', hidden: false }];
  const sppg = [{ textContent: '', hidden: false }, { textContent: '', hidden: false }];
  const context = {
    window: { SPAS1_MODULE_LOGO_OVERRIDE: '' },
    document: {
      title: '',
      querySelectorAll: function(selector) {
        if (selector === '[data-brand-field="foundation"]') return foundation;
        if (selector === '[data-brand-field="sppg"]') return sppg;
        return [];
      },
      getElementById: function() { return null; }
    },
    applyModuleLoginLogo: function() {}
  };
  vm.runInNewContext(source + '\nthis.run = applySiteSettings; this.getState = () => currentSiteSettings;', context);

  context.run({ foundationName: '  Yayasan Baru  ', sppgName: 'undefined' });
  assert.equal(context.getState().foundationName, 'Yayasan Baru');
  assert.equal(context.getState().sppgName, '');
  assert.deepEqual(sppg.map(function(element) { return element.textContent; }), ['', '']);
  assert.deepEqual(sppg.map(function(element) { return element.hidden; }), [true, true]);
  assert.equal(foundation[0].hidden, false);
  assert.equal(context.document.title, 'SPAS1 Version 2.2.2 Hybrid - Yayasan Baru');

  context.run({ sppgName: 'SPPG Baru' });
  assert.deepEqual(sppg.map(function(element) { return element.textContent; }), ['SPPG Baru', 'SPPG Baru']);
  assert.deepEqual(sppg.map(function(element) { return element.hidden; }), [false, false]);
  context.run({ foundationName: 'YAYASAN KAMU', sppgName: 'SPPG KAMU' });
  assert.equal(context.getState().foundationName, '');
  assert.equal(context.getState().sppgName, '');
  assert.equal(foundation[0].hidden, true);
  assert.deepEqual(sppg.map(function(element) { return element.hidden; }), [true, true]);
  assert.equal(context.document.title, 'SPAS1 Version 2.2.2 Hybrid');
  assert.match(html, /id="aboutSppgName" data-brand-field="sppg"/);
  assert.match(html, /Manajemen <span data-brand-field="sppg" hidden>/);
  assert.doesNotMatch(html, /id="aboutTeamTitle" data-content-key="teamTitle"/);
});

test('startup identity defaults to empty until public settings load', function() {
  for (const relativePath of ['app/index.html', 'dist/app/index.html']) {
    const appHtml = fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
    const start = appHtml.indexOf('let currentSiteSettings =');
    const end = appHtml.indexOf('\nfunction applyModuleLoginLogo', start);
    const source = appHtml.slice(start, end);
    const foundation = { textContent: '', hidden: false };
    const sppg = { textContent: '', hidden: false };
    const context = {
      window: { SPAS1_MODULE_LOGO_OVERRIDE: '' },
      document: {
        title: '',
        querySelectorAll: function(selector) {
          if (selector === '[data-brand-field="foundation"]') return [foundation];
          if (selector === '[data-brand-field="sppg"]') return [sppg];
          return [];
        },
        getElementById: function() { return null; }
      },
      applyModuleLoginLogo: function() {}
    };
    vm.runInNewContext(source + '\nthis.run = () => applySiteSettings(currentSiteSettings);', context);

    context.run();

    assert.equal(foundation.textContent, '', relativePath);
    assert.equal(sppg.textContent, '', relativePath);
    assert.equal(foundation.hidden, true, relativePath);
    assert.equal(sppg.hidden, true, relativePath);
    assert.equal(context.document.title, 'SPAS1 Version 2.2.2 Hybrid', relativePath);
  }
});

test('poster archive hint remains readable on the light theme', function() {
  assert.match(html, /body\.app-light-mode \.poster-click-hint \{ color: #334155 !important; \}/);
  assert.match(html, /Poster &amp; Info Visual <span class="poster-click-hint">\( klik untuk detail \)<\/span>/);
});

test('loading incomplete identity settings never puts undefined in the admin inputs', function() {
  const start = html.indexOf('let currentSiteSettings =');
  const end = html.indexOf('\nfunction deleteAnnouncement', start);
  const source = html.slice(start, end);
  const nodes = {
    adminSettingsMessage: {
      className: '',
      textContent: '',
      classList: { add: function() {} }
    },
    foundationNameInput: { value: '' },
    sppgNameInput: { value: '' }
  };
  const context = {
    window: { SPAS1_AUTH_ROLE: 'admin', SPAS1_AUTH_TOKEN: 'session' },
    document: {
      title: '',
      getElementById: function(id) { return nodes[id] || null; },
      querySelectorAll: function() { return []; }
    },
    callSupabaseAction: function(action, payload, onSuccess) {
      assert.equal(action, 'fetchAdminSettings');
      onSuccess({
        status: 'success',
        data: { foundationName: undefined, sppgName: 'undefined' }
      });
    },
    applyModuleLoginLogo: function() {}
  };
  vm.runInNewContext(source + '\nthis.run = loadAdminSiteSettings;', context);

  context.run();

  assert.equal(nodes.foundationNameInput.value, '');
  assert.equal(nodes.sppgNameInput.value, '');
});

test('public identity reload uses the authenticated tenant and ignores a stale anonymous response', function() {
  const start = html.indexOf('function loadPublicSiteSettings()');
  const end = html.indexOf('\nfunction loadAdminSiteSettings()', start);
  const source = html.slice(start, end);

  function createLoader(sessionToken) {
    let responseCallback;
    const appliedSettings = [];
    const context = {
      window: { SPAS1_SUPABASE_SESSION: sessionToken },
      getSupabaseTenantId: function() { return 'tenant-a'; },
      callSupabaseAction: function(action, payload, onSuccess) {
        assert.equal(action, 'fetchPublicSettings');
        responseCallback = onSuccess;
      },
      applySiteSettings: function(settings) { appliedSettings.push(settings); },
      console: { error: function() {} }
    };
    vm.runInNewContext(source + '\nthis.run = loadPublicSiteSettings;', context);
    context.run();
    return {
      context,
      appliedSettings,
      respond: function(settings) {
        responseCallback({ status: 'success', data: settings });
      }
    };
  }

  const anonymousLoad = createLoader('');
  anonymousLoad.context.window.SPAS1_SUPABASE_SESSION = 'tenant-session';
  anonymousLoad.respond({ foundationName: 'Legacy Foundation' });
  assert.equal(anonymousLoad.appliedSettings.length, 0);

  const tenantLoad = createLoader('tenant-session');
  tenantLoad.respond({ foundationName: 'Tenant Foundation' });
  assert.equal(tenantLoad.appliedSettings.length, 1);
  assert.equal(tenantLoad.appliedSettings[0].foundationName, 'Tenant Foundation');
});
