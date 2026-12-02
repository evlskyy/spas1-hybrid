(function () {
  'use strict';

  const SUPABASE_URL = 'https://kgmmbjcpztioelowwdra.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_Cs2hp-afSUSdalvJbH6PAw_wtTvMSnh';
  const TURNSTILE_SITE_KEY = '0x4AAAAAAF3sAYF7x9jLCvP4';
  const form = document.getElementById('sppgRegistrationForm');
  if (!form) return;

  const province = document.getElementById('sppgProvince');
  const regency = document.getElementById('sppgRegency');
  const district = document.getElementById('sppgDistrict');
  const nameInput = document.getElementById('sppgName');
  const slugInput = document.getElementById('sppgSlug');
  const regionMessage = document.getElementById('regionMessage');
  const formMessage = document.getElementById('formMessage');
  const submitButton = document.getElementById('submitButton');
  const successPanel = document.getElementById('successPanel');
  const optionCache = new Map();
  const localStaticPreviewHosts = ['localhost', '127.0.0.1', '[::1]'];
  let slugEdited = false;
  let turnstileToken = '';
  let turnstileWidgetId = null;
  let turnstileLoadPromise = null;
  let provinceRequest = 0;
  let regencyRequest = 0;

  function showFormMessage(message, isError) {
    formMessage.textContent = message;
    formMessage.className = 'form-message visible' + (isError ? ' error' : '');
  }

  function showRegionMessage(message, isError) {
    regionMessage.textContent = message;
    regionMessage.classList.toggle('error', Boolean(isError));
  }

  async function fetchRegions(level, parentCode) {
    const key = level + ':' + (parentCode || '');
    if (optionCache.has(key)) return optionCache.get(key);
    const params = new URLSearchParams({ level: level });
    if (parentCode) params.set('parentCode', parentCode);
    const response = await fetch('/api/regions?' + params.toString(), {
      headers: { Accept: 'application/json' },
      cache: 'no-store'
    });
    if (!response.ok) {
      if (response.status === 404 && localStaticPreviewHosts.includes(window.location.hostname)) {
        throw new Error('Daftar wilayah tidak tersedia di Live Server karena /api/regions memerlukan Cloudflare Pages Functions. Gunakan Cloudflare Pages dev untuk preview lokal.');
      }
      throw new Error('Daftar wilayah gagal dimuat (HTTP ' + response.status + ').');
    }
    const result = await response.json();
    if (!result || !Array.isArray(result.data) ||
        !result.data.every(function (item) {
          return item && typeof item.code === 'string' && typeof item.name === 'string';
        })) {
      throw new Error('Format data wilayah tidak valid.');
    }
    const normalized = result.data.map(function (item) {
      return { code: item.code.trim(), name: item.name.trim() };
    });
    optionCache.set(key, normalized);
    return normalized;
  }

  function setOptions(select, placeholder, options) {
    select.replaceChildren(new Option(placeholder, ''));
    options.forEach(function (item) {
      const option = new Option(item.name, item.code);
      select.appendChild(option);
    });
    select.disabled = options.length === 0;
  }

  function slugify(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function updateSlug() {
    if (slugEdited) return;
    const regionNames = [district, regency, province].map(function (select) {
      return select.selectedOptions[0] ? select.selectedOptions[0].textContent.trim() : '';
    });
    if (!nameInput.value.trim() || !province.value || !regency.value || !district.value ||
        regionNames.some(function (value) { return !value; })) {
      slugInput.value = '';
      return;
    }
    let slug = slugify([nameInput.value].concat(regionNames).join('-'));
    if (slug.length > 63) {
      const suffix = '-' + district.value.replace(/[^0-9]/g, '');
      slug = slug.slice(0, 63 - suffix.length).replace(/-+$/g, '') + suffix;
    }
    slugInput.value = slug;
  }

  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (turnstileLoadPromise) return turnstileLoadPromise;
    turnstileLoadPromise = new Promise(function (resolve, reject) {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = function () {
        if (window.turnstile) resolve(window.turnstile);
        else reject(new Error('Verifikasi keamanan tidak dapat dimuat.'));
      };
      script.onerror = function () {
        reject(new Error('Gagal memuat verifikasi keamanan Cloudflare.'));
      };
      document.head.appendChild(script);
    });
    return turnstileLoadPromise;
  }

  async function initializeTurnstile() {
    try {
      const turnstile = await loadTurnstile();
      turnstileWidgetId = turnstile.render('#turnstileWidget', {
        sitekey: TURNSTILE_SITE_KEY,
        theme: 'dark',
        callback: function (token) { turnstileToken = token; },
        'expired-callback': function () { turnstileToken = ''; },
        'error-callback': function () {
          turnstileToken = '';
          showFormMessage('Verifikasi keamanan gagal dimuat. Muat ulang halaman untuk mencoba kembali.', true);
        }
      });
    } catch (error) {
      showFormMessage(error.message, true);
      document.querySelector('#turnstileWidget .turnstile-placeholder').textContent = error.message;
    }
  }

  async function loadProvinces() {
    province.disabled = true;
    showRegionMessage('Memuat daftar provinsi Indonesia...', false);
    try {
      const options = await fetchRegions('provinces', '');
      setOptions(province, 'Pilih provinsi', options);
      showRegionMessage('Pilih provinsi untuk melanjutkan.', false);
    } catch (error) {
      setOptions(province, 'Daftar provinsi gagal dimuat', []);
      showRegionMessage(error.message, true);
    }
  }

  province.addEventListener('change', async function () {
    const requestId = ++provinceRequest;
    ++regencyRequest;
    setOptions(regency, 'Memuat kabupaten/kota...', []);
    setOptions(district, 'Pilih kabupaten/kota terlebih dahulu', []);
    updateSlug();
    if (!province.value) {
      showRegionMessage('Pilih provinsi untuk memuat kabupaten/kota.', false);
      return;
    }
    const selectedCode = province.value;
    showRegionMessage('Memuat daftar kabupaten/kota...', false);
    try {
      const options = await fetchRegions('regencies', selectedCode);
      if (requestId !== provinceRequest || province.value !== selectedCode) return;
      setOptions(regency, 'Pilih kabupaten/kota', options);
      showRegionMessage('Pilih kabupaten/kota.', false);
    } catch (error) {
      if (requestId !== provinceRequest) return;
      setOptions(regency, 'Daftar kabupaten/kota gagal dimuat', []);
      showRegionMessage(error.message, true);
    }
  });

  regency.addEventListener('change', async function () {
    const requestId = ++regencyRequest;
    setOptions(district, 'Memuat kecamatan...', []);
    updateSlug();
    if (!regency.value) {
      showRegionMessage('Pilih kabupaten/kota untuk memuat kecamatan.', false);
      return;
    }
    const selectedCode = regency.value;
    showRegionMessage('Memuat daftar kecamatan...', false);
    try {
      const options = await fetchRegions('districts', selectedCode);
      if (requestId !== regencyRequest || regency.value !== selectedCode) return;
      setOptions(district, 'Pilih kecamatan', options);
      showRegionMessage('Pilih kecamatan.', false);
    } catch (error) {
      if (requestId !== regencyRequest) return;
      setOptions(district, 'Daftar kecamatan gagal dimuat', []);
      showRegionMessage(error.message, true);
    }
  });

  district.addEventListener('change', function () {
    updateSlug();
    if (district.value) {
      showRegionMessage(
        'Wilayah: ' + district.selectedOptions[0].textContent.trim() + ', ' +
        regency.selectedOptions[0].textContent.trim() + ', ' +
        province.selectedOptions[0].textContent.trim() + '.',
        false
      );
    }
  });

  nameInput.addEventListener('input', updateSlug);
  slugInput.addEventListener('input', function () { slugEdited = true; });

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (!form.reportValidity()) return;
    if (!turnstileToken) {
      showFormMessage('Selesaikan verifikasi keamanan terlebih dahulu.', true);
      return;
    }

    const payload = {
      action: 'submitOrganizationRequest',
      name: nameInput.value.trim(),
      slug: slugInput.value.trim().toLowerCase(),
      provinceCode: province.value,
      provinceName: province.selectedOptions[0].textContent.trim(),
      regencyCode: regency.value,
      regencyName: regency.selectedOptions[0].textContent.trim(),
      districtCode: district.value,
      districtName: district.selectedOptions[0].textContent.trim(),
      contactName: document.getElementById('contactName').value.trim(),
      contactEmail: document.getElementById('contactEmail').value.trim(),
      contactPhone: document.getElementById('contactPhone').value.trim(),
      turnstileToken: turnstileToken
    };

    submitButton.disabled = true;
    submitButton.textContent = 'Mengirim pendaftaran...';
    formMessage.className = 'form-message';
    try {
      const response = await fetch(SUPABASE_URL + '/functions/v1/volunteer-registration', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + SUPABASE_ANON_KEY,
          'apikey': SUPABASE_ANON_KEY
        },
        body: JSON.stringify(payload),
        cache: 'no-store'
      });
      let result;
      try {
        result = await response.json();
      } catch (error) {
        throw new Error('Respons pendaftaran tidak valid: ' + error.message);
      }
      if (!response.ok || result.status !== 'success') {
        throw new Error(result.error || 'Pendaftaran belum berhasil. Silakan coba kembali.');
      }
      form.hidden = true;
      successPanel.hidden = false;
      successPanel.classList.add('visible');
      successPanel.focus();
    } catch (error) {
      showFormMessage(error.message, true);
      if (window.turnstile && turnstileWidgetId !== null) {
        window.turnstile.reset(turnstileWidgetId);
        turnstileToken = '';
      }
    } finally {
      submitButton.disabled = false;
      submitButton.innerHTML = 'Kirim pendaftaran <span aria-hidden="true">→</span>';
    }
  });

  loadProvinces();
  initializeTurnstile();
})();
