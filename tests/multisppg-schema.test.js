const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase_multisppg_migration.sql'), 'utf8');
const stockMigration = fs.readFileSync(path.join(root, 'supabase_migration.sql'), 'utf8');
const stockConversionMigration = fs.readFileSync(path.join(root, 'supabase_stock_conversion_migration.sql'), 'utf8');
const volunteerFunction = fs.readFileSync(path.join(root, 'supabase/functions/volunteer-registration/index.ts'), 'utf8');
const emptyTenantMigration = fs.readFileSync(path.join(root, 'supabase/tenant_empty_defaults_migration.sql'), 'utf8');
const onboardingPermissionsMigration = fs.readFileSync(path.join(root, 'supabase/sppg_onboarding_permissions_migration.sql'), 'utf8');
const purchaseMigration = fs.readFileSync(path.join(root, 'supabase/purchase_order_management_migration.sql'), 'utf8');
const featureMigrationTables = new Set([
  'spas1_stock_suppliers',
  'spas1_stock_opnames',
  'spas1_stock_opname_lines',
  'spas1_finance_transactions',
  'spas1_finance_transaction_audit',
  'spas1_finance_obligations',
  'spas1_finance_obligation_payments',
  'spas1_finance_obligation_folders'
]);

function quotedNames(source) {
  return Array.from(source.matchAll(/'([^']+)'/g), function(match) { return match[1]; });
}

test('frontend and tenant migration cover the same operational tables', function() {
  const clientStart = html.indexOf('const SPAS1_TENANT_SCOPED_TABLES = new Set([');
  const clientEnd = html.indexOf(']);', clientStart);
  const migrationMatch = migration.match(/tenant_tables text\[\] := array\[([\s\S]*?)\];/);
  assert.notEqual(clientStart, -1, 'client tenant table list should exist');
  assert.notEqual(clientEnd, -1, 'client tenant table list should close');
  assert.ok(migrationMatch, 'migration tenant table list should exist');

  assert.deepEqual(
    quotedNames(html.slice(clientStart, clientEnd)).filter(function(name) {
      return !featureMigrationTables.has(name);
    }).sort(),
    quotedNames(migrationMatch[1]).sort()
  );
  assert.match(purchaseMigration, /create table if not exists public\.spas1_stock_suppliers/);
  assert.match(purchaseMigration, /alter table public\.spas1_stock_suppliers enable row level security/);
});

test('tenant migration preserves existing rows and adds restrictive tenant checks', function() {
  assert.match(migration, /update public\.%I set sppg_id = %L::uuid where sppg_id is null/i);
  assert.match(migration, /rename column sppg_td to sppg_id/i);
  assert.match(migration, /drop column sppg_td/i);
  assert.match(migration, /as restrictive for all to anon, authenticated/i);
  assert.match(migration, /create trigger .*before insert or update or delete/i);
  assert.match(migration, /Cross-SPPG data access is not allowed/);
  assert.doesNotMatch(migration, /\btruncate\b|\bdelete\s+from\s+public\./i);
});

test('tenant-specific upsert indexes cover settings, reports, and state tables', function() {
  assert.match(migration, /SPAS1_SETTINGS_sppg_Pengaturan_key[\s\S]*?\(sppg_id, "Pengaturan"\)/);
  assert.match(migration, /spas1_lpdh_reports_sppg_date_key[\s\S]*?\(sppg_id, report_date\)/);
  assert.match(migration, /spas1_lpj_reports_sppg_date_key[\s\S]*?\(sppg_id, report_date\)/);
  assert.match(migration, /sppg_id, "AppKey"/);
});

test('stock RPCs scope protected table access and receipt paths to the active SPPG', function() {
  const stockFunctions = [
    'record_stok_logistik_movement',
    'record_stok_logistik_daily_purchase',
    'record_stok_logistik_kitchen_usage',
    'return_stok_logistik_kitchen_remainder',
    'void_stok_logistik_transaction'
  ];

  for (const name of stockFunctions) {
    const start = stockMigration.indexOf('create or replace function public.' + name + '(');
    assert.notEqual(start, -1, name + ' should exist in the full migration');
    const end = stockMigration.indexOf('\n$$;', start);
    assert.notEqual(end, -1, name + ' should have a closed function body');
    const body = stockMigration.slice(start, end);

    assert.match(body, /v_sppg_id uuid := public\.spas1_current_sppg_id\(\)/, name + ' should resolve the active SPPG');
    assert.match(body, /sppg_id\s*=\s*v_sppg_id/, name + ' should filter rows by SPPG');
    assert.doesNotMatch(body, /\^spas1\/stok-logistik\//, name + ' should not hard-code the legacy receipt folder');
  }

  for (const name of stockFunctions.slice(0, 4)) {
    const start = stockConversionMigration.indexOf('create or replace function public.' + name + '(');
    assert.notEqual(start, -1, name + ' should exist in the stock conversion migration');
    const end = stockConversionMigration.indexOf('\n$$;', start);
    assert.notEqual(end, -1, name + ' should have a closed conversion function body');
    const body = stockConversionMigration.slice(start, end);

    assert.match(body, /v_sppg_id uuid := public\.spas1_current_sppg_id\(\)/, name + ' should resolve the active SPPG');
    assert.match(body, /sppg_id\s*=\s*v_sppg_id/, name + ' should filter rows by SPPG');
    assert.doesNotMatch(body, /\^spas1\/stok-logistik\//, name + ' should not hard-code the legacy receipt folder');
  }
});

test('volunteer Edge Function authorizes and scopes service-role actions by active membership', function() {
  assert.match(volunteerFunction, /\.from\("spas1_memberships"\)[\s\S]*?\.eq\("user_id", user\.id\)/);
  assert.match(volunteerFunction, /membership\.status !== "active"/);
  assert.match(volunteerFunction, /claimedSppgId\.toLowerCase\(\) !== sppgId\.toLowerCase\(\)/);
  assert.match(volunteerFunction, /membership\.member_role !== "admin"/);
  assert.match(volunteerFunction, /recordAttendance\(input, user\.id, sppgId, adminClient, origin\)/);
  assert.match(volunteerFunction, /\.from\("MODUL1_DataRelawan"\)[\s\S]*?\.eq\("sppg_id", sppgId\)[\s\S]*?\.eq\("Auth User ID", authUserId\)/);
  assert.match(volunteerFunction, /member_role: "employee",\s+status: "suspended"/);
  assert.match(volunteerFunction, /const sppgId = String\(input\.sppgId \|\| ""\)/);
  assert.doesNotMatch(volunteerFunction, /legacySppgId/);
});

test('SPPG invite and recovery links open the password setup form', function() {
  const sppgSubmission = volunteerFunction.slice(
    volunteerFunction.indexOf('async function submitOrganizationRequest'),
    volunteerFunction.indexOf('\nasync function listOrganizationRequests')
  );
  assert.match(sppgSubmission, /\.insert\(\{[\s\S]*?status: "pending"/);
  assert.doesNotMatch(sppgSubmission, /reviewOrganizationRequest\(/);
  assert.match(sppgSubmission, /menunggu tinjauan SUPER SPAS1/);
  assert.match(volunteerFunction, /inviteUserByEmail\(/);
  assert.match(volunteerFunction, /member_role: "admin",\s+status: "active"/);
  assert.match(volunteerFunction, /SPPG aktif dan undangan admin pertama telah dikirim/);
  assert.match(html, /Pendaftaran tidak mengirim OTP\.[\s\S]*Email yang dimasukkan belum otomatis diverifikasi; SUPER ADMIN perlu memeriksa permohonan secara manual sebelum menyetujui\./);
  assert.match(html, /Pilih SPPG tempat Anda bertugas/);
  assert.match(html, /sppgId: document\.getElementById\('registrationSppgId'\)\.value/);
  assert.match(html, /const isInvite = type === 'invite';\s+const isRecovery = type === 'recovery';/);
  assert.match(html, /function initializeInvitePasswordSetup\(\)[\s\S]*?if \(!isInvite && !isRecovery && !linkError\) return;[\s\S]*?function saveInvitePassword\(\)[\s\S]*?\/auth\/v1\/user/);
  assert.match(html, /passwordSetupType === 'recovery'/);
});

test('SPPG onboarding grants database access only to the server role', function() {
  for (const table of [
    'spas1_organizations',
    'spas1_memberships',
    'spas1_organization_requests',
    'spas1_organization_regions'
  ]) {
    assert.match(onboardingPermissionsMigration, new RegExp(
      'grant select, insert, update, delete on public\\.' + table + ' to service_role;', 'i'
    ));
  }
  assert.doesNotMatch(onboardingPermissionsMigration, /to\s+(?:public|anon|authenticated)\b/i);
});

test('new tenant starts empty and local module data is isolated by authenticated SPPG', function() {
  assert.match(html, /globalTargetPorsi = 0;\s+porsiBesar = 0;\s+porsiKecil = 0;\s+defaultMenus = \{\};\s+defaultBudget = \{\};\s+defaultTasks = \[\];/);
  assert.match(html, /function module4StorageKey\(tenantId\)[\s\S]*?STORAGE_KEY \+ ':' \+ tenantId/);
  assert.match(html, /function loadAppDataFromCloud\(\)[\s\S]*?if \(!tenantId\) return;[\s\S]*?localStorage\.getItem\(key\)/);
  assert.doesNotMatch(html, /localStorage\.getItem\(STORAGE_KEY\)/);
});

test('empty-tenant migration refuses to remove legacy data and removes implicit defaults', function() {
  assert.match(emptyTenantMigration, /Legacy SPPG has users or memberships/);
  assert.match(emptyTenantMigration, /Legacy SPPG has operational rows/);
  assert.match(emptyTenantMigration, /Legacy SPPG has Storage files/);
  assert.match(emptyTenantMigration, /delete from public\.spas1_organizations/);
  assert.match(emptyTenantMigration, /alter column sppg_id set default public\.spas1_current_sppg_id\(\)/);
  assert.match(emptyTenantMigration, /auth\.uid\(\) is not null and sppg_id = public\.spas1_current_sppg_id\(\)/);
  assert.match(emptyTenantMigration, /select public\.spas1_current_sppg_id\(\)::text/);
});

test('SPPG onboarding approval is assigned to SUPER SPAS1 and requires its verified MFA', function() {
  assert.doesNotMatch(html, /id="nav-tab-organization-requests"/);
  assert.match(html, /id="nav-tab-super-spas1-organization-requests"[^>]*switchAdminTab\('tab-organization-requests'/);
  assert.match(html, /id="nav-tab-registrations"[^>]*switchAdminTab\('tab-registrations', this\)/);
  assert.match(html, /Permohonan Registrasi Relawan[\s\S]*?SUPER ADMIN dapat mengubah/);
  assert.match(html, /if \(tabId === 'tab-organization-requests' && !hasSuperSpas1Claim\(\)\)/);
  assert.match(html, /contains\('super-spas1-session'\) &&\s*\['tab-super-spas1', 'tab-super-spas1-site', 'tab-account-recovery', 'tab-organization-requests', 'tab-internal-chat'\]/);
  assert.match(html, /function loadOrganizationRequests\(btn\)[\s\S]*?fetchOrganizationRequests/);
  assert.match(html, /function reviewOrganizationRequest\(requestId, decision, approveButton, rejectButton\)[\s\S]*?reviewOrganizationRequest/);
  assert.match(volunteerFunction, /input\.action === "listOrganizationRequests" \|\| input\.action === "reviewOrganizationRequest"[\s\S]*?user\.app_metadata\?\.role !== "admin" \|\| user\.app_metadata\?\.super_spas1 !== true[\s\S]*?isSuperSpas1MfaSatisfied\(adminClient, user\.id, token\)/);
  assert.match(volunteerFunction, /if \(input\.action === "listOrganizationRequests"\) return await listOrganizationRequests/);
});

test('SPPG rejection sends an idempotent email and leaves the request pending if delivery fails', function() {
  const rejectionFlow = volunteerFunction.slice(
    volunteerFunction.indexOf('if (decision === "reject")'),
    volunteerFunction.indexOf('\n  const { data: requestRow, error: claimError }')
  );
  assert.match(volunteerFunction, /Deno\.env\.get\("RESEND_API_KEY"\)/);
  assert.match(volunteerFunction, /Deno\.env\.get\("SPAS1_FROM_EMAIL"\)/);
  assert.match(volunteerFunction, /"Idempotency-Key": `sppg-rejection-\$\{requestRow\.id\}`/);
  assert.match(rejectionFlow, /\.update\(\{ status: "processing" \}\)/);
  assert.match(rejectionFlow, /await sendOrganizationRejectionEmail\(requestRow\)/);
  assert.match(rejectionFlow, /\.update\(\{ status: "rejected", decided_at:/);
  assert.match(rejectionFlow, /\.update\(\{ status: "pending" \}\)/);
  assert.match(rejectionFlow, /email pemberitahuan telah dikirim ke/);
});
