(() => {
  'use strict';

  const VENDOR_PROMISES = {
    pdfLib: null,
    fontkit: null,
    pako: null,
  };
  let allVendorsPromise = null;

  function loadScriptOnce(src, globalCheck) {
    if (globalCheck()) return Promise.resolve();
    const existing = document.querySelector(`script[data-slidepdf-vendor="${src}"]`);
    if (existing && existing.dataset.loaded === '1') return Promise.resolve();

    return new Promise((resolve, reject) => {
      const sc = existing || document.createElement('script');
      if (!existing) {
        sc.src = src;
        sc.async = true;
        sc.dataset.slidepdfVendor = src;
      }
      sc.addEventListener(
        'load',
        () => {
          sc.dataset.loaded = '1';
          resolve();
        },
        { once: true }
      );
      sc.addEventListener(
        'error',
        () => {
          if (!existing) sc.remove();
          reject(new Error(`Falha ao carregar biblioteca: ${src}`));
        },
        { once: true }
      );
      if (!existing) document.head.appendChild(sc);
    });
  }

  function loadVendors() {
    if (window.PDFLib && window.fontkit && window.pako) {
      return Promise.resolve();
    }
    if (!allVendorsPromise) {
      VENDOR_PROMISES.pdfLib = VENDOR_PROMISES.pdfLib || loadScriptOnce('./vendor/pdf-lib.min.js', () => Boolean(window.PDFLib));
      VENDOR_PROMISES.fontkit = VENDOR_PROMISES.fontkit || loadScriptOnce('./vendor/fontkit.umd.min.js', () => Boolean(window.fontkit));
      VENDOR_PROMISES.pako =
        VENDOR_PROMISES.pako ||
        (window.pako
          ? Promise.resolve()
          : import(new URL('./vendor/pako.mjs', document.baseURI).href).then((mod) => {
              window.pako = mod.default || mod;
            }));

      allVendorsPromise = Promise.all([
        VENDOR_PROMISES.pdfLib,
        VENDOR_PROMISES.fontkit,
        VENDOR_PROMISES.pako,
      ]).catch((err) => {
        allVendorsPromise = null;
        VENDOR_PROMISES.pdfLib = null;
        VENDOR_PROMISES.fontkit = null;
        VENDOR_PROMISES.pako = null;
        throw err;
      });
    }
    return allVendorsPromise;
  }

  function applyUiState(detail) {
    if (!detail || typeof detail !== 'object') return;

    if (typeof detail.darkMode === 'boolean') {
      const btnTheme = document.getElementById('btnTheme');
      if (btnTheme) {
        const sun = btnTheme.querySelector('[data-theme-icon="sun"]');
        const moon = btnTheme.querySelector('[data-theme-icon="moon"]');
        sun?.classList.toggle('hidden', !detail.darkMode);
        moon?.classList.toggle('hidden', detail.darkMode);
      }
    }

    if (typeof detail.selectionLocked === 'boolean') {
      const btnLock = document.getElementById('pLock');
      if (btnLock) {
        const label = detail.selectionLocked ? 'Desbloquear' : 'Bloquear';
        btnLock.title = label;
        btnLock.setAttribute('aria-label', label);
        const lockedIcon = btnLock.querySelector('[data-lock-icon="locked"]');
        const unlockedIcon = btnLock.querySelector('[data-lock-icon="unlocked"]');
        lockedIcon?.classList.toggle('hidden', !detail.selectionLocked);
        unlockedIcon?.classList.toggle('hidden', detail.selectionLocked);
      }
    }
  }

  window.__SLIDEPDF_NEXT_HOST__ = true;
  window.__SLIDEPDF_LOAD_VENDOR_LIBS__ = loadVendors;
  window.addEventListener('slidepdf:ui-state', (event) => applyUiState(event?.detail));

  async function boot() {
    const overlay = document.getElementById('slidepdfBootOverlay');
    const errorBox = document.getElementById('slidepdfBootError');
    const spinnerBox = document.getElementById('slidepdfBootSpinner');
    const errorMsg = document.getElementById('slidepdfBootErrorMsg');

    try {
      const initialDark = document.documentElement.dataset.theme === 'dark';
      applyUiState({ darkMode: initialDark, selectionLocked: false });

      if (typeof window.SlidePDF?.mount !== 'function') {
        throw new Error('Motor do SlidePDF Studio não foi inicializado corretamente.');
      }
      await window.SlidePDF.mount();
      overlay?.classList.add('hidden');
      overlay?.setAttribute('aria-hidden', 'true');
    } catch (err) {
      console.error('[SlidePDF Boot Error]', err);
      spinnerBox?.classList.add('hidden');
      errorBox?.classList.remove('hidden');
      if (errorMsg) {
        errorMsg.textContent = err?.message || 'Erro ao inicializar o editor.';
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
