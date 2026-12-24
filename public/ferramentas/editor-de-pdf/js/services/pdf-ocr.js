(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { S, pg, selEls, utils, model, storage, geom, render } = App;
  const { $, clamp, r1, normalizeHex, toast } = utils;

  const TESSERACT_VER = '5.1.1';
  const TESSERACT_CORE_VER = '5.1.0';

  const PDFJS_WORKER_CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';

  let pdfJsLoaderPromise = null;
  let pdfWorkerBlobUrl = null;
  let pdfWorkerDisabledFallback = false;
  let tesseractLoaderPromise = null;
  const OCR_WORKER_IDLE_MS = 120000; // Libera memória WASM após 2 min sem uso
  let cachedTessWorker = null;   // { lang, worker } reutilizado entre execuções
  let tessIdleTimer = null;
  let activeOcrCancelled = false;

  // Cache de renderização de página PDF em alta resolução para recortes Lens instantâneos
  const pdfCanvasCache = new Map();

  // =========================================================================
  // 1. CARREGADORES SOB DEMANDA E DETECÇÃO DE RECURSOS DO NAVEGADOR
  // =========================================================================
  function hasNativeTextDetector() {
    return typeof window.TextDetector === 'function';
  }

  function getPdfWorkerSrc() {
    if (pdfWorkerBlobUrl) return pdfWorkerBlobUrl;
    if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        const blob = new Blob([`importScripts(${JSON.stringify(PDFJS_WORKER_CDN)});`], {
          type: 'application/javascript',
        });
        pdfWorkerBlobUrl = URL.createObjectURL(blob);
        return pdfWorkerBlobUrl;
      } catch {}
    }
    return PDFJS_WORKER_CDN;
  }

  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfJsLoaderPromise) return pdfJsLoaderPromise;

    pdfJsLoaderPromise = new Promise((resolve) => {
      const sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
      sc.onload = () => {
        if (window.pdfjsLib?.GlobalWorkerOptions) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = getPdfWorkerSrc();
        }
        resolve(window.pdfjsLib || null);
      };
      sc.onerror = () => {
        pdfJsLoaderPromise = null;
        resolve(null);
      };
      document.head.appendChild(sc);
    });
    return pdfJsLoaderPromise;
  }

  async function openPdfDocument(bytes) {
    const pdfjs = await loadPdfJs();
    if (!pdfjs || !bytes) return null;

    if (!pdfWorkerDisabledFallback && window.location.protocol !== 'file:') {
      try {
        if (pdfjs.GlobalWorkerOptions && !pdfjs.GlobalWorkerOptions.workerSrc) {
          pdfjs.GlobalWorkerOptions.workerSrc = getPdfWorkerSrc();
        }
        return await pdfjs.getDocument({ data: bytes.slice(0) }).promise;
      } catch (err) {
        console.warn('[SlidePDF] Web Worker do pdf.js indisponível, usando modo compatível:', err);
        pdfWorkerDisabledFallback = true;
      }
    }

    return pdfjs.getDocument({ data: bytes.slice(0), disableWorker: true }).promise;
  }

  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (tesseractLoaderPromise) return tesseractLoaderPromise;

    tesseractLoaderPromise = new Promise((resolve) => {
      const sc = document.createElement('script');
      sc.src = `https://cdn.jsdelivr.net/npm/tesseract.js@${TESSERACT_VER}/dist/tesseract.min.js`;
      sc.onload = () => resolve(window.Tesseract || null);
      sc.onerror = () => {
        tesseractLoaderPromise = null;
        resolve(null);
      };
      document.head.appendChild(sc);
    });
    return tesseractLoaderPromise;
  }

  function clearTessIdleTimer() {
    if (tessIdleTimer) {
      clearTimeout(tessIdleTimer);
      tessIdleTimer = null;
    }
  }

  function scheduleTessIdleCleanup() {
    clearTessIdleTimer();
    if (!cachedTessWorker) return;
    tessIdleTimer = setTimeout(() => {
      tessIdleTimer = null;
      terminateCachedWorker();
    }, OCR_WORKER_IDLE_MS);
  }

  function revokePdfWorkerBlob() {
    if (!pdfWorkerBlobUrl) return;
    try { URL.revokeObjectURL(pdfWorkerBlobUrl); } catch {}
    pdfWorkerBlobUrl = null;
    if (window.pdfjsLib?.GlobalWorkerOptions) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = '';
    }
  }

  async function terminateCachedWorker() {
    clearTessIdleTimer();
    if (!cachedTessWorker) return;
    const w = cachedTessWorker.worker;
    cachedTessWorker = null;
    try { await w.terminate(); } catch {}
  }

  // =========================================================================
  // 2. AMOSTRAGEM DE CORES E PIPELINE DE VISÃO COMPUTACIONAL (PRÉ-OCR)
  // =========================================================================
  function rgbToHex(r, g, b) {
    const h = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
    return `#${h(r)}${h(g)}${h(b)}`;
  }

  function medianNum(arr) {
    if (!arr.length) return 255;
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  function createCanvasSampler(canvas) {
    if (!canvas || !canvas.width || !canvas.height) return null;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    let imgData;
    try {
      imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    } catch {
      return null;
    }

    const { data, width, height } = imgData;
    const readPx = (px, py) => {
      const x = clamp(Math.round(px), 0, width - 1);
      const y = clamp(Math.round(py), 0, height - 1);
      const idx = (y * width + x) * 4;
      return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
    };

    const sampleRect = (xPt, yPt, wPt, hPt, refW, refH, fallbackBg = '#ffffff') => {
      const sx = width / Math.max(1, refW);
      const sy = height / Math.max(1, refH);
      const x1 = clamp(Math.floor(xPt * sx), 0, width - 1);
      const y1 = clamp(Math.floor(yPt * sy), 0, height - 1);
      const x2 = clamp(Math.ceil((xPt + wPt) * sx), x1 + 1, width - 1);
      const y2 = clamp(Math.ceil((yPt + hPt) * sy), y1 + 1, height - 1);

      const bgR = [];
      const bgG = [];
      const bgB = [];
      const stepX = Math.max(1, Math.floor((x2 - x1) / 14));
      const stepY = Math.max(1, Math.floor((y2 - y1) / 6));

      const pushBg = (px, py) => {
        const [r, g, b, a] = readPx(px, py);
        if (a < 40) return;
        bgR.push(r);
        bgG.push(g);
        bgB.push(b);
      };

      for (let x = x1; x <= x2; x += stepX) {
        pushBg(x, Math.max(0, y1 - 2));
        pushBg(x, Math.min(height - 1, y2 + 2));
      }
      for (let y = y1; y <= y2; y += stepY) {
        pushBg(Math.max(0, x1 - 2), y);
        pushBg(Math.min(width - 1, x2 + 2), y);
      }

      const fb = normalizeHex(fallbackBg, '#ffffff');
      const mR = bgR.length ? medianNum(bgR) : parseInt(fb.slice(1, 3), 16);
      const mG = bgG.length ? medianNum(bgG) : parseInt(fb.slice(3, 5), 16);
      const mB = bgB.length ? medianNum(bgB) : parseInt(fb.slice(5, 7), 16);
      const bgHex = rgbToHex(mR, mG, mB);

      const candidates = [];
      const inStepX = Math.max(1, Math.floor((x2 - x1) / 28));
      const inStepY = Math.max(1, Math.floor((y2 - y1) / 12));
      for (let y = y1; y <= y2; y += inStepY) {
        for (let x = x1; x <= x2; x += inStepX) {
          const [r, g, b, a] = readPx(x, y);
          if (a < 80) continue;
          const dist = Math.hypot(r - mR, g - mG, b - mB);
          if (dist > 44) candidates.push({ r, g, b, dist });
        }
      }

      let fgHex;
      if (candidates.length >= 2) {
        candidates.sort((a, b) => b.dist - a.dist);
        const top = candidates.slice(0, Math.max(2, Math.ceil(candidates.length * 0.16)));
        fgHex = rgbToHex(
          medianNum(top.map((c) => c.r)),
          medianNum(top.map((c) => c.g)),
          medianNum(top.map((c) => c.b))
        );
      } else {
        const luma = 0.299 * mR + 0.587 * mG + 0.114 * mB;
        fgHex = luma < 128 ? '#ffffff' : '#0f172a';
      }

      return { bg: bgHex, color: fgHex };
    };

    return { sampleRect };
  }

  /**
   * Pré-processamento de Visão Computacional antes do Tesseract:
   * 1) Upscaling inteligente (deixa fontes pequenas de prints/fotos nítidas em ~300 DPI)
   * 2) Borda branca de segurança (Tesseract falha quando texto encosta na margem)
   * 3) Detecção automática de modo escuro (inverte texto claro em fundo escuro)
   * 4) Expansão de contraste por percentil (2%–98%) + nitidez (Unsharp Mask)
   * 5) Limiar automático de Otsu no modo "Documento / Foto (Alto Contraste)"
   */
  function preprocessCanvasForOcr(srcCanvas, preset = 'auto') {
    const srcW = Math.max(1, srcCanvas.width);
    const srcH = Math.max(1, srcCanvas.height);
    const maxDim = Math.max(srcW, srcH);

    // Escala inteligente: amplia imagens pequenas/recortes para dar resolução ao motor LSTM
    let scale = 1;
    if (maxDim < 450) scale = 3;
    else if (maxDim < 900) scale = 2.4;
    else if (maxDim < 1500) scale = 1.75;
    scale = Math.min(scale, 2400 / maxDim);
    if (scale < 1) scale = 1;

    const upW = Math.max(2, Math.round(srcW * scale));
    const upH = Math.max(2, Math.round(srcH * scale));
    const pad = 24;

    const out = document.createElement('canvas');
    out.width = upW + pad * 2;
    out.height = upH + pad * 2;
    const ctx = out.getContext('2d', { willReadFrequently: true });

    // Fundo branco nas margens
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(srcCanvas, 0, 0, srcW, srcH, pad, pad, upW, upH);

    if (preset === 'raw') {
      return { canvas: out, scale, pad, wasInverted: false };
    }

    const imgData = ctx.getImageData(pad, pad, upW, upH);
    const data = imgData.data;
    const totalPx = upW * upH;
    const gray = new Uint8Array(totalPx);

    // 1) Converte para luminância e estima brilho do fundo pelas bordas
    let borderSum = 0;
    let borderCount = 0;
    for (let y = 0; y < upH; y++) {
      const isEdgeY = y < 4 || y >= upH - 4;
      for (let x = 0; x < upW; x++) {
        const i = y * upW + x;
        const p4 = i * 4;
        const a = data[p4 + 3] / 255;
        // Compõe transparência sobre branco
        const r = data[p4] * a + 255 * (1 - a);
        const g = data[p4 + 1] * a + 255 * (1 - a);
        const b = data[p4 + 2] * a + 255 * (1 - a);
        const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        gray[i] = lum;
        if (isEdgeY || x < 4 || x >= upW - 4) {
          borderSum += lum;
          borderCount++;
        }
      }
    }

    const avgBorder = borderCount ? borderSum / borderCount : 255;
    const shouldInvert = preset === 'dark' || (preset !== 'raw' && avgBorder < 118);

    if (shouldInvert) {
      for (let i = 0; i < totalPx; i++) gray[i] = 255 - gray[i];
    }

    // 2) Expansão de contraste por percentil (2%..98%)
    const hist = new Uint32Array(256);
    for (let i = 0; i < totalPx; i++) hist[gray[i]]++;

    const lowTarget = Math.floor(totalPx * 0.015);
    const highTarget = Math.floor(totalPx * 0.985);
    let acc = 0;
    let lo = 0;
    let hi = 255;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= lowTarget) { lo = v; break; }
    }
    acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= highTarget) { hi = v; break; }
    }

    const range = Math.max(18, hi - lo);
    for (let i = 0; i < totalPx; i++) {
      gray[i] = clamp(Math.round(((gray[i] - lo) * 255) / range), 0, 255);
    }

    // 3) Nitidez suave (Unsharp Mask 3x3) para deixar bordas das letras mais firmes
    const sharp = new Uint8Array(totalPx);
    sharp.set(gray);
    for (let y = 1; y < upH - 1; y++) {
      const row = y * upW;
      for (let x = 1; x < upW - 1; x++) {
        const idx = row + x;
        const center = gray[idx] * 5;
        const neighbors = gray[idx - 1] + gray[idx + 1] + gray[idx - upW] + gray[idx + upW];
        // Mistura 55% original + 45% nitidez para evitar ruído excessivo
        const val = Math.round(gray[idx] * 0.55 + (center - neighbors) * 0.45);
        sharp[idx] = clamp(val, 0, 255);
      }
    }

    // 4) Binarização Otsu opcional (ideal para fotos de celular e documentos escaneados com sombra)
    if (preset === 'scan') {
      const h2 = new Uint32Array(256);
      for (let i = 0; i < totalPx; i++) h2[sharp[i]]++;
      let sumAll = 0;
      for (let t = 0; t < 256; t++) sumAll += t * h2[t];

      let sumB = 0;
      let wB = 0;
      let maxVar = -1;
      let threshold = 140;

      for (let t = 0; t < 256; t++) {
        wB += h2[t];
        if (wB === 0) continue;
        const wF = totalPx - wB;
        if (wF === 0) break;
        sumB += t * h2[t];
        const mB = sumB / wB;
        const mF = (sumAll - sumB) / wF;
        const between = wB * wF * (mB - mF) * (mB - mF);
        if (between > maxVar) {
          maxVar = between;
          threshold = t;
        }
      }

      for (let i = 0; i < totalPx; i++) {
        sharp[i] = sharp[i] > threshold ? 255 : 0;
      }
    }

    for (let i = 0; i < totalPx; i++) {
      const v = sharp[i];
      const p4 = i * 4;
      data[p4] = v;
      data[p4 + 1] = v;
      data[p4 + 2] = v;
      data[p4 + 3] = 255;
    }
    ctx.putImageData(imgData, pad, pad);

    return { canvas: out, scale, pad, wasInverted: shouldInvert };
  }

  async function loadImageToCanvas(dataUrl) {
    if (!dataUrl) return null;
    return new Promise((resolve) => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = im.naturalWidth || im.width || 1;
        c.height = im.naturalHeight || im.height || 1;
        c.getContext('2d').drawImage(im, 0, 0);
        resolve(c);
      };
      im.onerror = () => resolve(null);
      im.src = dataUrl;
    });
  }

  async function loadImageObj(dataUrl) {
    if (!dataUrl) return null;
    return new Promise((resolve) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = dataUrl;
    });
  }

  async function renderPdfPageToCanvas(pageData, maxDimPx = 2000) {
    const bytes = model.resolvePdfAsset(pageData?.bgPdfId);
    if (!bytes) return null;

    const cacheKey = `${pageData.bgPdfId}:${pageData.bgPdfPageIdx || 0}:${pageData.bgPdfRotate || 0}:${maxDimPx}`;
    if (pdfCanvasCache.has(cacheKey)) return pdfCanvasCache.get(cacheKey);

    const pdfDoc = await openPdfDocument(bytes);
    if (!pdfDoc) return null;

    let canvas;
    try {
      const pView = await pdfDoc.getPage((pageData.bgPdfPageIdx || 0) + 1);
      const totalRot = ((pView.rotate || 0) + (pageData.bgPdfRotate || 0)) % 360;
      const baseVp = pView.getViewport({ scale: 1, rotation: totalRot });
      const scale = clamp(maxDimPx / Math.max(baseVp.width, baseVp.height, 1), 1.5, 3);
      const vp = pView.getViewport({ scale, rotation: totalRot });

      canvas = document.createElement('canvas');
      canvas.width = Math.max(2, Math.round(vp.width));
      canvas.height = Math.max(2, Math.round(vp.height));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = normalizeHex(pageData.bg, '#ffffff');
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await pView.render({ canvasContext: ctx, viewport: vp }).promise;
    } finally {
      try { pdfDoc.destroy?.(); } catch {}
    }

    if (pdfCanvasCache.size > 6) {
      const firstKey = pdfCanvasCache.keys().next().value;
      pdfCanvasCache.delete(firstKey);
    }
    pdfCanvasCache.set(cacheKey, canvas);
    return canvas;
  }

  // =========================================================================
  // 3. COMPOSIÇÃO VISUAL DE ÁREA / PÁGINA (PDF + FUNDO + IMAGENS NA FOLHA)
  // =========================================================================
  /**
   * Compõe exatamente o conteúdo visual (cor de fundo, PDF vetorial, imagem de fundo
   * e quaisquer imagens colocadas sobre a folha) dentro do retângulo `rectPt`.
   */
  async function buildCompositeRegionCanvas(rectPt, pageOverride = null) {
    const p = pageOverride || pg();
    const rx = clamp(rectPt.x, 0, Math.max(0, p.w - 4));
    const ry = clamp(rectPt.y, 0, Math.max(0, p.h - 4));
    const rw = clamp(rectPt.w, 4, p.w - rx);
    const rh = clamp(rectPt.h, 4, p.h - ry);

    const maxSide = Math.max(rw, rh, 1);
    const scale = clamp(1800 / maxSide, 2, 4);

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(4, Math.round(rw * scale));
    canvas.height = Math.max(4, Math.round(rh * scale));
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = normalizeHex(p.bg, '#ffffff');
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    let hasVisualSource = false;

    // 1) PDF vetorial base ou imagem de fundo da página
    let bgCanvas = null;
    if (p.bgPdfId) bgCanvas = await renderPdfPageToCanvas(p, 2100);
    if (!bgCanvas && p.bgAssetId) bgCanvas = await loadImageToCanvas(model.resolveAsset(p.bgAssetId));

    if (bgCanvas) {
      hasVisualSource = true;
      const sx = (rx / p.w) * bgCanvas.width;
      const sy = (ry / p.h) * bgCanvas.height;
      const sw = (rw / p.w) * bgCanvas.width;
      const sh = (rh / p.h) * bgCanvas.height;
      ctx.save();
      ctx.globalAlpha = clamp(Number(p.bgOp ?? 1), 0.05, 1);
      ctx.drawImage(bgCanvas, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    }

    // 2) Imagens colocadas sobre a folha que cruzam o retângulo de recorte
    for (const el of p.elements) {
      if (el.visible === false || el.type !== 'image' || !el.assetId) continue;
      const b = geom.getElWorldBounds(el);
      if (b.maxX < rx || b.minX > rx + rw || b.maxY < ry || b.minY > ry + rh) continue;

      const src = model.resolveAsset(el.assetId);
      const im = await loadImageObj(src);
      if (!im) continue;

      hasVisualSource = true;
      const natW = im.naturalWidth || im.width || 1;
      const natH = im.naturalHeight || im.height || 1;
      const cropL = clamp(Number(el.cropL) || 0, 0, 45);
      const cropR = clamp(Number(el.cropR) || 0, 0, 45);
      const cropT = clamp(Number(el.cropT) || 0, 0, 45);
      const cropB = clamp(Number(el.cropB) || 0, 0, 45);

      const isx = (cropL / 100) * natW;
      const isy = (cropT / 100) * natH;
      const isw = Math.max(1, ((100 - cropL - cropR) / 100) * natW);
      const ish = Math.max(1, ((100 - cropT - cropB) / 100) * natH);

      ctx.save();
      ctx.scale(scale, scale);
      ctx.translate(-rx, -ry);
      ctx.globalAlpha = clamp(Number(el.opacity ?? 1), 0, 1);
      ctx.translate(el.x + el.w / 2, el.y + el.h / 2);
      if (el.rotation) ctx.rotate((Number(el.rotation) * Math.PI) / 180);
      if (el.flipX || el.flipY) ctx.scale(el.flipX ? -1 : 1, el.flipY ? -1 : 1);
      ctx.translate(-el.w / 2, -el.h / 2);

      if ((el.imgMask && el.imgMask !== 'none') || (Number(el.imgRadius) || 0) > 0) {
        ctx.clip(new Path2D(geom.buildImageMaskPath(el, el.w, el.h)));
      }
      ctx.filter = `brightness(${el.brightness ?? 100}%) contrast(${el.contrast ?? 100}%) saturate(${el.saturate ?? 100}%)`;
      ctx.drawImage(im, isx, isy, isw, ish, 0, 0, el.w, el.h);
      ctx.restore();
    }

    if (!hasVisualSource) {
      throw new Error('Nenhum PDF ou imagem encontrado nessa área. Importe um PDF ou cole uma imagem (Ctrl+V) primeiro.');
    }

    return {
      canvas,
      offsetX: rx,
      offsetY: ry,
      boxW: rw,
      boxH: rh,
      fallbackBg: p.bg || '#ffffff',
    };
  }

  async function buildOcrSourceCanvas(targetMode, regionPt = null) {
    const p = pg();

    if (targetMode === 'region' && regionPt) {
      return buildCompositeRegionCanvas(regionPt);
    }

    if (targetMode === 'image') {
      const imgEl = selEls().find((e) => e.type === 'image');
      if (!imgEl) throw new Error('Selecione uma imagem na folha primeiro.');
      const src = model.resolveAsset(imgEl.assetId);
      if (!src) throw new Error('Imagem selecionada não encontrada no cache.');

      const fullCanvas = await loadImageToCanvas(src);
      if (!fullCanvas) throw new Error('Não foi possível decodificar a imagem.');

      const cropL = clamp(Number(imgEl.cropL) || 0, 0, 45);
      const cropR = clamp(Number(imgEl.cropR) || 0, 0, 45);
      const cropT = clamp(Number(imgEl.cropT) || 0, 0, 45);
      const cropB = clamp(Number(imgEl.cropB) || 0, 0, 45);

      const sx = (cropL / 100) * fullCanvas.width;
      const sy = (cropT / 100) * fullCanvas.height;
      const sw = Math.max(1, ((100 - cropL - cropR) / 100) * fullCanvas.width);
      const sh = Math.max(1, ((100 - cropT - cropB) / 100) * fullCanvas.height);

      const c = document.createElement('canvas');
      c.width = Math.max(2, Math.round(sw));
      c.height = Math.max(2, Math.round(sh));
      c.getContext('2d').drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, c.width, c.height);

      return {
        canvas: c,
        offsetX: imgEl.x,
        offsetY: imgEl.y,
        boxW: imgEl.w,
        boxH: imgEl.h,
        fallbackBg: '#ffffff',
      };
    }

    // Alvo = página inteira (compõe PDF base + imagem de fundo + imagens coladas na folha!)
    return buildCompositeRegionCanvas({ x: 0, y: 0, w: p.w, h: p.h });
  }

  // =========================================================================
  // 4. EXTRAÇÃO DE TEXTO NATIVO DE PDF IMPORTADO (PDF.JS)
  // =========================================================================
  function inferPdfFontStyle(fontName, stylesMap) {
    const styleObj = stylesMap?.[fontName] || {};
    const combined = `${fontName || ''} ${styleObj.fontFamily || ''}`.toLowerCase();

    const bold = /(bold|black|heavy|demi|semibold|extrabold|ultrabold|700|800|900)/.test(combined);
    const italic = /(italic|oblique|slant)/.test(combined);

    let fontFamily = 'Helvetica';
    if (/(courier|mono|consolas|menlo|code|fixed)/.test(combined)) fontFamily = 'Courier';
    else if (/(times|serif|georgia|garamond|cambria|palatino|merriweather|playfair)/.test(combined)) fontFamily = 'Times';

    return { fontFamily, bold, italic };
  }

  function groupFragmentsIntoBlocks(frags, pageW, pageH, sampler, fallbackBg) {
    if (!frags.length) return [];

    const sorted = [...frags].sort((a, b) => {
      const tol = Math.max(a.fontSize, b.fontSize) * 0.42;
      if (Math.abs(a.y - b.y) > tol) return a.y - b.y;
      return a.x - b.x;
    });

    const groups = [];
    for (const f of sorted) {
      let target = null;
      for (let i = groups.length - 1; i >= 0; i--) {
        const g = groups[i];
        const yTol = Math.max(g.fontSize, f.fontSize) * 0.48;
        if (Math.abs(f.y - g.y) > yTol) continue;

        const gapX = f.x - g.maxX;
        const maxGap = Math.max(g.fontSize, f.fontSize) * 1.65;
        if (gapX >= -f.fontSize * 0.6 && gapX <= maxGap) {
          target = g;
          break;
        }
      }

      if (target) {
        const gapX = f.x - target.maxX;
        const needsSpace =
          gapX > Math.min(target.fontSize, f.fontSize) * 0.16 &&
          !target.text.endsWith(' ') &&
          !f.text.startsWith(' ');
        target.text += (needsSpace ? ' ' : '') + f.text;
        target.minX = Math.min(target.minX, f.x);
        target.minY = Math.min(target.minY, f.y);
        target.maxX = Math.max(target.maxX, f.x + f.w);
        target.maxY = Math.max(target.maxY, f.y + f.h);
        if (f.text.trim().length > target.dominantLen) {
          target.fontSize = f.fontSize;
          target.fontFamily = f.fontFamily;
          target.bold = f.bold;
          target.italic = f.italic;
          target.dominantLen = f.text.trim().length;
        }
      } else {
        groups.push({
          text: f.text,
          x: f.x,
          y: f.y,
          minX: f.x,
          minY: f.y,
          maxX: f.x + f.w,
          maxY: f.y + f.h,
          fontSize: f.fontSize,
          fontFamily: f.fontFamily,
          bold: f.bold,
          italic: f.italic,
          dominantLen: f.text.trim().length,
        });
      }
    }

    const padX = 2;
    const padY = 1.2;
    return groups
      .map((g) => {
        const cleanText = g.text.replace(/\s+/g, ' ').trim();
        if (!cleanText) return null;

        const bx = clamp(g.minX - padX, 0, Math.max(0, pageW - 8));
        const by = clamp(g.minY - padY, 0, Math.max(0, pageH - 8));
        const bw = clamp(g.maxX - g.minX + padX * 2 + 4, 14, pageW - bx);
        const bh = clamp(g.maxY - g.minY + padY * 2, Math.max(10, g.fontSize * 1.15), pageH - by);

        const sampled = sampler
          ? sampler.sampleRect(bx, by, bw, bh, pageW, pageH, fallbackBg)
          : { bg: normalizeHex(fallbackBg, '#ffffff'), color: '#0f172a' };

        return {
          text: cleanText,
          x: r1(bx),
          y: r1(by),
          w: r1(bw),
          h: r1(bh),
          fontSize: clamp(r1(g.fontSize), 5, 140),
          fontFamily: g.fontFamily,
          bold: g.bold,
          italic: g.italic,
          bg: sampled.bg,
          color: sampled.color,
          confidence: 100,
        };
      })
      .filter(Boolean);
  }

  async function extractNativePdfBlocks(pageIdx = S.pageIdx) {
    const p = S.doc.pages[pageIdx];
    if (!p || !p.bgPdfId) return { ok: false, reason: 'no-pdf', blocks: [] };

    const bytes = model.resolvePdfAsset(p.bgPdfId);
    if (!bytes) return { ok: false, reason: 'missing-pdf', blocks: [] };

    const pdfjs = await loadPdfJs();
    if (!pdfjs) return { ok: false, reason: 'no-pdfjs', blocks: [] };

    const pdfDoc = await openPdfDocument(bytes);
    if (!pdfDoc) return { ok: false, reason: 'no-pdfjs', blocks: [] };

    let vp;
    let textContent;
    try {
      const pView = await pdfDoc.getPage((p.bgPdfPageIdx || 0) + 1);
      const totalRot = ((pView.rotate || 0) + (p.bgPdfRotate || 0)) % 360;
      vp = pView.getViewport({ scale: 1, rotation: totalRot });
      textContent = await pView.getTextContent();
    } finally {
      try { pdfDoc.destroy?.(); } catch {}
    }

    const scaleX = p.w / Math.max(1, vp.width);
    const scaleY = p.h / Math.max(1, vp.height);

    let sampleCanvas = null;
    const bgUrl = model.resolveAsset(p.bgAssetId);
    if (bgUrl) sampleCanvas = await loadImageToCanvas(bgUrl);
    if (!sampleCanvas) sampleCanvas = await renderPdfPageToCanvas(p, 1100);
    const sampler = createCanvasSampler(sampleCanvas);

    const frags = [];
    for (const item of textContent.items || []) {
      const str = String(item.str || '');
      if (!str.trim()) continue;

      const m = pdfjs.Util.transform(vp.transform, item.transform);
      const rawFontSize = Math.hypot(m[2], m[3]) || Math.hypot(m[0], m[1]) || 12;
      const fontSize = rawFontSize * scaleY;
      const x = m[4] * scaleX;
      const baselineY = m[5] * scaleY;
      const rawW = item.width > 0 ? item.width : str.length * rawFontSize * 0.54;
      const w = Math.max(4, rawW * scaleX);
      const h = Math.max(6, fontSize * 1.18);
      const y = baselineY - fontSize * 0.88;

      const style = inferPdfFontStyle(item.fontName, textContent.styles);
      frags.push({ text: str, x, y, w, h, fontSize, fontFamily: style.fontFamily, bold: style.bold, italic: style.italic });
    }

    const blocks = groupFragmentsIntoBlocks(frags, p.w, p.h, sampler, p.bg);
    return { ok: true, blocks };
  }

  function createCoverTextElFromBlock(block) {
    return model.createEl('text', {
      x: block.x,
      y: block.y,
      w: block.w,
      h: block.h,
      text: block.text,
      fontFamily: block.fontFamily || 'Helvetica',
      fontSize: block.fontSize || 12,
      bold: !!block.bold,
      italic: !!block.italic,
      color: block.color || '#0f172a',
      align: 'left',
      vAlign: 'middle',
      lineHeight: 1.15,
      fill: block.bg || '#ffffff',
      fillTransparent: false,
      strokeTransparent: true,
      strokeWidth: 0,
      isPdfCover: true,
    });
  }

  // =========================================================================
  // 5. OVERLAY INTERATIVO ESTILO GOOGLE LENS (PDF NATIVO + OCR)
  // =========================================================================
  function openInteractiveLensOverlay(blocks, source = 'ocr', fullTextOverride = '') {
    const cleanBlocks = Array.isArray(blocks) ? blocks : [];
    const joinedText = fullTextOverride || cleanBlocks.map((b) => b.text).join('\n');

    S.pdfTextEdit = {
      active: cleanBlocks.length > 0,
      pageIdx: S.pageIdx,
      source,
      blocks: cleanBlocks,
      fullText: joinedText,
    };

    if (cleanBlocks.length > 0) {
      App.actions?.setTool?.('select');
    }
    render.syncToolbarPrefs();
    render.renderPdfTextOverlay?.();
  }

  async function startInteractivePdfTextEdit() {
    const p = pg();
    if (!p?.bgPdfId) {
      toast('Esta página não possui um PDF vetorial. Use a ferramenta Lens OCR (O) para ler imagens!', true);
      return false;
    }

    toast('Analisando textos nativos do PDF...');
    try {
      const res = await extractNativePdfBlocks(S.pageIdx);
      if (!res.ok) {
        toast('Não foi possível ler os textos do PDF (verifique conexão com pdf.js).', true);
        return false;
      }
      if (!res.blocks.length) {
        toast('Nenhum texto nativo encontrado (PDF escaneado). Use a ferramenta Lens OCR (O)!', true);
        return false;
      }

      openInteractiveLensOverlay(res.blocks, 'pdf');
      toast(`${res.blocks.length} bloco(s) de texto prontos! Clique em qualquer destaque na folha para editar.`);
      return true;
    } catch (err) {
      console.error(err);
      toast(`Erro ao analisar PDF: ${err.message}`, true);
      return false;
    }
  }

  function stopInteractivePdfTextEdit(silent = false) {
    if (!S.pdfTextEdit?.active) return;
    S.pdfTextEdit = { active: false, pageIdx: -1, source: 'pdf', blocks: [], fullText: '' };
    render.syncToolbarPrefs();
    render.renderPdfTextOverlay?.();
    if (!silent) toast('Overlay de leitura finalizado.');
  }

  function convertBlockByIndex(idx) {
    if (!S.pdfTextEdit?.active || S.pdfTextEdit.pageIdx !== S.pageIdx) return;
    const block = S.pdfTextEdit.blocks[idx];
    if (!block) return;

    storage.snapshot();
    const el = createCoverTextElFromBlock(block);
    pg().elements.push(el);
    S.pdfTextEdit.blocks.splice(idx, 1);
    if (!S.pdfTextEdit.blocks.length) {
      S.pdfTextEdit = { active: false, pageIdx: -1, source: 'pdf', blocks: [], fullText: '' };
    }
    S.sel = [el.id];

    render.renderAll();
    render.openInline(el.id);
  }

  function copyOverlayText() {
    const st = S.pdfTextEdit;
    const txt = (st?.blocks?.length ? st.blocks.map((b) => b.text).join('\n') : st?.fullText) || '';
    if (!txt) return toast('Nenhum texto disponível para copiar.', true);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(txt).then(
        () => toast('Texto copiado para a área de transferência!'),
        () => toast('Não foi possível acessar a área de transferência.', true)
      );
    } else {
      toast('Área de transferência indisponível neste navegador.', true);
    }
  }

  function insertOverlayAsSingleBox() {
    const st = S.pdfTextEdit;
    const blocks = st?.blocks || [];
    const txt = (blocks.length ? blocks.map((b) => b.text).join('\n') : st?.fullText || '').trim();
    if (!txt) return toast('Nenhum texto para inserir.', true);

    storage.snapshot();
    const p = pg();
    const minX = blocks.length ? Math.min(...blocks.map((b) => b.x)) : 24;
    const minY = blocks.length ? Math.min(...blocks.map((b) => b.y)) : 24;
    const maxX = blocks.length ? Math.max(...blocks.map((b) => b.x + b.w)) : p.w - 48;
    const maxY = blocks.length ? Math.max(...blocks.map((b) => b.y + b.h)) : 120;

    const w = clamp(maxX - minX + 8, 120, p.w - 24);
    const h = clamp(maxY - minY + 12, 32, p.h - 24);
    const avgSz = blocks.length
      ? clamp(r1(blocks.reduce((s, b) => s + (b.fontSize || 11), 0) / blocks.length), 8, 48)
      : 11;

    const el = model.createEl('text', {
      x: clamp(minX, 8, Math.max(8, p.w - w - 8)),
      y: clamp(minY, 8, Math.max(8, p.h - h - 8)),
      w,
      h,
      text: txt,
      fontSize: avgSz,
      fill: blocks[0]?.bg || '#ffffff',
      color: blocks[0]?.color || '#0f172a',
      fillTransparent: false,
      stroke: '#cbd5e1',
      strokeTransparent: true,
      strokeWidth: 0,
      isPdfCover: true,
    });
    p.elements.push(el);
    S.sel = [el.id];
    S.pdfTextEdit = { active: false, pageIdx: -1, source: 'pdf', blocks: [], fullText: '' };
    render.renderAll();
    toast('Caixa de texto criada!');
  }

  async function convertAllBlocksOnPage(pageIdx = S.pageIdx, fromInteractive = false) {
    let blocks = [];
    if (fromInteractive && S.pdfTextEdit?.active && S.pdfTextEdit.pageIdx === pageIdx) {
      blocks = [...S.pdfTextEdit.blocks];
    } else {
      const res = await extractNativePdfBlocks(pageIdx);
      if (!res.ok) return { count: 0, error: res.reason };
      blocks = res.blocks;
    }

    if (!blocks.length) return { count: 0 };

    const targetPage = S.doc.pages[pageIdx];
    const created = blocks.map(createCoverTextElFromBlock);
    targetPage.elements.push(...created);

    if (S.pdfTextEdit?.active && S.pdfTextEdit.pageIdx === pageIdx) {
      S.pdfTextEdit = { active: false, pageIdx: -1, source: 'pdf', blocks: [], fullText: '' };
    }

    return { count: created.length, ids: created.map((c) => c.id) };
  }

  async function convertNativePageInteractiveOrDirect(allPages = false) {
    if (allPages) {
      const pdfPages = S.doc.pages.map((p, idx) => (p.bgPdfId ? idx : -1)).filter((idx) => idx >= 0);
      if (!pdfPages.length) {
        toast('Nenhuma página do documento possui PDF base importado.', true);
        return 0;
      }

      toast(`Extraindo textos de ${pdfPages.length} página(s)...`);
      storage.snapshot();
      let total = 0;
      for (const pIdx of pdfPages) {
        const res = await convertAllBlocksOnPage(pIdx, false);
        total += res.count || 0;
      }

      render.renderAll();
      toast(
        total > 0
          ? `${total} bloco(s) convertidos em texto editável em ${pdfPages.length} página(s)!`
          : 'Nenhum texto nativo encontrado. Se o PDF for escaneado, use o modo OCR.',
        total === 0
      );
      return total;
    }

    const fromInter = Boolean(S.pdfTextEdit?.active && S.pdfTextEdit.pageIdx === S.pageIdx);
    if (!fromInter && !pg()?.bgPdfId) {
      toast('Esta página não possui um PDF importado. Use a ferramenta Lens OCR (O)!', true);
      return 0;
    }

    storage.snapshot();
    const res = await convertAllBlocksOnPage(S.pageIdx, fromInter);
    if (res.count > 0) S.sel = res.ids;
    render.renderAll();
    toast(
      res.count > 0
        ? `${res.count} bloco(s) convertidos em texto editável!`
        : 'Nenhum texto nativo encontrado nesta página. Experimente o modo OCR.',
      res.count === 0
    );
    return res.count;
  }

  async function resampleCoverColorForSelection() {
    const p = pg();
    const targets = selEls().filter((el) => el.type === 'text' && !el.locked);
    if (!targets.length) return;

    let canvas = null;
    if (p.bgPdfId) canvas = await renderPdfPageToCanvas(p, 1100);
    if (!canvas && p.bgAssetId) canvas = await loadImageToCanvas(model.resolveAsset(p.bgAssetId));
    const sampler = createCanvasSampler(canvas);
    if (!sampler) return toast('Sem imagem/PDF de fundo nesta página para amostrar.', true);

    storage.snapshot();
    for (const el of targets) {
      const s = sampler.sampleRect(el.x, el.y, el.w, el.h, p.w, p.h, p.bg);
      el.fill = s.bg;
      el.fillTransparent = false;
    }
    render.renderAll();
    toast('Cor de cobertura reamostrada do fundo!');
  }

  // =========================================================================
  // 6. MOTORES DE OCR (LOCAL AVANÇADO TESSERACT + NATIVO TEXTDETECTOR)
  // =========================================================================
  function cleanOcrLineText(raw, conf) {
    let s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    // Remove ruídos isolados de borda/moldura (ex.: "|", "_", "—", ".") com baixa confiança
    if (conf < 68 && /^[^a-zA-Z0-9À-ÿ]+$/.test(s)) return '';
    if (s.length === 1 && conf < 72 && !/[a-zA-Z0-9À-ÿ]/.test(s)) return '';
    return s;
  }

  function mapRawBboxesToBlocks(rawItems, src, sampler, minConfidence) {
    const scaleX = src.boxW / Math.max(1, src.canvas.width);
    const scaleY = src.boxH / Math.max(1, src.canvas.height);
    const blocks = [];

    for (const item of rawItems) {
      const conf = Number(item.confidence ?? 100);
      const clean = cleanOcrLineText(item.text, conf);
      if (!clean || conf < minConfidence) continue;

      const x0 = clamp(Number(item.x0) || 0, 0, src.canvas.width);
      const y0 = clamp(Number(item.y0) || 0, 0, src.canvas.height);
      const x1 = clamp(Number(item.x1) || x0 + 4, x0 + 2, src.canvas.width);
      const y1 = clamp(Number(item.y1) || y0 + 4, y0 + 2, src.canvas.height);

      const padX = 2;
      const padY = 1.2;
      const lx = x0 * scaleX;
      const ly = y0 * scaleY;
      const lw = Math.max(10, (x1 - x0) * scaleX);
      const lh = Math.max(8, (y1 - y0) * scaleY);

      const bx = src.offsetX + Math.max(0, lx - padX);
      const by = src.offsetY + Math.max(0, ly - padY);
      const bw = Math.min(src.boxW - Math.max(0, lx - padX), lw + padX * 2 + 4);
      const bh = Math.min(src.boxH - Math.max(0, ly - padY), lh + padY * 2);

      const sampled = sampler
        ? sampler.sampleRect(lx, ly, lw, lh, src.boxW, src.boxH, src.fallbackBg)
        : { bg: normalizeHex(src.fallbackBg, '#ffffff'), color: '#0f172a' };

      blocks.push({
        text: clean,
        x: r1(bx),
        y: r1(by),
        w: r1(Math.max(14, bw)),
        h: r1(Math.max(10, bh)),
        fontSize: clamp(r1(lh * 0.78), 6, 120),
        fontFamily: 'Helvetica',
        bold: !!item.bold,
        italic: !!item.italic,
        bg: sampled.bg,
        color: sampled.color,
        confidence: Math.round(conf),
      });
    }

    return blocks;
  }

  /**
   * Motor 1: API Nativa experimental do navegador (window.TextDetector — Chrome Shape Detection).
   */
  async function runNativeTextDetectorEngine(src, report) {
    if (!hasNativeTextDetector()) {
      throw new Error(
        'A API nativa TextDetector não está habilitada neste navegador. Use o motor "Local Avançado (Tesseract)".'
      );
    }
    report('Executando OCR nativo do navegador...', 45);
    const detector = new window.TextDetector();
    const detected = await detector.detect(src.canvas);
    const rawItems = (detected || []).map((d) => {
      const bb = d.boundingBox || { x: 0, y: 0, width: 10, height: 10 };
      return {
        text: d.rawValue || '',
        x0: bb.x,
        y0: bb.y,
        x1: bb.x + bb.width,
        y1: bb.y + bb.height,
        confidence: 96,
      };
    });
    const fullText = rawItems.map((i) => i.text).filter(Boolean).join('\n');
    return { rawItems, fullText };
  }

  /**
   * Motor 2: Local Avançado (Pré-processamento CV + Tesseract.js v5.1.1 com Worker em cache).
   */
  async function runTesseractEngine(src, lang, preprocessPreset, report) {
    report('Otimizando imagem (contraste, nitidez e escala)...', 16);
    const prep = preprocessCanvasForOcr(src.canvas, preprocessPreset);

    report('Carregando motor OCR local...', 24);
    const Tesseract = await loadTesseract();
    if (!Tesseract) {
      throw new Error('Não foi possível baixar o Tesseract.js (verifique sua conexão).');
    }

    const statusMap = {
      'loading tesseract core': 'Carregando núcleo WASM...',
      'initializing tesseract': 'Inicializando motor OCR...',
      'loading language traineddata': `Baixando idioma (${lang})...`,
      'initializing api': 'Preparando dicionário...',
      'recognizing text': 'Reconhecendo texto...',
    };

    clearTessIdleTimer();

    // Reaproveita o worker se o idioma for o mesmo (deixa o 2º recorte quase instantâneo!)
    if (!cachedTessWorker || cachedTessWorker.lang !== lang) {
      await terminateCachedWorker();
      const worker = await Tesseract.createWorker(lang, 1, {
        workerPath: `https://cdn.jsdelivr.net/npm/tesseract.js@${TESSERACT_VER}/dist/worker.min.js`,
        corePath: `https://cdn.jsdelivr.net/npm/tesseract.js-core@${TESSERACT_CORE_VER}`,
        langPath: 'https://tessdata.projectnaptha.com/4.0.0',
        workerBlobURL: true,
        logger: (m) => {
          if (activeOcrCancelled) return;
          const label = statusMap[m.status] || 'Processando OCR...';
          const base = m.status === 'recognizing text' ? 48 : 26;
          const span = m.status === 'recognizing text' ? 48 : 20;
          report(label, base + (Number(m.progress) || 0) * span);
        },
      });
      cachedTessWorker = { lang, worker };
    } else {
      report('Reconhecendo texto...', 55);
    }

    if (activeOcrCancelled) return { rawItems: [], fullText: '' };

    // Ajusta o modo de segmentação automaticamente para faixas curtas (1 linha) vs. bloco completo
    const aspect = src.canvas.width / Math.max(1, src.canvas.height);
    const psm = src.canvas.height < 90 && aspect > 4.5 ? '7' : '3';
    try {
      await cachedTessWorker.worker.setParameters({ tessedit_pageseg_mode: psm });
    } catch {}

    let data;
    try {
      ({ data } = await cachedTessWorker.worker.recognize(prep.canvas));
    } finally {
      scheduleTessIdleCleanup();
    }
    if (activeOcrCancelled) return { rawItems: [], fullText: '' };

    // Extrai linhas tanto de data.lines quanto de data.blocks[].paragraphs[].lines[] (compatível com todas as builds v5)
    let lines = Array.isArray(data?.lines) && data.lines.length ? data.lines : [];
    if (!lines.length && Array.isArray(data?.blocks)) {
      for (const blk of data.blocks) {
        for (const para of blk.paragraphs || []) {
          for (const ln of para.lines || []) lines.push(ln);
        }
      }
    }

    const rawItems = lines
      .filter((ln) => ln && ln.bbox && String(ln.text || '').trim())
      .map((ln) => ({
        text: ln.text,
        x0: (ln.bbox.x0 - prep.pad) / prep.scale,
        y0: (ln.bbox.y0 - prep.pad) / prep.scale,
        x1: (ln.bbox.x1 - prep.pad) / prep.scale,
        y1: (ln.bbox.y1 - prep.pad) / prep.scale,
        confidence: ln.confidence ?? 85,
      }));

    const fullText = String(data?.text || '').trim();
    return { rawItems, fullText };
  }

  /**
   * Orquestrador principal do OCR (suporta Página, Imagem, ou Recorte Lens na Folha).
   */
  async function runOcr({
    targetMode = 'page',
    regionPt = null,
    engine = S.prefs.ocrEngine || 'local',
    lang = S.prefs.ocrLang || 'por',
    preprocess = S.prefs.ocrPreprocess || 'auto',
    insertMode = 'lens',
    minConfidence = 35,
    onProgress = null,
  } = {}) {
    activeOcrCancelled = false;
    const report = (label, pct) => {
      if (typeof onProgress === 'function') onProgress(label, clamp(Math.round(pct), 0, 100));
    };

    report('Capturando imagem em alta nitidez...', 6);
    const src = await buildOcrSourceCanvas(targetMode, regionPt);
    if (activeOcrCancelled) return { cancelled: true, text: '', blocks: [], count: 0 };

    const sampler = createCanvasSampler(src.canvas);

    let engineRes;
    try {
      if (engine === 'native') {
        engineRes = await runNativeTextDetectorEngine(src, report);
      } else {
        engineRes = await runTesseractEngine(src, lang, preprocess, report);
      }
    } catch (err) {
      if (engine === 'local' && window.location.protocol === 'file:' && /worker|security|origin/i.test(String(err?.message || ''))) {
        throw new Error(
          'O navegador bloqueou o Worker do OCR em modo file://. Abra a pasta em um servidor local (ex.: VS Code Live Server ou "npx serve") para rodar o OCR.'
        );
      }
      throw err;
    }

    if (activeOcrCancelled) return { cancelled: true, text: '', blocks: [], count: 0 };

    const blocks = mapRawBboxesToBlocks(engineRes.rawItems || [], src, sampler, minConfidence);
    const fullText = blocks.length ? blocks.map((b) => b.text).join('\n') : String(engineRes.fullText || '').trim();

    report('Concluído!', 100);

    let insertedCount = 0;
    if (insertMode === 'lens' && blocks.length) {
      openInteractiveLensOverlay(blocks, 'ocr', fullText);
      insertedCount = blocks.length;
    } else if (insertMode === 'overlay' && blocks.length) {
      storage.snapshot();
      const created = blocks.map(createCoverTextElFromBlock);
      pg().elements.push(...created);
      S.sel = created.map((c) => c.id);
      insertedCount = created.length;
      render.renderAll();
    } else if (insertMode === 'single' && fullText) {
      storage.snapshot();
      const p = pg();
      const boxW = Math.min(Math.max(180, src.boxW * 0.9), p.w - 32);
      const el = model.createEl('text', {
        x: clamp(src.offsetX + 4, 12, Math.max(12, p.w - boxW - 12)),
        y: clamp(src.offsetY + 4, 12, Math.max(12, p.h - 100)),
        w: boxW,
        h: clamp(Math.max(40, blocks.length * 16 + 16), 40, p.h - 32),
        text: fullText,
        fontSize: blocks[0]?.fontSize || 11,
        fill: blocks[0]?.bg || '#ffffff',
        color: blocks[0]?.color || '#0f172a',
        fillTransparent: false,
        stroke: '#cbd5e1',
        strokeTransparent: false,
        strokeWidth: 0.75,
      });
      p.elements.push(el);
      S.sel = [el.id];
      insertedCount = 1;
      render.renderAll();
    }

    return { cancelled: false, text: fullText, blocks, count: insertedCount };
  }

  /**
   * Executa o fluxo rápido estilo Google Lens após arrastar um retângulo na folha.
   */
  async function runLensRegionOcr(rectPt) {
    const scanBox = $('ocrScanBox');
    const st = $('stage');
    if (scanBox && st) {
      const sr = st.getBoundingClientRect();
      scanBox.style.left = `${sr.left + rectPt.x * S.zoom}px`;
      scanBox.style.top = `${sr.top + rectPt.y * S.zoom}px`;
      scanBox.style.width = `${rectPt.w * S.zoom}px`;
      scanBox.style.height = `${rectPt.h * S.zoom}px`;
      scanBox.classList.remove('hidden');
      scanBox.classList.add('ocr-scanning');
    }

    const eng = S.prefs.ocrEngine || 'local';
    const engName = eng === 'native' ? 'OCR Nativo' : 'Lens OCR';
    toast(`${engName}: lendo área selecionada...`);

    try {
      const res = await runOcr({
        targetMode: 'region',
        regionPt: rectPt,
        engine: eng,
        lang: S.prefs.ocrLang || 'por',
        preprocess: S.prefs.ocrPreprocess || 'auto',
        insertMode: 'lens',
        minConfidence: 30,
      });

      if (res.cancelled) return;
      if (!res.blocks.length) {
        toast('Nenhum texto legível encontrado nessa área. Tente ampliar o recorte ou trocar o filtro em "Texto PDF / OCR".', true);
      } else {
        toast(`${res.blocks.length} linha(s) reconhecida(s)! Clique em qualquer destaque para editar ou use a barra superior.`);
      }
    } catch (err) {
      console.error(err);
      toast(`Erro no OCR: ${err.message}`, true);
    } finally {
      if (scanBox) {
        scanBox.classList.add('hidden');
        scanBox.classList.remove('ocr-scanning');
      }
    }
  }

  function cancelOcr() {
    activeOcrCancelled = true;
    terminateCachedWorker();
    revokePdfWorkerBlob();
  }

  /**
   * Executa OCR em lote sobre múltiplas páginas (reaproveitando o mesmo worker Tesseract).
   * - insertMode === 'overlay': cria caixas editáveis com cobertura de fundo em cada página
   * - insertMode === 'extract': extrai e concatena o texto de todas as páginas
   */
  async function runBatchOcr({
    pageIndices = [],
    engine = S.prefs.ocrEngine || 'local',
    lang = S.prefs.ocrLang || 'por',
    preprocess = S.prefs.ocrPreprocess || 'auto',
    insertMode = 'overlay',
    minConfidence = 32,
    onProgress = null,
  } = {}) {
    activeOcrCancelled = false;
    const indices = pageIndices.length ? pageIndices : S.doc.pages.map((_, i) => i);
    const total = indices.length;
    const report = (label, pct) => {
      if (typeof onProgress === 'function') onProgress(label, clamp(Math.round(pct), 0, 100));
    };

    const pageResults = [];
    let totalBlocks = 0;

    for (let k = 0; k < total; k++) {
      if (activeOcrCancelled) return { cancelled: true, text: '', count: 0, pagesProcessed: k };

      const pIdx = indices[k];
      const pageObj = S.doc.pages[pIdx];
      if (!pageObj) continue;

      const basePct = (k / total) * 100;
      const slicePct = 100 / total;
      const stepReport = (lbl, subPct) => {
        report(`Pág. ${pIdx + 1} (${k + 1}/${total}) — ${lbl}`, basePct + (subPct / 100) * slicePct);
      };

      stepReport('Capturando página...', 5);

      let src;
      try {
        src = await buildCompositeRegionCanvas({ x: 0, y: 0, w: pageObj.w, h: pageObj.h }, pageObj);
      } catch {
        // Página sem imagem nem PDF base: pula sem quebrar o lote
        continue;
      }
      if (activeOcrCancelled) return { cancelled: true, text: '', count: 0, pagesProcessed: k };

      const sampler = createCanvasSampler(src.canvas);
      let engineRes;
      if (engine === 'native') {
        engineRes = await runNativeTextDetectorEngine(src, stepReport);
      } else {
        engineRes = await runTesseractEngine(src, lang, preprocess, stepReport);
      }

      if (activeOcrCancelled) return { cancelled: true, text: '', count: 0, pagesProcessed: k };

      const blocks = mapRawBboxesToBlocks(engineRes.rawItems || [], src, sampler, minConfidence);
      const pageText = blocks.length ? blocks.map((b) => b.text).join('\n') : String(engineRes.fullText || '').trim();
      pageResults.push({ pIdx, blocks, text: pageText });
      totalBlocks += blocks.length;
    }

    if (insertMode === 'overlay' && totalBlocks > 0) {
      storage.snapshot();
      for (const pr of pageResults) {
        if (!pr.blocks.length) continue;
        const created = pr.blocks.map(createCoverTextElFromBlock);
        S.doc.pages[pr.pIdx].elements.push(...created);
      }
      render.renderAll();
    }

    const combinedText = pageResults
      .filter((pr) => pr.text)
      .map((pr) => `--- Página ${pr.pIdx + 1} ---\n${pr.text}`)
      .join('\n\n');

    report('OCR em lote concluído!', 100);
    return {
      cancelled: false,
      text: combinedText,
      count: totalBlocks,
      pagesProcessed: pageResults.length,
    };
  }

  App.pdfOcr = {
    hasNativeTextDetector,
    loadPdfJs,
    openPdfDocument,
    clearCanvasCache: () => pdfCanvasCache.clear(),
    loadTesseract,
    extractNativePdfBlocks,
    startInteractivePdfTextEdit,
    stopInteractivePdfTextEdit,
    convertBlockByIndex,
    copyOverlayText,
    insertOverlayAsSingleBox,
    convertNativePageInteractiveOrDirect,
    resampleCoverColorForSelection,
    runOcr,
    runBatchOcr,
    runLensRegionOcr,
    cancelOcr,
  };
})();
