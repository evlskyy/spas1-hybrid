const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const appFiles = [
  path.join(__dirname, '..', 'app/index.html'),
  path.join(__dirname, '..', 'dist/app/index.html')
];

const expectedTextColors = {
  'text-gray-300': ['#475569', '#FFFFFF'],
  'text-gray-400': ['#475569', '#FFFFFF'],
  'text-gray-500': ['#475569', '#FFFFFF'],
  'text-slate-200': ['#475569', '#FFFFFF'],
  'text-slate-300': ['#475569', '#FFFFFF'],
  'text-slate-400': ['#475569', '#FFFFFF'],
  'text-slate-500': ['#475569', '#FFFFFF'],
  'text-emerald-100': ['#065F46', '#D1FAE5'],
  'text-emerald-200': ['#065F46', '#D1FAE5'],
  'text-emerald-300': ['#065F46', '#D1FAE5'],
  'text-emerald-400': ['#065F46', '#D1FAE5'],
  'text-emerald-500': ['#065F46', '#D1FAE5'],
  'text-amber-200': ['#92400E', '#FEF3C7'],
  'text-amber-300': ['#92400E', '#FEF3C7'],
  'text-amber-400': ['#92400E', '#FEF3C7'],
  'text-amber-500': ['#92400E', '#FEF3C7'],
  'text-yellow-200': ['#92400E', '#FEF3C7'],
  'text-yellow-300': ['#92400E', '#FEF3C7'],
  'text-blue-400': ['#075985', '#DBEAFE'],
  'text-sky-300': ['#075985', '#E0F2FE'],
  'text-sky-400': ['#075985', '#E0F2FE'],
  'text-indigo-200': ['#3730A3', '#E0E7FF'],
  'text-indigo-300': ['#3730A3', '#E0E7FF'],
  'text-indigo-400': ['#3730A3', '#E0E7FF'],
  'text-indigo-500': ['#3730A3', '#E0E7FF'],
  'text-purple-300': ['#6B21A8', '#F3E8FF'],
  'text-purple-400': ['#6B21A8', '#F3E8FF'],
  'text-red-400': ['#9F1239', '#FEE2E2'],
  'text-rose-200': ['#9F1239', '#FFE4E6'],
  'text-rose-300': ['#9F1239', '#FFE4E6'],
  'text-rose-400': ['#9F1239', '#FFE4E6']
};

function getLightModeTextColors(html) {
  const colors = new Map();
  const rules = html.matchAll(/body\.app-light-mode\s*:is\(([^)]*)\)\s*\{\s*color:\s*(#[0-9A-Fa-f]{6})\s*!important;/g);
  for (const rule of rules) {
    for (const className of rule[1].matchAll(/\.([a-z]+-[a-z]+-\d+)/g)) {
      colors.set(className[1], rule[2].toUpperCase());
    }
  }
  return colors;
}

function luminance(hex) {
  const channels = hex.match(/[0-9A-F]{2}/gi).map(function(channel) {
    const value = parseInt(channel, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrastRatio(first, second) {
  const values = [luminance(first), luminance(second)].sort(function(a, b) { return b - a; });
  return (values[0] + 0.05) / (values[1] + 0.05);
}

function getRuleColor(html, selector, property) {
  for (const rule of html.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!rule[1].split(',').some(function(candidate) { return candidate.trim() === selector; })) continue;
    const color = rule[2].match(new RegExp('(?:^|;)\\s*' + property + '\\s*:\\s*(#[0-9a-f]{6})', 'i'));
    if (color) return color[1].toUpperCase();
  }
  return null;
}

test('light-mode text utility colors meet WCAG AA contrast in source and deploy output', function() {
  for (const appFile of appFiles) {
    const colors = getLightModeTextColors(fs.readFileSync(appFile, 'utf8'));

    for (const [className, [expectedColor, backgroundColor]] of Object.entries(expectedTextColors)) {
      assert.equal(colors.get(className), expectedColor, `${path.basename(path.dirname(appFile))}: ${className}`);
      assert.ok(
        contrastRatio(expectedColor, backgroundColor) >= 4.5,
        `${className} does not meet 4.5:1 contrast on ${backgroundColor}`
      );
    }
  }
});

test('Assistant Sky light-mode text meets WCAG AA contrast in source and deploy output', function() {
  const textRules = [
    ['body.app-light-mode .assistant-sky-heading span', '#E0F2FE'],
    ['body.app-light-mode .assistant-sky-close', '#FFFFFF'],
    ['body.app-light-mode .assistant-sky-privacy', '#F0F9FF'],
    ['body.app-light-mode .assistant-sky-message--bot', '#F1F5F9'],
    ['body.app-light-mode .assistant-sky-message--status', '#FFFFFF'],
    ['body.app-light-mode .assistant-sky-footer a', '#FFFFFF'],
    ['body.app-light-mode .assistant-sky-guide', '#FFFFFF'],
    ['body.app-light-mode .assistant-sky-footer-note', '#FFFFFF'],
    ['body.app-light-mode .assistant-sky-input', '#FFFFFF'],
    ['body.app-light-mode .assistant-sky-input::placeholder', '#FFFFFF'],
    ['.assistant-sky-message--user', '#075985']
  ];

  for (const appFile of appFiles) {
    const html = fs.readFileSync(appFile, 'utf8');
    for (const [selector, backgroundColor] of textRules) {
      const color = getRuleColor(html, selector, 'color');
      assert.ok(color, `${path.basename(path.dirname(appFile))}: ${selector} must define a text color`);
      assert.ok(
        contrastRatio(color, backgroundColor) >= 4.5,
        `${selector} does not meet 4.5:1 contrast on ${backgroundColor}`
      );
    }
  }
});
