const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app/index.html'), 'utf8');
const deployHtml = fs.readFileSync(path.join(__dirname, '..', 'dist', 'app/index.html'), 'utf8');
const landingFiles = [
  path.join(__dirname, '..', 'index.html'),
  path.join(__dirname, '..', 'dist', 'index.html')
];

function appearanceFunctionContext(source = html) {
  const classes = new Set(['ui-theme-candy', 'ui-font-linux']);
  const selects = {
    adminAppearanceTheme: { value: '' },
    adminAppearanceFont: { value: '' }
  };
  const preview = { dataset: {} };
  const status = { textContent: '' };
  const stored = { spas1_main_theme: 'dark' };
  const context = {
    document: {
      body: {
        classList: {
          remove: function(...names) { names.forEach(function(name) { classes.delete(name); }); },
          add: function(...names) { names.forEach(function(name) { classes.add(name); }); },
          toggle: function(name, force) {
            const shouldAdd = force === undefined ? !classes.has(name) : force;
            if (shouldAdd) classes.add(name);
            else classes.delete(name);
            return shouldAdd;
          }
        }
      },
      getElementById: function(id) {
        if (id === 'adminAppearanceStatus') return status;
        return selects[id] || null;
      },
      querySelector: function(selector) {
        return selector === '.appearance-preview-window' ? preview : null;
      }
    },
    localStorage: {
      getItem: function(key) { return Object.prototype.hasOwnProperty.call(stored, key) ? stored[key] : null; },
      setItem: function(key, value) { stored[key] = value; },
      removeItem: function(key) { delete stored[key]; }
    },
    syncAdminPortalTheme: function() {},
    updateThemeToggleControls: function() {}
  };
  const start = source.indexOf('function previewAdminAppearance(');
  const end = source.indexOf('\nfunction saveAdminAppearance(', start);
  assert.notEqual(start, -1, 'Missing appearance preference handler');
  assert.notEqual(end, -1, 'Missing appearance preference handler boundary');
  vm.runInNewContext(source.slice(start, end), context);
  return { context: context, classes: classes, selects: selects, preview: preview, status: status, stored: stored };
}

function mainThemeToggleContext() {
  const classes = new Set(['ui-theme-candy', 'app-light-mode']);
  const rootClasses = new Set(['light-mode', 'ocean-theme']);
  const stored = { spas1_main_theme: 'light', spas1m_custom_theme: 'ocean' };
  const controlStates = [];
  const body = {
    classList: {
      contains: function(name) { return classes.has(name); },
      toggle: function(name) {
        if (classes.has(name)) {
          classes.delete(name);
          return false;
        }
        classes.add(name);
        return true;
      }
    },
    matches: function(selector) {
      if (selector === '[class*="ui-theme-"]') return Array.from(classes).some(function(name) { return name.indexOf('ui-theme-') === 0; });
      return selector.split(',').some(function(name) { return classes.has(name.trim().replace(/^\./, '')); });
    }
  };
  const root = {
    classList: {
      add: function(...names) { names.forEach(function(name) { rootClasses.add(name); }); },
      remove: function(...names) { names.forEach(function(name) { rootClasses.delete(name); }); }
    }
  };
  const themeSelector = { value: 'ocean' };
  const context = {
    document: {
      body: body,
      getElementById: function(id) {
        if (id === 'spas1-webapp-root') return root;
        if (id === 'themeSelector') return themeSelector;
        return null;
      }
    },
    localStorage: {
      setItem: function(key, value) { stored[key] = value; }
    },
    syncAdminPortalTheme: function() {},
    updateThemeToggleControls: function(isLight) { controlStates.push(isLight); }
  };
  const start = html.indexOf('function toggleMainAppTheme()');
  const end = html.indexOf('\nfunction syncAdminPortalTheme(', start);
  assert.notEqual(start, -1, 'Missing global theme toggle');
  assert.notEqual(end, -1, 'Missing global theme toggle boundary');
  vm.runInNewContext(html.slice(start, end), context);
  return { context: context, classes: classes, rootClasses: rootClasses, themeSelector: themeSelector, stored: stored, controlStates: controlStates };
}

function customModuleThemeContext(hasAppearancePreset) {
  const classes = new Set(hasAppearancePreset ? ['ui-theme-candy'] : []);
  const rootClasses = new Set();
  const stored = { spas1_main_theme: 'dark' };
  const controlStates = [];
  const body = {
    classList: {
      contains: function(name) { return classes.has(name); },
      toggle: function(name, force) {
        const shouldAdd = force === undefined ? !classes.has(name) : force;
        if (shouldAdd) classes.add(name);
        else classes.delete(name);
        return shouldAdd;
      }
    },
    matches: function(selector) {
      if (selector === '[class*="ui-theme-"]') return Array.from(classes).some(function(name) { return name.indexOf('ui-theme-') === 0; });
      return selector.split(',').some(function(name) { return classes.has(name.trim().replace(/^\./, '')); });
    }
  };
  const root = {
    classList: {
      toggle: function(name, force) {
        const shouldAdd = force === undefined ? !rootClasses.has(name) : force;
        if (shouldAdd) rootClasses.add(name);
        else rootClasses.delete(name);
      }
    }
  };
  const themeSelector = { value: '' };
  const context = {
    document: {
      body: body,
      getElementById: function(id) {
        if (id === 'spas1-webapp-root') return root;
        if (id === 'themeSelector') return themeSelector;
        return null;
      }
    },
    localStorage: {
      setItem: function(key, value) { stored[key] = value; }
    },
    syncAdminPortalTheme: function() {},
    updateThemeToggleControls: function(isLight) { controlStates.push(isLight); }
  };
  const start = html.indexOf('function changeCustomTheme(');
  const end = html.indexOf('\nfunction setPortalLoginBusy(', start);
  assert.notEqual(start, -1, 'Missing module theme handler');
  assert.notEqual(end, -1, 'Missing module theme handler boundary');
  vm.runInNewContext(html.slice(start, end), context);
  return { context: context, classes: classes, rootClasses: rootClasses, themeSelector: themeSelector, stored: stored, controlStates: controlStates };
}

test('SUPER ADMIN appearance panel offers requested themes and whole-app fonts', function() {
  assert.match(html, /id="nav-tab-appearance"[^>]*switchAdminTab\('tab-appearance'/);
  assert.match(html, /id="tab-appearance"/);
  assert.match(html, /<option value="candy">Candy Modern<\/option>/);
  assert.match(html, /<option value="linux">Classic Linux<\/option>/);
  assert.match(html, /<option value="windows">Classic Windows<\/option>/);
  assert.match(html, /<option value="retro">Retro Browser<\/option>/);
  assert.match(html, /appearance-preview-browserbar[\s\S]*aria-hidden="true"[\s\S]*spas1\.my\.id \/ dashboard/);
  assert.match(html, /\.appearance-preview-window\[data-theme="retro"\][\s\S]*display:flex/);
  assert.match(html, /<option value="macos">Mac OS/);
  assert.match(html, /<option value="linux">Linux Standar/);
  assert.match(html, /body\.ui-font-macos :not\(i\):not\(\[class\*="fa-"\]\)/);
  assert.match(html, /body\[class\*="printing-"\] tfoot \{\s*display: table-footer-group;\s*\}\s*\}\s*body\.ui-font-macos/);
  assert.match(html, /Pratinjau langsung[\s\S]*class="appearance-preview-window"/);
  assert.match(html, /data-theme="candy"[\s\S]*data-font="linux"/);
  assert.match(html, /appearance-preview-window\[data-theme="windows"\] \.appearance-preview-titlebar/);
  assert.match(html, /body\.ui-font-linux \.appearance-preview-window\[data-font="macos"\][\s\S]*font-family:"SF Pro Display"/);
  assert.match(html, /body\.ui-font-macos \.appearance-preview-window\[data-font="linux"\][\s\S]*font-family:system-ui/);
  assert.match(html, /id="adminAppearanceTheme" onchange="previewAdminAppearance\(\)"/);
  assert.match(html, /id="adminAppearanceFont" onchange="previewAdminAppearance\(\)"/);
  assert.match(html, /onclick="saveAdminAppearance\(\)"[^>]*>Terapkan<\/button>/);
  assert.match(html, /id="adminAppearanceApplyButton"/);
  assert.match(html, /body\.ui-theme-linux #view-admin \.sidebar-link\.active,[\s\S]*#adminAppearanceApplyButton/);
  assert.match(html, /body\[class\*="ui-theme-"\][\s\S]*#modul-absensi,#modul-menu,#modul-stok/);
  assert.match(html, /body\[class\*="ui-theme-"\][\s\S]*\.mn-header-card,\.sl-header-card/);
  assert.match(html, /body\[class\*="ui-theme-"\][\s\S]*#spas1-webapp-root \.card/);
  assert.match(html, /body\[class\*="ui-theme-"\][\s\S]*#view-admin,#spas1-webapp-root/);
  assert.match(html, /document\.body\.classList\.toggle\('app-light-mode', isLight\)/);
  assert.match(html, /body\.ui-theme-candy:not\(\.app-light-mode\)\s*\{[\s\S]*color-scheme: dark/);
  assert.match(html, /body\.ui-theme-linux:not\(\.app-light-mode\)\s*\{[\s\S]*color-scheme: dark/);
  assert.match(html, /body\.ui-theme-windows:not\(\.app-light-mode\)\s*\{[\s\S]*color-scheme: dark/);
});

test('Gaya antarmuka offers all nine presets for the current browser', function() {
  const styles = ['liquid-glass', 'material-you', 'terminal', 'hand-drawn', 'y2k-chrome', 'bauhaus', 'pixel-art', 'aurora-gradient', 'manga'];
  assert.match(html, /id="adminAppearanceTheme" onchange="previewAdminAppearance\(\)"/);
  assert.match(html, /Atur gaya dan font SPAS1 di browser ini[\s\S]*tema bawaan untuk pengunjung lain tidak berubah/i);
  for (const style of styles) {
    assert.match(html, new RegExp(`<option value="${style}">`));
    assert.match(html, new RegExp(`body\\.ui-theme-${style}`));
  }
  assert.match(html, /body\[class\*="ui-theme-"\][\s\S]*#modul-absensi,#modul-menu,#modul-stok/);
  assert.match(html, /body\[class\*="ui-theme-"\][\s\S]*#view-home,#view-news-archive/);
  assert.match(html, /body\[class\*="ui-theme-"\] #view-home \.home-footer-layout :is\([\s\S]*#btnProjectInfo,#btnDownloadApp,#btnAboutUs,\.home-live-demo-button,\.trakteer-link,#btnSponsor[\s\S]*border-radius: var\(--appearance-card-radius\) !important;\s*border-style: var\(--appearance-card-border-style\) !important;/);
  assert.match(deployHtml, /body\[class\*="ui-theme-"\] #view-home \.home-footer-layout :is\([\s\S]*#btnProjectInfo,#btnDownloadApp,#btnAboutUs,\.home-live-demo-button,\.trakteer-link,#btnSponsor[\s\S]*border-radius: var\(--appearance-card-radius\) !important;\s*border-style: var\(--appearance-card-border-style\) !important;/);
  assert.doesNotMatch(html, /adminUiStyleSelect|tab-ui-style|data-ui-style/);
  assert.match(deployHtml, /id="tab-appearance"/);
  assert.match(deployHtml, /id="adminAppearanceTheme"/);
  assert.match(deployHtml, /body\[class\*="ui-theme-"\][\s\S]*#modul-absensi,#modul-menu,#modul-stok/);
  for (const style of styles) {
    assert.match(deployHtml, new RegExp(`<option value="${style}">`));
    assert.match(deployHtml, new RegExp(`body\\.ui-theme-${style}`));
  }
});

test('new appearance presets apply globally, persist, and clear the former panel-only preference', function() {
  const state = appearanceFunctionContext();
  state.stored.spas1_admin_ui_style = 'pixel-art';
  state.context.applyAdminAppearance('pixel-art', 'linux', true);

  assert.equal(state.classes.has('ui-theme-candy'), false);
  assert.equal(state.classes.has('ui-theme-pixel-art'), true);
  assert.equal(state.classes.has('ui-font-linux'), true);
  assert.equal(state.selects.adminAppearanceTheme.value, 'pixel-art');
  assert.deepEqual(JSON.parse(state.stored.spas1_admin_appearance), { theme: 'pixel-art', font: 'linux' });
  assert.equal(state.stored.spas1_admin_ui_style, undefined);

  const deployState = appearanceFunctionContext(deployHtml);
  deployState.context.applyAdminAppearance('aurora-gradient', 'macos', true);
  assert.equal(deployState.classes.has('ui-theme-aurora-gradient'), true);
  assert.equal(deployState.selects.adminAppearanceTheme.value, 'aurora-gradient');
  assert.deepEqual(JSON.parse(deployState.stored.spas1_admin_appearance), { theme: 'aurora-gradient', font: 'macos' });

  assert.throws(function() {
    state.context.applyAdminAppearance('unknown', 'linux', true);
  }, /tidak valid/);
});

test('former panel-only preset is migrated into the whole-app appearance preference', function() {
  const state = appearanceFunctionContext();
  state.stored.spas1_admin_appearance = JSON.stringify({ theme: 'spas', font: 'linux' });
  state.stored.spas1_admin_ui_style = 'manga';
  state.context.loadAdminAppearance();

  assert.equal(state.classes.has('ui-theme-manga'), true);
  assert.equal(state.selects.adminAppearanceTheme.value, 'manga');
});

test('appearance preview text stays readable in dark mode and controls are easier to read', function() {
  assert.match(html, /#view-admin #tab-appearance \.appearance-preview-content p \{ color:#334155 !important; \}/);
  assert.match(html, /#view-admin #tab-appearance \.appearance-preview-window\[data-theme="retro"\] \.appearance-preview-content p \{ color:#3E3442 !important; \}/);
  assert.match(html, /id="adminAppearanceResetButton"[^>]*>[\s\S]*Kembalikan bawaan<\/button>/);
  assert.match(html, /#view-admin #adminAppearanceResetButton\s*\{\s*background: #FFFFFF !important;\s*border-color: #D1D5DB !important;\s*color: #1F2937 !important;/);
  assert.match(html, /\.appearance-settings-card > \.admin-about-label \{ gap:9px; font-size:14px; \}/);
  assert.match(html, /\.appearance-settings-card > \.admin-about-label select \{ min-height:44px; padding:9px 12px; font-size:16px;/);
  assert.match(html, /\.appearance-preview-content p \{ margin:7px 0;color:#334155;font-size:15px;font-weight:600;line-height:1\.5; \}/);
  assert.match(html, /class="light-card appearance-settings-card grid/);
});

test('global themes override home launcher styles and unify secondary home actions', function() {
  assert.match(html, /body\[class\*="ui-theme-"\] #view-home #btnSuperAdminLogin\s*\{[\s\S]*background: var\(--appearance-surface\) !important/);
  assert.match(html, /#view-home #btnSuperAdminLogin :is\(\.home-utility-description,\.home-admin-access\)\s*\{[\s\S]*color: var\(--appearance-subtle\) !important/);
  assert.match(html, /#view-home \.home-footer-layout :is\([\s\S]*#btnAboutUs,#btnProjectInfo,#btnDownloadApp,#btnSponsor,[\s\S]*background: var\(--appearance-surface\) !important/);
});

test('Trakteer card follows selected appearance themes and themed hover states', function() {
  assert.match(html, /body\[class\*="ui-theme-"\] #view-home \.home-footer-layout :is\([\s\S]*\.trakteer-link[^)]*\)\s*\{\s*background: var\(--appearance-surface\) !important;\s*(?:border-color: var\(--appearance-border\)|border: 1px solid var\(--appearance-border\)) !important;\s*color: var\(--appearance-text\) !important;\s*box-shadow: var\(--appearance-shadow\) !important;\s*backdrop-filter: none !important;/);
  assert.match(html, /body\[class\*="ui-theme-"\] #view-home \.home-footer-layout :is\([\s\S]*\.trakteer-link,#btnSponsor\s*\):is\(:hover,:focus-visible\)\s*\{\s*background: var\(--appearance-muted\) !important;\s*border-color: var\(--appearance-accent\) !important;\s*color: var\(--appearance-text\) !important;/);
});

test('Trakteer animated icon switches to black in light mode and white in dark mode', function() {
  assert.match(html, /body\.app-light-mode \.trakteer-icon,[\s\S]*body\.app-light-mode \.project-info-trakteer-icon \{ filter: brightness\(0\) !important; \}/);
  assert.match(html, /body:not\(\.app-light-mode\) \.trakteer-icon,[\s\S]*body:not\(\.app-light-mode\) \.project-info-trakteer-icon \{ filter: brightness\(0\) invert\(1\) !important; \}/);
  assert.match(html, /\.trakteer-icon, \.project-info-trakteer-icon \{[\s\S]*animation: trakteerWiggle 3s infinite/);
});

test('home install, live demo, and sponsor icons switch between light and dark modes', function() {
  assert.match(html, /body\.app-light-mode #view-home :is\(#btnDownloadApp,\.home-live-demo-button,#btnSponsor\) > i \{ color: #111827 !important; \}/);
  assert.match(html, /body:not\(\.app-light-mode\) #view-home :is\(#btnDownloadApp,\.home-live-demo-button,#btnSponsor\) > i \{ color: #FFFFFF !important; \}/);
});

test('home action cards share module surfaces, get visible hover borders, and wrap on phones', function() {
  assert.match(html, /body:not\(\[class\*="ui-theme-"\]\) #view-home \.home-footer-layout :is\([\s\S]*#btnProjectInfo,#btnDownloadApp,#btnAboutUs,\.home-live-demo-button,\.trakteer-link,#btnSponsor[\s\S]*\) \{\s*background: #1C2541 !important;\s*border-color: #3A506B !important;\s*color: #E0E1DD !important;/);
  assert.match(html, /body\.app-light-mode:not\(\[class\*="ui-theme-"\]\) #view-home \.home-footer-layout :is\([\s\S]*\) \{\s*background: #FFFFFF !important;\s*border-color: #D1D5DB !important;\s*color: #111827 !important;/);
  assert.match(html, /#view-home \.home-dashboard-main \.grid > \.dark-card:hover,[\s\S]*#view-home \.home-footer-layout > \.home-news-launcher:hover,[\s\S]*border-color: var\(--appearance-accent, #34D399\) !important;\s*outline: 2px solid var\(--appearance-accent, #34D399\) !important;\s*outline-offset: 1px;\s*box-shadow: 0 0 0 2px var\(--appearance-accent, #34D399\) !important;/);
  assert.match(html, /@media \(max-width: 640px\) \{\s*#view-home \.home-footer-layout :is\([\s\S]*\) \{\s*min-width: 0 !important;\s*min-height: 44px;\s*height: auto !important;[\s\S]*white-space: normal !important;[\s\S]*overflow-wrap: anywhere;/);
});

test('retro theme persists, applies across modules, and does not affect white print output', function() {
  const state = appearanceFunctionContext();
  state.context.applyAdminAppearance('retro', 'linux', true);

  assert.equal(state.classes.has('ui-theme-candy'), false);
  assert.equal(state.classes.has('ui-theme-retro'), true);
  assert.equal(state.selects.adminAppearanceTheme.value, 'retro');
  assert.deepEqual(JSON.parse(state.stored.spas1_admin_appearance), { theme: 'retro', font: 'linux' });
  assert.match(html, /body\.ui-theme-retro\.app-light-mode\s*\{[\s\S]*#F3E9DC/);
  assert.match(html, /@media print \{\s*html body\[class\*="printing-"\]\[class\*="ui-theme-"\][\s\S]*font-family: Arial, Helvetica, sans-serif !important;[\s\S]*background: #FFFFFF !important;[\s\S]*background-color: #FFFFFF !important/);
  assert.match(html, /body\[class\*="printing-"\] #view-admin > \.admin-about-skyy-link \{\s*display: none !important;/);
});

test('all modules share readable text and consistent themed card surfaces', function() {
  assert.match(html, /@media screen \{\s*body \{\s*--appearance-page: #0B132B/);
  assert.match(html, /body :is\([\s\S]*#modul-absensi,#modul-menu,#modul-stok,[\s\S]*\) :is\(\.dark-card,\.light-card,\.card,\[class\*="-card"\]:not\(\[class\*="-card-"\]\)\) \{[\s\S]*background: var\(--appearance-surface\) !important;[\s\S]*border-radius: var\(--appearance-card-radius\) !important;[\s\S]*border-style: var\(--appearance-card-border-style\) !important/);
  assert.match(html, /body :is\([\s\S]*#modul-absensi,#modul-menu,#modul-stok,[\s\S]*\) :is\(h1,h2,h3,h4,h5,p,label,th,td\) \{\s*overflow-wrap: anywhere;/);
  assert.match(html, /:is\(\.text-gray-600,\.text-gray-500,\.text-gray-400,\.text-gray-300,[\s\S]*\.text-slate-400[\s\S]*color: var\(--appearance-subtle\) !important;/);
  assert.match(html, /--appearance-card-radius: 18px;\s*--appearance-card-border-style: solid;/);
  assert.match(html, /--appearance-card-radius: 2px;\s*--appearance-card-border-style: outset;/);
  for (const source of [html, deployHtml]) {
    assert.match(source, /body :is\([\s\S]*\.home-news-panel,[\s\S]*\) \{\s*border-radius:\s*var\(--appearance-card-radius, ?16px\) !important;/);
    assert.match(source, /\[class\*="-card"\]:not\(\[class\*="-card-"\]\)/);
    assert.doesNotMatch(source, /\[class\*="-card"\](?!:not\(\[class\*="-card-"\]\))/);
  }
});

test('appearance selections update global classes, controls, and browser preference', function() {
  const state = appearanceFunctionContext();
  state.stored.spas1_main_theme = 'light';

  state.context.applyAdminAppearance('windows', 'macos', true);

  assert.equal(state.classes.has('ui-theme-candy'), false);
  assert.equal(state.classes.has('ui-font-linux'), false);
  assert.equal(state.classes.has('ui-theme-windows'), true);
  assert.equal(state.classes.has('ui-font-macos'), true);
  assert.equal(state.classes.has('app-light-mode'), true);
  assert.equal(state.selects.adminAppearanceTheme.value, 'windows');
  assert.equal(state.selects.adminAppearanceFont.value, 'macos');
  assert.equal(state.preview.dataset.theme, 'windows');
  assert.equal(state.preview.dataset.font, 'macos');
  assert.deepEqual(JSON.parse(state.stored.spas1_admin_appearance), { theme: 'windows', font: 'macos' });
});

test('light and dark toggle works without removing a selected UI preset', function() {
  const state = mainThemeToggleContext();

  state.context.toggleMainAppTheme();

  assert.equal(state.classes.has('ui-theme-candy'), true);
  assert.equal(state.classes.has('app-light-mode'), false);
  assert.equal(state.stored.spas1_main_theme, 'dark');
  assert.equal(state.themeSelector.value, 'ocean');
  assert.equal(state.rootClasses.has('ocean-theme'), true);
  assert.equal(state.rootClasses.has('light-mode'), false);
  assert.equal(state.stored.spas1m_custom_theme, 'ocean');
  assert.equal(state.controlStates.at(-1), false);

  state.context.toggleMainAppTheme();

  assert.equal(state.classes.has('ui-theme-candy'), true);
  assert.equal(state.classes.has('app-light-mode'), true);
  assert.equal(state.stored.spas1_main_theme, 'light');
  assert.equal(state.rootClasses.has('ocean-theme'), true);
  assert.equal(state.rootClasses.has('light-mode'), true);
  assert.equal(state.controlStates.at(-1), true);
});

test('custom appearance restores the previously selected light or dark mode', function() {
  const state = appearanceFunctionContext();

  state.context.applyAdminAppearance('candy', 'linux', false);
  assert.equal(state.classes.has('app-light-mode'), false);

  state.stored.spas1_main_theme = 'light';
  state.context.applyAdminAppearance('windows', 'linux', false);
  assert.equal(state.classes.has('app-light-mode'), true);
});

test('module theme changes do not override the global mode when a UI preset is active', function() {
  const state = customModuleThemeContext(true);

  state.context.changeCustomTheme('light');

  assert.equal(state.classes.has('app-light-mode'), false);
  assert.equal(state.rootClasses.has('light-mode'), false);
  assert.equal(state.stored.spas1_main_theme, 'dark');
  assert.equal(state.stored.spas1m_custom_theme, 'light');
  assert.equal(state.controlStates.at(-1), false);
});

test('module theme still controls global mode with the default UI preset', function() {
  const state = customModuleThemeContext(false);

  state.context.changeCustomTheme('light');

  assert.equal(state.classes.has('app-light-mode'), true);
  assert.equal(state.stored.spas1_main_theme, 'light');
  assert.equal(state.controlStates.at(-1), true);
});

test('returning to the default appearance restores the saved global light/dark mode', function() {
  const state = appearanceFunctionContext();
  state.context.applyAdminAppearance('candy', 'linux', false);
  state.context.applyAdminAppearance('spas', 'linux', false);

  assert.equal(state.classes.has('ui-theme-candy'), false);
  assert.equal(state.classes.has('app-light-mode'), false);
});

test('SPAS1 defaults to the Terminal UI theme and dark mode when no preference has been saved', function() {
  const state = appearanceFunctionContext();
  delete state.stored.spas1_main_theme;

  state.context.loadAdminAppearance();

  assert.equal(state.classes.has('ui-theme-terminal'), true);
  assert.equal(state.classes.has('app-light-mode'), false);
  assert.equal(state.selects.adminAppearanceTheme.value, 'terminal');
});

test('appearance selections update only the preview until applied', function() {
  const state = appearanceFunctionContext();
  state.selects.adminAppearanceTheme.value = 'windows';
  state.selects.adminAppearanceFont.value = 'macos';

  state.context.previewAdminAppearance();

  assert.equal(state.preview.dataset.theme, 'windows');
  assert.equal(state.preview.dataset.font, 'macos');
  assert.equal(state.classes.has('ui-theme-candy'), true);
  assert.equal(state.status.textContent, 'Pratinjau diperbarui. Tekan Terapkan untuk menggunakan pilihan ini.');
});

test('appearance handler rejects unsupported themes and fonts', function() {
  const state = appearanceFunctionContext();

  assert.throws(function() {
    state.context.applyAdminAppearance('unknown', 'macos', true);
  }, /tidak valid/);
});

test('appearance preferences stay isolated per browser and public landing defaults remain unchanged', function() {
  const firstBrowser = appearanceFunctionContext();
  const secondBrowser = appearanceFunctionContext();
  firstBrowser.context.applyAdminAppearance('pixel-art', 'linux', true);

  assert.deepEqual(JSON.parse(firstBrowser.stored.spas1_admin_appearance), { theme: 'pixel-art', font: 'linux' });
  assert.equal(secondBrowser.stored.spas1_admin_appearance, undefined);
  assert.equal(secondBrowser.classes.has('ui-theme-candy'), true);

  for (const landingFile of landingFiles) {
    const landing = fs.readFileSync(landingFile, 'utf8');
    const bootstrap = landing.match(/<script>\s*([\s\S]*?)<\/script>/);
    assert.ok(bootstrap, `${path.basename(path.dirname(landingFile))}: theme bootstrap exists`);
    const dataset = {};
    vm.runInNewContext(bootstrap[1], {
      document: { documentElement: { dataset: dataset } },
      localStorage: { getItem: function() { return null; } },
      console: { warn: function() {} }
    });
    assert.equal(dataset.theme, 'dark', `${path.basename(path.dirname(landingFile))}: public default remains dark`);
  }

  for (const page of [html, deployHtml]) {
    assert.match(page, /Preferensi tampilan hanya tersimpan di browser ini; pengunjung lain tetap menggunakan tema bawaan masing-masing/);
    assert.match(page, /Tampilan diterapkan dan disimpan hanya pada browser ini/);
  }
});
