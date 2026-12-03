const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const accountSecurity = fs.readFileSync(path.join(root, 'supabase/functions/account-security/index.ts'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/account_mfa_totp_migration.sql'), 'utf8');

function createLoginHarness(relativePath, callFunction, codes) {
  const html = fs.readFileSync(path.join(root, relativePath), 'utf8');
  const start = html.indexOf('function updateSupabaseSessionTokens(session)');
  const end = html.indexOf('\nfunction parseStoredValue', start);
  assert.ok(start >= 0 && end > start, relativePath + ' should define the MFA login helpers');
  const context = {
    window: {},
    callSupabaseFunction: callFunction,
    requestMfaChallengeCode: async function(message) {
      return codes.shift() || '';
    }
  };
  vm.runInNewContext(html.slice(start, end), context);
  return { context, html };
}

for (const relativePath of ['app/index.html', 'dist/app/index.html']) {
  test(relativePath + ' completes MFA before retaining a login session and retries a rejected code', async function() {
    const calls = [];
    const prompts = [];
    const firstSession = { access_token: 'aal1-token', refresh_token: 'aal1-refresh' };
    const rotatedSession = { access_token: 'aal1-next', refresh_token: 'aal1-next-refresh' };
    const aal2Session = { access_token: 'aal2-token', refresh_token: 'aal2-refresh' };
    const challenges = [
      { status: 'success', mfaRequired: true, factorId: 'factor-1', challengeId: 'challenge-1', session: firstSession },
      { status: 'success', mfaRequired: true, factorId: 'factor-1', challengeId: 'challenge-2', session: rotatedSession }
    ];
    const verifyResults = [
      { status: 'invalid_code', session: rotatedSession },
      { status: 'success', session: aal2Session }
    ];
    const harness = createLoginHarness(relativePath, async function(functionName, payload, accessToken) {
      calls.push({ functionName, payload, accessToken });
      if (payload.action === 'loginChallenge') return challenges.shift();
      return verifyResults.shift();
    }, ['111111', '222222']);
    harness.context.requestMfaChallengeCode = async function(message) {
      prompts.push(message);
      return ['111111', '222222'][prompts.length - 1];
    };

    const result = await harness.context.completeMfaAuthentication(firstSession);

    assert.deepEqual(result, aal2Session);
    assert.equal(harness.context.window.SPAS1_SUPABASE_SESSION, undefined);
    assert.deepEqual(calls.map(function(call) { return call.payload.action; }), [
      'loginChallenge', 'verifyLogin', 'loginChallenge', 'verifyLogin'
    ]);
    assert.equal(calls[1].payload.challengeId, 'challenge-1');
    assert.equal(calls[2].payload.refreshToken, 'aal1-next-refresh');
    assert.equal(calls[3].payload.challengeId, 'challenge-2');
    assert.deepEqual(prompts, ['', 'Kode salah atau kedaluwarsa. Periksa waktu perangkat lalu coba lagi.']);
    assert.match(harness.html, /id="mfaChallengeModal"/);
  });

  test(relativePath + ' does not complete login when MFA is cancelled', async function() {
    const session = { access_token: 'aal1-token', refresh_token: 'aal1-refresh' };
    const harness = createLoginHarness(relativePath, async function() {
      return {
        status: 'success',
        mfaRequired: true,
        factorId: 'factor-1',
        challengeId: 'challenge-1',
        session
      };
    }, []);

    await assert.rejects(harness.context.completeMfaAuthentication(session), /Login dibatalkan/);
    assert.equal(harness.context.window.SPAS1_SUPABASE_SESSION, undefined);
  });
}

test('2FA enrollment is limited to active SPPG admins and supports safe lifecycle actions', function() {
  assert.match(accountSecurity, /async function getActiveSppgAdmin/);
  assert.match(accountSecurity, /membership\.status !== "active" \|\| membership\.member_role !== "admin"/);
  assert.match(accountSecurity, /organization\.status !== "active"/);
  assert.match(accountSecurity, /action === "enroll"/);
  assert.match(accountSecurity, /action === "completeEnrollment"/);
  assert.match(accountSecurity, /action === "cancelEnrollment"/);
  assert.match(accountSecurity, /if \(!factor\) return \{ status: "success", alreadyCancelled: true, session \};/);
  assert.match(accountSecurity, /factor\.status === "verified"[\s\S]*?tidak dapat dibatalkan dari formulir pendaftaran/);
  assert.match(accountSecurity, /action === "verifyLogin"/);
  assert.match(accountSecurity, /action === "disable"/);
  assert.match(accountSecurity, /jwtAssuranceLevel\(token\) !== "aal2"/);
  assert.match(accountSecurity, /status: "invalid_code"/);
  assert.match(migration, /auth\.jwt\(\) ->> 'aal' = 'aal2'/);
  assert.match(migration, /create policy %I on %I\.%I as restrictive for all to authenticated/);
  assert.match(migration, /namespace\.nspname = 'storage' and relation\.relname = 'objects'/);
});

test('TOTP enrollment failures return a diagnostic reference and log no enrollment secrets', function() {
  const start = accountSecurity.indexOf('const { data, error } = await userClient.auth.mfa.enroll({');
  const end = accountSecurity.indexOf('\n    return {', start);
  assert.ok(start >= 0 && end > start, 'TOTP enrollment should have a bounded error-handling block');
  const enrollment = accountSecurity.slice(start, end);

  assert.match(enrollment, /TOTP enrollment failed:[\s\S]*?diagnosticId,[\s\S]*?code: error\.code,[\s\S]*?status: error\.status,[\s\S]*?message: error\.message/);
  assert.match(enrollment, /TOTP enrollment returned an incomplete response:[\s\S]*?hasFactorId:[\s\S]*?hasQrCode:[\s\S]*?hasSecret:/);
  assert.equal((enrollment.match(/Referensi: \$\{diagnosticId\}/g) || []).length, 2);
  assert.doesNotMatch(enrollment, /qrCode:\s*data\.totp|secret:\s*data\.totp|access_token|refresh_token/);
});

test('TOTP enrollment uses a unique Supabase factor name for each attempt', function() {
  assert.match(accountSecurity, /const friendlyName = `Google Authenticator - SPAS1 \$\{crypto\.randomUUID\(\)\}`;/);
  assert.match(accountSecurity, /factorType: "totp",\s*friendlyName,/);
});

test('TOTP enrollment challenges the supplied factor directly and logs challenge failures safely', function() {
  const start = accountSecurity.indexOf('if (action === "completeEnrollment")');
  const end = accountSecurity.indexOf('\n  if (action === "disable")', start);
  assert.ok(start >= 0 && end > start, 'TOTP enrollment completion should have a bounded handler');
  const completion = accountSecurity.slice(start, end);

  assert.match(completion, /auth\.mfa\.challenge\(\{ factorId \}\)/);
  assert.doesNotMatch(completion, /getTotpFactors/);
  assert.match(completion, /TOTP enrollment challenge failed:[\s\S]*?diagnosticId,[\s\S]*?code: challengeError\?\.code,[\s\S]*?status: challengeError\?\.status,[\s\S]*?message: challengeError\?\.message/);
  assert.match(completion, /Referensi: \$\{diagnosticId\}/);
});

test('2FA cancel closes stale enrollment forms in both app builds', function() {
  for (const relativePath of ['app/index.html', 'dist/app/index.html']) {
    const html = fs.readFileSync(path.join(root, relativePath), 'utf8');
    assert.match(html, /id="adminMfaCancelButton"[^>]*onclick="cancelAdminMfaEnrollment\(\)"/);
    assert.match(html, /if \(error\.message === 'Pendaftaran autentikator tidak ditemukan\.'\) \{\s*closeEnrollment\(\);[\s\S]*?formulir ditutup\./);
  }
});

test('2FA cancel closes the form when its pending factor is already gone', async function() {
  for (const relativePath of ['app/index.html', 'dist/app/index.html']) {
    const html = fs.readFileSync(path.join(root, relativePath), 'utf8');
    const start = html.indexOf('async function cancelAdminMfaEnrollment()');
    const end = html.indexOf('\nasync function disableAdminMfa()', start);
    assert.ok(start >= 0 && end > start, relativePath + ' should define the enrollment cancel handler');

    const hiddenClasses = [];
    const setup = {
      dataset: { factorId: 'stale-factor' },
      classList: { add: function(className) { hiddenClasses.push(className); } }
    };
    const qrCode = { removeAttribute: function(name) { this.removedAttribute = name; } };
    const secret = { textContent: 'stale-secret' };
    const code = { value: '123456' };
    const button = { disabled: false };
    const messages = [];
    const context = {
      document: {
        getElementById: function(id) {
          return {
            adminMfaEnrollment: setup,
            adminMfaCancelButton: button,
            adminMfaQrCode: qrCode,
            adminMfaSecret: secret,
            adminMfaCode: code
          }[id] || null;
        }
      },
      window: { SPAS1_SUPABASE_REFRESH_TOKEN: 'refresh-token' },
      callSupabaseFunction: async function() {
        throw new Error('Pendaftaran autentikator tidak ditemukan.');
      },
      updateSupabaseSessionTokens: function() {},
      setAdminMfaMessage: function(message, success) { messages.push({ message, success }); }
    };
    vm.runInNewContext(html.slice(start, end) + '\nthis.cancelAdminMfaEnrollment = cancelAdminMfaEnrollment;', context);

    await context.cancelAdminMfaEnrollment();

    assert.deepEqual(hiddenClasses, ['hidden'], relativePath);
    assert.equal(setup.dataset.factorId, '', relativePath);
    assert.equal(qrCode.removedAttribute, 'src', relativePath);
    assert.equal(secret.textContent, '', relativePath);
    assert.equal(code.value, '', relativePath);
    assert.equal(button.disabled, false, relativePath);
    assert.deepEqual(messages.at(-1), {
      message: 'Pendaftaran autentikator sudah tidak aktif; formulir ditutup.',
      success: true
    });
  }
});

test('2FA enrollment explains QR scanning and supports copying the manual setup key', async function() {
  for (const relativePath of ['app/index.html', 'dist/app/index.html']) {
    const html = fs.readFileSync(path.join(root, relativePath), 'utf8');
    assert.match(html, /Buka Google Authenticator, tekan <strong>\+<\/strong>, lalu pilih <strong>Pindai kode QR<\/strong>/);
    assert.match(html, /Kamera HP biasa mungkin tidak otomatis membuka Google Authenticator/);
    assert.match(html, /onclick="copyAdminMfaSecret\(\)"/);

    const start = html.indexOf('async function copyAdminMfaSecret()');
    const end = html.indexOf('\nasync function completeAdminMfaEnrollment()', start);
    assert.ok(start >= 0 && end > start, relativePath + ' should define the manual key copy handler');
    const messages = [];
    let copiedText = '';
    const context = {
      document: {
        getElementById: function() { return { textContent: '  ABCD1234  ' }; }
      },
      navigator: {
        clipboard: {
          writeText: async function(text) { copiedText = text; }
        }
      },
      setAdminMfaMessage: function(message, success) { messages.push({ message, success }); }
    };
    vm.runInNewContext(html.slice(start, end), context);

    await context.copyAdminMfaSecret();

    assert.equal(copiedText, 'ABCD1234', relativePath);
    assert.deepEqual(messages.at(-1), {
      message: 'Kunci setup disalin. Masukkan kunci tersebut secara manual di Google Authenticator.',
      success: true
    });
  }
});

test('2FA status warns when Supabase has a verified factor but SPAS1 enforcement is missing', async function() {
  for (const relativePath of ['app/index.html', 'dist/app/index.html']) {
    const html = fs.readFileSync(path.join(root, relativePath), 'utf8');
    const start = html.indexOf('async function loadAdminMfaSettings()');
    const end = html.indexOf('\nasync function startAdminMfaEnrollment()', start);
    assert.ok(start >= 0 && end > start, relativePath + ' should define the MFA status loader');

    const status = { textContent: '' };
    const hiddenStates = { enable: [], disable: [] };
    const context = {
      document: {
        getElementById: function(id) {
          if (id === 'adminMfaStatus') return status;
          if (id === 'adminMfaEnableButton') {
            return { classList: { add: function(value) { hiddenStates.enable.push(value); }, remove: function(value) { hiddenStates.enable.push('show-' + value); } } };
          }
          if (id === 'adminMfaDisableButton') {
            return { classList: { add: function(value) { hiddenStates.disable.push(value); }, remove: function(value) { hiddenStates.disable.push('show-' + value); } } };
          }
          return null;
        }
      },
      window: { SPAS1_SUPABASE_REFRESH_TOKEN: 'refresh-token' },
      callSupabaseFunction: async function() {
        return { status: 'success', enabled: false, factorReady: true, session: {} };
      },
      updateSupabaseSessionTokens: function() {}
    };
    vm.runInNewContext(html.slice(start, end) + '\nthis.loadAdminMfaSettings = loadAdminMfaSettings;', context);

    await context.loadAdminMfaSettings();

    assert.match(status.textContent, /Faktor Google Authenticator sudah terdaftar/);
    assert.match(status.textContent, /status aktivasi SPAS1 belum tersimpan/);
    assert.deepEqual(hiddenStates.enable, ['hidden'], relativePath);
    assert.deepEqual(hiddenStates.disable, ['hidden'], relativePath);
  }
});

test('2FA enrollment prevents replacing the pending QR and closes a stale form', async function() {
  for (const relativePath of ['app/index.html', 'dist/app/index.html']) {
    const html = fs.readFileSync(path.join(root, relativePath), 'utf8');
    const start = html.indexOf('async function completeAdminMfaEnrollment()');
    const end = html.indexOf('\nasync function cancelAdminMfaEnrollment()', start);
    assert.ok(start >= 0 && end > start, relativePath + ' should define the enrollment completion handler');

    const hiddenClasses = [];
    const setup = {
      dataset: { factorId: 'stale-factor' },
      classList: { add: function(value) { hiddenClasses.push(value); } }
    };
    const qrCode = { removeAttribute: function(name) { this.removedAttribute = name; } };
    const secret = { textContent: 'stale-secret' };
    const code = { value: '123456' };
    const enableButton = { classList: { remove: function(value) { hiddenClasses.push('enable-' + value); } } };
    const verifyButton = { disabled: false };
    const messages = [];
    const context = {
      document: {
        getElementById: function(id) {
          return {
            adminMfaEnrollment: setup,
            adminMfaCode: code,
            adminMfaVerifyButton: verifyButton,
            adminMfaQrCode: qrCode,
            adminMfaSecret: secret,
            adminMfaEnableButton: enableButton
          }[id] || null;
        }
      },
      window: { SPAS1_SUPABASE_REFRESH_TOKEN: 'refresh-token' },
      callSupabaseFunction: async function() {
        throw new Error('Pendaftaran autentikator tidak ditemukan. Mulai ulang proses aktivasi.');
      },
      setAdminMfaMessage: function(message, success) { messages.push({ message, success }); }
    };
    vm.runInNewContext(html.slice(start, end) + '\nthis.completeAdminMfaEnrollment = completeAdminMfaEnrollment;', context);

    await context.completeAdminMfaEnrollment();

    assert.deepEqual(hiddenClasses, ['hidden', 'enable-hidden'], relativePath);
    assert.equal(setup.dataset.factorId, '', relativePath);
    assert.equal(qrCode.removedAttribute, 'src', relativePath);
    assert.equal(secret.textContent, '', relativePath);
    assert.equal(code.value, '', relativePath);
    assert.equal(verifyButton.disabled, false, relativePath);
    assert.deepEqual(messages.at(-1), {
      message: 'QR sebelumnya sudah tidak aktif. Klik Aktifkan Google Authenticator untuk memulai ulang.',
      success: false
    });
  }
});

test('2FA enrollment hides the restart button while a QR setup is pending', async function() {
  for (const relativePath of ['app/index.html', 'dist/app/index.html']) {
    const html = fs.readFileSync(path.join(root, relativePath), 'utf8');
    const start = html.indexOf('async function startAdminMfaEnrollment()');
    const end = html.indexOf('\nasync function completeAdminMfaEnrollment()', start);
    assert.ok(start >= 0 && end > start, relativePath + ' should define the enrollment start handler');

    let enableButtonHidden = false;
    const enableButton = {
      disabled: false,
      classList: {
        add: function(value) { if (value === 'hidden') enableButtonHidden = true; }
      }
    };
    const setup = { dataset: {}, classList: { remove: function() {} } };
    const context = {
      document: {
        getElementById: function(id) {
          return {
            adminMfaEnableButton: enableButton,
            adminMfaEnrollment: setup,
            adminMfaQrCode: {},
            adminMfaSecret: {},
            adminMfaCode: { value: '', focus: function() {} }
          }[id] || null;
        }
      },
      window: { SPAS1_SUPABASE_REFRESH_TOKEN: 'refresh-token' },
      callSupabaseFunction: async function() {
        return {
          status: 'success',
          factorId: 'factor-id',
          qrCode: 'data:image/png;base64,QR',
          secret: 'test-secret',
          session: {}
        };
      },
      updateSupabaseSessionTokens: function() {},
      setAdminMfaMessage: function() {}
    };
    vm.runInNewContext(html.slice(start, end) + '\nthis.startAdminMfaEnrollment = startAdminMfaEnrollment;', context);

    await context.startAdminMfaEnrollment();

    assert.equal(enableButtonHidden, true, relativePath);
    assert.equal(enableButton.disabled, false, relativePath);
  }
});

test('service-role account actions reject enrolled AAL1 sessions', function() {
  for (const relativePath of [
    'supabase/functions/admin-account-auth/index.ts',
    'supabase/functions/module-account-admin/index.ts',
    'supabase/functions/sppg-testimonials/index.ts',
    'supabase/functions/volunteer-registration/index.ts'
  ]) {
    const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
    assert.match(source, /isMfaSatisfied\(adminClient, user\.id, token\)/, relativePath);
  }
});
