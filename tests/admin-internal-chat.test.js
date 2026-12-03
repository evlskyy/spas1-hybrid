const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
const deployedApp = fs.readFileSync(path.join(root, 'dist/app/index.html'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/admin_internal_chat_migration.sql'), 'utf8');
const sppgMigration = fs.readFileSync(path.join(root, 'supabase/admin_internal_chat_sppg_migration.sql'), 'utf8');
const edgeFunction = fs.readFileSync(path.join(root, 'supabase/functions/admin-internal-chat/index.ts'), 'utf8');
const supabaseConfig = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');

function appContains(pattern) {
  assert.ok(pattern.test(app), 'Expected app HTML to match ' + pattern);
}

test('chat tables are server-only and migrated to tenant-scoped threads', function() {
  assert.match(migration, /create table if not exists public\.spas1_admin_internal_chat_messages/);
  assert.match(migration, /sender_role text not null check \(sender_role in \('platform_admin', 'super_spas1'\)\)/);
  assert.match(migration, /content text not null check \(length\(btrim\(content\)\) between 1 and 2000\)/);
  assert.match(migration, /create table if not exists public\.spas1_admin_internal_chat_reads/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /revoke all on public\.spas1_admin_internal_chat_messages from public, anon, authenticated/);
  assert.match(migration, /revoke all on public\.spas1_admin_internal_chat_reads from public, anon, authenticated/);
  assert.match(migration, /grant select, insert, update, delete on public\.spas1_admin_internal_chat_messages to service_role/);
  assert.match(migration, /spas1_admin_internal_chat_messages_created_idx/);
  assert.match(sppgMigration, /add column if not exists sppg_id uuid references public\.spas1_organizations/);
  assert.match(sppgMigration, /sender_role in \('platform_admin', 'sppg_admin', 'super_spas1'\)/);
  assert.match(sppgMigration, /spas1_admin_internal_chat_messages_thread_created_idx/);
  assert.match(sppgMigration, /primary key \(user_id, sppg_id\)/);
  assert.equal((sppgMigration.match(/having count\(\*\) = 1/g) || []).length, 2);
  assert.match(sppgMigration, /create or replace function public\.spas1_admin_internal_chat_inbox/);
  assert.match(sppgMigration, /grant execute on function public\.spas1_admin_internal_chat_inbox\(uuid\) to service_role/);
});

test('chat Edge Function verifies active SPPG membership, SUPER SPAS1 MFA, and bounded text messages', function() {
  assert.match(supabaseConfig, /\[functions\.admin-internal-chat\]\s+verify_jwt = false/);
  assert.match(edgeFunction, /userClient\.auth\.getUser\(token\)/);
  assert.match(edgeFunction, /metadata\.role === "admin" && metadata\.super_spas1 === true/);
  assert.match(edgeFunction, /metadata\.sppg_id/);
  assert.match(edgeFunction, /\.eq\("sppg_id", claimedSppgId\)/);
  assert.match(edgeFunction, /membership\.status !== "active" \|\| membership\.member_role !== "admin"/);
  assert.match(edgeFunction, /organization\.status !== "active"/);
  assert.match(edgeFunction, /isSuperSpas1MfaSatisfied\(adminClient, user\.id, token\)/);
  assert.match(edgeFunction, /isMfaSatisfied\(adminClient, user\.id, token\)/);
  assert.match(edgeFunction, /action === "listThreads"/);
  assert.match(edgeFunction, /action === "unreadCount"/);
  assert.match(edgeFunction, /action === "list"/);
  assert.match(edgeFunction, /action === "send"/);
  assert.match(edgeFunction, /senderRole = actor\.kind === "sppg_admin" \? "sppg_admin" : "super_spas1"/);
  assert.match(edgeFunction, /`Super Admin SPPG \$\{thread\.sppgName\}`/);
  assert.match(edgeFunction, /content\.length > 2000/);
});

test('both portals expose the private Super Chat inbox, scoped notifications, readable themes, and unread polling', function() {
  assert.ok(deployedApp === app, 'Published app HTML must match the source copy');
  appContains(/id="nav-tab-internal-chat"/);
  appContains(/id="nav-tab-super-spas1-chat"/);
  appContains(/<span>Super Chat<\/span>/);
  appContains(/id="tab-internal-chat"/);
  appContains(/if \(tabId === 'tab-internal-chat' && !hasAdminInternalChatAccess\(\)\)/);
  appContains(/'tab-organization-requests', 'tab-internal-chat'/);
  appContains(/content\.textContent = message\.content \|\| ''/);
  appContains(/action: 'listThreads'/);
  appContains(/Message from ' \+ \(message\.sender_name \|\| 'Super Admin SPPG'\)/);
  appContains(/Message from SUPER SPAS1/);
  appContains(/super-chat-message-bubble\.is-mine/);
  appContains(/super-chat-thread-button\.is-selected/);
  appContains(/text-gray-500, \.text-gray-600, \.text-gray-700, \.text-gray-900/);
  appContains(/window\.setInterval\(pollAdminInternalChat, 15000\)/);
  appContains(/callSupabaseFunction\('admin-internal-chat', \{ action: 'unreadCount' \}\)/);
});
