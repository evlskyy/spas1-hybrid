function initializeStockOpnameDate() {
  const input = document.getElementById('stockOpnameDate');
  if (input && !input.value) input.value = localDateInputValue();
}

function resetStockOpnameForm() {
  stockOpnameEditingId = '';
  document.getElementById('stockOpnameDate').value = localDateInputValue();
  document.getElementById('stockOpnameNote').value = '';
  stockOpnameRows = [];
  document.getElementById('stockOpnameItems').innerHTML = '<tr><td colspan="6" class="p-5 text-center text-gray-500">Muat item stok untuk memulai opname.</td></tr>';
  document.getElementById('stockOpnameStatus').textContent = 'Form opname baru.';
  document.getElementById('stockOpnameSaveDraft').disabled = false;
  document.getElementById('stockOpnameSubmit').disabled = false;
}

function renderStockOpnameItems(rows) {
  const tbody = document.getElementById('stockOpnameItems');
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="p-5 text-center text-gray-500">Belum ada item stok pada SPPG ini.</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map(function(row) {
    const countValue = row.counted_quantity == null ? '' : String(row.counted_quantity);
    const difference = row.counted_quantity == null ? '—' : Number(row.counted_quantity) - Number(row.expected_quantity);
    const differenceText = row.counted_quantity == null ? '—' : (difference > 0 ? '+' : '') + difference;
    return '<tr class="border-t border-gray-100">' +
      '<td class="p-3 font-semibold">' + escapeHtml(row.item_name) + '</td>' +
      '<td class="p-3">' + escapeHtml(row.category) + '</td>' +
      '<td class="p-3">' + escapeHtml(row.unit) + '</td>' +
      '<td class="p-3">' + escapeHtml(row.expected_quantity) + '</td>' +
      '<td class="p-3"><input type="number" min="0" max="999999999999.999" step="0.001" aria-label="Jumlah fisik ' + escapeHtml(row.item_name) + '" data-opname-item="' + escapeHtml(row.item_id) + '" value="' + escapeHtml(countValue) + '" class="w-28 rounded border border-gray-300 p-2" oninput="updateStockOpnameDifference(this)"></td>' +
      '<td class="p-3 font-bold" data-opname-difference="' + escapeHtml(row.item_id) + '">' + escapeHtml(differenceText) + '</td>' +
    '</tr>';
  }).join('');
}

function updateStockOpnameDifference(input) {
  const row = stockOpnameRows.find(function(item) { return item.item_id === input.dataset.opnameItem; });
  const cell = Array.from(document.querySelectorAll('[data-opname-difference]')).find(function(element) {
    return element.dataset.opnameDifference === input.dataset.opnameItem;
  });
  if (!row || !cell) return;
  if (input.value === '') {
    cell.textContent = '—';
    return;
  }
  const difference = Number(input.value) - Number(row.expected_quantity);
  cell.textContent = (difference > 0 ? '+' : '') + difference;
}

async function fetchAccountingRows(table, query) {
  const pageSize = 500;
  const maximumRows = 50000;
  let offset = 0;
  const rows = [];
  while (offset < maximumRows) {
    const page = await supabaseRequest(table, {
      query: Object.assign({}, query, { limit: String(pageSize), offset: String(offset) })
    });
    if (!Array.isArray(page)) throw new Error('Respons data ' + table + ' tidak valid.');
    rows.push.apply(rows, page);
    if (page.length < pageSize) return rows;
    offset += page.length;
  }
  throw new Error('Data melebihi batas aman pemuatan. Gunakan filter tanggal yang lebih sempit.');
}

async function loadStockOpnameInventory(existingLines) {
  const status = document.getElementById('stockOpnameStatus');
  status.textContent = 'Memuat daftar stok...';
  try {
    const result = await fetchAccountingRows('modul3_stok_logistik', { select: '*', order: '"Nama Item".asc,ID.asc' });
    stockOpnameItems = Array.isArray(result) ? result : [];
    const byId = new Map((existingLines || []).map(function(line) { return [String(line.item_id), line]; }));
    stockOpnameRows = stockOpnameItems.map(function(item) {
      const itemId = String(item.ID);
      const existing = byId.get(itemId);
      return {
        item_id: itemId,
        item_name: String(item['Nama Item'] || ''),
        category: String(item.Kategori || ''),
        unit: String(item.Satuan || ''),
        expected_quantity: existing ? Number(existing.expected_quantity) : Number(item.Stok) || 0,
        counted_quantity: existing ? existing.counted_quantity : null
      };
    }).sort(function(left, right) { return left.item_name.localeCompare(right.item_name, 'id'); });
    renderStockOpnameItems(stockOpnameRows);
    status.textContent = stockOpnameRows.length + ' item dimuat. Isi jumlah fisik setiap item.';
    return stockOpnameRows;
  } catch (error) {
    status.textContent = 'Gagal memuat stok: ' + error.message;
    showToast('❌ Gagal memuat stok untuk opname: ' + error.message);
    throw error;
  }
}

async function saveStockOpname(submit) {
  const status = document.getElementById('stockOpnameStatus');
  const saveButton = document.getElementById(submit ? 'stockOpnameSubmit' : 'stockOpnameSaveDraft');
  if (saveButton.disabled) return;
  try {
    if (!stockOpnameRows.length) await loadStockOpnameInventory();
    const lines = Array.from(document.querySelectorAll('#stockOpnameItems [data-opname-item]')).map(function(input) {
      return { item_id: input.dataset.opnameItem, counted_quantity: input.value === '' ? null : Number(input.value) };
    });
    if (!lines.length) throw new Error('Daftar item stok kosong. Muat ulang item stok.');
    if (submit && lines.some(function(line) { return line.counted_quantity === null || !Number.isFinite(line.counted_quantity); })) {
      throw new Error('Isi jumlah fisik untuk semua item sebelum mengajukan opname.');
    }
    saveButton.disabled = true;
    status.textContent = submit ? 'Mengajukan opname...' : 'Menyimpan draft...';
    const result = await supabaseRpc('spas1_save_stock_opname', {
      p_opname_id: stockOpnameEditingId || null,
      p_opname_date: document.getElementById('stockOpnameDate').value,
      p_note: document.getElementById('stockOpnameNote').value.trim(),
      p_lines: lines,
      p_submit: Boolean(submit)
    });
    stockOpnameEditingId = submit ? '' : result.id;
    status.textContent = submit ? 'Opname berhasil diajukan dan menunggu persetujuan SUPER ADMIN.' : 'Draft opname tersimpan.';
    showToast(submit ? '✅ Opname diajukan untuk persetujuan.' : '✅ Draft opname tersimpan.');
    if (submit) resetStockOpnameForm();
    await loadStockOpnames();
  } catch (error) {
    status.textContent = 'Gagal menyimpan opname: ' + error.message;
    showToast('❌ Gagal menyimpan opname: ' + error.message);
  } finally {
    saveButton.disabled = false;
  }
}

async function loadStockOpnames() {
  const tbody = document.getElementById('stockOpnameRows');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="5" class="p-5 text-center text-gray-500">Memuat riwayat...</td></tr>';
  try {
    const headers = await fetchAccountingRows('spas1_stock_opnames', { select: '*', order: 'opname_date.desc,created_at.desc,id.desc' });
    tbody.innerHTML = headers.length ? headers.map(function(row) {
      const actions = ['draft', 'rejected'].includes(row.status)
        ? '<button type="button" class="mr-1 rounded bg-slate-600 px-2 py-1 text-white" onclick="editStockOpname(\'' + escapeHtml(row.id) + '\')">Lanjutkan</button>'
        : '';
      const review = row.status === 'pending'
        ? '<button type="button" class="mr-1 rounded bg-emerald-600 px-2 py-1 text-white" onclick="approveStockOpname(\'' + escapeHtml(row.id) + '\')">Setujui</button><button type="button" class="rounded bg-rose-600 px-2 py-1 text-white" onclick="rejectStockOpname(\'' + escapeHtml(row.id) + '\')">Tolak</button>'
        : '';
      return '<tr class="border-t border-gray-100"><td class="p-3">' + escapeHtml(row.opname_date) + '</td>' +
        '<td class="p-3">' + escapeHtml(String(row.created_at || '').slice(0, 10)) + '</td>' +
        '<td class="p-3 font-bold">' + escapeHtml(stockOpnameStatusLabel(row.status)) + '</td>' +
        '<td class="max-w-xs truncate p-3" title="' + escapeHtml(row.note || row.rejection_reason || '') + '">' + escapeHtml(row.rejection_reason || row.note || '—') + '</td>' +
        '<td class="p-3"><button type="button" class="mr-1 rounded border border-gray-300 px-2 py-1" onclick="showStockOpnameDetails(\'' + escapeHtml(row.id) + '\')">Detail</button>' + actions + review + '</td></tr>';
    }).join('') : '<tr><td colspan="5" class="p-5 text-center text-gray-500">Belum ada riwayat opname.</td></tr>';
  } catch (error) {
    tbody.innerHTML = '<tr><td colspan="5" class="p-5 text-center text-rose-700">Gagal memuat opname: ' + escapeHtml(error.message) + '</td></tr>';
    showToast('❌ Gagal memuat riwayat opname: ' + error.message);
  }
}

function stockOpnameStatusLabel(status) {
  return { draft: 'Draft', pending: 'Menunggu persetujuan', approved: 'Disetujui', rejected: 'Ditolak' }[status] || status;
}

async function editStockOpname(id) {
  try {
    const results = await Promise.all([
      supabaseRequest('spas1_stock_opnames', { query: { select: '*', id: 'eq.' + id, limit: '1' } }),
      supabaseRequest('spas1_stock_opname_lines', { query: { select: '*', opname_id: 'eq.' + id, order: 'item_name.asc' } })
    ]);
    const opname = Array.isArray(results[0]) ? results[0][0] : null;
    if (!opname || !['draft', 'rejected'].includes(opname.status)) throw new Error('Opname tidak dapat dilanjutkan.');
    stockOpnameEditingId = opname.id;
    document.getElementById('stockOpnameDate').value = opname.opname_date;
    document.getElementById('stockOpnameNote').value = opname.note || '';
    await loadStockOpnameInventory(Array.isArray(results[1]) ? results[1] : []);
    document.getElementById('stockOpnameStatus').textContent = 'Melanjutkan draft opname ' + opname.opname_date + '.';
    document.getElementById('stockOpnameItems').scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (error) {
    showToast('❌ Gagal membuka opname: ' + error.message);
  }
}

async function showStockOpnameDetails(id) {
  const detail = document.getElementById('stockOpnameDetail');
  detail.classList.remove('hidden');
  detail.textContent = 'Memuat rincian opname...';
  try {
    const rows = await supabaseRequest('spas1_stock_opname_lines', { query: { select: '*', opname_id: 'eq.' + id, order: 'item_name.asc' } });
    detail.innerHTML = '<h4 class="mb-2 font-bold">Rincian Opname</h4><div class="overflow-x-auto"><table class="w-full min-w-[600px] text-left text-xs"><thead><tr><th class="p-2">Item</th><th class="p-2">Sistem</th><th class="p-2">Fisik</th><th class="p-2">Selisih</th></tr></thead><tbody>' +
      (Array.isArray(rows) ? rows : []).map(function(row) {
        const difference = row.difference == null ? 'Belum dihitung' : (Number(row.difference) > 0 ? '+' : '') + row.difference;
        return '<tr class="border-t"><td class="p-2">' + escapeHtml(row.item_name) + '</td><td class="p-2">' + escapeHtml(row.expected_quantity) + ' ' + escapeHtml(row.unit) + '</td><td class="p-2">' + escapeHtml(row.counted_quantity == null ? '—' : row.counted_quantity) + '</td><td class="p-2">' + escapeHtml(difference) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  } catch (error) {
    detail.textContent = 'Gagal memuat detail: ' + error.message;
  }
}

async function approveStockOpname(id) {
  if (!window.confirm('Setujui opname ini dan terapkan semua selisih ke stok?')) return;
  try {
    const result = await supabaseRpc('spas1_approve_stock_opname', { p_opname_id: id });
    showToast('✅ Opname disetujui. ' + Number(result.adjustments || 0) + ' penyesuaian stok dicatat.');
    await Promise.all([loadStockOpnames(), loadStockMovements()]);
  } catch (error) {
    showToast('❌ Gagal menyetujui opname: ' + error.message);
  }
}

async function rejectStockOpname(id) {
  const reason = window.prompt('Alasan penolakan opname:');
  if (reason === null) return;
  try {
    await supabaseRpc('spas1_reject_stock_opname', { p_opname_id: id, p_reason: reason.trim() });
    showToast('✅ Opname ditolak dengan alasan tercatat.');
    await loadStockOpnames();
  } catch (error) {
    showToast('❌ Gagal menolak opname: ' + error.message);
  }
}

function initializeFinanceDate() {
  const date = document.getElementById('financeTransactionDate');
  if (date && !date.value) date.value = localDateInputValue();
  const from = document.getElementById('financeFilterFrom');
  const to = document.getElementById('financeFilterTo');
  if (from && !from.value) from.value = new Date(new Date().getFullYear(), 0, 1).toISOString().slice(0, 10);
  if (to && !to.value) to.value = localDateInputValue();
}

function formatFinanceMoney(value) {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 2 }).format(Number(value) || 0);
}

function financeTypeLabel(type) {
  return { saldo_awal: 'Saldo Awal', pemasukan: 'Pemasukan', pengeluaran: 'Pengeluaran' }[type] || type;
}

function financeStatusLabel(status) {
  return { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak' }[status] || status;
}

var financeObligations = [];
var financeObligationPayments = [];
var financeObligationFolders = [];
var financeObligationFolderFilter = 'all';

function financeTransactionDelta(row) {
  const amount = Math.round(Number(row.amount || 0) * 100);
  if (row.transaction_type === 'pengeluaran') return -amount;
  return amount;
}

function getFinanceLedgerRows() {
  let balanceCents = 0;
  return financeTransactions.filter(function(row) { return row.status === 'approved'; })
    .slice()
    .sort(function(left, right) {
      return String(left.transaction_date).localeCompare(String(right.transaction_date)) ||
        String(left.created_at || '').localeCompare(String(right.created_at || '')) ||
        String(left.id || '').localeCompare(String(right.id || ''));
    })
    .map(function(row) {
      balanceCents += financeTransactionDelta(row);
      return { transaction: row, change: financeTransactionDelta(row) / 100, balance: balanceCents / 100 };
    });
}

function renderFinanceLedger() {
  const tbody = document.getElementById('financeLedgerRows');
  if (!tbody) return;
  const rows = getFinanceLedgerRows();
  tbody.innerHTML = rows.length ? rows.map(function(entry) {
    const row = entry.transaction;
    return '<tr class="border-t border-gray-100"><td class="whitespace-nowrap p-3">' + escapeHtml(row.transaction_date) + '</td>' +
      '<td class="p-3">' + escapeHtml(row.description) + '</td>' +
      '<td class="p-3">' + escapeHtml(financeTypeLabel(row.transaction_type)) + '</td>' +
      '<td class="whitespace-nowrap p-3 ' + (entry.change < 0 ? 'text-rose-700' : 'text-emerald-700') + '">' +
      escapeHtml(formatFinanceMoney(entry.change)) + '</td>' +
      '<td class="whitespace-nowrap p-3 font-bold">' + escapeHtml(formatFinanceMoney(entry.balance)) + '</td></tr>';
  }).join('') : '<tr><td colspan="5" class="p-4 text-center text-gray-500">Belum ada transaksi disetujui untuk dirinci.</td></tr>';
}

function getFinanceObligationAmounts(obligation, transactionById) {
  const transactions = transactionById || new Map(financeTransactions.map(function(row) { return [String(row.id), row]; }));
  let approvedCents = 0;
  let pendingCents = 0;
  financeObligationPayments.forEach(function(payment) {
    if (String(payment.obligation_id) !== String(obligation.id)) return;
    const transaction = transactions.get(String(payment.finance_transaction_id));
    if (!transaction) return;
    const amountCents = Math.round(Number(payment.amount || 0) * 100);
    if (transaction.status === 'approved') approvedCents += amountCents;
    if (transaction.status === 'pending') pendingCents += amountCents;
  });
  const totalCents = Math.round(Number(obligation.total_amount || 0) * 100);
  return {
    approved: approvedCents / 100,
    pending: pendingCents / 100,
    outstanding: Math.max(0, totalCents - approvedCents) / 100,
    available: Math.max(0, totalCents - approvedCents - pendingCents) / 100
  };
}

function financeObligationStatusLabel(obligation, amounts) {
  if (obligation.status === 'cancelled') return 'Dibatalkan';
  if (amounts.outstanding <= 0) return 'Lunas';
  if (amounts.pending > 0) return 'Menunggu persetujuan';
  if (obligation.due_date && obligation.due_date < localDateInputValue()) return 'Jatuh tempo';
  if (amounts.approved > 0) return 'Cicilan';
  return 'Belum dibayar';
}

function renderFinanceObligationFolders() {
  const folderList = document.getElementById('financeObligationFolderList');
  const folderStatus = document.getElementById('financeObligationFolderStatus');
  const transactionById = new Map(financeTransactions.map(function(row) { return [String(row.id), row]; }));
  const updateFolderSelect = function(selectId, direction) {
    const select = document.getElementById(selectId);
    if (!select) return;
    const selectedFolderId = select.value;
    const availableFolders = financeObligationFolders.filter(function(folder) {
      return folder.direction === direction;
    });
    select.innerHTML = '<option value="">Tanpa folder</option>' + availableFolders.map(function(folder) {
      return '<option value="' + escapeHtml(folder.id) + '">' + escapeHtml(folder.folder_name) + '</option>';
    }).join('');
    if (availableFolders.some(function(folder) { return String(folder.id) === selectedFolderId; })) {
      select.value = selectedFolderId;
    }
  };
  updateFolderSelect('financePayableFolder', 'payable');
  updateFolderSelect('financeReceivableFolder', 'receivable');

  if (!['all', 'unassigned'].includes(financeObligationFolderFilter) &&
      !financeObligationFolders.some(function(folder) { return String(folder.id) === financeObligationFolderFilter; })) {
    financeObligationFolderFilter = 'all';
  }
  if (folderStatus) {
    folderStatus.textContent = financeObligationFolders.length
      ? financeObligationFolders.length + ' folder tersimpan untuk SPPG ini.'
      : 'Belum ada folder. Buat folder untuk mulai mengelompokkan Hutang Supplier atau Piutang.';
  }
  if (!folderList) return;

  const renderFolderCard = function(filter, title, detail) {
    return '<button type="button" class="rounded-lg border border-gray-200 bg-gray-50 p-3 text-left hover:border-emerald-500" ' +
      'data-folder-filter="' + escapeHtml(filter) + '" aria-pressed="' + (financeObligationFolderFilter === filter) +
      '" onclick="filterFinanceObligations(this.dataset.folderFilter)"><span class="block font-bold text-gray-800">' +
      escapeHtml(title) + '</span><span class="mt-1 block text-xs text-gray-500">' + escapeHtml(detail) + '</span></button>';
  };
  const allAmounts = financeObligations.reduce(function(total, obligation) {
    const amounts = getFinanceObligationAmounts(obligation, transactionById);
    total.count += 1;
    total.outstanding += amounts.outstanding;
    return total;
  }, { count: 0, outstanding: 0 });
  const cards = [
    renderFolderCard('all', 'Semua catatan', allAmounts.count + ' catatan · sisa ' + formatFinanceMoney(allAmounts.outstanding))
  ];
  const unassigned = financeObligations.filter(function(obligation) { return !obligation.folder_id; });
  const unassignedOutstanding = unassigned.reduce(function(total, obligation) {
    return total + getFinanceObligationAmounts(obligation, transactionById).outstanding;
  }, 0);
  cards.push(renderFolderCard(
    'unassigned',
    'Tanpa folder',
    unassigned.length + ' catatan · sisa ' + formatFinanceMoney(unassignedOutstanding)
  ));
  financeObligationFolders.forEach(function(folder) {
    const folderObligations = financeObligations.filter(function(obligation) {
      return String(obligation.folder_id || '') === String(folder.id);
    });
    const outstanding = folderObligations.reduce(function(total, obligation) {
      return total + getFinanceObligationAmounts(obligation, transactionById).outstanding;
    }, 0);
    const directionLabel = folder.direction === 'payable' ? 'Hutang Supplier' : 'Piutang';
    cards.push(renderFolderCard(
      String(folder.id),
      '📁 ' + folder.folder_name,
      directionLabel + ' · ' + folderObligations.length + ' catatan · sisa ' + formatFinanceMoney(outstanding)
    ));
  });
  folderList.innerHTML = cards.join('');
}

function filterFinanceObligations(filter) {
  const selectedFilter = String(filter || 'all');
  if (!['all', 'unassigned'].includes(selectedFilter) &&
      !financeObligationFolders.some(function(folder) { return String(folder.id) === selectedFilter; })) {
    showToast('❌ Folder Hutang/Piutang tidak ditemukan.');
    return;
  }
  financeObligationFolderFilter = selectedFilter;
  renderFinanceObligations();
}

function renderFinanceObligations() {
  const tbody = document.getElementById('financeObligationRows');
  if (!tbody) return;
  renderFinanceObligationFolders();
  let payablesCents = 0;
  let receivablesCents = 0;
  let pendingCents = 0;
  const transactionById = new Map(financeTransactions.map(function(row) { return [String(row.id), row]; }));
  financeObligations.forEach(function(obligation) {
    const amounts = getFinanceObligationAmounts(obligation, transactionById);
    if (obligation.direction === 'payable') payablesCents += Math.round(amounts.outstanding * 100);
    else receivablesCents += Math.round(amounts.outstanding * 100);
    pendingCents += Math.round(amounts.pending * 100);
  });
  const visibleObligations = financeObligations.filter(function(obligation) {
    if (financeObligationFolderFilter === 'unassigned') return !obligation.folder_id;
    if (financeObligationFolderFilter === 'all') return true;
    return String(obligation.folder_id || '') === financeObligationFolderFilter;
  });
  const rows = visibleObligations.map(function(obligation) {
    const amounts = getFinanceObligationAmounts(obligation, transactionById);
    const history = financeObligationPayments
      .filter(function(payment) { return String(payment.obligation_id) === String(obligation.id); })
      .sort(function(left, right) { return String(left.created_at || '').localeCompare(String(right.created_at || '')); })
      .map(function(payment) {
        const transaction = transactionById.get(String(payment.finance_transaction_id));
        if (!transaction) return '';
        const receipt = transaction.receipt_path
          ? ' · <button type="button" class="text-indigo-700 underline" data-receipt-path="' +
            escapeHtml(transaction.receipt_path) + '" onclick="openFinanceReceipt(this)">Bukti</button>'
          : '';
        return '<li>' + escapeHtml(transaction.transaction_date) + ' · ' +
          escapeHtml(formatFinanceMoney(payment.amount)) + ' · ' +
          escapeHtml(financeStatusLabel(transaction.status)) +
          (transaction.payment_method ? ' · ' + escapeHtml(transaction.payment_method) : '') +
          (transaction.reference ? ' · ' + escapeHtml(transaction.reference) : '') +
          receipt + '</li>';
      }).filter(Boolean);
    const historyMarkup = '<details class="mt-1"><summary class="cursor-pointer text-indigo-700">Riwayat pembayaran (' +
      history.length + ')</summary><ul class="mt-1 space-y-1">' +
      (history.length ? history.join('') : '<li>Belum ada pembayaran atau penerimaan.</li>') + '</ul></details>';
    const typeLabel = obligation.direction === 'payable' ? 'Hutang' : 'Piutang';
    const action = amounts.available > 0 && obligation.status !== 'cancelled'
      ? '<button type="button" class="rounded bg-indigo-700 px-3 py-2 font-bold text-white" onclick="beginFinanceObligationPayment(\'' +
        escapeHtml(obligation.id) + '\')">' + (obligation.direction === 'payable' ? 'Catat Pembayaran' : 'Catat Penerimaan') + '</button>'
      : amounts.pending > 0 ? '<span class="text-violet-700">Menunggu persetujuan</span>' : '—';
    const folder = financeObligationFolders.find(function(entry) {
      return String(entry.id) === String(obligation.folder_id || '');
    });
    return '<tr class="border-t border-gray-100"><td class="p-3 font-bold">' + typeLabel + '</td>' +
      '<td class="p-3"><strong>' + escapeHtml(obligation.party_name) + '</strong><div>' + escapeHtml(obligation.description) + '</div>' +
      (obligation.source_purchase_id ? '<div class="font-mono text-[10px] text-gray-500">Nota: ' + escapeHtml(obligation.source_purchase_id) + '</div>' : '') +
      historyMarkup + '</td>' +
      '<td class="p-3">' + escapeHtml(folder ? folder.folder_name : (obligation.folder_id ? 'Folder tidak tersedia' : 'Tanpa folder')) + '</td>' +
      '<td class="whitespace-nowrap p-3">' + escapeHtml(obligation.due_date || '—') + '</td>' +
      '<td class="whitespace-nowrap p-3">' + escapeHtml(formatFinanceMoney(obligation.total_amount)) + '</td>' +
      '<td class="whitespace-nowrap p-3">' + escapeHtml(formatFinanceMoney(amounts.approved)) + '</td>' +
      '<td class="whitespace-nowrap p-3">' + escapeHtml(formatFinanceMoney(amounts.pending)) + '</td>' +
      '<td class="whitespace-nowrap p-3 font-bold">' + escapeHtml(formatFinanceMoney(amounts.outstanding)) + '</td>' +
      '<td class="p-3">' + escapeHtml(financeObligationStatusLabel(obligation, amounts)) + '</td>' +
      '<td class="p-3">' + action + '</td></tr>';
  });
  tbody.innerHTML = rows.length
    ? rows.join('')
    : '<tr><td colspan="10" class="p-4 text-center text-gray-500">' +
      (financeObligationFolderFilter === 'all' ? 'Belum ada Hutang atau Piutang.' : 'Folder ini belum memiliki catatan Hutang atau Piutang.') +
      '</td></tr>';
  const payables = document.getElementById('financePayablesOutstanding');
  const receivables = document.getElementById('financeReceivablesOutstanding');
  const pending = document.getElementById('financeObligationsPending');
  if (payables) payables.textContent = formatFinanceMoney(payablesCents / 100);
  if (receivables) receivables.textContent = formatFinanceMoney(receivablesCents / 100);
  if (pending) pending.textContent = formatFinanceMoney(pendingCents / 100);
}

async function loadFinanceObligations(refreshTransactions) {
  const status = document.getElementById('financeObligationsStatus');
  const tbody = document.getElementById('financeObligationRows');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="10" class="p-4 text-center text-gray-500">Memuat Hutang dan Piutang...</td></tr>';
  try {
    if (refreshTransactions !== false) await loadFinanceTransactions();
    const results = await Promise.all([
      fetchAccountingRows('spas1_finance_obligations', { select: '*', order: 'created_at.desc,id.desc' }),
      fetchAccountingRows('spas1_finance_obligation_payments', { select: '*', order: 'created_at.desc,id.desc' }),
      fetchAccountingRows('spas1_finance_obligation_folders', { select: '*', order: 'direction.asc,folder_name.asc' })
    ]);
    financeObligations = results[0];
    financeObligationPayments = results[1];
    financeObligationFolders = results[2];
    renderFinanceObligations();
    status.textContent = financeObligations.length + ' catatan Hutang/Piutang dimuat. Transaksi pembayarannya tetap menunggu persetujuan SUPER ADMIN.';
  } catch (error) {
    tbody.innerHTML = '<tr><td colspan="10" class="p-4 text-center text-rose-700">Gagal memuat Hutang/Piutang: ' + escapeHtml(error.message) + '</td></tr>';
    status.textContent = 'Pastikan finance_obligation_folders_manual_payables_migration.sql sudah diterapkan setelah migrasi keuangan dan pembelian.';
    showToast('❌ Gagal memuat Hutang/Piutang: ' + error.message);
  }
}

async function saveFinancePayable(event) {
  event.preventDefault();
  const button = document.getElementById('financePayableSave');
  if (button.disabled) return;
  button.disabled = true;
  try {
    const partyName = document.getElementById('financePayableParty').value.trim();
    const description = document.getElementById('financePayableDescription').value.trim();
    const amount = Number(document.getElementById('financePayableAmount').value);
    if (!partyName || partyName.length > 160 || !description || description.length > 500 ||
        !Number.isFinite(amount) || amount <= 0 || amount > 999999999999.99) {
      throw new Error('Nama supplier, keterangan, dan nilai Hutang harus valid.');
    }
    await supabaseRpc('spas1_create_finance_obligation', {
      p_direction: 'payable',
      p_party_name: partyName,
      p_description: description,
      p_amount: amount,
      p_due_date: document.getElementById('financePayableDueDate').value || null,
      p_folder_id: document.getElementById('financePayableFolder').value || null
    });
    document.getElementById('financePayableForm').reset();
    showToast('✅ Hutang Supplier dicatat. Pembayaran mengubah saldo setelah disetujui.');
    await loadFinanceObligations();
  } catch (error) {
    showToast('❌ Gagal mencatat Hutang Supplier: ' + error.message);
  } finally {
    button.disabled = false;
  }
}

async function saveFinanceReceivable(event) {
  event.preventDefault();
  const button = document.getElementById('financeReceivableSave');
  if (button.disabled) return;
  button.disabled = true;
  try {
    const partyName = document.getElementById('financeReceivableParty').value.trim();
    const description = document.getElementById('financeReceivableDescription').value.trim();
    const amount = Number(document.getElementById('financeReceivableAmount').value);
    if (!partyName || partyName.length > 160 || !description || description.length > 500 ||
        !Number.isFinite(amount) || amount <= 0 || amount > 999999999999.99) {
      throw new Error('Nama pihak, keterangan, dan nilai Piutang harus valid.');
    }
    await supabaseRpc('spas1_create_finance_obligation', {
      p_direction: 'receivable',
      p_party_name: partyName,
      p_description: description,
      p_amount: amount,
      p_due_date: document.getElementById('financeReceivableDueDate').value || null,
      p_folder_id: document.getElementById('financeReceivableFolder').value || null
    });
    document.getElementById('financeReceivableForm').reset();
    showToast('✅ Piutang dicatat. Saldo bertambah setelah penerimaan dan persetujuan.');
    await loadFinanceObligations();
  } catch (error) {
    showToast('❌ Gagal mencatat Piutang: ' + error.message);
  } finally {
    button.disabled = false;
  }
}

async function createFinanceObligationFolder(event) {
  event.preventDefault();
  const button = document.getElementById('financeObligationFolderSave');
  const status = document.getElementById('financeObligationFolderStatus');
  if (button.disabled) return;
  button.disabled = true;
  try {
    const direction = document.getElementById('financeObligationFolderDirection').value;
    const folderName = document.getElementById('financeObligationFolderName').value.trim();
    if (!['payable', 'receivable'].includes(direction) || !folderName || folderName.length > 80) {
      throw new Error('Pilih jenis dan masukkan nama folder maksimal 80 karakter.');
    }
    const folder = await supabaseRpc('spas1_create_finance_obligation_folder', {
      p_direction: direction,
      p_folder_name: folderName
    });
    if (!folder || !folder.id) throw new Error('Respons folder dari server tidak valid.');
    document.getElementById('financeObligationFolderForm').reset();
    await loadFinanceObligations(false);
    document.getElementById(direction === 'payable' ? 'financePayableFolder' : 'financeReceivableFolder').value = folder.id;
    if (status) status.textContent = 'Folder "' + folderName + '" berhasil disimpan untuk SPPG ini.';
    showToast('✅ Folder berhasil dibuat.');
  } catch (error) {
    if (status) status.textContent = 'Gagal membuat folder: ' + error.message;
    showToast('❌ Gagal membuat folder: ' + error.message);
  } finally {
    button.disabled = false;
  }
}

function beginFinanceObligationPayment(id) {
  const obligation = financeObligations.find(function(row) { return String(row.id) === String(id); });
  if (!obligation) {
    showToast('❌ Hutang/Piutang tidak ditemukan.');
    return;
  }
  const amounts = getFinanceObligationAmounts(obligation);
  if (amounts.available <= 0) {
    showToast('Pembayaran penuh sudah diajukan atau kewajiban telah lunas.');
    return;
  }
  const form = document.getElementById('financeObligationPaymentForm');
  document.getElementById('financeObligationPaymentId').value = obligation.id;
  document.getElementById('financeObligationPaymentDate').value = localDateInputValue();
  const amountInput = document.getElementById('financeObligationPaymentAmount');
  amountInput.max = amounts.available.toFixed(2);
  amountInput.value = amounts.available.toFixed(2);
  document.getElementById('financeObligationPaymentMethod').value = '';
  document.getElementById('financeObligationPaymentReference').value = '';
  document.getElementById('financeObligationPaymentReceipt').value = '';
  document.getElementById('financeObligationPaymentTitle').textContent =
    obligation.direction === 'payable' ? 'Catat Pembayaran Hutang' : 'Catat Penerimaan Piutang';
  document.getElementById('financeObligationPaymentContext').textContent =
    obligation.party_name + ' · sisa yang dapat diajukan ' + formatFinanceMoney(amounts.available) +
    '. Nominal yang diajukan belum mengubah saldo sampai disetujui.';
  form.classList.remove('hidden');
  form.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function cancelFinanceObligationPayment() {
  const form = document.getElementById('financeObligationPaymentForm');
  form.reset();
  form.classList.add('hidden');
  document.getElementById('financeObligationPaymentId').value = '';
}

async function saveFinanceObligationPayment(event) {
  event.preventDefault();
  const button = document.getElementById('financeObligationPaymentSave');
  if (button.disabled) return;
  button.disabled = true;
  let uploadedPath = '';
  try {
    const file = document.getElementById('financeObligationPaymentReceipt').files[0];
    if (!file) throw new Error('Foto bukti wajib dipilih.');
    uploadedPath = await uploadFinanceReceipt(file);
    await supabaseRpc('spas1_record_finance_obligation_payment', {
      p_obligation_id: document.getElementById('financeObligationPaymentId').value,
      p_transaction_date: document.getElementById('financeObligationPaymentDate').value,
      p_amount: Number(document.getElementById('financeObligationPaymentAmount').value),
      p_payment_method: document.getElementById('financeObligationPaymentMethod').value.trim(),
      p_reference: document.getElementById('financeObligationPaymentReference').value.trim(),
      p_receipt_path: uploadedPath
    });
    cancelFinanceObligationPayment();
    showToast('✅ Pembayaran/penerimaan diajukan; saldo berubah setelah SUPER ADMIN menyetujui.');
    await loadFinanceObligations();
  } catch (error) {
    const receiptWarning = uploadedPath
      ? ' Bukti diunggah tetapi tidak tertaut; hapus file tersebut dari bucket privat spas1-finance bila transaksi tidak berhasil disimpan.'
      : '';
    showToast('❌ Gagal mencatat pembayaran/penerimaan: ' + error.message + receiptWarning);
  } finally {
    button.disabled = false;
  }
}

function getFilteredFinanceTransactions() {
  const from = document.getElementById('financeFilterFrom').value;
  const to = document.getElementById('financeFilterTo').value;
  const type = document.getElementById('financeFilterType').value;
  const status = document.getElementById('financeFilterStatus').value;
  return financeTransactions.filter(function(row) {
    return (!from || row.transaction_date >= from) && (!to || row.transaction_date <= to) &&
      (!type || row.transaction_type === type) && (!status || row.status === status);
  });
}

async function loadFinanceTransactions() {
  const tbody = document.getElementById('financeTransactionRows');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="9" class="p-5 text-center text-gray-500">Memuat transaksi...</td></tr>';
  try {
    const rows = await fetchAccountingRows('spas1_finance_transactions', { select: '*', order: 'transaction_date.desc,created_at.desc,id.desc' });
    financeTransactions = Array.isArray(rows) ? rows : [];
    const approved = financeTransactions.filter(function(row) { return row.status === 'approved'; });
    const openingBalance = approved.filter(function(row) { return row.transaction_type === 'saldo_awal'; })
      .reduce(function(total, row) { return total + Number(row.amount || 0); }, 0);
    const income = approved.filter(function(row) { return row.transaction_type === 'pemasukan'; })
      .reduce(function(total, row) { return total + Number(row.amount || 0); }, 0);
    const expense = approved.filter(function(row) { return row.transaction_type === 'pengeluaran'; })
      .reduce(function(total, row) { return total + Number(row.amount || 0); }, 0);
    document.getElementById('financeCurrentBalance').textContent = formatFinanceMoney(openingBalance + income - expense);
    document.getElementById('financeOpeningBalance').textContent = formatFinanceMoney(openingBalance);
    document.getElementById('financeTotalIncome').textContent = formatFinanceMoney(income);
    document.getElementById('financeTotalExpense').textContent = formatFinanceMoney(expense);
    renderFinanceTransactions();
    renderFinanceLedger();
    document.getElementById('financeStatus').textContent = financeTransactions.length + ' transaksi dimuat. Pengeluaran hanya dapat disetujui jika saldo mencukupi.';
  } catch (error) {
    tbody.innerHTML = '<tr><td colspan="9" class="p-5 text-center text-rose-700">Gagal memuat transaksi: ' + escapeHtml(error.message) + '</td></tr>';
    document.getElementById('financeStatus').textContent = 'Jalankan accounting_inventory_finance_migration.sql di Supabase jika tabel belum tersedia.';
    showToast('❌ Gagal memuat transaksi keuangan: ' + error.message);
  }
}

function renderFinanceTransactions() {
  const tbody = document.getElementById('financeTransactionRows');
  const rows = getFilteredFinanceTransactions();
  tbody.innerHTML = rows.length ? rows.map(function(row) {
    const receipt = row.receipt_path
      ? '<button type="button" class="text-indigo-700 underline" data-receipt-path="' + escapeHtml(row.receipt_path) + '" onclick="openFinanceReceipt(this)">Lihat foto</button>'
      : '—';
    const review = row.status === 'pending'
      ? '<button type="button" class="finance-action-button finance-action-approve" onclick="approveFinanceTransaction(\'' + escapeHtml(row.id) + '\')">Setujui</button><button type="button" class="finance-action-button finance-action-reject" onclick="rejectFinanceTransaction(\'' + escapeHtml(row.id) + '\')">Tolak</button>'
      : '';
    const linked = Boolean(row.source_purchase_id || row.source_obligation_id);
    const maintenance = linked
      ? '<span class="col-span-2 text-center text-[10px] text-gray-500">Kelola melalui nota atau Hutang/Piutang</span>'
      : '<button type="button" class="finance-action-button finance-action-edit" onclick="editFinanceTransaction(\'' + escapeHtml(row.id) + '\')">Edit</button><button type="button" class="finance-action-button finance-action-delete" onclick="deleteFinanceTransaction(\'' + escapeHtml(row.id) + '\')">Hapus</button>';
    return '<tr class="border-t border-gray-100"><td class="p-3">' + escapeHtml(row.transaction_date) + '</td>' +
      '<td class="p-3">' + escapeHtml(financeTypeLabel(row.transaction_type)) + '</td>' +
      '<td class="p-3">' + escapeHtml(row.category) + '</td>' +
      '<td class="finance-description-cell p-3">' + escapeHtml(row.description) + '</td>' +
      '<td class="whitespace-nowrap p-3 font-bold">' + escapeHtml(formatFinanceMoney(row.amount)) + '</td>' +
      '<td class="p-3">' + escapeHtml(row.payment_method) + '</td>' +
      '<td class="p-3">' + escapeHtml(row.reference || '—') + '<div>' + receipt + '</div></td>' +
      '<td class="p-3">' + escapeHtml(financeStatusLabel(row.status)) + (row.rejection_reason ? '<div class="text-rose-700">' + escapeHtml(row.rejection_reason) + '</div>' : '') + '</td>' +
      '<td class="finance-actions-cell p-3 no-print"><div class="finance-action-grid">' + review + maintenance + '</div></td></tr>';
  }).join('') : '<tr><td colspan="9" class="p-5 text-center text-gray-500">Tidak ada transaksi sesuai filter.</td></tr>';
}

async function loadFinanceAudit() {
  const tbody = document.getElementById('financeAuditRows');
  const status = document.getElementById('financeAuditStatus');
  tbody.innerHTML = '<tr><td colspan="5" class="p-4 text-center text-gray-500">Memuat audit...</td></tr>';
  try {
    const rows = await fetchAccountingRows('spas1_finance_transaction_audit', {
      select: 'id,transaction_id,action,before_data,after_data,changed_at,changed_by',
      order: 'changed_at.desc,id.desc'
    });
    tbody.innerHTML = rows.length ? rows.map(function(row) {
      const details = JSON.stringify({ sebelum: row.before_data, sesudah: row.after_data }, null, 2);
      return '<tr class="border-t border-gray-100"><td class="whitespace-nowrap p-3">' + escapeHtml(row.changed_at) + '</td>' +
        '<td class="p-3">' + escapeHtml({ updated: 'Diubah', approved: 'Disetujui', rejected: 'Ditolak', deleted: 'Dihapus' }[row.action] || row.action) + '</td>' +
        '<td class="p-3 font-mono">' + escapeHtml(row.transaction_id) + '</td>' +
        '<td class="p-3 font-mono">' + escapeHtml(row.changed_by) + '</td>' +
        '<td class="p-3"><details><summary class="cursor-pointer text-indigo-700">Lihat data</summary><pre class="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-gray-50 p-2 text-[10px]">' + escapeHtml(details) + '</pre></details></td></tr>';
    }).join('') : '<tr><td colspan="5" class="p-4 text-center text-gray-500">Belum ada perubahan transaksi.</td></tr>';
    status.textContent = rows.length + ' peristiwa audit dimuat.';
  } catch (error) {
    tbody.innerHTML = '<tr><td colspan="5" class="p-4 text-center text-rose-700">Gagal memuat audit: ' + escapeHtml(error.message) + '</td></tr>';
    status.textContent = 'Audit keuangan tidak dapat dimuat.';
    showToast('❌ Gagal memuat audit keuangan: ' + error.message);
  }
}

function resetFinanceForm() {
  const form = document.getElementById('financeTransactionForm');
  if (form) form.reset();
  document.getElementById('financeTransactionId').value = '';
  document.getElementById('financeReceiptPath').value = '';
  document.getElementById('financeTransactionDate').value = localDateInputValue();
  financeEditingReceiptPath = '';
  document.getElementById('financeReceiptHint').textContent = 'Wajib untuk pemasukan/pengeluaran; saldo awal boleh tanpa foto. Maksimum 10 MB.';
}

async function uploadFinanceReceipt(file) {
  if (!file || file.size > 10 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/i.test(file.type)) {
    throw new Error('Bukti harus berupa JPEG, PNG, atau WebP dengan ukuran maksimal 10 MB.');
  }
  const extension = file.type.split('/')[1];
  const path = getSupabaseTenantStorageFolder() + '/akuntan-keuangan/' +
    Date.now() + '-' + Math.random().toString(36).slice(2) + '.' + extension;
  await supabaseStorageRequest('/storage/v1/object/spas1-finance/' + path.split('/').map(encodeURIComponent).join('/'), {
    method: 'POST',
    headers: { 'Content-Type': file.type, 'x-upsert': 'false' },
    body: file
  });
  return path;
}

async function saveFinanceTransaction(event) {
  event.preventDefault();
  const button = document.getElementById('financeSaveButton');
  if (button.disabled) return;
  button.disabled = true;
  try {
    const type = document.getElementById('financeTransactionType').value;
    const file = document.getElementById('financeReceipt').files[0];
    let receiptPath = financeEditingReceiptPath || null;
    if (file) {
      receiptPath = await uploadFinanceReceipt(file);
    } else if (type !== 'saldo_awal' && !receiptPath) {
      throw new Error('Foto bukti wajib untuk pemasukan dan pengeluaran.');
    }
    await supabaseRpc('spas1_save_finance_transaction', {
      p_transaction_id: document.getElementById('financeTransactionId').value || null,
      p_transaction_type: type,
      p_transaction_date: document.getElementById('financeTransactionDate').value,
      p_category: document.getElementById('financeCategory').value.trim(),
      p_description: document.getElementById('financeDescription').value.trim(),
      p_amount: Number(document.getElementById('financeAmount').value),
      p_payment_method: document.getElementById('financePaymentMethod').value.trim(),
      p_reference: document.getElementById('financeReference').value.trim(),
      p_receipt_path: receiptPath
    });
    showToast('✅ Transaksi disimpan dan menunggu persetujuan SUPER ADMIN.');
    resetFinanceForm();
    await loadFinanceTransactions();
  } catch (error) {
    showToast('❌ Gagal menyimpan transaksi: ' + error.message);
  } finally {
    button.disabled = false;
  }
}

async function openFinanceReceipt(button) {
  const path = String(button.dataset.receiptPath || '');
  if (typeof isSupabaseStockReceiptPath === 'function' && isSupabaseStockReceiptPath(path)) {
    await openStockReceiptByPath(path);
    return;
  }
  if (!isSupabaseTenantStoragePath(path, 'akuntan-keuangan/')) {
    showToast('❌ Lokasi bukti transaksi tidak valid.');
    return;
  }
  const popup = window.open('about:blank', '_blank');
  if (!popup) {
    showToast('Izinkan pop-up untuk membuka bukti transaksi.');
    return;
  }
  popup.opener = null;
  try {
    const response = await supabaseStorageRequest('/storage/v1/object/authenticated/spas1-finance/' + path.split('/').map(encodeURIComponent).join('/'), { method: 'GET' });
    await openSupabaseMediaBlobInPopup(response, popup);
  } catch (error) {
    popup.close();
    showToast('❌ Gagal membuka bukti transaksi: ' + error.message);
  }
}

function editFinanceTransaction(id) {
  const row = financeTransactions.find(function(item) { return item.id === id; });
  if (!row) {
    showToast('❌ Transaksi tidak ditemukan.');
    return;
  }
  document.getElementById('financeTransactionId').value = row.id;
  document.getElementById('financeTransactionType').value = row.transaction_type;
  document.getElementById('financeTransactionDate').value = row.transaction_date;
  document.getElementById('financeCategory').value = row.category;
  document.getElementById('financeDescription').value = row.description;
  document.getElementById('financeAmount').value = row.amount;
  document.getElementById('financePaymentMethod').value = row.payment_method;
  document.getElementById('financeReference').value = row.reference || '';
  document.getElementById('financeReceiptPath').value = row.receipt_path || '';
  financeEditingReceiptPath = row.receipt_path || '';
  document.getElementById('financeReceiptHint').textContent = row.receipt_path
    ? 'Bukti tersimpan. Pilih file baru jika ingin menggantinya.'
    : 'Wajib untuk pemasukan/pengeluaran; saldo awal boleh tanpa foto.';
  document.getElementById('financeTransactionForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function approveFinanceTransaction(id) {
  if (!window.confirm('Setujui transaksi ini dan masukkan ke saldo berjalan?')) return;
  try {
    await supabaseRpc('spas1_approve_finance_transaction', { p_transaction_id: id });
    showToast('✅ Transaksi disetujui.');
    await loadFinanceTransactions();
    if (document.getElementById('financeObligationRows')) await loadFinanceObligations(false);
  } catch (error) {
    showToast('❌ Gagal menyetujui transaksi: ' + error.message);
  }
}

async function rejectFinanceTransaction(id) {
  const reason = window.prompt('Alasan penolakan transaksi:');
  if (reason === null) return;
  try {
    await supabaseRpc('spas1_reject_finance_transaction', { p_transaction_id: id, p_reason: reason.trim() });
    showToast('✅ Transaksi ditolak dengan alasan tercatat.');
    await loadFinanceTransactions();
    if (document.getElementById('financeObligationRows')) await loadFinanceObligations(false);
  } catch (error) {
    showToast('❌ Gagal menolak transaksi: ' + error.message);
  }
}

async function deleteFinanceTransaction(id) {
  if (!window.confirm('Hapus transaksi ini? Perubahan akan tercatat di audit keuangan.')) return;
  try {
    await supabaseRpc('spas1_delete_finance_transaction', { p_transaction_id: id });
    showToast('✅ Transaksi dihapus dan dicatat pada audit.');
    await loadFinanceTransactions();
  } catch (error) {
    showToast('❌ Gagal menghapus transaksi: ' + error.message);
  }
}

function exportFinanceExcel() {
  if (!window.XLSX || !window.XLSX.utils || typeof window.XLSX.writeFile !== 'function') {
    showToast('❌ Library Excel belum termuat. Muat ulang halaman lalu coba kembali.');
    return;
  }
  const rows = getFilteredFinanceTransactions();
  const data = [['Tanggal', 'Jenis', 'Kategori', 'Keterangan', 'Jumlah (Rp)', 'Metode / Sumber', 'Referensi', 'Status', 'Bukti']];
  rows.forEach(function(row) {
    data.push([row.transaction_date, financeTypeLabel(row.transaction_type), row.category, row.description, Number(row.amount), row.payment_method, row.reference || '', financeStatusLabel(row.status), row.receipt_path || '']);
  });
  const approved = financeTransactions.filter(function(row) { return row.status === 'approved'; });
  const openingBalance = approved.filter(function(row) { return row.transaction_type === 'saldo_awal'; }).reduce(function(total, row) { return total + Number(row.amount || 0); }, 0);
  const income = approved.filter(function(row) { return row.transaction_type === 'pemasukan'; }).reduce(function(total, row) { return total + Number(row.amount || 0); }, 0);
  const expense = approved.filter(function(row) { return row.transaction_type === 'pengeluaran'; }).reduce(function(total, row) { return total + Number(row.amount || 0); }, 0);
  data.push([]);
  data.push(['Saldo Awal Disetujui', '', '', '', openingBalance]);
  data.push(['Pemasukan Disetujui', '', '', '', income]);
  data.push(['Pengeluaran Disetujui', '', '', '', expense]);
  data.push(['Saldo Berjalan', '', '', '', openingBalance + income - expense]);
  const sheet = window.XLSX.utils.aoa_to_sheet(data);
  sheet['!cols'] = [{ wch: 14 }, { wch: 18 }, { wch: 24 }, { wch: 40 }, { wch: 18 }, { wch: 24 }, { wch: 22 }, { wch: 18 }, { wch: 44 }];
  const workbook = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(workbook, sheet, 'Transaksi_Keuangan');
  const ledgerData = [['Tanggal', 'Keterangan', 'Jenis', 'Perubahan (Rp)', 'Saldo Setelah (Rp)']];
  getFinanceLedgerRows().forEach(function(entry) {
    ledgerData.push([
      entry.transaction.transaction_date,
      entry.transaction.description,
      financeTypeLabel(entry.transaction.transaction_type),
      entry.change,
      entry.balance
    ]);
  });
  window.XLSX.utils.book_append_sheet(workbook, window.XLSX.utils.aoa_to_sheet(ledgerData), 'Rincian_Saldo');
  window.XLSX.writeFile(workbook, 'Transaksi_Keuangan_' + localDateInputValue() + '.xlsx');
}

function printFinanceReport() {
  preparePrint('printing-view-admin');
  document.body.classList.add('printing-admin-finance');
  window.setTimeout(function() {
    window.print();
    window.setTimeout(cleanupPrint, 500);
  }, 250);
}
