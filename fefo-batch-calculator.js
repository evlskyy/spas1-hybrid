(function(root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.FefoBatchCalculator = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  function parseDate(value) {
    var match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(String(value || '').trim());
    if (!match) return null;
    var date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (date.getFullYear() !== Number(match[1]) || date.getMonth() !== Number(match[2]) - 1 || date.getDate() !== Number(match[3])) return null;
    return date;
  }

  function daysUntilExpiry(expiryDate, today) {
    var expiry = parseDate(expiryDate);
    var now = parseDate(today) || new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
    if (!expiry) return null;
    return Math.ceil((expiry.getTime() - now.getTime()) / 86400000);
  }

  function sortedByExpiry(batches) {
    return (Array.isArray(batches) ? batches.slice() : []).sort(function(a, b) {
      var left = parseDate(a.expiryDate || a.expiry_date || a['Tanggal Kedaluwarsa']);
      var right = parseDate(b.expiryDate || b.expiry_date || b['Tanggal Kedaluwarsa']);
      if (!left && !right) return 0;
      if (!left) return 1;
      if (!right) return -1;
      return left.getTime() - right.getTime();
    });
  }

  function allocateFefo(batches, quantity) {
    var remaining = Math.max(0, Number(quantity) || 0);
    var allocations = [];
    sortedByExpiry(batches).forEach(function(batch) {
      if (remaining <= 0) return;
      var available = Math.max(0, Number(batch.quantity ?? batch.remaining ?? batch['Jumlah Tersisa']) || 0);
      var used = Math.min(remaining, available);
      if (used > 0) {
        allocations.push({ batchId: batch.id || batch['ID'], batchCode: batch.batchCode || batch['Kode Batch'] || '', expiryDate: batch.expiryDate || batch.expiry_date || batch['Tanggal Kedaluwarsa'], quantity: used });
        remaining -= used;
      }
    });
    return { allocations: allocations, remaining: remaining, complete: remaining === 0 };
  }

  function warningLevel(expiryDate, today) {
    var days = daysUntilExpiry(expiryDate, today);
    if (days === null) return 'unknown';
    if (days < 0) return 'expired';
    if (days <= 7) return 'critical';
    if (days <= 30) return 'warning';
    return 'safe';
  }

  return { daysUntilExpiry: daysUntilExpiry, sortedByExpiry: sortedByExpiry, allocateFefo: allocateFefo, warningLevel: warningLevel };
});
