const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const sourceHtml = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
const deployedHtml = fs.readFileSync(path.join(root, 'dist/app/index.html'), 'utf8');
const featureScript = fs.readFileSync(path.join(root, 'accounting-features.js'), 'utf8');
const deployedFeatureScript = fs.readFileSync(path.join(root, 'dist/accounting-features.js'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/finance_obligation_folders_manual_payables_migration.sql'), 'utf8');

test('debt and receivable forms support supplier records and persistent folders in source and deploy pages', function() {
  for (const html of [sourceHtml, deployedHtml]) {
    assert.match(html, /id="financePayableForm"[^>]*onsubmit="saveFinancePayable\(event\)"/);
    assert.match(html, /id="financePayableParty"[^>]*required/);
    assert.match(html, /id="financePayableAmount"[^>]*required/);
    assert.match(html, /id="financePayableFolder"/);
    assert.match(html, /id="financeReceivableFolder"/);
    assert.match(html, /id="financeObligationFolderPanel"/);
    assert.match(html, /id="financeObligationFolderForm"[^>]*createFinanceObligationFolder\(event\)/);
    assert.match(html, /id="financeObligationFolderList"/);
    assert.match(html, /<th class="p-3">Folder<\/th>/);
    assert.match(html, /'spas1_finance_obligation_folders'/);
    assert.match(html, /#financePayableForm,#financeReceivableForm,#financeObligationFolderPanel/);
    assert.match(html, /#financeObligationFolderList button/);
  }
  assert.equal(deployedFeatureScript, featureScript);
});

test('migration permits manual supplier payables and stores tenant-bound direction-specific folders', function() {
  assert.match(migration, /create table if not exists public\.spas1_finance_obligation_folders/);
  assert.match(migration, /create unique index if not exists spas1_finance_obligation_folders_name_key[\s\S]*\(sppg_id, direction, lower\(folder_name\)\)/);
  assert.match(migration, /foreign key \(folder_id, sppg_id, direction\)/);
  assert.match(migration, /check \(direction = 'payable' or \(direction = 'receivable' and source_purchase_id is null\)\)/);
  assert.match(migration, /function public\.spas1_create_finance_obligation_folder/);
  assert.match(migration, /function public\.spas1_create_finance_obligation\(/);
  assert.match(migration, /Finance obligation folders tenant admin read/);
  assert.match(migration, /grant execute on function public\.spas1_create_finance_obligation_folder/);
  assert.match(migration, /grant execute on function public\.spas1_create_finance_obligation\(/);
});

test('payable and receivable submissions send their direction and selected folder to Supabase', async function() {
  const calls = [];
  const elements = {
    financePayableSave: { disabled: false },
    financePayableParty: { value: 'Supplier Beras' },
    financePayableDescription: { value: 'Invoice INV-21' },
    financePayableAmount: { value: '250000' },
    financePayableDueDate: { value: '2026-12-10' },
    financePayableFolder: { value: 'folder-payable' },
    financePayableForm: { reset: function() {} },
    financeReceivableSave: { disabled: false },
    financeReceivableParty: { value: 'Pelanggan A' },
    financeReceivableDescription: { value: 'Tagihan katering' },
    financeReceivableAmount: { value: '125000' },
    financeReceivableDueDate: { value: '' },
    financeReceivableFolder: { value: 'folder-receivable' },
    financeReceivableForm: { reset: function() {} }
  };
  const context = {
    document: { getElementById: function(id) { return elements[id]; } },
    supabaseRpc: async function(name, payload) { calls.push({ name: name, payload: payload }); },
    showToast: function() {}
  };
  vm.runInNewContext(featureScript, context);
  context.loadFinanceObligations = async function() {};
  const event = { preventDefault: function() {} };

  await context.saveFinancePayable(event);
  await context.saveFinanceReceivable(event);

  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    {
      name: 'spas1_create_finance_obligation',
      payload: {
        p_direction: 'payable',
        p_party_name: 'Supplier Beras',
        p_description: 'Invoice INV-21',
        p_amount: 250000,
        p_due_date: '2026-12-10',
        p_folder_id: 'folder-payable'
      }
    },
    {
      name: 'spas1_create_finance_obligation',
      payload: {
        p_direction: 'receivable',
        p_party_name: 'Pelanggan A',
        p_description: 'Tagihan katering',
        p_amount: 125000,
        p_due_date: null,
        p_folder_id: 'folder-receivable'
      }
    }
  ]);
});

test('creating a folder stores it remotely and selects it for a matching obligation form', async function() {
  const calls = [];
  const elements = {
    financeObligationFolderSave: { disabled: false },
    financeObligationFolderStatus: { textContent: '' },
    financeObligationFolderDirection: { value: 'receivable' },
    financeObligationFolderName: { value: 'Tagihan katering' },
    financeObligationFolderForm: { reset: function() {} },
    financeReceivableFolder: { value: '' }
  };
  const context = {
    document: { getElementById: function(id) { return elements[id]; } },
    supabaseRpc: async function(name, payload) {
      calls.push({ name: name, payload: payload });
      return { id: 'folder-receivable' };
    },
    showToast: function() {}
  };
  vm.runInNewContext(featureScript, context);
  context.loadFinanceObligations = async function() {};

  await context.createFinanceObligationFolder({ preventDefault: function() {} });

  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{
    name: 'spas1_create_finance_obligation_folder',
    payload: { p_direction: 'receivable', p_folder_name: 'Tagihan katering' }
  }]);
  assert.equal(elements.financeReceivableFolder.value, 'folder-receivable');
  assert.match(elements.financeObligationFolderStatus.textContent, /berhasil disimpan/);
});

test('folder cards filter the table without changing overall debt and receivable balances', function() {
  const elements = {
    financeObligationFolderList: { innerHTML: '' },
    financeObligationFolderStatus: { textContent: '' },
    financePayableFolder: { value: '', innerHTML: '' },
    financeReceivableFolder: { value: '', innerHTML: '' },
    financeObligationRows: { innerHTML: '' },
    financePayablesOutstanding: { textContent: '' },
    financeReceivablesOutstanding: { textContent: '' },
    financeObligationsPending: { textContent: '' }
  };
  const context = {
    document: { getElementById: function(id) { return elements[id] || null; } },
    financeTransactions: [],
    escapeHtml: function(value) { return String(value); },
    showToast: function() {}
  };
  vm.runInNewContext(featureScript, context);
  context.financeObligations = [
    { id: 'pay-1', direction: 'payable', party_name: 'Supplier Beras', description: 'Invoice beras', total_amount: 250000, folder_id: 'folder-payable' },
    { id: 'recv-1', direction: 'receivable', party_name: 'Pelanggan A', description: 'Tagihan katering', total_amount: 125000, folder_id: 'folder-receivable' },
    { id: 'pay-2', direction: 'payable', party_name: 'Supplier Sayur', description: 'Tanpa folder', total_amount: 50000, folder_id: null }
  ];
  context.financeObligationFolders = [
    { id: 'folder-payable', direction: 'payable', folder_name: 'Supplier Beras' },
    { id: 'folder-receivable', direction: 'receivable', folder_name: 'Pelanggan Katering' }
  ];
  context.financeObligationPayments = [];

  context.renderFinanceObligations();
  assert.match(elements.financeObligationFolderList.innerHTML, /Supplier Beras/);
  assert.match(elements.financePayableFolder.innerHTML, /folder-payable/);
  assert.match(elements.financeReceivableFolder.innerHTML, /folder-receivable/);
  assert.match(elements.financeObligationRows.innerHTML, /Supplier Sayur/);
  assert.match(elements.financeObligationRows.innerHTML, /Pelanggan A/);

  context.filterFinanceObligations('folder-payable');

  assert.match(elements.financeObligationRows.innerHTML, /Supplier Beras/);
  assert.doesNotMatch(elements.financeObligationRows.innerHTML, /Pelanggan A|Supplier Sayur/);
  assert.match(elements.financePayablesOutstanding.textContent, /300/);
  assert.match(elements.financeReceivablesOutstanding.textContent, /125/);
});
