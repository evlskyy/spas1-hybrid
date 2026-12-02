const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
const deployedHtml = fs.readFileSync(path.join(root, 'dist/app/index.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
const serviceWorker = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
const installScriptStart = html.indexOf('let spas1InstallPrompt = null;');
const installScriptEnd = html.indexOf('</script>', installScriptStart);
const installScript = html.slice(installScriptStart, installScriptEnd);

function createInstallContext(standalone) {
  const listeners = new Map();
  const toastMessages = [];
  let dialogOpened = false;
  const context = {
    console: { error() {} },
    document: {
      getElementById() {
        return { showModal() { dialogOpened = true; } };
      }
    },
    navigator: { standalone },
    window: {
      addEventListener(name, listener) { listeners.set(name, listener); },
      matchMedia() { return { matches: standalone }; },
      showToast(message) { toastMessages.push(message); }
    }
  };
  vm.runInNewContext(installScript, context);
  return { context, listeners, toastMessages, dialogOpened: () => dialogOpened };
}

function pngDimensions(filePath) {
  const image = fs.readFileSync(filePath);
  assert.equal(image.toString('hex', 0, 8), '89504e470d0a1a0a');
  return {
    width: image.readUInt32BE(16),
    height: image.readUInt32BE(20)
  };
}

test('main app advertises and registers the installable PWA', function() {
  for (const page of [html, deployedHtml]) {
    assert.match(page, /rel="manifest" href="\/manifest\.webmanifest"/);
    assert.match(page, /apple-mobile-web-app-capable/);
    assert.match(page, /serviceWorker\.register\('\/service-worker\.js'/);
    assert.match(page, /<button id="btnDownloadApp" type="button" onclick="installSpas1App\(\)"/);
    assert.match(page, /beforeinstallprompt/);
    assert.match(page, /id="spas1InstallDialog"/);
    assert.match(page, /iPhone\/iPad:<\/strong> buka SPAS1 melalui Safari/);
  }
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/app/');
  assert.equal(manifest.scope, '/');
});

test('install button uses the browser install prompt when available', async function() {
  const install = createInstallContext(false);
  let promptPrevented = false;
  let promptShown = false;
  install.listeners.get('beforeinstallprompt')({
    preventDefault() { promptPrevented = true; },
    async prompt() { promptShown = true; },
    userChoice: Promise.resolve({ outcome: 'accepted' })
  });

  await install.context.window.installSpas1App();

  assert.equal(promptPrevented, true);
  assert.equal(promptShown, true);
  assert.equal(install.toastMessages[0], 'SPAS1 berhasil dipasang di perangkat.');
});

test('install button opens device instructions when browser installation is unavailable', async function() {
  const install = createInstallContext(false);
  await install.context.window.installSpas1App();
  assert.equal(install.dialogOpened(), true);
});

test('manifest icons have the required dimensions and maskable safe area', function() {
  const iconSizes = new Map(manifest.icons.map(function(icon) {
    return [icon.src, icon.sizes];
  }));
  assert.equal(iconSizes.get('/assets/pwa-icon-192.png'), '192x192');
  assert.equal(iconSizes.get('/assets/pwa-icon-512.png'), '512x512');
  assert.equal(iconSizes.get('/assets/pwa-icon-maskable-512.png'), '512x512');
  assert.equal(pngDimensions(path.join(root, 'assets/pwa-icon-192.png')).width, 192);
  assert.equal(pngDimensions(path.join(root, 'assets/pwa-icon-192.png')).height, 192);
  assert.deepEqual(pngDimensions(path.join(root, 'assets/pwa-icon-512.png')), { width: 512, height: 512 });
  assert.deepEqual(pngDimensions(path.join(root, 'assets/pwa-icon-maskable-512.png')), { width: 512, height: 512 });
  assert.match(manifest.icons.find(function(icon) { return icon.purpose === 'maskable'; }).src, /maskable/);
});

test('service worker caches only static shell assets and uses an offline navigation fallback', function() {
  assert.match(serviceWorker, /const OFFLINE_URL = '\/offline';/);
  assert.match(serviceWorker, /const STATIC_ASSETS = \[[\s\S]*?OFFLINE_URL[\s\S]*?manifest\.webmanifest[\s\S]*?pwa-icon/);
  assert.match(serviceWorker, /if \(request\.mode === 'navigate'\)[\s\S]*?fetch\(request\)\.catch[\s\S]*?caches\.match\(OFFLINE_URL\)/);
  assert.match(serviceWorker, /if \(!STATIC_ASSETS\.includes\(requestUrl\.pathname\)\) return/);
  assert.match(serviceWorker, /caches\.open\(CACHE_NAME\)[\s\S]*?cache\.put\(request,\s*response\.clone\(\)\)/);
  assert.match(serviceWorker, /console\.error\('PWA static asset cache failed:'/);
});

