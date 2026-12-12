(() => {
  'use strict';

  // Losowy seed dla tej konkretnej karty (zmienia odcisk Canvas między kartami)
  const sessionSeed = Math.floor(Math.random() * 1000000) + 1;

  // 1. ZERO-COOKIE w JavaScript (document.cookie + CookieStore API)
  try {
    Object.defineProperty(Document.prototype, 'cookie', {
      get: () => '',
      set: () => {},
      configurable: false
    });
  } catch (_) {}

  if ('cookieStore' in window) {
    try {
      const noopPromise = () => Promise.resolve(null);
      Object.defineProperty(window, 'cookieStore', {
        value: Object.freeze({
          get: noopPromise,
          getAll: () => Promise.resolve([]),
          set: () => Promise.resolve(),
          delete: () => Promise.resolve()
        }),
        configurable: false
      });
    } catch (_) {}
  }

  // 2. MASKOWANIE JĘZYKA I SPRZĘTU (unifikacja z większością użytkowników)
  const defineGetter = (obj, prop, value) => {
    try {
      Object.defineProperty(obj, prop, { get: () => value, configurable: true });
    } catch (_) {}
  };

  defineGetter(Navigator.prototype, 'language', 'en-US');
  defineGetter(Navigator.prototype, 'languages', Object.freeze(['en-US', 'en']));
  defineGetter(Navigator.prototype, 'hardwareConcurrency', 4);
  defineGetter(Navigator.prototype, 'deviceMemory', 8);
  defineGetter(Navigator.prototype, 'webdriver', false);
  defineGetter(Navigator.prototype, 'doNotTrack', '1');

  // Wyłączenie Battery API (częsty wektor śledzenia)
  if (Navigator.prototype.getBattery) {
    Navigator.prototype.getBattery = () => Promise.reject(new Error('Not allowed'));
  }

  // 3. STADARYZACJA STREFY CZASOWEJ DO UTC
  Date.prototype.getTimezoneOffset = function () {
    return 0;
  };

  const origResolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;
  Intl.DateTimeFormat.prototype.resolvedOptions = function () {
    const opts = origResolvedOptions.apply(this, arguments);
    return { ...opts, timeZone: 'UTC', locale: 'en-US' };
  };

  // 4. MASKOWANIE ROZDZIELCZOŚCI EKRANU (zwraca rozmiar okna zamiast fizycznego monitora)
  defineGetter(Screen.prototype, 'width', window.innerWidth || 1280);
  defineGetter(Screen.prototype, 'height', window.innerHeight || 720);
  defineGetter(Screen.prototype, 'availWidth', window.innerWidth || 1280);
  defineGetter(Screen.prototype, 'availHeight', window.innerHeight || 720);
  defineGetter(Screen.prototype, 'colorDepth', 24);
  defineGetter(Screen.prototype, 'pixelDepth', 24);

  // 5. MASKOWANIE KARTY GRAFICZNEJ (WebGL / WebGL2)
  const patchWebGL = (proto) => {
    if (!proto || !proto.getParameter) return;
    const origGetParameter = proto.getParameter;
    proto.getParameter = function (param) {
      if (param === 37445) return 'Google Inc. (Intel)'; // UNMASKED_VENDOR_WEBGL
      if (param === 37446) {
        return 'ANGLE (Intel, Intel(R) UHD Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)'; // UNMASKED_RENDERER_WEBGL
      }
      return origGetParameter.apply(this, arguments);
    };
  };
  patchWebGL(window.WebGLRenderingContext && WebGLRenderingContext.prototype);
  patchWebGL(window.WebGL2RenderingContext && WebGL2RenderingContext.prototype);

  // 6. CANVAS FARBLING (niewidoczny szum ±1 na wybranych pikselach)
  const applyCanvasNoise = (canvas) => {
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx || canvas.width === 0 || canvas.height === 0) return;
      const w = Math.min(canvas.width, 64);
      const h = Math.min(canvas.height, 64);
      const img = ctx.getImageData(0, 0, w, h);
      const data = img.data;
      for (let i = 0; i < data.length; i += 28) {
        const delta = ((sessionSeed + i) % 3) - 1; // -1, 0 lub +1
        data[i] = Math.max(0, Math.min(255, data[i] + delta));
      }
      ctx.putImageData(img, 0, 0);
    } catch (_) {}
  };

  const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL = function () {
    applyCanvasNoise(this);
    return origToDataURL.apply(this, arguments);
  };

  const origToBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function () {
    applyCanvasNoise(this);
    return origToBlob.apply(this, arguments);
  };
})();
