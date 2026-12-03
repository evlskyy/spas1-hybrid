const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'app/index.html'), 'utf8');
const deployedHtml = fs.readFileSync(path.join(__dirname, '..', 'dist', 'app/index.html'), 'utf8');

function createCameraContext(isSecureContext, getUserMedia, failVideoLoad = false) {
  const listeners = {};
  const errors = [];
  let capturedStream = null;
  let trackingStarted = false;
  let trackStopped = false;
  const stream = {
    getTracks: function() {
      return [{ stop: function() { trackStopped = true; } }];
    }
  };
  const video = {
    readyState: 0,
    videoWidth: 1280,
    videoHeight: 720,
    paused: true,
    muted: true,
    onplay: null,
    addEventListener: function(name, callback) { listeners[name] = callback; },
    removeEventListener: function(name, callback) {
      if (listeners[name] === callback) delete listeners[name];
    },
    play: async function() {
      this.paused = false;
    }
  };
  Object.defineProperty(video, 'srcObject', {
    get: function() { return capturedStream; },
    set: function(value) {
      capturedStream = value;
      if (value) {
        this.readyState = 1;
        const eventName = failVideoLoad ? 'error' : 'loadedmetadata';
        if (listeners[eventName]) listeners[eventName]();
      }
    }
  });
  const classList = {
    add: function() {},
    remove: function() {}
  };
  const guidedScanClasses = new Set(['hidden']);
  const elements = {
    webcamVideo: video,
    faceCanvas: { width: 0, height: 0 },
    cameraStatusText: { innerHTML: '' },
    frErrorPanel: { classList: classList },
    frLoadingOverlay: { classList: classList },
    frGuidedScan: {
      classList: {
        add: function(name) { guidedScanClasses.add(name); },
        remove: function(name) { guidedScanClasses.delete(name); }
      }
    }
  };
  const cameraStart = html.indexOf('async function bukaKameraDepanOtomatis()');
  const cameraEnd = html.indexOf('\nfunction showCameraError', cameraStart);
  const stopStart = html.indexOf('\nfunction stopCamera()', cameraEnd);
  const stopEnd = html.indexOf('\nfunction runAIFaceTrackingLoop', stopStart);
  assert.notEqual(cameraStart, -1, 'Camera startup function is missing');
  assert.notEqual(cameraEnd, -1, 'Camera startup function boundary is missing');
  assert.notEqual(stopStart, -1, 'Camera cleanup function is missing');
  assert.notEqual(stopEnd, -1, 'Camera cleanup function boundary is missing');

  const context = {
    window: { isSecureContext: isSecureContext },
    navigator: { mediaDevices: { getUserMedia: getUserMedia } },
    document: { getElementById: function(id) { return elements[id]; } },
    cameraStream: null,
    faceTrackInterval: null,
    clearInterval: clearInterval,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    console: { error: function() {} },
    showCameraError: function(message) { errors.push(message); },
    runAIFaceTrackingLoop: function() { trackingStarted = true; }
  };
  vm.runInNewContext(
    html.slice(cameraStart, cameraEnd) + html.slice(stopStart, stopEnd),
    context
  );
  return {
    context: context,
    elements: elements,
    errors: errors,
    stream: stream,
    guidedScanIsVisible: function() { return !guidedScanClasses.has('hidden'); },
    trackWasStopped: function() { return trackStopped; },
    trackingStarted: function() { return trackingStarted; }
  };
}

test('attendance uses live high accuracy GPS and has no inner canvas animation', function() {
  assert.match(html, /enableHighAccuracy:\s*true/);
  assert.match(html, /maximumAge:\s*0/);
  assert.match(html, /navigator\.geolocation\.watchPosition/);
  assert.doesNotMatch(html, /pulseRadius|particles|bracketSize|fr-face-id-ring|fr-face-id-nodes/);
  assert.doesNotMatch(html, /-6\.1810, 106\.8260/);
  assert.match(deployedHtml, /Pulang Lembur/);
});

test('attendance menu includes overtime actions without the static face outline', function() {
  for (const page of [html, deployedHtml]) {
    assert.match(page, /triggerAbsenAction\('Masuk Lembur'\)/);
    assert.match(page, /triggerAbsenAction\('Pulang Lembur'\)/);
  }
  assert.doesNotMatch(html, /class="fr-face-id-outline"/);
  assert.doesNotMatch(html, /#CDEAFF/);
});

test('attendance panel visibility hides and restores panels explicitly', function() {
  for (const page of [html, deployedHtml]) {
    const panelClasses = new Set(['hidden']);
    const panel = {
      classList: {
        add: function(name) { panelClasses.add(name); },
        remove: function(name) { panelClasses.delete(name); }
      },
      style: { display: '' }
    };
    const helperStart = page.indexOf('function setAttendancePanelVisibility(');
    const helperEnd = page.indexOf('\nfunction triggerAbsenAction', helperStart);
    assert.notEqual(helperStart, -1, 'Attendance visibility helper is missing');
    assert.notEqual(helperEnd, -1, 'Attendance visibility helper boundary is missing');
    const context = {
      document: { getElementById: function() { return panel; } }
    };
    vm.runInNewContext(page.slice(helperStart, helperEnd), context);

    context.setAttendancePanelVisibility('screen-scan-wajah', true);
    assert.equal(panelClasses.has('hidden'), false);
    assert.equal(panel.style.display, '');
    context.setAttendancePanelVisibility('screen-scan-wajah', false);
    assert.equal(panelClasses.has('hidden'), true);
    assert.equal(panel.style.display, 'none');
  }
});

test('attendance front camera is mirrored in preview and captured photo', async function() {
  const calls = [];
  const camera = createCameraContext(true, async function(constraints) {
    calls.push(constraints);
    if (calls.length === 1) {
      const error = new Error('Unsupported preferred constraints');
      error.name = 'OverconstrainedError';
      throw error;
    }
    return camera.stream;
  });

  await camera.context.bukaKameraDepanOtomatis();

  assert.equal(calls.length, 2);
  assert.equal(calls[0].video.facingMode.ideal, 'user');
  assert.equal(calls[1].video, true);
  assert.equal(calls[1].audio, false);
  assert.equal(camera.elements.webcamVideo.srcObject, camera.stream);
  assert.equal(camera.elements.faceCanvas.width, 1280);
  assert.equal(camera.elements.faceCanvas.height, 720);
  assert.equal(camera.guidedScanIsVisible(), true, 'The guided camera steps should appear when the camera opens');
  assert.equal(camera.trackingStarted(), true);
  assert.deepEqual(camera.errors, []);
  assert.match(html, /class="fr-camera-mirrored[^\"]*"/);
  assert.match(html, /\.fr-camera-mirrored \{ transform: scaleX\(-1\); \}/);
  assert.match(html, /captureCtx\.translate\(captureCanvas\.width, 0\);\s*captureCtx\.scale\(-1, 1\);\s*captureCtx\.drawImage\(video, 0, 0\)/);
  assert.match(html, /captureCtx\.drawImage\(video, 0, 0\)/);
});

test('guided camera steps run before automatic local photo capture', function() {
  for (const page of [html, deployedHtml]) {
    assert.match(page, /class="fr-guided-scan hidden" id="frGuidedScan"/);
    assert.match(page, /Gerakan tidak dideteksi dan wajah tidak diverifikasi/);
    assert.match(page, /\.fr-guided-ring::before[\s\S]*?mask: radial-gradient/);
    assert.match(page, /Gerakkan kepala perlahan untuk melengkapi lingkaran/);
  }

  const classes = new Set();
  const guidedScanClasses = new Set();
  const elements = {
    frGuidedScan: { classList: { add: function(name) { guidedScanClasses.add(name); } } },
    frGuidedStepLabel: { textContent: '' },
    frGuidedStepCount: { textContent: '' },
    frFilePreview: { style: { display: 'none' } },
    frFilePreviewImg: { src: '' },
    cameraStatusText: { innerHTML: '' }
  };
  const drawingContext = {
    clearRect: function() {},
    beginPath: function() {},
    arc: function() {},
    stroke: function() {},
    fill: function() {},
    fillRect: function() {},
    moveTo: function() {},
    lineTo: function() {},
    createRadialGradient: function() { return { addColorStop: function() {} }; }
  };
  const captureCanvas = {
    getContext: function() { return { translate: function() {}, scale: function() {}, drawImage: function() {} }; },
    toDataURL: function() { return 'data:image/jpeg;base64,captured'; }
  };
  let intervalCallback;
  const context = {
    document: {
      getElementById: function(id) { return elements[id]; },
      createElement: function(name) {
        assert.equal(name, 'canvas');
        return captureCanvas;
      }
    },
    Math: Math,
    Date: Date,
    setInterval: function(callback) { intervalCallback = callback; return 1; },
    clearInterval: function() {},
    console: { error: function() {} },
    showToast: function() {},
    faceTrackInterval: null,
    capturedFaceFileBase64: ''
  };
  const trackingStart = html.indexOf('function runAIFaceTrackingLoop(');
  const trackingEnd = html.indexOf('\n(function()', trackingStart);
  assert.notEqual(trackingStart, -1, 'Face animation function is missing');
  assert.notEqual(trackingEnd, -1, 'Face animation function boundary is missing');
  vm.runInNewContext(html.slice(trackingStart, trackingEnd), context);
  const video = { paused: false, ended: false, videoWidth: 640, videoHeight: 480 };
  const canvas = {
    width: 640,
    height: 480,
    getContext: function() { return drawingContext; }
  };

  context.runAIFaceTrackingLoop(video, canvas, elements.cameraStatusText);
  for (let tick = 0; tick < 13; tick++) intervalCallback();
  assert.equal(elements.frGuidedStepLabel.textContent, 'Lanjutkan gerakan kepala secara perlahan');
  assert.equal(elements.frGuidedStepCount.textContent, 'LANGKAH 2 DARI 4');
  assert.equal(elements.frFilePreview.style.display, 'none');
  for (let tick = 13; tick < 48; tick++) intervalCallback();

  assert.equal(elements.frFilePreview.style.display, 'block');
  assert.equal(elements.frFilePreviewImg.src, 'data:image/jpeg;base64,captured');
  assert.equal(guidedScanClasses.has('hidden'), true);
  assert.match(elements.cameraStatusText.innerHTML, /Foto tertangkap/);
  assert.match(html, /Gerakan tidak dideteksi dan wajah tidak diverifikasi/);
  assert.match(html, /Foto tertangkap; identitas tidak diverifikasi/);
});

test('attendance scan cleanup stops animation and clears photo state on logout', function() {
  for (const page of [html, deployedHtml]) {
    const classes = new Set();
    const elements = {
      'screen-scan-wajah': { classList: { add: function(name) { classes.add(name); } }, style: { display: '' } },
      frFilePreview: { style: { display: 'block' } },
      frFilePreviewImg: { removeAttribute: function(name) { this.removedAttribute = name; } },
      frFileInputGallery: { value: 'gallery.jpg' },
      frFileInputCamera: { value: 'camera.jpg' },
      faceCanvas: { width: 640, height: 480, getContext: function() { return { clearRect: function() {} }; } }
    };
    const context = {
      document: { getElementById: function(id) { return elements[id]; } },
      setAttendancePanelVisibility: function(id, visible) {
        const panel = elements[id];
        if (visible) {
          panel.classList.remove('hidden');
          panel.style.display = '';
        } else {
          panel.classList.add('hidden');
          panel.style.display = 'none';
        }
      },
      capturedFaceFileBase64: 'data:image/jpeg;base64,captured',
      stopCamera: function() { context.cameraStopped = true; }
    };
    const cleanupStart = page.indexOf('function resetAttendanceScan()');
    const cleanupEnd = page.indexOf('\nfunction kembaliKeMenuAbsen()', cleanupStart);
    assert.notEqual(cleanupStart, -1, 'Attendance scan cleanup function is missing');
    assert.notEqual(cleanupEnd, -1, 'Attendance scan cleanup function boundary is missing');
    vm.runInNewContext(page.slice(cleanupStart, cleanupEnd), context);

    context.resetAttendanceScan();

    assert.equal(context.cameraStopped, true);
    assert.equal(classes.has('hidden'), true);
    assert.equal(elements['screen-scan-wajah'].style.display, 'none');
    assert.equal(elements.frFilePreview.style.display, 'none');
    assert.equal(elements.frFilePreviewImg.removedAttribute, 'src');
    assert.equal(elements.frFileInputGallery.value, '');
    assert.equal(elements.frFileInputCamera.value, '');
    assert.equal(context.capturedFaceFileBase64, '');
    assert.match(page, /function logoutKaryawan\(onComplete\) \{\s*resetAttendanceScan\(\);/);
    assert.match(page, /function kembaliKeMenuAbsen\(\) \{ resetAttendanceScan\(\); setAttendancePanelVisibility\('screen-menu-absen', true\); \}/);
  }
});

test('attendance camera reports insecure origins without requesting camera access', async function() {
  let requestCount = 0;
  const camera = createCameraContext(false, async function() {
    requestCount++;
    return camera.stream;
  });

  await camera.context.bukaKameraDepanOtomatis();

  assert.equal(requestCount, 0);
  assert.match(camera.errors[0], /HTTPS atau localhost/);
});

test('attendance camera releases its stream when video initialization fails', async function() {
  const camera = createCameraContext(true, async function() {
    return camera.stream;
  }, true);

  await camera.context.bukaKameraDepanOtomatis();

  assert.equal(camera.trackWasStopped(), true);
  assert.match(camera.errors[0], /Video kamera gagal dimuat/);
});
