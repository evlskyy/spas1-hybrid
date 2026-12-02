const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const sourceHtml = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');

function extractFunction(html, functionName, nextFunctionName) {
  const start = html.indexOf('function ' + functionName + '(');
  const end = html.indexOf('\nfunction ' + nextFunctionName + '(', start);
  assert.ok(start >= 0 && end > start, functionName + ' should exist');
  return html.slice(start, end);
}

function createElement(tagName) {
  return {
    tagName,
    children: [],
    className: '',
    textContent: '',
    append: function() { this.children.push(...arguments); },
    appendChild: function(child) { this.children.push(child); },
    replaceChildren: function() { this.children = []; }
  };
}

test('public testimonials render only published entries as plain text', function() {
  const container = createElement('section');
  const context = {
    document: {
      getElementById: function(id) {
        return id === 'publicTestimonialsList' ? container : null;
      },
      createElement
    }
  };
  vm.runInNewContext(
    extractFunction(sourceHtml, 'renderPublicTestimonials', 'showAdminTestimonialsMessage') +
      '\nthis.render = renderPublicTestimonials;',
    context
  );

  context.render([
    { name: 'Public', quote: '<img src=x onerror=alert(1)>', published: true },
    { name: 'Private', quote: 'Not approved', published: false }
  ]);

  assert.equal(container.children.length, 1);
  assert.equal(container.children[0].children[0].textContent, '“<img src=x onerror=alert(1)>”');
  assert.equal(container.children[0].children[1].textContent, 'Public');

  context.render([{ name: 'Incomplete', quote: '', published: true }]);
  assert.equal(container.children.length, 1);
  assert.equal(container.children[0].textContent, 'Belum ada testimoni yang diterbitkan.');
});

test('SUPER ADMIN saves only approved testimonials to publicly readable site content', function() {
  const button = { disabled: false };
  const entries = [
    { id: 'public-1', name: 'Nama Publik', context: 'Relawan', quote: 'Pengalaman baik.', published: true },
    { id: 'private-1', name: 'Nama Draf', context: '', quote: 'Belum boleh tampil.', published: false }
  ];
  let savedPayload;
  const context = {
    window: { SPAS1_AUTH_ROLE: 'admin', SPAS1_AUTH_TOKEN: 'session' },
    document: {
      getElementById: function(id) { return id === 'adminTestimonialsSave' ? button : null; }
    },
    collectAdminTestimonials: function() { return entries; },
    currentSiteContent: { aboutTitle: 'Tentang Kami' },
    adminTestimonialsLoaded: true,
    hasPlatformAdminClaim: function() { return true; },
    callSupabaseAction: function(action, payload, onSuccess) {
      assert.equal(action, 'saveSiteContent');
      savedPayload = payload;
      onSuccess({ status: 'success', message: 'Tersimpan.' });
    },
    applySiteContent: function(payload) { context.currentSiteContent = payload; },
    renderAdminTestimonials: function() {},
    refreshPublicTestimonials: function() {},
    showAdminTestimonialsMessage: function() {}
  };
  vm.runInNewContext(
    extractFunction(sourceHtml, 'saveAdminTestimonials', 'showAdminAboutMessage') +
      '\nthis.save = saveAdminTestimonials;',
    context
  );

  context.save();

  assert.deepEqual(
    Array.from(savedPayload.testimonials, function(item) { return item.id; }),
    ['public-1']
  );
  assert.equal(context.currentSiteContent.aboutTitle, 'Tentang Kami');
  assert.equal(button.disabled, false);
});

test('source and deployed HTML expose a shareable public page and SUPER ADMIN controls', function() {
  for (const relativePath of ['app/index.html', 'dist/app/index.html']) {
    const html = fs.readFileSync(path.join(root, relativePath), 'utf8');
    assert.match(html, /id="btnPublicTestimonials" href="#testimoni"/, relativePath);
    assert.match(html, /id="view-testimonials"/, relativePath);
    assert.match(html, /if \(window\.location\.hash === '#testimoni'\) setTimeout\(bukaTestimoni, 0\)/, relativePath);
    assert.match(html, /else \{ setTimeout\(initApp, 0\); \}/, relativePath);
    assert.match(html, /id="nav-tab-testimonials".*tab-testimonials/, relativePath);
    assert.match(html, /id="adminTestimonialsList"/, relativePath);
    assert.match(html, /function loadAdminTestimonials\(/, relativePath);
    assert.match(html, /function saveAdminTestimonials\(/, relativePath);
  }
});
