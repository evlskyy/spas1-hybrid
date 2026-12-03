(function(root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.MenuRequirementCalculator = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  function toFiniteNumber(value) {
    var number = Number(value);
    return Number.isFinite(number) ? number : 0;
  }

  function normalizeUnit(unit) {
    return String(unit || '').trim().toLowerCase();
  }

  function unitDimension(unit) {
    var normalized = normalizeUnit(unit);
    if (normalized === 'kg' || normalized === 'kilogram' || normalized === 'gram' || normalized === 'g') return 'weight';
    if (normalized === 'liter' || normalized === 'litre' || normalized === 'l' || normalized === 'ml' || normalized === 'mililiter') return 'volume';
    if (normalized === 'pcs' || normalized === 'buah' || normalized === 'pack' || normalized === 'bungkus' || normalized === 'unit') return 'count';
    return 'other';
  }

  function toBaseQuantity(quantity, unit) {
    var normalized = normalizeUnit(unit);
    var value = toFiniteNumber(quantity);
    if (normalized === 'kg' || normalized === 'kilogram') return { quantity: value * 1000, unit: 'gram' };
    if (normalized === 'liter' || normalized === 'litre' || normalized === 'l') return { quantity: value * 1000, unit: 'ml' };
    if (normalized === 'g') return { quantity: value, unit: 'gram' };
    if (normalized === 'mililiter') return { quantity: value, unit: 'ml' };
    return { quantity: value, unit: normalized };
  }

  function calculateIngredientRequirement(portions, gramPerPortion) {
    var safePortions = Math.max(0, toFiniteNumber(portions));
    var safeGramPerPortion = Math.max(0, toFiniteNumber(gramPerPortion));
    return {
      portions: safePortions,
      gramPerPortion: safeGramPerPortion,
      quantity: safePortions * safeGramPerPortion,
      unit: 'gram'
    };
  }

  function calculateMenuRequirement(portions, ingredients) {
    var rows = [];
    (Array.isArray(ingredients) ? ingredients : []).forEach(function(item) {
      var base = toBaseQuantity(item.gramPerPortion, item.unit || 'gram');
      var requirement = calculateIngredientRequirement(portions, base.quantity);
      rows.push({
        name: String(item.name || '').trim(),
        quantity: requirement.quantity,
        unit: base.unit,
        portions: requirement.portions,
        perPortion: base.quantity
      });
    });
    return rows;
  }

  function calculateShortage(requiredQuantity, requiredUnit, availableQuantity, availableUnit) {
    var required = toBaseQuantity(requiredQuantity, requiredUnit);
    var available = toBaseQuantity(availableQuantity, availableUnit);
    if (unitDimension(required.unit) !== unitDimension(available.unit) || unitDimension(required.unit) === 'other') {
      return { shortage: null, required: required.quantity, available: available.quantity, unit: required.unit, compatible: false };
    }
    var shortage = Math.max(0, required.quantity - available.quantity);
    return { shortage: shortage, required: required.quantity, available: available.quantity, unit: required.unit, compatible: true };
  }

  function formatQuantity(quantity, unit) {
    var base = toBaseQuantity(quantity, unit);
    if (base.unit === 'gram') {
      return (base.quantity / 1000).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' kg';
    }
    if (base.unit === 'ml') {
      return (base.quantity / 1000).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' liter';
    }
    return toFiniteNumber(base.quantity).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' ' + (base.unit || 'unit');
  }

  return {
    calculateIngredientRequirement: calculateIngredientRequirement,
    calculateMenuRequirement: calculateMenuRequirement,
    calculateShortage: calculateShortage,
    formatQuantity: formatQuantity,
    toBaseQuantity: toBaseQuantity,
    unitDimension: unitDimension
  };
});
