const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
const deployedApp = fs.readFileSync(path.join(root, 'dist/app/index.html'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/admin_internal_chat_migration.sql'), 'utf8');
const sppgMigration = fs.readFileSync(path.join(root, 'supabase/admin_internal_chat_sppg_migration.sql'), 'utf8');
const presenceMigration = fs.readFileSync(path.join(root, 'supabase/admin_internal_chat_presence_receipts_migration.sql'), 'utf8');
const mediaMigration = fs.readFileSync(path.join(root, 'supabase/admin_internal_chat_media_migration.sql'), 'utf8');
const messageActionsMigration = fs.readFileSync(path.join(root, 'supabase/admin_internal_chat_message_actions_migration.sql'), 'utf8');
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
  assert.match(presenceMigration, /reader_role in \('sppg_admin', 'super_spas1'\)/);
  assert.match(presenceMigration, /create table if not exists public\.spas1_admin_internal_chat_presence/);
  assert.match(presenceMigration, /revoke all on public\.spas1_admin_internal_chat_presence from public, anon, authenticated/);
  assert.match(presenceMigration, /interval '30 days'/);
  assert.match(presenceMigration, /'0 \* \* \* \*'/);
  assert.match(presenceMigration, /drop function if exists public\.spas1_admin_internal_chat_inbox\(uuid\)/);
  assert.doesNotMatch(presenceMigration, /last_content/);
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
  assert.match(edgeFunction, /action === "heartbeat"/);
  assert.match(edgeFunction, /action === "unreadCount"/);
  assert.match(edgeFunction, /action === "list"/);
  assert.match(edgeFunction, /action === "send"/);
  assert.match(edgeFunction, /action === "deleteForMe"/);
  assert.match(edgeFunction, /action === "retractForEveryone"/);
  assert.match(edgeFunction, /2 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(edgeFunction, /senderRole = actor\.kind === "sppg_admin" \? "sppg_admin" : "super_spas1"/);
  assert.match(edgeFunction, /`Super Admin SPPG \$\{thread\.sppgName\}`/);
  assert.match(edgeFunction, /readByRecipient:/);
  assert.match(edgeFunction, /Date\.now\(\) - 60_000/);
  assert.doesNotMatch(edgeFunction, /lastContent: String\(thread\.last_content/);
  assert.match(edgeFunction, /content\.length > 2000/);
});

test('both portals expose the private Super Chat inbox, scoped notifications, readable themes, and unread polling', function() {
  assert.ok(deployedApp === app, 'Published app HTML must match the source copy');
  assert.ok(fs.existsSync(path.join(root, 'assets/super-chat-doodle-wallpaper.jpg')));
  assert.ok(fs.existsSync(path.join(root, 'dist/assets/super-chat-doodle-wallpaper.jpg')));
  appContains(/#adminInternalChatMessages \{[\s\S]*?url\('\/assets\/super-chat-doodle-wallpaper\.jpg'\)/);
  appContains(/id="nav-tab-internal-chat"/);
  appContains(/id="nav-tab-super-spas1-chat"/);
  appContains(/<span>Super Chat<\/span>/);
  appContains(/id="tab-internal-chat"/);
  const superAksesSubnavStart = app.indexOf('<div id="superAksesSubnav"');
  const superAksesSubnavEnd = app.indexOf('</div>', superAksesSubnavStart);
  const superAksesSubnav = app.slice(superAksesSubnavStart, superAksesSubnavEnd);
  assert.doesNotMatch(superAksesSubnav, /id="nav-tab-(?:internal-chat|support-report)"/);
  appContains(/body\.super-spas1-session #view-admin :is\(#nav-tab-support-report, #nav-tab-internal-chat\) \{ display: none !important; \}/);
  appContains(/#view-admin :is\(#nav-tab-support-report, #nav-tab-internal-chat\) \{ font-size: 11px !important; \}/);
  appContains(/id="adminInternalChatCloseButton"[^>]*onclick="closeAdminInternalChatPanel\(\)"[^>]*>[\s\S]*?Tutup Chat/);
  appContains(/id="adminInternalChatOverlay" class="super-chat-overlay hidden" role="dialog" aria-modal="true"/);
  appContains(/\.super-chat-dialog \{ display: flex; width: min\(1120px, 100%\); max-height: min\(92dvh, 900px\)/);
  appContains(/id="adminInternalChatClosedPanel"/);
  appContains(/id="adminInternalChatOpenButton"[^>]*onclick="openAdminInternalChatPanel\(\)"[^>]*>[\s\S]*?Buka Chat/);
  appContains(/function closeAdminInternalChatPanel\(\)/);
  appContains(/function openAdminInternalChatPanel\(\)/);
  appContains(/#superSpas1Group > \.sidebar-link \{ font-size: 11px; \}/);
  appContains(/if \(tabId === 'tab-internal-chat' && !hasAdminInternalChatAccess\(\)\)/);
  appContains(/'tab-organization-requests', 'tab-internal-chat'/);
  appContains(/content\.textContent = message\.content \|\| ''/);
  appContains(/action: 'listThreads'/);
  const loadChat = app.slice(
    app.indexOf('async function loadAdminInternalChat'),
    app.indexOf('function selectAdminInternalChatThread')
  );
  assert.match(loadChat, /let inbox = null;\s*if \(isSuperSpas1\) \{\s*inbox = await/);
  assert.match(loadChat, /targetSppgId = '';/);
  assert.ok(!app.includes('thread.lastContent'), 'Super SPAS1 inbox cards must hide message text');
  appContains(/'Message from Super Admin'/);
  appContains(/presence\.textContent = 'SUPER ADMIN · '/);
  appContains(/const counterpartRole = isSuperSpas1ChatSession\(\) \? 'SUPER ADMIN' : 'SUPER SPAS1'/);
  appContains(/isSuperSpas1ChatSession\(\) \? 'Super Admin' : 'SUPER SPAS1'/);
  appContains(/Message from SUPER SPAS1/);
  appContains(/super-chat-message-bubble\.is-mine/);
  appContains(/super-chat-thread-button\.is-selected/);
  appContains(/thread\.unreadCount > 0\s*\? 'Pesan baru · klik untuk membaca'/);
  appContains(/message\.readByRecipient \? 'Dibaca' : 'Terkirim'/);
  appContains(/action: 'heartbeat'/);
  appContains(/text-gray-500, \.text-gray-600, \.text-gray-700, \.text-gray-900/);
  appContains(/window\.setInterval\(pollAdminInternalChat, 15000\)/);
  appContains(/callSupabaseFunction\('admin-internal-chat', \{ action: 'unreadCount' \}\)/);
  appContains(/!tab\.classList\.contains\('hidden'\) && !adminInternalChatPanelClosed/);
  const selectThread = app.slice(
    app.indexOf('function selectAdminInternalChatThread'),
    app.indexOf('async function refreshAdminInternalChatUnreadCount')
  );
  assert.match(selectThread, /if \(adminInternalChatPanelClosed\) \{\s*openAdminInternalChatPanel\(\);\s*return;\s*\}/);
});

test('chat media migration keeps attachments private and expires chat data through the service Edge Function', function() {
  assert.match(mediaMigration, /message_type text not null default 'text'/);
  assert.match(mediaMigration, /metadata jsonb not null default '\{\}'::jsonb/);
  assert.match(mediaMigration, /is_archived boolean not null default false/);
  assert.match(mediaMigration, /spas1_admin_internal_chat_settings/);
  assert.match(mediaMigration, /spas1_admin_internal_chat_cleanup_secrets/);
  assert.match(mediaMigration, /'spas1-admin-internal-chat'[\s\S]*?false,[\s\S]*?52428800/);
  assert.match(mediaMigration, /net\.http_post/);
  assert.match(mediaMigration, /'0 \* \* \* \*'/);
  assert.match(mediaMigration, /functions\/v1\/admin-internal-chat/);
  assert.doesNotMatch(mediaMigration, /create policy[\s\S]*?storage\.objects/i);
});

test('chat Edge Function bounds and authorizes private media, archives, settings, locations, and export pages', function() {
  assert.match(edgeFunction, /action === "createUpload"/);
  assert.match(edgeFunction, /maxChatAttachmentBytes = 25 \* 1024 \* 1024/);
  assert.match(edgeFunction, /maxChatVoiceBytes = 50 \* 1024 \* 1024/);
  assert.match(edgeFunction, /storedSize !== size \|\| storedSize > maxBytes \|\| storedMimeType !== mimeType/);
  assert.match(edgeFunction, /action === "getAttachmentUrl"/);
  assert.match(edgeFunction, /message\.message_type === "file" \? \{ download: filename \} : undefined/);
  assert.match(edgeFunction, /action === "getGoogleDriveConfig"/);
  assert.match(edgeFunction, /GOOGLE_DRIVE_OAUTH_CLIENT_ID/);
  assert.doesNotMatch(edgeFunction, /\.createSignedUrl\(path as string, 300, \{ download: filename \}\)/);
  assert.match(edgeFunction, /action === "setArchived"/);
  assert.match(edgeFunction, /action === "saveSettings"/);
  assert.match(edgeFunction, /action === "exportPage"/);
  assert.match(edgeFunction, /spas1_admin_internal_chat_visible_messages/);
  assert.match(edgeFunction, /const hasMore = rows\.length > pageSize/);
  assert.match(edgeFunction, /duration > 1800/);
  assert.match(edgeFunction, /sender_id !== user\.id/);
  assert.match(edgeFunction, /expires_at/);
  assert.match(edgeFunction, /token cleanup tidak valid/i);
});

test('message-action migration scopes local deletes per user and preserves retraction tombstones', function() {
  assert.match(messageActionsMigration, /add column if not exists retracted_at timestamptz/);
  assert.match(messageActionsMigration, /spas1_admin_internal_chat_hidden_messages/);
  assert.match(messageActionsMigration, /spas1_admin_internal_chat_hidden_message_idx/);
  assert.match(messageActionsMigration, /primary key \(user_id, message_id\)/);
  assert.match(messageActionsMigration, /on delete cascade/);
  assert.match(messageActionsMigration, /spas1_admin_internal_chat_visible_messages/);
  assert.match(messageActionsMigration, /spas1_admin_internal_chat_unread_count/);
  assert.match(messageActionsMigration, /not exists[\s\S]*hidden\.user_id = p_user_id[\s\S]*hidden\.message_id = message\.id/);
  assert.match(messageActionsMigration, /returns table \(\s*sppg_id uuid,\s*sppg_name text,\s*sppg_status text,\s*last_message_at timestamptz,\s*unread_count bigint/);
  assert.doesNotMatch(messageActionsMigration, /last_content|last_message_id/);
  assert.match(messageActionsMigration, /grant execute on function public\.spas1_admin_internal_chat_visible_messages[\s\S]*to service_role/);
  const retractStart = edgeFunction.indexOf('if (action === "retractForEveryone")');
  const retractEnd = edgeFunction.indexOf('if (action === "getSettings")', retractStart);
  const retractHandler = edgeFunction.slice(retractStart, retractEnd);
  assert.match(retractHandler, /message\.sender_id !== user\.id/);
  assert.match(retractHandler, /message\.retracted_at/);
  assert.match(retractHandler, /\.eq\("sender_id", user\.id\)[\s\S]*\.is\("retracted_at", null\)[\s\S]*\.gte\("created_at"/);
  assert.match(retractHandler, /validChatMediaPath\(attachmentPath, thread\.sppgId, user\.id\)/);
  assert.match(edgeFunction, /\.remove\(\[attachmentPath as string\]\)/);
  assert.match(edgeFunction, /action === "deleteForMe"/);
  assert.match(edgeFunction, /hidden_at: new Date\(\)\.toISOString\(\)/);
});

test('Super Chat includes accessible media, live location, personal settings, archive, and ZIP export controls', function() {
  assert.ok(deployedApp === app, 'Published app HTML must match the source copy');
  appContains(/id="adminInternalChatPhotoInput"[^>]*multiple/);
  appContains(/id="adminInternalChatFileInput"[^>]*multiple/);
  appContains(/id="internalChatAdminBadge" class="[^"]*bg-pink-600/);
  appContains(/id="internalChatSuperSpas1Badge" class="[^"]*bg-pink-600/);
  appContains(/unread\.className = 'min-w-5 rounded-full bg-pink-600/);
  appContains(/id="adminInternalChatNotificationSoundSelect"/);
  appContains(/id="adminInternalChatCustomSoundInput" type="file" accept="audio\/\*"/);
  appContains(/spas1-super-chat-local-settings/);
  appContains(/soundType: 'custom'/);
  appContains(/File audio hingga 5 MB dan 30 detik disimpan hanya di browser\/perangkat ini/);
  appContains(/function playAdminInternalChatNotification\(preview\)/);
  appContains(/await context\.resume\(\)/);
  appContains(/audio\.addEventListener\('error'/);
  appContains(/Durasi file suara maksimal 30 detik/);
  appContains(/Ukuran file suara maksimal 5 MB/);
  appContains(/sendAdminInternalChatLocation\(\)/);
  appContains(/startAdminInternalChatLiveLocation\(\)/);
  appContains(/adminInternalChatLocationPreviewMap/);
  appContains(/https:\/\/www\.openstreetmap\.org\/export\/embed\.html/);
  appContains(/https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/);
  appContains(/Periksa lokasi awal sebelum membagikan lokasi live/);
  appContains(/Hentikan lokasi live/);
  appContains(/toggleAdminInternalChatVoiceRecording\(\)/);
  appContains(/30:00/);
  const composerStart = app.indexOf('<form id="adminInternalChatForm"');
  const composerEnd = app.indexOf('</form>', composerStart);
  const composer = app.slice(composerStart, composerEnd);
  assert.doesNotMatch(composer, /Emoji|adminInternalChatEmojiPicker/);
  appContains(/pasteAdminInternalChatClipboardText\(\)/);
  appContains(/document\.addEventListener\('paste'/);
  appContains(/stageAdminInternalChatPastedImage/);
  appContains(/Gambar tempelan siap ditinjau sebelum dikirim/);
  appContains(/Tarik untuk semua/);
  appContains(/Hapus untuk saya/);
  appContains(/super-chat-online-pulse/);
  appContains(/prefers-reduced-motion: reduce\) \{ \.super-chat-presence\.is-online::before \{ animation: none;/);
  appContains(/toggleAdminInternalChatSettings\(\)/);
  appContains(/toggleAdminInternalChatArchive\(\)/);
  appContains(/exportAdminInternalChat\(\)/);
  appContains(/id="adminInternalChatDriveBackupButton"/);
  appContains(/https:\/\/www\.googleapis\.com\/auth\/drive\.file/);
  appContains(/uploadType=resumable/);
  appContains(/function exportAdminInternalChatToDrive\(\)/);
  appContains(/accessToken = await requestAdminInternalChatGoogleDriveToken\(\)/);
  appContains(/createAdminInternalChatZip/);
  appContains(/adminInternalChatArchivedFilter/);
});
