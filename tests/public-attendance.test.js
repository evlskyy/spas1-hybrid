const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
const deployed = fs.readFileSync(path.join(root, 'dist/app/index.html'), 'utf8');

test('public attendance route exposes only the existing volunteer attendance module', function() {
  assert.equal(deployed, source);
  assert.match(source, /id="publicAttendanceLoginLink"[^>]*href="\/absensi\/"[^>]*>[\s\S]*?Absensi Relawan/);
  assert.match(source, /html\.public-attendance-route #modul-joblist,[\s\S]*?html\.public-attendance-route #view-admin \{ display: none !important; \}/);
  assert.match(source, /html\.public-attendance-route #modul-absensi \{[^}]*z-index: 1000000;[^}]*display: flex !important/);
  assert.match(source, /html\.public-attendance-route #versionWelcomeOverlay,[\s\S]*?html\.public-attendance-route #superAdminWelcomeOverlay \{ display: none !important; \}/);
  assert.doesNotMatch(source, /public-attendance-route #spas1-webapp-root #modul-absensi/);
  assert.match(source, /if \(document\.documentElement\.classList\.contains\('public-attendance-route'\)\) \{\s*bukaModul\('modul-absensi'\);/);

  const employeeLogin = source.slice(
    source.indexOf('function prosesLoginKaryawan()'),
    source.indexOf('\nfunction logoutKaryawan', source.indexOf('function prosesLoginKaryawan()'))
  );
  assert.match(employeeLogin, /callSupabaseAction\('verifyEmployeeLogin'/);
  assert.doesNotMatch(employeeLogin, /verifyAdminLogin|verifyModuleLogin/);
});

test('leaving the public attendance route logs out an active volunteer before navigating away', function() {
  const homeHandler = source.slice(
    source.indexOf('function kembaliKeHome()'),
    source.indexOf('\nfunction kembaliKeHomeDariHalamanPublik')
  );
  assert.match(homeHandler, /public-attendance-route[\s\S]*?logoutKaryawan\(function\(error\)/);
  assert.match(homeHandler, /window\.location\.assign\('\/'\)/);
  assert.match(source, /function logoutKaryawan\(onComplete\)/);
});
