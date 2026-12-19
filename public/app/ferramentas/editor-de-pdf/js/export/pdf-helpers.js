(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { S, utils, model, geom } = App;
  const { clamp, r1, normalizeHex, isAcroField, sanitizeUrl } = utils;

  const EMBEDDED_PROJECT_FILENAME = 'slidepdf-project.json';

  async function ensurePdfLibs() {
    if (!window.PDFLib || !window.fontkit || !window.pako) {
      await window.__SLIDEPDF_LOAD_VENDOR_LIBS__?.();
    }
    if (!window.PDFLib) throw new Error('Biblioteca pdf-lib não carregada.');
  }

  // =========================================================================
  // 1. HELPERS DE COR, TEXTO SEGURO, ROTAÇÃO, IMAGENS, SOMBRAS E GRADIENTES
  // =========================================================================
  function hexRgb(hex) {
    if (!hex || hex === 'transparent' || hex === 'none') return null;
    const clean = normalizeHex(hex, '').replace('#', '');
    if (clean.length !== 6) return null;
    const n = parseInt(clean, 16);
    if (Number.isNaN(n)) return null;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  const GLYPH_FALLBACKS = {
    '\u2022': '-',
    '\u2014': '-',
    '\u2013': '-',
    '\u2026': '...',
    '\u201C': '"',
    '\u201D': '"',
    '\u2018': "'",
    '\u2019': "'",
    '\u2713': 'v',
    '\u2714': 'v',
    '\u00A0': ' ',
  };

  function sanitizeTextForPdfFont(rawText, font) {
    const base = String(rawText ?? '')
      .replace(/\r\n?/g, '\n')
      .replace(/\t/g, '    ');

    if (!base) return { text: '', dropped: false };

    try {
      font.widthOfTextAtSize(base.replace(/\n/g, ''), 12);
      return { text: base, dropped: false };
    } catch {
      let out = '';
      let dropped = false;
      for (const ch of Array.from(base)) {
        if (ch === '\n') {
          out += '\n';
          continue;
        }
        try {
          font.widthOfTextAtSize(ch, 12);
          out += ch;
        } catch {
          const fb = GLYPH_FALLBACKS[ch];
          if (fb !== undefined) {
            try {
              font.widthOfTextAtSize(fb, 12);
              out += fb;
              continue;
            } catch {}
          }
          dropped = true;
        }
      }
      return { text: out, dropped };
    }
  }

  function computeRotatedWidgetBox(cx, cy, fw, fh, rotDeg) {
    const rot = Number(rotDeg) || 0;
    const mkRot = ((Math.round(-rot / 90) * 90) % 360 + 360) % 360;
    const swapped = mkRot === 90 || mkRot === 270;
    const rectW = swapped ? fh : fw;
    const rectH = swapped ? fw : fh;
    const rectX = cx - rectW / 2;
    const rectY = cy - rectH / 2;
    return { rectX, rectY, rectW, rectH, mkRot };
  }

  async function loadPdfImg(pdf, src) {
    if (!src) throw new Error('Imagem vazia');
    if (/^data:image\/(png|jpe?g);base64,/i.test(src)) {
      const b = await (await fetch(src)).arrayBuffer();
      return /^data:image\/png/i.test(src) ? pdf.embedPng(b) : pdf.embedJpg(b);
    }

    const pngUrl = await new Promise((resolve, reject) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = im.naturalWidth || im.width || 1;
        c.height = im.naturalHeight || im.height || 1;
        c.getContext('2d').drawImage(im, 0, 0);
        resolve(c.toDataURL('image/png'));
      };
      im.onerror = reject;
      im.src = src;
    });

    const bytes = await (await fetch(pngUrl)).arrayBuffer();
    return pdf.embedPng(bytes);
  }

  const QUALITY_PROFILES = {
    high: { id: 'high', label: 'Alta (Original)', maxPx: 1800, jpegQuality: 0.93, recompress: false },
    balanced: { id: 'balanced', label: 'Equilibrada (Web)', maxPx: 1200, jpegQuality: 0.78, recompress: true },
    compact: { id: 'compact', label: 'Compacta (E-mail)', maxPx: 850, jpegQuality: 0.58, recompress: true },
  };

  function getQualityProfile(raw) {
    return QUALITY_PROFILES[raw] || QUALITY_PROFILES.high;
  }

  async function compressImageSrcForPdf(src, profile) {
    if (!src || !profile?.recompress) return src;
    return new Promise((resolve) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => {
        const natW = im.naturalWidth || im.width || 1;
        const natH = im.naturalHeight || im.height || 1;
        const scale = Math.min(1, profile.maxPx / Math.max(natW, natH, 1));
        const outW = Math.max(2, Math.round(natW * scale));
        const outH = Math.max(2, Math.round(natH * scale));
        const c = document.createElement('canvas');
        c.width = outW;
        c.height = outH;
        const ctx = c.getContext('2d');

        // Verifica se é PNG potencialmente transparente
        const isPng = /^data:image\/png/i.test(src);
        let hasAlpha = false;
        if (isPng) {
          ctx.drawImage(im, 0, 0, outW, outH);
          try {
            const sampleW = Math.min(outW, 128);
            const sampleH = Math.min(outH, 128);
            const probe = document.createElement('canvas');
            probe.width = sampleW;
            probe.height = sampleH;
            const pctx = probe.getContext('2d');
            pctx.drawImage(im, 0, 0, sampleW, sampleH);
            const data = pctx.getImageData(0, 0, sampleW, sampleH).data;
            for (let i = 3; i < data.length; i += 16) {
              if (data[i] < 245) { hasAlpha = true; break; }
            }
          } catch {}
        }

        if (hasAlpha) {
          resolve(c.toDataURL('image/png'));
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, outW, outH);
          ctx.drawImage(im, 0, 0, outW, outH);
          resolve(c.toDataURL('image/jpeg', profile.jpegQuality));
        }
      };
      im.onerror = () => resolve(src);
      im.src = src;
    });
  }

  async function renderDropShadowImage(pdf, el) {
    const scale = 2;
    const blur = Math.max(0, Number(el.shadowBlur) || 0);
    const sx = Number(el.shadowX) || 0;
    const sy = Number(el.shadowY) || 0;
    const pad = Math.ceil(blur * 2 + Math.max(Math.abs(sx), Math.abs(sy)) + 6);

    const c = document.createElement('canvas');
    c.width = Math.max(2, Math.ceil((el.w + pad * 2) * scale));
    c.height = Math.max(2, Math.ceil((el.h + pad * 2) * scale));
    const ctx = c.getContext('2d');
    ctx.scale(scale, scale);

    const offsetFar = el.w + pad * 4 + 200;
    ctx.save();
    ctx.globalAlpha = clamp(Number(el.opacity ?? 1), 0, 1);
    ctx.shadowColor = normalizeHex(el.shadowColor, '#0f172a');
    ctx.shadowBlur = blur * scale;
    ctx.shadowOffsetX = (sx + offsetFar) * scale;
    ctx.shadowOffsetY = sy * scale;
    ctx.translate(pad - offsetFar, pad);

    if (el.flipX || el.flipY) {
      ctx.translate(el.w / 2, el.h / 2);
      ctx.scale(el.flipX ? -1 : 1, el.flipY ? -1 : 1);
      ctx.translate(-el.w / 2, -el.h / 2);
    }

    ctx.fillStyle = '#000000';
    ctx.strokeStyle = '#000000';
    if (el.type === 'shape') {
      const p2d = new Path2D(geom.buildShapePath(el, el.w, el.h));
      if (!el.fillTransparent && el.shape !== 'line') ctx.fill(p2d);
      if (!el.strokeTransparent && el.strokeWidth > 0) {
        ctx.lineWidth = Number(el.strokeWidth);
        ctx.stroke(p2d);
      }
    } else if (el.type === 'image') {
      ctx.fill(new Path2D(geom.buildImageMaskPath(el, el.w, el.h)));
    } else if (el.type === 'connector') {
      const cg = geom.buildConnectorGeometry(el);
      ctx.lineWidth = Math.max(0.5, Number(el.strokeWidth) || 1.8);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(new Path2D(cg.pathD));
      for (const h of [cg.startHead, cg.endHead]) {
        if (!h) continue;
        const hp = new Path2D(h.d);
        if (h.filled) ctx.fill(hp);
        else ctx.stroke(hp);
      }
    } else {
      ctx.fillRect(0, 0, el.w, el.h);
    }
    ctx.restore();

    const img = await loadPdfImg(pdf, c.toDataURL('image/png'));
    return { img, pad };
  }

  async function renderGradientFillImage(pdf, el) {
    const scale = 2.5;
    const c = document.createElement('canvas');
    c.width = Math.max(2, Math.ceil(el.w * scale));
    c.height = Math.max(2, Math.ceil(el.h * scale));
    const ctx = c.getContext('2d');
    ctx.scale(scale, scale);

    ctx.save();
    if (el.flipX || el.flipY) {
      ctx.translate(el.w / 2, el.h / 2);
      ctx.scale(el.flipX ? -1 : 1, el.flipY ? -1 : 1);
      ctx.translate(-el.w / 2, -el.h / 2);
    }

    if (el.type === 'shape') {
      ctx.clip(new Path2D(geom.buildShapePath(el, el.w, el.h)));
    }

    const c1 = normalizeHex(el.fill, '#ffffff');
    const c2 = normalizeHex(el.gradColor2, '#6366f1');
    let grad;
    if (el.gradType === 'radial') {
      grad = ctx.createRadialGradient(el.w / 2, el.h / 2, 0, el.w / 2, el.h / 2, Math.max(el.w, el.h) * 0.55);
    } else {
      const rad = (((Number(el.gradAngle) || 135) - 90) * Math.PI) / 180;
      const half = Math.hypot(el.w, el.h) / 2;
      const cx = el.w / 2;
      const cy = el.h / 2;
      grad = ctx.createLinearGradient(
        cx - Math.cos(rad) * half,
        cy - Math.sin(rad) * half,
        cx + Math.cos(rad) * half,
        cy + Math.sin(rad) * half
      );
    }
    grad.addColorStop(0, c1);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, el.w, el.h);
    ctx.restore();

    return loadPdfImg(pdf, c.toDataURL('image/png'));
  }

  function imageNeedsProcessing(el) {
    return Boolean(
      (Number(el.cropT) || 0) > 0 ||
      (Number(el.cropR) || 0) > 0 ||
      (Number(el.cropB) || 0) > 0 ||
      (Number(el.cropL) || 0) > 0 ||
      (el.imgMask && el.imgMask !== 'none') ||
      (Number(el.imgRadius) || 0) > 0 ||
      Number(el.brightness ?? 100) !== 100 ||
      Number(el.contrast ?? 100) !== 100 ||
      Number(el.saturate ?? 100) !== 100
    );
  }

  async function renderProcessedImageForPdf(pdf, el, qualityProfile = QUALITY_PROFILES.high) {
    const src = model.resolveAsset(el.assetId);
    if (!src) return null;

    const im = await new Promise((resolve, reject) => {
      const imgObj = new Image();
      imgObj.crossOrigin = 'anonymous';
      imgObj.onload = () => resolve(imgObj);
      imgObj.onerror = reject;
      imgObj.src = src;
    });

    const natW = im.naturalWidth || im.width || 1;
    const natH = im.naturalHeight || im.height || 1;
    const cropL = clamp(Number(el.cropL) || 0, 0, 45);
    const cropR = clamp(Number(el.cropR) || 0, 0, 45);
    const cropT = clamp(Number(el.cropT) || 0, 0, 45);
    const cropB = clamp(Number(el.cropB) || 0, 0, 45);

    const sx = (cropL / 100) * natW;
    const sy = (cropT / 100) * natH;
    const sw = Math.max(1, ((100 - cropL - cropR) / 100) * natW);
    const sh = Math.max(1, ((100 - cropT - cropB) / 100) * natH);

    const maxDim = Math.max(el.w, el.h, 1);
    const targetPx = qualityProfile?.maxPx || 1800;
    const minSc = qualityProfile?.id === 'compact' ? 1 : 1.3;
    const scale = clamp(targetPx / maxDim, minSc, qualityProfile?.recompress ? 2.2 : 3);
    const c = document.createElement('canvas');
    c.width = Math.max(2, Math.round(el.w * scale));
    c.height = Math.max(2, Math.round(el.h * scale));
    const ctx = c.getContext('2d');
    ctx.scale(scale, scale);

    const hasMask = (el.imgMask && el.imgMask !== 'none') || (Number(el.imgRadius) || 0) > 0;
    ctx.save();
    if (hasMask) {
      ctx.clip(new Path2D(geom.buildImageMaskPath(el, el.w, el.h)));
    }
    ctx.filter = `brightness(${el.brightness ?? 100}%) contrast(${el.contrast ?? 100}%) saturate(${el.saturate ?? 100}%)`;
    ctx.drawImage(im, sx, sy, sw, sh, 0, 0, el.w, el.h);
    ctx.restore();

    const forceJpeg = Boolean(qualityProfile?.recompress && !hasMask && !/^data:image\/png/i.test(src));
    const outUrl = hasMask || (!forceJpeg && /^data:image\/png/i.test(src))
      ? c.toDataURL('image/png')
      : c.toDataURL('image/jpeg', qualityProfile?.jpegQuality || 0.93);
    return loadPdfImg(pdf, outUrl);
  }

  function buildAcroAutoJs(w, h, maxPt, multi) {
    const iw = Math.max(6, r1(w - 4));
    const ih = Math.max(6, r1(h - 2));
    const mx = r1(maxPt);
    if (!multi) {
      return `var v=String(event.value||"");if(!v){event.target.textSize=${mx};}else{var est=v.length*0.56*${mx};event.target.textSize=(est<=${iw}&&${mx}*1.15<=${ih})?${mx}:0;}`;
    }
    return `var v=String(event.value||"");if(!v){event.target.textSize=${mx};}else{var ps=v.split(/\\r?\\n/),lo=4,hi=${mx};for(var i=0;i<8;i++){var m=(lo+hi)/2,ln=0,cpl=Math.max(1,Math.floor(${iw}/(m*0.56)));for(var j=0;j<ps.length;j++)ln+=Math.max(1,Math.ceil(ps[j].length/cpl));if(ln*m*1.2<=${ih})lo=m;else hi=m;}event.target.textSize=lo>=${mx}-0.4?${mx}:(lo<=12?0:Math.round(lo*2)/2);}`;
  }

  function extractEmbeddedProject(srcPdf) {
    if (!srcPdf || !window.PDFLib) return null;
    try {
      const { PDFName, PDFDict, PDFArray, PDFRawStream, decodePDFRawStream } = window.PDFLib;
      const namesDict = srcPdf.catalog.lookup(PDFName.of('Names'), PDFDict);
      if (!namesDict) return null;
      const efTree = namesDict.lookup(PDFName.of('EmbeddedFiles'), PDFDict);
      if (!efTree) return null;

      const findSpec = (node) => {
        if (!node) return null;
        const arr = node.lookup(PDFName.of('Names'), PDFArray);
        if (arr) {
          for (let i = 0; i < arr.size(); i += 2) {
            const nameObj = arr.lookup(i);
            const nameStr = typeof nameObj?.decodeText === 'function' ? nameObj.decodeText() : String(nameObj || '');
            if (nameStr === EMBEDDED_PROJECT_FILENAME) {
              return arr.lookup(i + 1, PDFDict);
            }
          }
        }
        const kids = node.lookup(PDFName.of('Kids'), PDFArray);
        if (kids) {
          for (let i = 0; i < kids.size(); i++) {
            const found = findSpec(kids.lookup(i, PDFDict));
            if (found) return found;
          }
        }
        return null;
      };

      const fileSpec = findSpec(efTree);
      if (!fileSpec) return null;

      const efDict = fileSpec.lookup(PDFName.of('EF'), PDFDict);
      if (!efDict) return null;

      const stream = efDict.lookup(PDFName.of('UF')) || efDict.lookup(PDFName.of('F'));
      if (!stream) return null;

      let rawBytes = null;
      if (typeof decodePDFRawStream === 'function' && stream instanceof PDFRawStream) {
        rawBytes = decodePDFRawStream(stream).decode();
      } else if (stream.contents) {
        const filter = stream.dict?.lookup?.(PDFName.of('Filter'));
        const isFlate = filter && String(filter).includes('FlateDecode');
        rawBytes = isFlate && window.pako ? window.pako.inflate(stream.contents) : stream.contents;
      }
      if (!rawBytes) return null;

      const parsed = JSON.parse(new TextDecoder('utf-8').decode(rawBytes));
      return parsed && parsed.app === 'SlidePDFStudio' ? parsed : null;
    } catch {
      return null;
    }
  }

  // =========================================================================
  // 2. DIAGNÓSTICO PRÉ-EXPORTAÇÃO (PREFLIGHT)
  // =========================================================================
  function runPreflight(buildStats = {}, pageIndices = null) {
    const indices = pageIndices || S.doc.pages.map((_, i) => i);
    const items = [];
    let totalFields = 0;
    let totalLinks = 0;
    let totalBookmarks = 0;
    let missingImgs = 0;
    let missingPdfs = 0;
    let outOfBounds = 0;
    let nameConflicts = 0;
    let radioValConflicts = 0;
    let invalidComb = 0;
    let invalidLinks = 0;

    indices.forEach((pIdx) => {
      const p = S.doc.pages[pIdx];
      if (!p) return;

      if (p.bookmarkTitle) totalBookmarks++;
      if (p.bgPdfId && !model.resolvePdfAsset(p.bgPdfId)) missingPdfs++;
      if (!p.bgPdfId && p.bgAssetId && !model.resolveAsset(p.bgAssetId)) missingImgs++;

      for (const el of p.elements) {
        if (el.visible === false) continue;

        if (el.type === 'image' && !model.resolveAsset(el.assetId)) missingImgs++;

        const b = geom.getElWorldBounds(el);
        if (b.minX < -1 || b.minY < -1 || b.maxX > p.w + 1 || b.maxY > p.h + 1) outOfBounds++;

        if (!isAcroField(el) && el.linkType && el.linkType !== 'none') {
          totalLinks++;
          if (el.linkType === 'url' && !sanitizeUrl(el.linkUrl)) invalidLinks++;
          if (el.linkType === 'page' && !indices.includes((el.linkPage || 1) - 1)) invalidLinks++;
        }

        if (el.type === 'button') {
          if (el.buttonAction === 'url' && !sanitizeUrl(el.linkUrl)) invalidLinks++;
          if (el.buttonAction === 'page' && !indices.includes((el.linkPage || 1) - 1)) invalidLinks++;
        }

        if (el.type === 'table' && Array.isArray(el.cells)) {
          for (let r = 0; r < el.rows; r++) {
            for (let c = 0; c < el.cols; c++) {
              const cell = el.cells[r]?.[c];
              if (cell && !cell.mergedInto && cell.editable) {
                totalFields++;
                if (model.hasTableCellNameConflict?.(el, r, c)) nameConflicts++;
              }
            }
          }
        }
        if (isAcroField(el)) {
          totalFields++;
          if (model.hasFieldNameConflict(el)) nameConflicts++;
          if (el.type === 'radio' && model.hasRadioValueConflict(el)) radioValConflicts++;
          if (el.comb && (!el.maxLength || el.multiline)) invalidComb++;
        }
      }
    });

    if (buildStats.rangeError) items.push({ level: 'err', text: buildStats.rangeError });
    if (missingPdfs > 0) items.push({ level: 'err', text: `${missingPdfs} página(s) referenciam um PDF base ausente no cache local.` });
    if (missingImgs > 0) items.push({ level: 'err', text: `${missingImgs} imagem(ns) não encontrada(s) no cache local e serão omitidas.` });
    if (invalidLinks > 0) items.push({ level: 'warn', text: `${invalidLinks} link(s) ou botão(ões) apontam para URL inválida ou página fora do intervalo.` });
    if (nameConflicts > 0) items.push({ level: 'warn', text: `${nameConflicts} campo(s) possuem IDs repetidos (receberão sufixo automático).` });
    if (radioValConflicts > 0) items.push({ level: 'warn', text: `${radioValConflicts} opção(ões) de Rádio repetem o mesmo valor dentro do grupo.` });
    if (invalidComb > 0) items.push({ level: 'warn', text: `${invalidComb} campo(s) Comb precisam de "Máx. caracteres > 0" e Multilinha desligada.` });
    if (outOfBounds > 0) items.push({ level: 'warn', text: `${outOfBounds} elemento(s) ultrapassam as bordas da página e podem sair cortados.` });
    if (buildStats.missingFonts?.length) items.push({ level: 'warn', text: `Fontes sem arquivo embutido (substituídas por Helvetica): ${buildStats.missingFonts.join(', ')}.` });
    if (buildStats.hadDroppedChars) items.push({ level: 'warn', text: 'Alguns emojis ou símbolos sem suporte na fonte escolhida foram omitidos.' });

    if (!items.length) {
      const extras = [
        totalLinks ? `${totalLinks} link(s)` : '',
        totalBookmarks ? `${totalBookmarks} marcador(es)` : '',
        buildStats.flattened ? 'campos achatados' : '',
        buildStats.embeddedProject ? 'autoeditável' : '',
        buildStats.qualityLabel ? buildStats.qualityLabel : '',
      ].filter(Boolean);

      items.push({
        level: 'ok',
        text: `Tudo pronto! ${indices.length} página(s), ${totalFields} campo(s)${extras.length ? ` (${extras.join(' • ')})` : ''}.`,
      });
    }

    return { items, totalFields, pageCount: indices.length };
  }

  App._mod['export/pdf-helpers'] = {
    EMBEDDED_PROJECT_FILENAME,
    QUALITY_PROFILES,
    ensurePdfLibs,
    hexRgb,
    sanitizeTextForPdfFont,
    computeRotatedWidgetBox,
    loadPdfImg,
    getQualityProfile,
    compressImageSrcForPdf,
    renderDropShadowImage,
    renderGradientFillImage,
    imageNeedsProcessing,
    renderProcessedImageForPdf,
    buildAcroAutoJs,
    extractEmbeddedProject,
    runPreflight,
  };
})();
