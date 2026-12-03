const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
const deployedApp = fs.readFileSync(path.join(root, 'dist/app/index.html'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/admin_internal_chat_migration.sql'), 'utf8');
const edgeFunction = fs.readFileSync(path.join(root, 'supabase/functions/admin-internal-chat/index.ts'), 'utf8');
const supabaseConfig = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');

test('internal chat tables are server-only and indexed for recent messages', function() {
  assert.match(migration, /create table if not exists public\.spas1_admin_internal_chat_messages/);
  assert.match(migration, /sender_role text not null check \(sender_role in \('platform_admin', 'super_spas1'\)\)/);
  assert.match(migration, /content text not null check \(length\(btrim\(content\)\) between 1 and 2000\)/);
  assert.match(migration, /create table if not exists public\.spas1_admin_internal_chat_reads/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /revoke all on public\.spas1_admin_internal_chat_messages from public, anon, authenticated/);
  assert.match(migration, /revoke all on public\.spas1_admin_internal_chat_reads from public, anon, authenticated/);
  assert.match(migration, /grant select, insert, update, delete on public\.spas1_admin_internal_chat_messages to service_role/);
  assert.match(migration, /spas1_admin_internal_chat_messages_created_idx/);
});

test('internal chat Edge Function verifies both admin claims, MFA, and bounded text messages', function() {
  assert.match(supabaseConfig, /\[functions\.admin-internal-chat\]\s+verify_jwt = false/);
  assert.match(edgeFunction, /userClient\.auth\.getUser\(token\)/);
  assert.match(edgeFunction, /metadata\.role === "admin" && metadata\.super_spas1 === true/);
  assert.match(edgeFunction, /metadata\.role === "admin" && metadata\.platform_admin === true/);
  assert.match(edgeFunction, /isSuperSpas1MfaSatisfied\(adminClient, user\.id, token\)/);
  assert.match(edgeFunction, /isMfaSatisfied\(adminClient, user\.id, token\)/);
  assert.match(edgeFunction, /action === "unreadCount"/);
  assert.match(edgeFunction, /action === "list"/);
  assert.match(edgeFunction, /action === "send"/);
  assert.match(edgeFunction, /content\.length > 2000/);
});

test('both portals expose a guarded shared chat with text-only safe rendering and unread polling', function() {
  assert.equal(deployedApp, app);
  assert.match(app, /id="nav-tab-internal-chat"[^>]*switchAdminTab\('tab-internal-chat'/);
  assert.match(app, /id="nav-tab-super-spas1-chat"[^>]*switchAdminTab\('tab-internal-chat'/);
  assert.match(app, /id="tab-internal-chat"/);
  assert.match(app, /if \(tabId === 'tab-internal-chat' && !hasAdminInternalChatAccess\(\)\)/);
  assert.match(app, /'tab-organization-requests', 'tab-internal-chat'/);
  assert.match(app, /content\.textContent = message\.content \|\| ''/);
  assert.match(app, /window\.setInterval\(pollAdminInternalChat, 15000\)/);
  assert.match(app, /callSupabaseFunction\('admin-internal-chat', \{ action: 'unreadCount' \}\)/);
});
