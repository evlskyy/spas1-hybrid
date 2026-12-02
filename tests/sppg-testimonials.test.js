const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const sourceHtml = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
const functionSource = fs.readFileSync(path.join(root, 'supabase/functions/sppg-testimonials/index.ts'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/sppg_testimonials_migration.sql'), 'utf8');
const config = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');

function extractFunction(source, functionName, nextFunctionName) {
  const start = source.indexOf('function ' + functionName + '(');
  const end = source.indexOf('\nfunction ' + nextFunctionName + '(', start);
  assert.ok(start >= 0 && end > start, functionName + ' should exist');
  return source.slice(start, end);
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

test('public SPPG testimonials are loaded from the aggregated endpoint and rendered as text', function() {
  const container = createElement('section');
  let actionName = '';
  const context = {
    currentSiteContent: { testimonials: [] },
    callSupabaseAction: function(action, payload, onSuccess) {
      actionName = action;
      onSuccess({ status: 'success', data: [
        { name: 'SPPG Terverifikasi', quote: '<img src=x onerror=alert(1)>', context: 'SPPG terdaftar dan terverifikasi' }
      ] });
    },
    document: { getElementById: function() { return container; }, createElement }
  };
  const helperStart = sourceHtml.indexOf('let publicSppgTestimonials = [];');
  const helperEnd = sourceHtml.indexOf('\nfunction showSppgTestimonialMessage(', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  vm.runInNewContext(
    sourceHtml.slice(helperStart, helperEnd) +
      '\n' + extractFunction(sourceHtml, 'renderPublicTestimonials', 'showAdminTestimonialsMessage') +
      '\nthis.load = loadPublicSppgTestimonials;',
    context
  );

  context.load();

  assert.equal(actionName, 'fetchPublicSppgTestimonials');
  assert.equal(container.children.length, 1);
  assert.equal(container.children[0].children[0].textContent, '“<img src=x onerror=alert(1)>”');
  assert.equal(container.children[0].children[1].textContent, 'SPPG Terverifikasi');
});

test('SPPG submission requires an explicit public consent before saving', function() {
  const quote = { value: 'Pengalaman nyata menggunakan aplikasi SPAS1.' };
  const consent = { checked: false };
  const button = { disabled: false };
  let actionCount = 0;
  const context = {
    window: { SPAS1_AUTH_ROLE: 'admin', SPAS1_AUTH_TOKEN: 'session' },
    sppgTestimonialLoaded: true,
    sppgTestimonialCanEdit: true,
    document: {
      getElementById: function(id) {
        return { sppgTestimonialQuote: quote, sppgTestimonialConsent: consent, sppgTestimonialSave: button }[id] || null;
      }
    },
    showSppgTestimonialMessage: function(message, state) { context.message = message; },
    callSupabaseAction: function(action) { actionCount += 1; },
    loadSppgTestimonial: function() {},
    loadPublicSppgTestimonials: function() {}
  };
  vm.runInNewContext(
    extractFunction(sourceHtml, 'saveSppgTestimonial', 'deleteSppgTestimonial') +
      '\nthis.save = saveSppgTestimonial;',
    context
  );

  context.save();
  assert.equal(actionCount, 0);
  assert.match(context.message, /persetujuan publikasi/i);

  consent.checked = true;
  context.save();
  assert.equal(actionCount, 1);
});

test('database and server enforce verification, active membership, and consent before public display', function() {
  assert.match(migration, /sppg_id uuid not null unique references public\.spas1_organizations/);
  assert.match(migration, /author\.email_confirmed_at is not null/);
  assert.match(migration, /organization\.status = 'active'/);
  assert.match(migration, /membership\.member_role = 'admin'/);
  assert.match(migration, /membership\.status = 'active'/);
  assert.match(migration, /testimonial\.public_consent is true/);
  assert.match(migration, /revoke all on public\.spas1_testimonials from public, anon, authenticated/i);
  assert.match(functionSource, /user\.app_metadata\?\.role !== "admin"/);
  assert.match(functionSource, /membership\.status !== "active" \|\| membership\.member_role !== "admin"/);
  assert.match(functionSource, /organization\.status !== "active"/);
  assert.match(functionSource, /input\.publicConsent !== true/);
  assert.match(functionSource, /"https:\/\/spas1\.my\.id"/);
  assert.match(config, /\[functions\.sppg-testimonials\]\s+verify_jwt = false/);
});

test('source and deployed HTML expose the SPPG submission and public listing flow', function() {
  for (const relativePath of ['app/index.html', 'dist/app/index.html']) {
    const html = fs.readFileSync(path.join(root, relativePath), 'utf8');
    assert.match(html, /id="sppgTestimonialQuote"/, relativePath);
    assert.match(html, /id="sppgTestimonialConsent"/, relativePath);
    assert.match(html, /case 'fetchPublicSppgTestimonials'[\s\S]*?action: 'list'/, relativePath);
    assert.match(html, /id="btnPublicTestimonials" href="#testimoni"/, relativePath);
    assert.match(html, /function loadPublicSppgTestimonials\(/, relativePath);
  }
});
