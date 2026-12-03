const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

test('SUPER SPAS1 UI and deployed app stay synchronized and expose only its portal controls', function() {
  const source = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
  const deployed = fs.readFileSync(path.join(root, 'dist/app/index.html'), 'utf8');
  assert.equal(deployed, source);
  assert.match(source, /function hasSuperSpas1Claim\(\) \{\s*return hasAdminAppMetadataFlag\('super_spas1'\);/);
  assert.match(source, /if \(hasSuperSpas1Claim\(\)\) \{\s*enterSuperSpas1Portal\(\);/);
  assert.match(source, /id="superSpas1Group" class="sidebar-settings-group hidden/);
  assert.match(source, /id="tab-super-spas1"/);
  assert.match(source, /id="tab-support-report"/);
  assert.match(source, /body\.super-spas1-session #view-admin #adminHomeButton/);
  assert.match(source, /id="loginModeTabSuperSpas1"[^>]*role="tab"[^>]*>Login SUPER SPAS1/);
  assert.match(source, /id="portalSuperSpas1LoginSubmit"[^>]*onclick="handleSuperSpas1Login\(\)"/);
  assert.match(source, /portalSuperSpas1LoginSubmit"[^>]*><img src="\/assets\/spas1-mark\.png"/);
  assert.match(source, /body\.super-spas1-session #view-admin #adminPortalTitle::before[^}]*spas1-mark\.png/);
  assert.match(source, /id="adminPortalLogoFrame"[\s\S]*?data-spas1-logo="true"[^>]*class="admin-portal-spas1-logo"/);
  assert.match(source, /body\.super-spas1-session #view-admin #adminPortalLogoFrame \[data-brand-logo="true"\] \{ display: none !important; \}/);
  assert.match(source, /body\.super-spas1-session #view-admin #adminPortalLogoFrame \.admin-portal-spas1-logo \{ display: block !important; \}/);
  assert.match(source, /class="login-super-spas1-mark"/);
  assert.match(source, /#loginModeTabSuperSpas1\[aria-selected="true"\] \{ border-color: #4338ca; background: #4338ca; color: #fff; \}/);
  assert.match(source, /includes\(publicLoginPath\) \|\| window\.location\.hash === '#login'\) document\.documentElement\.classList\.add\('public-login-route'\)/);
  assert.doesNotMatch(source, /admin-sidebar-main > :not\(:first-child\)/);
});

test('public SUPER SPAS1 login uses admin authentication, enforces the claim, and opens its dashboard', function() {
  const html = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
  const handler = html.slice(
    html.indexOf('window.handleSuperSpas1Login = function()'),
    html.indexOf('window.handleLogout = function()')
  );
  assert.match(html, /window\.setLoginPortalMode = function\(mode\)/);
  assert.match(html, /window\.submitPublicLogin = function\(\)[\s\S]*?window\.handleSuperSpas1Login\(\)/);
  assert.match(handler, /callSupabaseAction\('verifyAdminLogin'/);
  assert.match(handler, /if \(!hasSuperSpas1Claim\(\)\) \{[\s\S]*?callSupabaseAction\('logout'/);
  assert.match(handler, /exitPublicLoginRoute\('\/SuperSpas1'\);\s*enterSuperSpas1Portal\(\);/);
});

test('SUPER SPAS1 session restricts tab navigation and wipes view when its session expires', function() {
  const html = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
  assert.match(html, /if \(document\.body\.classList\.contains\('super-spas1-session'\) &&\s*\['tab-super-spas1', 'tab-account-recovery', 'tab-organization-requests'\]\.indexOf\(tabId\) === -1\)/);
  assert.match(html, /const wasSuperSpas1Session = document\.body\.classList\.contains\('super-spas1-session'\);[\s\S]*?if \(wasSuperSpas1Session\) \{\s*document\.body\.classList\.remove\('super-spas1-session'\);[\s\S]*?document\.getElementById\('view-admin'\)\.classList\.add\('hidden'\);/);
  assert.match(html, /window\.SPAS1_SUPABASE_SESSION = '';\s*window\.SPAS1_SUPABASE_REFRESH_TOKEN = '';/);
});

test('SUPER SPAS1 logout returns to its dedicated login route and dashboard errors are visible', function() {
  const html = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
  const logout = html.slice(html.indexOf('function keluarAdminPortal()'), html.indexOf('function groupAccountingReportDates'));
  const dashboard = html.slice(html.indexOf('async function loadSuperSpas1Dashboard()'), html.indexOf('async function loadSupportSkyReportOrganizations()'));
  assert.match(html, /history\.replaceState\(null, document\.title, '\/SuperSpas1'\);/);
  assert.match(logout, /if \(isSuperSpas1\) \{[\s\S]*?classList\.add\('public-login-route'\)[\s\S]*?setLoginPortalMode\('super-spas1'\)/);
  assert.match(dashboard, /callSupabaseFunction\('super-spas1', \{ action: 'dashboard' \}\)/);
  assert.match(dashboard, /Data belum dimuat: ' \+ message/);
  assert.match(dashboard, /Data dilindungi 2FA/);
});

test('SUPER SPAS1 dashboard and Support Sky reports are protected by claim and MFA checks', function() {
  const edge = fs.readFileSync(path.join(root, 'supabase/functions/super-spas1/index.ts'), 'utf8');
  const mfa = fs.readFileSync(path.join(root, 'supabase/functions/_shared/mfa.ts'), 'utf8');
  const security = fs.readFileSync(path.join(root, 'supabase/functions/account-security/index.ts'), 'utf8');
  const migration = fs.readFileSync(path.join(root, 'supabase/support_sky_reports_migration.sql'), 'utf8');
  assert.match(edge, /user\.app_metadata\?\.super_spas1 !== true/);
  assert.match(edge, /isSuperSpas1MfaSatisfied\(adminClient, user\.id, token\)/);
  assert.match(mfa, /from\("spas1_mfa_enforced_users"\)[\s\S]*?jwtAssuranceLevel\(token\) === "aal2"/);
  assert.match(edge, /supportDataNote: "Status Support Sky adalah laporan sukarela yang belum diverifikasi/);
  assert.match(security, /if \(user\.app_metadata\?\.role === "admin" && user\.app_metadata\?\.super_spas1 === true\) return;/);
  assert.match(migration, /alter table public\.spas1_support_reports enable row level security;/i);
  assert.match(migration, /revoke all on public\.spas1_support_reports from public, anon, authenticated;/i);
  assert.match(migration, /grant all on public\.spas1_support_reports to service_role;/i);
});

test('inline app scripts remain syntactically valid after portal changes', function() {
  const html = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
  let scriptCount = 0;
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (/\bsrc\s*=/.test(match[1]) || /application\/ld\+json/i.test(match[1])) continue;
    new vm.Script(match[2], { filename: `app-inline-${++scriptCount}` });
  }
  assert.ok(scriptCount > 0);
});
