(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  const { CONST, S, utils, model, storage, fonts, geom } = App;
  const { clamp, r1, normalizeHex, isAcroField, sanitizeUrl, parsePageRange, toast } = utils;

  const EMBEDDED_PROJECT_FILENAME = 'slidepdf-project.json';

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
    let invalidFormulas = 0;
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
          if (el.formula && !model.compileFormulaToAcroJS(el.formula).ok) invalidFormulas++;
        }
      }
    });

    if (buildStats.rangeError) items.push({ level: 'err', text: buildStats.rangeError });
    if (missingPdfs > 0) items.push({ level: 'err', text: `${missingPdfs} página(s) referenciam um PDF base ausente no cache local.` });
    if (missingImgs > 0) items.push({ level: 'err', text: `${missingImgs} imagem(ns) não encontrada(s) no cache local e serão omitidas.` });
    if (invalidFormulas > 0) items.push({ level: 'err', text: `${invalidFormulas} campo(s) possuem erro de sintaxe na fórmula AcroJS.` });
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

  // =========================================================================
  // 3. CONSTRUÇÃO DO PDF
  // =========================================================================
  async function buildPdf(options = {}) {
    if (!window.PDFLib) throw new Error('Biblioteca pdf-lib não carregada.');

    const mergeRowsInput = Array.isArray(options.mergeRows) && options.mergeRows.length ? options.mergeRows : null;
    const mergeBatch = mergeRowsInput
      ? mergeRowsInput.map((item, i) => ({
          row: item?.row ?? item ?? null,
          info: item?.info || { rowNum: i + 1, totalRows: mergeRowsInput.length },
        }))
      : [{ row: null, info: null }];
    const isMultiRecord = mergeBatch.length > 1;
    const embedProject = mergeRowsInput
      ? false
      : (options.embedProject !== undefined ? Boolean(options.embedProject) : S.prefs.embedEditableProject !== false);
    const flatten = Boolean(options.flatten);
    const qualityProfile = getQualityProfile(options.imageQuality || 'high');
    const rangeParsed = parsePageRange(options.pageRange || '', S.doc.pages.length);
    const selectedIndices = rangeParsed.indices;

    const {
      PDFDocument,
      PDFName,
      PDFBool,
      PDFNumber,
      PDFString,
      PDFHexString,
      StandardFonts,
      TextAlignment,
      rgb,
      degrees,
      pushGraphicsState,
      popGraphicsState,
      setLineWidth,
      setStrokingRgbColor,
      setLineJoin,
      LineJoinStyle,
      PDFOperator,
    } = window.PDFLib;

    const pdf = await PDFDocument.create();
    if (window.fontkit) pdf.registerFontkit(window.fontkit);

    const meta = S.doc.meta || {};
    pdf.setTitle(S.doc.title || 'SlidePDF Studio');
    if (meta.author) pdf.setAuthor(meta.author);
    if (meta.subject) pdf.setSubject(meta.subject);
    if (meta.keywords) {
      const kwList = String(meta.keywords).split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
      if (kwList.length) pdf.setKeywords(kwList);
    }
    pdf.setCreator('SlidePDF Studio');
    pdf.setProducer('SlidePDF Studio (pdf-lib)');

    if (meta.pageLayout && meta.pageLayout !== 'SinglePage') {
      pdf.catalog.set(PDFName.of('PageLayout'), PDFName.of(meta.pageLayout));
    }
    if (meta.pageMode && meta.pageMode !== 'UseNone') {
      pdf.catalog.set(PDFName.of('PageMode'), PDFName.of(meta.pageMode));
    }

    const form = pdf.getForm();
    const fontMap = {};
    const imgCache = new Map();
    const srcPdfCache = new Map();
    const gsCache = new Map();
    const missingFonts = new Set();
    const usedNames = new Set();
    let exportedNameMap = new Map();
    const formulaQueue = [];
    let pendingLinks = [];
    let pendingBtnLinks = [];
    let exportedPageMap = new Map();
    const bookmarkEntries = [];
    const allRadioGroups = [];
    let radioGroups = new Map();
    const acroAliases = new Map();
    let hadDroppedChars = false;
    let aliasSeq = 1;

    const fullFontKeys = new Set();
    for (const pageIdx of selectedIndices) {
      const pData = S.doc.pages[pageIdx];
      App.connector?.syncAll?.(pData);
      for (const el of pData.elements) {
        if (el.visible === false) continue;
        if (el.type === 'table' && Array.isArray(el.cells)) {
          const fam = el.fontFamily || 'Helvetica';
          for (let r = 0; r < el.rows; r++) {
            for (let c = 0; c < el.cols; c++) {
              const cell = el.cells[r]?.[c];
              if (!cell || cell.mergedInto || !cell.editable) continue;
              const isHeader = el.headerRow && r === 0;
              const isBold = cell.bold !== null && cell.bold !== undefined ? cell.bold : (isHeader ? true : !!el.bold);
              const isItalic = cell.italic !== null && cell.italic !== undefined ? cell.italic : !!el.italic;
              fullFontKeys.add(`${fam}::${isBold ? 700 : 400}::${isItalic ? 'italic' : 'normal'}`);
            }
          }
        }
        if (
          el.type === 'textfield' ||
          el.type === 'dropdown' ||
          el.type === 'button' ||
          (el.type === 'shape' && el.editableField && el.shape !== 'line')
        ) {
          const fam = el.fieldFont || 'Helvetica';
          const w = el.bold ? 700 : 400;
          const st = el.italic ? 'italic' : 'normal';
          fullFontKeys.add(`${fam}::${w}::${st}`);
        }
      }
    }

    const sanitizePdfId = (raw, fallback = 'campo') =>
      String(raw || fallback).replace(/[^a-zA-Z0-9_-]/g, '_') || fallback;

    let curRecSuffix = '';
    const uniqueName = (raw) => {
      const base = sanitizePdfId(raw, 'campo') + curRecSuffix;
      let candidate = base;
      let i = 1;
      while (usedNames.has(candidate)) candidate = `${base}_${i++}`;
      usedNames.add(candidate);
      if (raw && !exportedNameMap.has(String(raw))) exportedNameMap.set(String(raw), candidate);
      return candidate;
    };

    const getOrCreateRadioGroup = (rawGroupName) => {
      const key = sanitizePdfId(rawGroupName, 'grupo_radio');
      if (radioGroups.has(key)) return radioGroups.get(key);

      const finalName = uniqueName(rawGroupName || key);
      const entry = {
        group: form.createRadioGroup(finalName),
        usedOpts: new Set(),
        defaultOpt: '',
        readOnly: false,
      };
      radioGroups.set(key, entry);
      allRadioGroups.push(entry);
      return entry;
    };

    const toRgb = (h) => {
      const t = hexRgb(h);
      return t ? rgb(t[0], t[1], t[2]) : undefined;
    };

    const getEmbeddedImg = async (assetId) => {
      const src = model.resolveAsset(assetId);
      if (!src) return null;
      const cacheKey = `${assetId}::${qualityProfile.id}`;
      if (imgCache.has(cacheKey)) return imgCache.get(cacheKey);
      const preparedSrc = qualityProfile.recompress ? await compressImageSrcForPdf(src, qualityProfile) : src;
      const embedded = await loadPdfImg(pdf, preparedSrc);
      imgCache.set(cacheKey, embedded);
      return embedded;
    };

    const getEmbeddedPdfPage = async (pdfId, pageIndex) => {
      const bytes = model.resolvePdfAsset(pdfId);
      if (!bytes) return null;

      let srcPdf = srcPdfCache.get(pdfId);
      if (!srcPdf) {
        srcPdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
        srcPdfCache.set(pdfId, srcPdf);
      }
      const pages = srcPdf.getPages();
      const target = pages[pageIndex];
      if (!target) return null;
      return pdf.embedPage(target);
    };

    const applyAlphaGs = (page, op) => {
      if (op >= 0.999) return;
      try {
        const key = `GS_A_${Math.round(op * 100)}`;
        let ref = gsCache.get(key);
        if (!ref) {
          ref = pdf.context.register(
            pdf.context.obj({
              Type: PDFName.of('ExtGState'),
              CA: PDFNumber.of(op),
              ca: PDFNumber.of(op),
            })
          );
          gsCache.set(key, ref);
        }
        page.node.setExtGState(PDFName.of(key), ref);
        page.pushOperators(PDFOperator.of('gs', [PDFName.of(key)]));
      } catch {}
    };

    const withRot = (page, pageH, el, fn, applyFlip = false) => {
      const rot = Number(el.rotation) || 0;
      const fx = applyFlip && el.flipX ? -1 : 1;
      const fy = applyFlip && el.flipY ? -1 : 1;
      if (!rot && fx === 1 && fy === 1) return fn();

      const rad = (-rot * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const cx = el.x + el.w / 2;
      const cy = pageH - (el.y + el.h / 2);

      const a = cos * fx;
      const b = sin * fx;
      const c = -sin * fy;
      const d = cos * fy;
      const e = cx - a * cx - c * cy;
      const f = cy - b * cx - d * cy;

      page.pushOperators(
        pushGraphicsState(),
        PDFOperator.of('cm', [
          PDFNumber.of(a),
          PDFNumber.of(b),
          PDFNumber.of(c),
          PDFNumber.of(d),
          PDFNumber.of(e),
          PDFNumber.of(f),
        ])
      );
      fn();
      page.pushOperators(popGraphicsState());
    };

    const STD_UNICODE_MAP = {
      Helvetica: 'Inter',
      Times: 'Merriweather',
      Courier: 'Courier Prime',
    };

    const getPdfFont = async (family, bold, italic) => {
      const fam = family || 'Helvetica';
      const w = bold ? 700 : 400;
      const st = italic ? 'italic' : 'normal';
      const key = `${fam}::${w}::${st}`;
      if (fontMap[key]) return fontMap[key];

      const isAcroFieldFont = fullFontKeys.has(key);
      let effectiveFam = fam;
      if (CONST.STD_FONTS.includes(fam) && !isAcroFieldFont) {
        const map = {
          Helvetica: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
          Times: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
          Courier: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
        };
        const font = await pdf.embedFont(map[fam][(bold ? 1 : 0) + (italic ? 2 : 0)]);
        return (fontMap[key] = { font, fauxBold: false, fauxItalic: false });
      }
      if (CONST.STD_FONTS.includes(fam)) {
        effectiveFam = STD_UNICODE_MAP[fam] || 'Inter';
      }

      let bytes = null;
      let fauxBold = false;
      let fauxItalic = false;
      const locs = S.localFonts[effectiveFam];

      if (locs?.length) {
        const fb =
          locs.find((v) => v.weight === w && v.style === st) ||
          locs.find((v) => v.weight === w && v.style === 'normal') ||
          locs.find((v) => v.weight === 400 && v.style === st) ||
          locs.find((v) => v.weight === 400 && v.style === 'normal') ||
          locs[0];
        bytes = fb.bytes;
        fauxBold = bold && fb.weight < 600;
        fauxItalic = italic && fb.style !== 'italic';
      } else {
        bytes = await fonts.fetchGoogleFontBytes(effectiveFam, w, st);
        if (!bytes && bold && italic) {
          bytes = await fonts.fetchGoogleFontBytes(effectiveFam, 700, 'normal');
          if (bytes) fauxItalic = true;
        }
        if (!bytes && (bold || italic)) {
          bytes = await fonts.fetchGoogleFontBytes(effectiveFam, 400, 'normal');
          fauxBold = bold;
          fauxItalic = italic;
        }
      }

      if (bytes) {
        if (App.fontSymbols?.patchFontWithSymbols) {
          bytes = await App.fontSymbols.patchFontWithSymbols(bytes, `${effectiveFam}::${w}::${st}`);
        }

        const useSubset = !isAcroFieldFont;
        try {
          return (fontMap[key] = { font: await pdf.embedFont(bytes, { subset: useSubset }), fauxBold, fauxItalic });
        } catch {
          if (useSubset) {
            try {
              return (fontMap[key] = { font: await pdf.embedFont(bytes, { subset: false }), fauxBold, fauxItalic });
            } catch {}
          }
        }
      }

      missingFonts.add(fam);
      const sf =
        bold && italic
          ? StandardFonts.HelveticaBoldOblique
          : bold
            ? StandardFonts.HelveticaBold
            : italic
              ? StandardFonts.HelveticaOblique
              : StandardFonts.Helvetica;
      return (fontMap[key] = { font: await pdf.embedFont(sf), fauxBold: false, fauxItalic: false });
    };

    const registerAcroFont = (font) => {
      if (acroAliases.has(font.ref)) return acroAliases.get(font.ref);
      const alias = `F${aliasSeq++}`;
      let dr = form.acroForm.dict.get(PDFName.of('DR'));
      if (!dr) { dr = pdf.context.obj({}); form.acroForm.dict.set(PDFName.of('DR'), dr); }
      let fd = dr.get(PDFName.of('Font'));
      if (!fd) { fd = pdf.context.obj({}); dr.set(PDFName.of('Font'), fd); }
      fd.set(PDFName.of(alias), font.ref);
      acroAliases.set(font.ref, alias);
      return alias;
    };

    const attachFieldAction = (field, eventKey, jsCode) => {
      const actRef = pdf.context.register(
        pdf.context.obj({
          Type: PDFName.of('Action'),
          S: PDFName.of('JavaScript'),
          JS: PDFHexString.fromText(jsCode),
        })
      );
      let aa = field.acroField.dict.get(PDFName.of('AA'));
      if (!aa) { aa = pdf.context.obj({}); field.acroField.dict.set(PDFName.of('AA'), aa); }
      aa.set(PDFName.of(eventKey), actRef);
    };

    const cleanSingleWidget = (w, noFill, noBorder, mkRot = 0) => {
      if (!w) return;
      if (noBorder) {
        w.dict.set(PDFName.of('Border'), pdf.context.obj([0, 0, 0]));
        w.dict.set(PDFName.of('BS'), pdf.context.obj({ W: PDFNumber.of(0) }));
      }
      let mk = w.dict.get(PDFName.of('MK'));
      if (mkRot && !mk) { mk = pdf.context.obj({}); w.dict.set(PDFName.of('MK'), mk); }
      if (mk) {
        if (noBorder) mk.delete(PDFName.of('BC'));
        if (noFill) mk.delete(PDFName.of('BG'));
        if (mkRot) mk.set(PDFName.of('R'), PDFNumber.of(mkRot));
      }
    };

    const cleanWidget = (field, noFill, noBorder, mkRot = 0) => {
      for (const w of field.acroField.getWidgets()) cleanSingleWidget(w, noFill, noBorder, mkRot);
    };

    let hasFields = false;

    for (let recIdx = 0; recIdx < mergeBatch.length; recIdx++) {
      const curMergeRow = mergeBatch[recIdx].row;
      const curRowInfo = mergeBatch[recIdx].info;
      curRecSuffix = isMultiRecord ? `_r${recIdx + 1}` : '';
      exportedNameMap = new Map();
      radioGroups = new Map();
      pendingLinks = [];
      pendingBtnLinks = [];
      exportedPageMap = new Map();

      if (typeof options.onProgress === 'function') {
        options.onProgress(recIdx, mergeBatch.length);
        if (recIdx > 0 && recIdx % 4 === 0) await new Promise((r) => setTimeout(r, 0));
      }

      for (const pageIdx of selectedIndices) {
      const pData = S.doc.pages[pageIdx];
      const page = pdf.addPage([pData.w, pData.h]);
      exportedPageMap.set(pageIdx, page);

      if (recIdx === 0 && pData.bookmarkTitle && pData.bookmarkTitle.trim()) {
        bookmarkEntries.push({ title: pData.bookmarkTitle.trim(), page });
      }

      const bgRgb = toRgb(pData.bg);
      if (bgRgb) {
        page.drawRectangle({ x: 0, y: 0, width: pData.w, height: pData.h, color: bgRgb });
      }

      let drewVectorPdf = false;
      if (pData.bgPdfId) {
        try {
          const embeddedPage = await getEmbeddedPdfPage(pData.bgPdfId, pData.bgPdfPageIdx || 0);
          if (embeddedPage) {
            const rot = ((Number(pData.bgPdfRotate) || 0) % 360 + 360) % 360;
            const op = pData.bgOp ?? 1;
            if (rot === 90) page.drawPage(embeddedPage, { x: 0, y: pData.h, width: pData.h, height: pData.w, rotate: degrees(-90), opacity: op });
            else if (rot === 180) page.drawPage(embeddedPage, { x: pData.w, y: pData.h, width: pData.w, height: pData.h, rotate: degrees(180), opacity: op });
            else if (rot === 270) page.drawPage(embeddedPage, { x: pData.w, y: 0, width: pData.h, height: pData.w, rotate: degrees(90), opacity: op });
            else page.drawPage(embeddedPage, { x: 0, y: 0, width: pData.w, height: pData.h, opacity: op });
            drewVectorPdf = true;
          }
        } catch {}
      }

      if (!drewVectorPdf && pData.bgAssetId) {
        try {
          const bgImg = await getEmbeddedImg(pData.bgAssetId);
          if (bgImg) {
            page.drawImage(bgImg, { x: 0, y: 0, width: pData.w, height: pData.h, opacity: pData.bgOp ?? 1 });
          }
        } catch {}
      }

      const drawRichText = async (el) => {
        const lhMult = Number(el.lineHeight) || 1.25;
        const ls = Number(el.letterSpacing) || 0;
        const maxW = Math.max(8, el.w - CONST.TEXT_PAD_X * 2);
        const op = clamp(Number(el.opacity ?? 1), 0, 1);

        // Caminho Rich Text (formatação mista por trecho/run)
        if (Array.isArray(el.runs) && el.runs.length && App.richText) {
          const paragraphs = App.richText.resolveRunsForDisplay(el, pageIdx, curMergeRow, curRowInfo);
          const wrappedLines = [];
          const paragraphGap = clamp(Number(el.paragraphSpacingBefore) || 0, 0, 80);

          for (let paraIdx = 0; paraIdx < paragraphs.length; paraIdx += 1) {
            const para = paragraphs[paraIdx];
            if (!para.length) {
              const baseSz = Number(el.fontSize) || 14;
              wrappedLines.push({
                segs: [],
                totalW: 0,
                maxSize: baseSz,
                lh: baseSz * lhMult,
                before: paraIdx ? paragraphGap : 0,
                lastInParagraph: true,
              });
              continue;
            }

            let curLine = [];
            let curW = 0;
            let pendingBefore = paraIdx ? paragraphGap : 0;

            const flushLine = () => {
              // Remove espaço solto ao final da linha quebrada
              while (curLine.length && !curLine[curLine.length - 1].text.trim()) {
                const popped = curLine.pop();
                curW -= popped.width;
              }
              const maxSz = curLine.reduce((m, s) => Math.max(m, s.size), Number(el.fontSize) || 14);
              wrappedLines.push({
                segs: curLine,
                totalW: Math.max(0, curW),
                maxSize: maxSz,
                lh: maxSz * lhMult,
                before: pendingBefore,
              });
              pendingBefore = 0;
              curLine = [];
              curW = 0;
            };

            const pushToken = (tokText, meta) => {
              if (!tokText) return;
              const segW = meta.font.widthOfTextAtSize(tokText, meta.size) + ls * Math.max(0, tokText.length - 1);
              if (curW > 0 && curW + segW > maxW) {
                if (!tokText.trim()) return;
                flushLine();
              }
              if (segW <= maxW || curW === 0 && tokText.length === 1) {
                curLine.push({ ...meta, text: tokText, width: segW });
                curW += segW;
              } else {
                // Quebra palavra muito longa por caractere
                let chunk = '';
                let chunkW = 0;
                for (const ch of Array.from(tokText)) {
                  const nextStr = chunk + ch;
                  const nextW = meta.font.widthOfTextAtSize(nextStr, meta.size) + ls * Math.max(0, nextStr.length - 1);
                  if (chunk && curW + nextW > maxW) {
                    curLine.push({ ...meta, text: chunk, width: chunkW });
                    curW += chunkW;
                    flushLine();
                    chunk = ch;
                    chunkW = meta.font.widthOfTextAtSize(ch, meta.size);
                  } else {
                    chunk = nextStr;
                    chunkW = nextW;
                  }
                }
                if (chunk) {
                  curLine.push({ ...meta, text: chunk, width: chunkW });
                  curW += chunkW;
                }
              }
            };

            for (const run of para) {
              const { font, fauxBold, fauxItalic } = await getPdfFont(el.fontFamily, run.bold, run.italic);
              const safe = sanitizeTextForPdfFont(run.text, font);
              if (safe.dropped) hadDroppedChars = true;
              if (!safe.text) continue;

              const meta = {
                font,
                fauxBold,
                fauxItalic,
                size: Number(run.fontSize) || Number(el.fontSize) || 14,
                color: toRgb(run.color) || rgb(0, 0, 0),
                highlight: run.highlight && run.highlight !== 'transparent' ? toRgb(run.highlight) : null,
                underline: !!run.underline,
                strike: !!run.strike,
              };

              const tokens = safe.text.split(/(\s+)/).filter(Boolean);
              for (const tok of tokens) pushToken(tok, meta);
            }
            flushLine();
            if (wrappedLines.length) wrappedLines[wrappedLines.length - 1].lastInParagraph = true;
          }

          if (!wrappedLines.length) return;
          const totalH = wrappedLines.reduce((sum, l) => sum + l.lh + (l.before || 0), 0);
          let cursorY = el.y + CONST.TEXT_PAD_Y;
          if (el.vAlign === 'middle') cursorY = el.y + (el.h - totalH) / 2;
          else if (el.vAlign === 'bottom') cursorY = el.y + el.h - CONST.TEXT_PAD_Y - totalH;

          withRot(page, pData.h, el, () => {
            for (const line of wrappedLines) {
              cursorY += line.before || 0;
              const baseOff = (line.lh - line.maxSize) / 2 + line.maxSize * 0.82;
              const ly = pData.h - (cursorY + baseOff);
              cursorY += line.lh;
              if (!line.segs.length) continue;

              let lx = el.x + CONST.TEXT_PAD_X;
              if (el.align === 'center') lx = el.x + (el.w - line.totalW) / 2;
              else if (el.align === 'right') lx = el.x + el.w - CONST.TEXT_PAD_X - line.totalW;
              const spaceCount = line.segs.reduce((count, seg) => count + (seg.text.match(/ /g) || []).length, 0);
              const justifyGap = el.align === 'justify' && !line.lastInParagraph && spaceCount
                ? Math.max(0, (maxW - line.totalW) / spaceCount)
                : 0;

              for (const seg of line.segs) {
                const segWidth = seg.width + (seg.text.trim() ? 0 : justifyGap * seg.text.length);
                if (seg.highlight) {
                  page.drawRectangle({
                    x: lx - 0.5,
                    y: ly - seg.size * 0.3,
                    width: segWidth + 1,
                    height: seg.size * 1.35,
                    color: seg.highlight,
                    opacity: op,
                  });
                }

                const doStr = el.textStrokeOn || seg.fauxBold;
                const sw = el.textStrokeOn ? (Number(el.textStrokeWidth) || 0.75) * 2 : seg.size * 0.035;
                const scol = el.textStrokeOn ? toRgb(el.textStrokeColor) || rgb(0, 0, 0) : seg.color;

                if (seg.highlight && seg.text.trim() && el.shadowOn && el.shadowAboveHighlight) {
                  page.drawText(seg.text, {
                    x: lx + (Number(el.shadowX) || 0),
                    y: ly - (Number(el.shadowY) || 0),
                    size: seg.size,
                    font: seg.font,
                    color: toRgb(el.shadowColor) || rgb(15 / 255, 23 / 255, 42 / 255),
                    opacity: op,
                  });
                }
                if (ls) page.pushOperators(PDFOperator.of('Tc', [PDFNumber.of(ls)]));
                if (seg.fauxItalic) {
                  page.pushOperators(
                    pushGraphicsState(),
                    PDFOperator.of('cm', [PDFNumber.of(1), PDFNumber.of(0), PDFNumber.of(0.22), PDFNumber.of(1), PDFNumber.of(-0.22 * ly), PDFNumber.of(0)])
                  );
                }
                if (doStr) {
                  page.pushOperators(pushGraphicsState());
                  applyAlphaGs(page, op);
                  page.pushOperators(
                    setLineWidth(sw),
                    setLineJoin(LineJoinStyle.Round),
                    setStrokingRgbColor(scol.red, scol.green, scol.blue),
                    PDFOperator.of('Tr', [PDFNumber.of(1)])
                  );
                  page.drawText(seg.text, { x: lx, y: ly, size: seg.size, font: seg.font, color: seg.color, opacity: op });
                  page.pushOperators(PDFOperator.of('Tr', [PDFNumber.of(0)]), popGraphicsState());
                }
                page.drawText(seg.text, { x: lx, y: ly, size: seg.size, font: seg.font, color: seg.color, opacity: op });
                if (seg.fauxItalic) page.pushOperators(popGraphicsState());
                if (ls) page.pushOperators(PDFOperator.of('Tc', [PDFNumber.of(0)]));

                if (seg.underline) {
                  page.drawLine({ start: { x: lx, y: ly - seg.size * 0.12 }, end: { x: lx + segWidth, y: ly - seg.size * 0.12 }, thickness: Math.max(0.6, seg.size * 0.06), color: seg.color, opacity: op });
                }
                if (seg.strike) {
                  page.drawLine({ start: { x: lx, y: ly + seg.size * 0.3 }, end: { x: lx + segWidth, y: ly + seg.size * 0.3 }, thickness: Math.max(0.6, seg.size * 0.06), color: seg.color, opacity: op });
                }

                lx += segWidth;
              }
            }
          }, el.type === 'text');
          return;
        }

        // Caminho rápido para texto simples (sem runs mistos)
        const rawTxt = geom.formatDisplayText(el, pageIdx, curMergeRow, curRowInfo);
        if (!rawTxt.trim()) return;

        const { font, fauxBold, fauxItalic } = await getPdfFont(el.fontFamily, el.bold, el.italic);
        const { text: txt, dropped } = sanitizeTextForPdfFont(rawTxt, font);
        if (dropped) hadDroppedChars = true;
        if (!txt.trim()) return;

        const size = Number(el.fontSize) || 14;
        const lh = size * lhMult;
        const col = toRgb(el.color) || rgb(0, 0, 0);

        const tw = (s) => font.widthOfTextAtSize(s, size) + ls * Math.max(0, s.length - 1);
        const paragraphGap = clamp(Number(el.paragraphSpacingBefore) || 0, 0, 80);
        const lines = txt.split('\n').flatMap((paragraph, paraIdx) =>
          geom.wrapTextLines(paragraph, maxW, tw).map((text, lineIdx, paragraphLines) => ({
            text,
            before: paraIdx > 0 && lineIdx === 0 ? paragraphGap : 0,
            lastInParagraph: lineIdx === paragraphLines.length - 1,
          }))
        );

        const totalH = lines.reduce((height, line) => height + lh + line.before, 0);
        let startY = el.y + CONST.TEXT_PAD_Y;
        if (el.vAlign === 'middle') startY = el.y + (el.h - totalH) / 2;
        else if (el.vAlign === 'bottom') startY = el.y + el.h - CONST.TEXT_PAD_Y - totalH;
        const baseOff = (lh - size) / 2 + size * 0.82;

        withRot(page, pData.h, el, () => {
          let cursorY = startY;
          lines.forEach(({ text: line, before, lastInParagraph }) => {
            cursorY += before;
            const ly = pData.h - (cursorY + baseOff);
            cursorY += lh;
            if (!line) return;
            const lw = tw(line);
            const spaceCount = (line.match(/ /g) || []).length;
            const justifyGap = el.align === 'justify' && !lastInParagraph && spaceCount
              ? Math.max(0, (maxW - lw) / spaceCount)
              : 0;
            const drawWidth = justifyGap ? maxW : lw;
            let lx = el.x + CONST.TEXT_PAD_X;
            if (el.align === 'center') lx = el.x + (el.w - lw) / 2;
            else if (el.align === 'right') lx = el.x + el.w - CONST.TEXT_PAD_X - lw;

            if (el.highlight && el.highlight !== 'transparent') {
              const hl = toRgb(el.highlight);
              if (hl) {
                page.drawRectangle({ x: lx - 1, y: ly - size * 0.3, width: drawWidth + 2, height: size * 1.35, color: hl, opacity: op });
              }
            }

            const doStr = el.textStrokeOn || fauxBold;
            const sw = el.textStrokeOn ? (Number(el.textStrokeWidth) || 0.75) * 2 : size * 0.035;
            const scol = el.textStrokeOn ? toRgb(el.textStrokeColor) || rgb(0, 0, 0) : col;

            const chunks = justifyGap ? line.split(/(\s+)/).filter(Boolean) : [line];
            let penX = lx;
            if (ls) page.pushOperators(PDFOperator.of('Tc', [PDFNumber.of(ls)]));
            if (fauxItalic) {
              page.pushOperators(
                pushGraphicsState(),
                PDFOperator.of('cm', [PDFNumber.of(1), PDFNumber.of(0), PDFNumber.of(0.22), PDFNumber.of(1), PDFNumber.of(-0.22 * ly), PDFNumber.of(0)])
              );
            }
            if (el.highlight && el.highlight !== 'transparent' && el.shadowOn && el.shadowAboveHighlight) {
              page.drawText(line, {
                x: lx + (Number(el.shadowX) || 0),
                y: ly - (Number(el.shadowY) || 0),
                size,
                font,
                color: toRgb(el.shadowColor) || rgb(15 / 255, 23 / 255, 42 / 255),
                opacity: op,
              });
            }
            for (const piece of chunks) {
              if (doStr) {
                page.pushOperators(pushGraphicsState());
                applyAlphaGs(page, op);
                page.pushOperators(
                  setLineWidth(sw),
                  setLineJoin(LineJoinStyle.Round),
                  setStrokingRgbColor(scol.red, scol.green, scol.blue),
                  PDFOperator.of('Tr', [PDFNumber.of(1)])
                );
                page.drawText(piece, { x: penX, y: ly, size, font, color: col, opacity: op });
                page.pushOperators(PDFOperator.of('Tr', [PDFNumber.of(0)]), popGraphicsState());
              }
              page.drawText(piece, { x: penX, y: ly, size, font, color: col, opacity: op });
              penX += tw(piece) + (justifyGap && !piece.trim() ? justifyGap * piece.length : 0);
            }
            if (fauxItalic) page.pushOperators(popGraphicsState());
            if (ls) page.pushOperators(PDFOperator.of('Tc', [PDFNumber.of(0)]));

            if (el.underline) {
              page.drawLine({ start: { x: lx, y: ly - size * 0.12 }, end: { x: lx + drawWidth, y: ly - size * 0.12 }, thickness: Math.max(0.6, size * 0.06), color: col, opacity: op });
            }
            if (el.strike) {
              page.drawLine({ start: { x: lx, y: ly + size * 0.3 }, end: { x: lx + drawWidth, y: ly + size * 0.3 }, thickness: Math.max(0.6, size * 0.06), color: col, opacity: op });
            }
          });
        }, el.type === 'text');
      };

      const drawVisualElement = async (el) => {
        if (el.visible === false) return;

        const op = clamp(Number(el.opacity ?? 1), 0, 1);
        const noFill = el.fillTransparent || el.fill === 'transparent';
        const noBorder = el.strokeTransparent || !el.strokeWidth;
        const dash =
          el.borderStyle === 'dashed'
            ? [el.strokeWidth * 4, el.strokeWidth * 3]
            : el.borderStyle === 'dotted'
              ? [el.strokeWidth, el.strokeWidth * 2]
              : undefined;

        if (el.shadowOn && ['shape', 'text', 'image', 'table', 'connector'].includes(el.type)) {
          try {
            const sh = await renderDropShadowImage(pdf, el);
            withRot(page, pData.h, el, () => {
              page.drawImage(sh.img, {
                x: el.x - sh.pad,
                y: pData.h - el.y - el.h - sh.pad,
                width: el.w + sh.pad * 2,
                height: el.h + sh.pad * 2,
              });
            });
          } catch {}
        }

        if (el.type === 'shape') {
          const useGrad = !noFill && el.fillMode === 'gradient';
          if (useGrad) {
            try {
              const gImg = await renderGradientFillImage(pdf, el);
              withRot(page, pData.h, el, () => {
                page.drawImage(gImg, { x: el.x, y: pData.h - el.y - el.h, width: el.w, height: el.h, opacity: op });
              });
            } catch {}
          }
          withRot(page, pData.h, el, () => {
            page.drawSvgPath(geom.buildShapePath(el, el.w, el.h), {
              x: el.x,
              y: pData.h - el.y,
              color: (noFill || useGrad) ? undefined : toRgb(el.fill),
              borderColor: noBorder ? undefined : toRgb(el.stroke),
              borderWidth: noBorder ? 0 : Number(el.strokeWidth),
              borderDashArray: dash,
              opacity: op,
              borderOpacity: op,
            });
          }, true);
          if (!el.editableField && el.text && el.shape !== 'line') {
            await drawRichText(el);
          }
        } else if (el.type === 'text') {
          const useGrad = !noFill && el.fillMode === 'gradient';
          if (useGrad) {
            try {
              const gImg = await renderGradientFillImage(pdf, el);
              withRot(page, pData.h, el, () => {
                page.drawImage(gImg, { x: el.x, y: pData.h - el.y - el.h, width: el.w, height: el.h, opacity: op });
              });
            } catch {}
          }
          if ((!noFill && !useGrad) || !noBorder) {
            withRot(page, pData.h, el, () => {
              page.drawRectangle({
                x: el.x,
                y: pData.h - el.y - el.h,
                width: el.w,
                height: el.h,
                color: (noFill || useGrad) ? undefined : toRgb(el.fill),
                borderColor: noBorder ? undefined : toRgb(el.stroke),
                borderWidth: noBorder ? 0 : Number(el.strokeWidth),
                borderDashArray: dash,
                opacity: op,
                borderOpacity: op,
              });
            }, true);
          }
          await drawRichText(el);
        } else if (el.type === 'image' && el.assetId) {
          try {
            const img = imageNeedsProcessing(el)
              ? await renderProcessedImageForPdf(pdf, el, qualityProfile)
              : await getEmbeddedImg(el.assetId);
            if (img) {
              withRot(page, pData.h, el, () => {
                page.drawImage(img, { x: el.x, y: pData.h - el.y - el.h, width: el.w, height: el.h, opacity: op });
                if (!noBorder) {
                  page.drawSvgPath(geom.buildImageMaskPath(el, el.w, el.h), {
                    x: el.x,
                    y: pData.h - el.y,
                    borderColor: toRgb(el.stroke),
                    borderWidth: Number(el.strokeWidth),
                    borderDashArray: dash,
                    borderOpacity: op,
                  });
                }
              }, true);
            }
          } catch {}
        } else if (el.type === 'table') {
          const m = geom.getTableMetrics(el);
          const bMode = el.gridBorderMode || 'all';
          const hasBdr = bMode !== 'none' && !noBorder && Number(el.strokeWidth) > 0;
          const bCol = toRgb(el.stroke) || rgb(0.58, 0.64, 0.72);
          const sw = Number(el.strokeWidth) || 0.75;
          const padX = clamp(Number(el.cellPadX ?? 5), 0, 24);
          const padY = clamp(Number(el.cellPadY ?? 3), 0, 24);
          const baseFz = clamp(Number(el.fontSize) || 10, 5, 72);

          // 1) Fundos e bordas das células
          withRot(page, pData.h, el, () => {
            for (let r = 0; r < m.rows; r++) {
              for (let c = 0; c < m.cols; c++) {
                const cell = el.cells?.[r]?.[c];
                if (!cell || cell.mergedInto) continue;
                const box = geom.getTableCellBox(el, r, c, m);
                const isHeader = el.headerRow && r === 0;
                const isZebra = el.zebraOn && (el.headerRow ? (r > 0 && r % 2 === 0) : (r % 2 === 1));
                const bgHex = cell.bg
                  ? cell.bg
                  : isHeader
                    ? el.headerBg
                    : isZebra
                      ? el.zebraColor
                      : (noFill ? '' : el.fill);
                const bgRgbCell = bgHex ? toRgb(bgHex) : undefined;

                const cx0 = el.x + box.x;
                const cy0 = pData.h - (el.y + box.y + box.h);

                if (bgRgbCell) {
                  page.drawRectangle({
                    x: cx0,
                    y: cy0,
                    width: box.w,
                    height: box.h,
                    color: bgRgbCell,
                    opacity: op,
                  });
                }

                if (hasBdr) {
                  const atBottom = r + box.rowSpan >= m.rows;
                  const atRight = c + box.colSpan >= m.cols;
                  const topY = cy0 + box.h;
                  const botY = cy0;
                  const leftX = cx0;
                  const rightX = cx0 + box.w;
                  const lineOpts = { thickness: sw, color: bCol, opacity: op, dashArray: dash };

                  if (r === 0) {
                    page.drawLine({ start: { x: leftX, y: topY }, end: { x: rightX, y: topY }, ...lineOpts });
                  }
                  if (c === 0 && bMode !== 'horizontal') {
                    page.drawLine({ start: { x: leftX, y: botY }, end: { x: leftX, y: topY }, ...lineOpts });
                  }
                  if (bMode === 'all' || (bMode === 'outer' && atRight)) {
                    page.drawLine({ start: { x: rightX, y: botY }, end: { x: rightX, y: topY }, ...lineOpts });
                  }
                  if (bMode === 'all' || bMode === 'horizontal' || (bMode === 'outer' && atBottom)) {
                    page.drawLine({ start: { x: leftX, y: botY }, end: { x: rightX, y: botY }, ...lineOpts });
                  }
                }
              }
            }
          });

          // 2) Textos das células estáticas (não-editáveis)
          for (let r = 0; r < m.rows; r++) {
            for (let c = 0; c < m.cols; c++) {
              const cell = el.cells?.[r]?.[c];
              if (!cell || cell.mergedInto || cell.editable) continue;
              const rawCellTxt = model.resolveTemplateVars ? model.resolveTemplateVars(cell.text || '', pageIdx, curMergeRow, curRowInfo) : String(cell.text || '');
              if (!rawCellTxt.trim()) continue;

              const box = geom.getTableCellBox(el, r, c, m);
              const isHeader = el.headerRow && r === 0;
              const isBold = cell.bold !== null && cell.bold !== undefined ? cell.bold : (isHeader ? true : !!el.bold);
              const isItalic = cell.italic !== null && cell.italic !== undefined ? cell.italic : !!el.italic;
              const hAlign = cell.align || el.align || 'left';
              const vAl = cell.vAlign || el.vAlign || 'middle';
              const cellCol = toRgb(cell.color || (isHeader ? el.headerColor : el.color)) || rgb(0, 0, 0);

              const { font, fauxBold, fauxItalic } = await getPdfFont(el.fontFamily || 'Jost', isBold, isItalic);
              const { text: txt, dropped } = sanitizeTextForPdfFont(rawCellTxt, font);
              if (dropped) hadDroppedChars = true;
              if (!txt.trim()) continue;

              const lh = baseFz * 1.2;
              const maxW = Math.max(6, box.w - padX * 2);
              const tw = (s) => font.widthOfTextAtSize(s, baseFz);
              const lines = geom.wrapTextLines(txt, maxW, tw);
              const maxLines = Math.max(1, Math.floor((box.h - padY * 2 + 2) / lh));
              const visLines = lines.slice(0, maxLines);

              const totalH = visLines.length * lh;
              let startY = el.y + box.y + padY;
              if (vAl === 'middle') startY = el.y + box.y + (box.h - totalH) / 2;
              else if (vAl === 'bottom') startY = el.y + box.y + box.h - padY - totalH;
              const baseOff = (lh - baseFz) / 2 + baseFz * 0.82;

              withRot(page, pData.h, el, () => {
                visLines.forEach((line, lIdx) => {
                  if (!line) return;
                  const lw = tw(line);
                  let lx = el.x + box.x + padX;
                  if (hAlign === 'center') lx = el.x + box.x + (box.w - lw) / 2;
                  else if (hAlign === 'right') lx = el.x + box.x + box.w - padX - lw;
                  const ly = pData.h - (startY + lIdx * lh + baseOff);

                  if (fauxItalic) {
                    page.pushOperators(
                      pushGraphicsState(),
                      PDFOperator.of('cm', [PDFNumber.of(1), PDFNumber.of(0), PDFNumber.of(0.22), PDFNumber.of(1), PDFNumber.of(-0.22 * ly), PDFNumber.of(0)])
                    );
                  }
                  if (fauxBold) {
                    page.pushOperators(pushGraphicsState());
                    applyAlphaGs(page, op);
                    page.pushOperators(
                      setLineWidth(baseFz * 0.035),
                      setLineJoin(LineJoinStyle.Round),
                      setStrokingRgbColor(cellCol.red, cellCol.green, cellCol.blue),
                      PDFOperator.of('Tr', [PDFNumber.of(1)])
                    );
                    page.drawText(line, { x: lx, y: ly, size: baseFz, font, color: cellCol, opacity: op });
                    page.pushOperators(PDFOperator.of('Tr', [PDFNumber.of(0)]), popGraphicsState());
                  }
                  page.drawText(line, { x: lx, y: ly, size: baseFz, font, color: cellCol, opacity: op });
                  if (fauxItalic) page.pushOperators(popGraphicsState());
                });
              });
            }
          }
        } else if (el.type === 'connector') {
          const cg = geom.buildConnectorGeometry(el, pData);
          const colRgb = toRgb(el.stroke) || rgb(0.12, 0.16, 0.23);
          const sw = Math.max(0.5, Number(el.strokeWidth) || 1.8);

          page.drawSvgPath(cg.pathD, {
            x: el.x,
            y: pData.h - el.y,
            borderColor: colRgb,
            borderWidth: sw,
            borderDashArray: dash,
            borderOpacity: op,
          });

          for (const head of [cg.startHead, cg.endHead]) {
            if (!head) continue;
            page.drawSvgPath(head.d, {
              x: el.x,
              y: pData.h - el.y,
              color: head.filled ? colRgb : undefined,
              borderColor: head.filled ? undefined : colRgb,
              borderWidth: head.filled ? 0 : sw,
              opacity: op,
              borderOpacity: op,
            });
          }
        }

        if (!isAcroField(el) && el.linkType && el.linkType !== 'none') {
          pendingLinks.push({ page, pageH: pData.h, el });
        }
      };

      const addAcroTextField = async (el, cx, cy, fw, fh, noFill, noBorder) => {
        hasFields = true;
        const field = form.createTextField(uniqueName(el.fieldName));
        const mode = el.fieldSizeMode || 'auto';
        const { font } = await getPdfFont(el.fieldFont, el.bold, el.italic);
        const { rectX, rectY, rectW, rectH, mkRot } = computeRotatedWidgetBox(cx, cy, fw, fh, el.rotation || 0);

        const maxLen = Math.max(0, Math.round(Number(el.maxLength) || 0));
        if (maxLen > 0) field.setMaxLength(maxLen);
        if (el.multiline && !el.comb) field.enableMultiline();
        if (el.comb && maxLen > 0 && !el.multiline) { try { field.enableCombing(); } catch {} }
        if (el.readOnly) { try { field.enableReadOnly(); } catch {} }

        const csvVal = curMergeRow && el.fieldName ? App.csv?.lookupRowValue?.(curMergeRow, el.fieldName) : undefined;
        let initialText = csvVal !== undefined ? String(csvVal) : (el.placeholder || '');
        if (el.formula && el.formula.trim()) {
          const calc = model.evaluateFormulaPreview(el, new Set(), curMergeRow);
          if (calc.ok && calc.value !== '') initialText = calc.value;
        }

        if (initialText) {
          const safePh = sanitizeTextForPdfFont(initialText, font);
          if (safePh.dropped) hadDroppedChars = true;
          const val = maxLen > 0 ? safePh.text.slice(0, maxLen) : safePh.text;
          if (val) field.setText(val);
        }

        field.setAlignment(
          el.fieldAlign === 'center' ? TextAlignment.Center : el.fieldAlign === 'right' ? TextAlignment.Right : TextAlignment.Left
        );

        field.addToPage(page, {
          x: rectX,
          y: pData.h - rectY - rectH,
          width: rectW,
          height: rectH,
          backgroundColor: noFill ? undefined : toRgb(el.fill),
          borderColor: noBorder ? undefined : toRgb(el.stroke),
          borderWidth: noBorder ? 0 : Number(el.strokeWidth || 1),
        });

        cleanWidget(field, noFill, noBorder, mkRot);

        const alias = registerAcroFont(font);
        const tc = hexRgb(el.fieldColor) || [0, 0, 0];
        const colorOp = `${tc[0].toFixed(3)} ${tc[1].toFixed(3)} ${tc[2].toFixed(3)} rg`;
        const daSize = mode === 'fixed' ? Number(el.fieldFontSize) || 12 : 0;

        if (initialText || flatten) {
          const initSz = mode === 'fixed' ? daSize : geom.getEffectiveFieldFontSize(el, fw, fh, initialText || '00');
          field.acroField.setDefaultAppearance(`/${alias} ${initSz} Tf ${colorOp}`);
          try { field.updateAppearances(font); } catch {}
        }

        if (!flatten) {
          field.acroField.setDefaultAppearance(`/${alias} ${daSize} Tf ${colorOp}`);
          for (const wi of field.acroField.getWidgets()) wi.dict.delete(PDFName.of('DA'));

          if (!el.comb && (mode === 'autoMax' || (mode === 'auto' && el.multiline && fh > 18))) {
            const maxPt = mode === 'autoMax' ? clamp(Number(el.fieldFontSize) || 12, 4, 200) : clamp((fh - 2) * 0.82, 12, 200);
            attachFieldAction(field, 'V', buildAcroAutoJs(fw, fh, maxPt, !!el.multiline));
          }

          if (el.formula && el.formula.trim()) formulaQueue.push({ field, el, nameMap: exportedNameMap });
        }
      };

      const masters = model.getMasterElementsForPage ? model.getMasterElementsForPage(pageIdx) : [];
      for (const m of masters) await drawVisualElement(m.el);
      for (const el of pData.elements) await drawVisualElement(el);

      const orderedFields = model.getOrderedAcroFields(pData);
      for (const el of orderedFields) {
        const noFill = el.fillTransparent || el.fill === 'transparent';
        const noBorder = el.strokeTransparent || !el.strokeWidth;

        if (el.type === 'shape' && el.editableField && el.shape !== 'line') {
          const sf = geom.getSafeRectPt(el);
          const scx = el.x + el.w / 2;
          const scy = el.y + el.h / 2;
          const ox = sf.ix + sf.iw / 2 - el.w / 2;
          const oy = sf.iy + sf.ih / 2 - el.h / 2;
          const rad = ((Number(el.rotation) || 0) * Math.PI) / 180;
          const fcx = scx + ox * Math.cos(rad) - oy * Math.sin(rad);
          const fcy = scy + ox * Math.sin(rad) + oy * Math.cos(rad);
          await addAcroTextField(el, fcx, fcy, sf.iw, sf.ih, true, true);
        } else if (el.type === 'textfield') {
          await addAcroTextField(el, el.x + el.w / 2, el.y + el.h / 2, el.w, el.h, noFill, noBorder);
        } else if (el.type === 'checkbox') {
          hasFields = true;
          const cb = form.createCheckBox(uniqueName(el.fieldName));
          const { rectX, rectY, rectW, rectH, mkRot } = computeRotatedWidgetBox(el.x + el.w / 2, el.y + el.h / 2, el.w, el.h, el.rotation || 0);
          cb.addToPage(page, {
            x: rectX, y: pData.h - rectY - rectH, width: rectW, height: rectH,
            backgroundColor: noFill ? undefined : toRgb(el.fill),
            borderColor: noBorder ? undefined : toRgb(el.stroke),
            borderWidth: noBorder ? 0 : Number(el.strokeWidth || 1),
          });
          cleanWidget(cb, noFill, noBorder, mkRot);
          const csvCb = curMergeRow && el.fieldName ? App.csv?.lookupRowValue?.(curMergeRow, el.fieldName) : undefined;
          if (csvCb !== undefined ? App.csv.isTruthyCsv(csvCb) : el.checked) cb.check();
          if (el.readOnly) { try { cb.enableReadOnly(); } catch {} }
          try { cb.defaultUpdateAppearances(); } catch {}
        } else if (el.type === 'radio') {
          hasFields = true;
          const entry = getOrCreateRadioGroup(el.fieldName);
          const rawVal = sanitizePdfId(el.radioValue, 'opcao');
          let optVal = rawVal;
          let idx = 2;
          while (entry.usedOpts.has(optVal)) optVal = `${rawVal}_${idx++}`;
          entry.usedOpts.add(optVal);

          const { rectX, rectY, rectW, rectH, mkRot } = computeRotatedWidgetBox(el.x + el.w / 2, el.y + el.h / 2, el.w, el.h, el.rotation || 0);
          entry.group.addOptionToPage(optVal, page, {
            x: rectX, y: pData.h - rectY - rectH, width: rectW, height: rectH,
            backgroundColor: noFill ? undefined : toRgb(el.fill),
            borderColor: noBorder ? undefined : toRgb(el.stroke),
            borderWidth: noBorder ? 0 : Number(el.strokeWidth || 1.2),
          });
          const widgets = entry.group.acroField.getWidgets();
          cleanSingleWidget(widgets[widgets.length - 1], noFill, noBorder, mkRot);
          const csvRad = curMergeRow && el.fieldName ? App.csv?.lookupRowValue?.(curMergeRow, el.fieldName) : undefined;
          if (csvRad !== undefined) {
            if (String(csvRad).trim().toLowerCase() === String(el.radioValue || '').trim().toLowerCase()) entry.defaultOpt = optVal;
          } else if (el.checked) {
            entry.defaultOpt = optVal;
          }
          if (el.readOnly) entry.readOnly = true;
        } else if (el.type === 'dropdown') {
          hasFields = true;
          const dd = form.createDropdown(uniqueName(el.fieldName));
          const { font } = await getPdfFont(el.fieldFont, el.bold, el.italic);
          const rawOpts = (el.options || []).filter((o) => String(o).trim());
          const safeOpts = [];
          for (const o of rawOpts) {
            const s = sanitizeTextForPdfFont(o, font);
            if (s.dropped) hadDroppedChars = true;
            if (s.text) safeOpts.push(s.text);
          }
          const csvDd = curMergeRow && el.fieldName ? App.csv?.lookupRowValue?.(curMergeRow, el.fieldName) : undefined;
          const desiredDd = csvDd !== undefined && String(csvDd).trim() ? String(csvDd) : (el.placeholder || '');
          const safeSel = sanitizeTextForPdfFont(desiredDd, font).text;
          if (safeSel && !safeOpts.includes(safeSel)) safeOpts.push(safeSel);
          if (safeOpts.length) {
            dd.addOptions(safeOpts);
            if (safeOpts.includes(safeSel)) dd.select(safeSel);
          }
          if (el.readOnly) { try { dd.enableReadOnly(); } catch {} }

          const { rectX, rectY, rectW, rectH, mkRot } = computeRotatedWidgetBox(el.x + el.w / 2, el.y + el.h / 2, el.w, el.h, el.rotation || 0);
          dd.addToPage(page, {
            x: rectX, y: pData.h - rectY - rectH, width: rectW, height: rectH,
            backgroundColor: noFill ? undefined : toRgb(el.fill),
            borderColor: noBorder ? undefined : toRgb(el.stroke),
            borderWidth: noBorder ? 0 : Number(el.strokeWidth || 1),
          });
          cleanWidget(dd, noFill, noBorder, mkRot);
          const alias = registerAcroFont(font);
          const tc = hexRgb(el.fieldColor) || [0, 0, 0];
          const colorOp = `${tc[0].toFixed(3)} ${tc[1].toFixed(3)} ${tc[2].toFixed(3)} rg`;
          const daSz = el.fieldSizeMode === 'fixed' ? Number(el.fieldFontSize) || 12 : 0;

          dd.acroField.setDefaultAppearance(`/${alias} ${daSz || geom.getEffectiveFieldFontSize(el, el.w - 14, el.h)} Tf ${colorOp}`);
          try { dd.updateAppearances(font); } catch {}
          if (!flatten) {
            dd.acroField.setDefaultAppearance(`/${alias} ${daSz} Tf ${colorOp}`);
            for (const wi of dd.acroField.getWidgets()) wi.dict.delete(PDFName.of('DA'));
          }
        } else if (el.type === 'button') {
          hasFields = true;
          const btn = form.createButton(uniqueName(el.fieldName || 'botao'));
          const { font } = await getPdfFont(el.fieldFont, el.bold, el.italic);
          const safeLbl = sanitizeTextForPdfFont(el.buttonLabel || 'Botão', font);
          if (safeLbl.dropped) hadDroppedChars = true;

          const { rectX, rectY, rectW, rectH, mkRot } = computeRotatedWidgetBox(el.x + el.w / 2, el.y + el.h / 2, el.w, el.h, el.rotation || 0);
          btn.addToPage(safeLbl.text || 'Botão', page, {
            x: rectX, y: pData.h - rectY - rectH, width: rectW, height: rectH,
            font,
            textColor: toRgb(el.fieldColor) || rgb(1, 1, 1),
            backgroundColor: noFill ? undefined : toRgb(el.fill),
            borderColor: noBorder ? undefined : toRgb(el.stroke),
            borderWidth: noBorder ? 0 : Number(el.strokeWidth || 1),
          });
          cleanWidget(btn, noFill, noBorder, mkRot);
          try { btn.updateAppearances(font); } catch {}

          const widgets = btn.acroField.getWidgets();
          if (el.buttonAction === 'reset') {
            const actRef = pdf.context.register(pdf.context.obj({ Type: PDFName.of('Action'), S: PDFName.of('ResetForm') }));
            widgets.forEach((w) => w.dict.set(PDFName.of('A'), actRef));
          } else if (el.buttonAction === 'print') {
            const actRef = pdf.context.register(pdf.context.obj({ Type: PDFName.of('Action'), S: PDFName.of('Named'), N: PDFName.of('Print') }));
            widgets.forEach((w) => w.dict.set(PDFName.of('A'), actRef));
          } else if (el.buttonAction === 'url') {
            const url = sanitizeUrl(el.linkUrl);
            if (url) {
              const actRef = pdf.context.register(pdf.context.obj({ Type: PDFName.of('Action'), S: PDFName.of('URI'), URI: PDFString.of(url) }));
              widgets.forEach((w) => w.dict.set(PDFName.of('A'), actRef));
            }
          } else if (el.buttonAction === 'page') {
            pendingBtnLinks.push({ widgets, targetPageIdx: (el.linkPage || 1) - 1 });
          }
        }
      }

      // Campos editáveis dentro de Tabelas Nativas (ordem natural: linha por linha, esquerda -> direita)
      for (const el of pData.elements) {
        if (el.visible === false || el.type !== 'table') continue;
        const m = geom.getTableMetrics(el);
        const rad = ((Number(el.rotation) || 0) * Math.PI) / 180;
        const scx = el.x + el.w / 2;
        const scy = el.y + el.h / 2;

        for (let r = 0; r < m.rows; r++) {
          for (let c = 0; c < m.cols; c++) {
            const cell = el.cells?.[r]?.[c];
            if (!cell || cell.mergedInto || !cell.editable) continue;

            const box = geom.getTableCellBox(el, r, c, m);
            const isHeader = el.headerRow && r === 0;
            const isBold = cell.bold !== null && cell.bold !== undefined ? cell.bold : (isHeader ? true : !!el.bold);
            const isItalic = cell.italic !== null && cell.italic !== undefined ? cell.italic : !!el.italic;
            const cellColor = cell.color || (isHeader ? el.headerColor : el.color) || '#0f172a';

            const ox = box.x + box.w / 2 - el.w / 2;
            const oy = box.y + box.h / 2 - el.h / 2;
            const fcx = scx + ox * Math.cos(rad) - oy * Math.sin(rad);
            const fcy = scy + ox * Math.sin(rad) + oy * Math.cos(rad);

            const syntheticEl = {
              fieldName: cell.fieldName || `tab_l${r + 1}_c${c + 1}`,
              placeholder: cell.text || '',
              fieldFont: el.fontFamily || 'Jost',
              fieldSizeMode: cell.fieldSizeMode || 'autoMax',
              fieldFontSize: cell.fieldFontSize || el.fontSize || 10,
              multiline: !!cell.multiline,
              fieldAlign: cell.align || el.align || 'left',
              fieldColor: cellColor,
              bold: isBold,
              italic: isItalic,
              maxLength: 0,
              comb: false,
              readOnly: false,
              formula: '',
              rotation: el.rotation || 0,
            };

            await addAcroTextField(
              syntheticEl,
              fcx,
              fcy,
              Math.max(6, box.w - 2),
              Math.max(6, box.h - 2),
              true,
              true
            );
          }
        }
      }
    }

    for (const { page, pageH, el } of pendingLinks) {
      const b = geom.getElWorldBounds(el);
      const rect = [b.minX, pageH - b.maxY, b.maxX, pageH - b.minY];
      let actionObj = null;

      if (el.linkType === 'url') {
        const url = sanitizeUrl(el.linkUrl);
        if (url) actionObj = pdf.context.obj({ Type: PDFName.of('Action'), S: PDFName.of('URI'), URI: PDFString.of(url) });
      } else if (el.linkType === 'page') {
        const targetPage = exportedPageMap.get((el.linkPage || 1) - 1);
        if (targetPage) actionObj = pdf.context.obj({ Type: PDFName.of('Action'), S: PDFName.of('GoTo'), D: pdf.context.obj([targetPage.ref, PDFName.of('Fit')]) });
      }

      if (actionObj) {
        const annotRef = pdf.context.register(
          pdf.context.obj({
            Type: PDFName.of('Annot'),
            Subtype: PDFName.of('Link'),
            Rect: pdf.context.obj(rect),
            Border: pdf.context.obj([0, 0, 0]),
            A: actionObj,
          })
        );
        page.node.addAnnot(annotRef);
      }
    }

    for (const { widgets, targetPageIdx } of pendingBtnLinks) {
      const targetPage = exportedPageMap.get(targetPageIdx);
      if (!targetPage) continue;
      const actRef = pdf.context.register(
        pdf.context.obj({ Type: PDFName.of('Action'), S: PDFName.of('GoTo'), D: pdf.context.obj([targetPage.ref, PDFName.of('Fit')]) })
      );
      widgets.forEach((w) => w.dict.set(PDFName.of('A'), actRef));
    }
    } // fim do loop de registros (mergeBatch)

    if (typeof options.onProgress === 'function') {
      options.onProgress(mergeBatch.length, mergeBatch.length);
    }

    if (!flatten) {
      const calcOrderRefs = [];
      for (const { field, el, nameMap } of formulaQueue) {
        const compiled = model.compileFormulaToAcroJS(
          el.formula,
          el.numDecimals,
          (rawId) => nameMap.get(String(rawId)) || sanitizePdfId(rawId)
        );
        if (compiled.ok && compiled.js) {
          attachFieldAction(field, 'C', compiled.js);
          calcOrderRefs.push(field.acroField.ref);
        }
      }
      if (calcOrderRefs.length) form.acroForm.dict.set(PDFName.of('CO'), pdf.context.obj(calcOrderRefs));
    }

    for (const entry of allRadioGroups) {
      if (entry.defaultOpt) { try { entry.group.select(entry.defaultOpt); } catch {} }
      if (entry.readOnly) { try { entry.group.enableReadOnly(); } catch {} }
      try { entry.group.defaultUpdateAppearances(); } catch {}
    }

    if (bookmarkEntries.length) {
      const outlinesRef = pdf.context.nextRef();
      const itemRefs = bookmarkEntries.map(() => pdf.context.nextRef());

      bookmarkEntries.forEach((entry, i) => {
        const dict = {
          Title: PDFHexString.fromText(entry.title),
          Parent: outlinesRef,
          Dest: pdf.context.obj([entry.page.ref, PDFName.of('Fit')]),
        };
        if (i > 0) dict.Prev = itemRefs[i - 1];
        if (i < itemRefs.length - 1) dict.Next = itemRefs[i + 1];
        pdf.context.assign(itemRefs[i], pdf.context.obj(dict));
      });

      pdf.context.assign(
        outlinesRef,
        pdf.context.obj({
          Type: PDFName.of('Outlines'),
          First: itemRefs[0],
          Last: itemRefs[itemRefs.length - 1],
          Count: PDFNumber.of(itemRefs.length),
        })
      );
      pdf.catalog.set(PDFName.of('Outlines'), outlinesRef);
    }

    if (hasFields && flatten) {
      try { form.flatten(); } catch {}
    } else if (hasFields) {
      form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True);
    }

    if (S.prefs.adobeNoHighlight && !flatten) {
      pdf.catalog.set(
        PDFName.of('OpenAction'),
        pdf.context.register(
          pdf.context.obj({
            Type: PDFName.of('Action'),
            S: PDFName.of('JavaScript'),
            JS: PDFHexString.fromText('if (typeof app !== "undefined") { app.runtimeHighlight = false; }'),
          })
        )
      );
    }

    let embeddedProjectOk = false;
    if (embedProject) {
      try {
        const payload = storage.buildExportPayload();
        const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
        await pdf.attach(jsonBytes, EMBEDDED_PROJECT_FILENAME, {
          mimeType: 'application/json',
          description: 'Projeto editável do SlidePDF Studio',
          creationDate: new Date(),
          modificationDate: new Date(),
        });
        embeddedProjectOk = true;
      } catch {}
    }

    const bytes = await pdf.save({ updateFieldAppearances: false });
    const missingList = Array.from(missingFonts);
    const preflight = runPreflight(
      {
        missingFonts: missingList,
        hadDroppedChars,
        rangeError: rangeParsed.ok ? '' : rangeParsed.error,
        flattened: flatten,
        embeddedProject: embeddedProjectOk,
        qualityLabel: qualityProfile.recompress ? qualityProfile.label : '',
      },
      selectedIndices
    );

    return { bytes, missingFonts: missingList, hadDroppedChars, preflight, selectedIndices };
  }

  function downloadPdfBytes(bytes, suffix = '') {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const a = document.createElement('a');
    const base = (S.doc.title || 'documento').replace(/[^a-zA-Z0-9_-]/g, '_');
    a.href = url;
    a.download = `${base}${suffix}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function exportPDF(precomputedBytes = null, options = {}) {
    if (precomputedBytes) {
      downloadPdfBytes(precomputedBytes);
      toast('PDF baixado!');
      return;
    }

    toast('Gerando PDF editável...');
    try {
      const result = await buildPdf(options);
      downloadPdfBytes(result.bytes);

      const notes = [];
      if (result.missingFonts.length) notes.push(`sem arquivo para: ${result.missingFonts.join(', ')}`);
      if (result.hadDroppedChars) notes.push('alguns símbolos/emojis sem glifo foram omitidos');

      toast(notes.length ? `PDF gerado (${notes.join('; ')}).` : 'PDF exportado com sucesso!', notes.length > 0);
    } catch (err) {
      console.error(err);
      toast(`Erro ao exportar PDF: ${err.message}`, true);
    }
  }

  async function splitPDF(options = {}) {
    const rangeParsed = parsePageRange(options.pageRange || '', S.doc.pages.length);
    if (!rangeParsed.ok) return toast(rangeParsed.error, true);

    const indices = rangeParsed.indices;
    const base = (S.doc.title || 'documento').replace(/[^a-zA-Z0-9_-]/g, '_') || 'documento';
    const useZip = indices.length > 1 && Boolean(App.zipPack?.createZipPacker);
    toast(useZip ? `Gerando ${indices.length} PDFs em um pacote .zip...` : 'Gerando PDF da página...');

    try {
      if (!useZip) {
        const pageNum = indices[0] + 1;
        const result = await buildPdf({ ...options, embedProject: false, pageRange: String(pageNum) });
        downloadPdfBytes(result.bytes, `_pag_${pageNum}`);
        toast('PDF da página baixado!');
        return;
      }

      const zip = App.zipPack.createZipPacker();
      for (let i = 0; i < indices.length; i++) {
        const pageNum = indices[i] + 1;
        const result = await buildPdf({ ...options, embedProject: false, pageRange: String(pageNum) });
        zip.addFile(`${base}_pag_${pageNum}.pdf`, result.bytes);
        if (i % 3 === 2) await new Promise((r) => setTimeout(r, 0));
      }
      triggerBlobDownload(zip.buildBlob(), `${base}_paginas.zip`);
      toast(`${indices.length} páginas empacotadas em "${base}_paginas.zip"!`);
    } catch (err) {
      console.error(err);
      toast(`Erro ao dividir PDF: ${err.message}`, true);
    }
  }

  /**
   * Exporta Mala Direta em lote via CSV:
   * - mode === 'single': gera 1 PDF multipágina compartilhando fontes/imagens (rápido e leve).
   * - mode === 'individual': gera 1 PDF por registro com nome dinâmico (ex.: Certificado_{{nome}}.pdf).
   */
  async function exportMailMerge(rows, options = {}) {
    if (!Array.isArray(rows) || !rows.length) {
      toast('Nenhum registro CSV para exportar.', true);
      return;
    }

    const mode = options.mode === 'individual' ? 'individual' : 'single';
    const flatten = options.flatten !== false;
    const namePattern = String(options.namePattern || '{{title}}_{{row}}').trim() || '{{title}}_{{row}}';
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
    const total = rows.length;
    const base = (S.doc.title || 'documento').replace(/[^a-zA-Z0-9_-]/g, '_') || 'documento';

    try {
      if (mode === 'single') {
        const mergeRows = rows.map((row, idx) => ({
          row,
          info: { rowNum: idx + 1, totalRows: total },
        }));
        const result = await buildPdf({
          mergeRows,
          flatten,
          embedProject: false,
          onProgress,
        });
        downloadPdfBytes(result.bytes, `_lote_${total}`);
        toast(`Mala direta gerada (${total} registro(s) em 1 PDF)!`);
      } else {
        const useZip = total > 1 && Boolean(App.zipPack?.createZipPacker);
        const zip = useZip ? App.zipPack.createZipPacker() : null;
        for (let i = 0; i < total; i++) {
          const row = rows[i];
          const info = { rowNum: i + 1, totalRows: total };
          if (onProgress) onProgress(i, total);

          const result = await buildPdf({
            mergeRows: [{ row, info }],
            flatten,
            embedProject: false,
          });

          const rawName = model.resolveTemplateVars(namePattern, 0, row, info);
          const safeName = rawName.replace(/[^a-zA-Z0-9À-ÿ _-]/g, '_').replace(/\s+/g, '_').slice(0, 90) || `registro_${i + 1}`;
          if (zip) {
            zip.addFile(`${safeName}.pdf`, result.bytes);
          } else {
            triggerBlobDownload(new Blob([result.bytes], { type: 'application/pdf' }), `${safeName}.pdf`);
          }

          if (onProgress) onProgress(i + 1, total);
          if (i % 3 === 2) await new Promise((r) => setTimeout(r, 0));
        }
        if (zip) {
          triggerBlobDownload(zip.buildBlob(), `${base}_lote_${total}.zip`);
          toast(`${total} PDFs individuais empacotados em .zip!`);
        } else {
          toast('PDF individual baixado!');
        }
      }
    } catch (err) {
      console.error(err);
      toast(`Erro na Mala Direta: ${err.message}`, true);
    }
  }

  /**
   * Mescla múltiplos arquivos PDF vetorialmente (mantendo textos, vetores e qualidade originais).
   * Cada item de `entries` possui `{ name, bytes, pageCount, range }`.
   */
  async function mergePdfFiles(entries, options = {}) {
    if (!window.PDFLib) throw new Error('Biblioteca pdf-lib não carregada.');
    if (!Array.isArray(entries) || !entries.length) {
      throw new Error('Adicione ao menos 1 arquivo PDF para mesclar.');
    }

    const { PDFDocument } = window.PDFLib;
    const outPdf = await PDFDocument.create();
    outPdf.setTitle(options.title || 'Documento Mesclado');
    outPdf.setCreator('SlidePDF Studio');
    outPdf.setProducer('SlidePDF Studio (pdf-lib)');

    let totalCopied = 0;
    for (let i = 0; i < entries.length; i++) {
      const item = entries[i];
      if (!item?.bytes?.byteLength) continue;
      const srcDoc = await PDFDocument.load(item.bytes, { ignoreEncryption: true });
      const count = srcDoc.getPageCount();
      if (!count) continue;

      const parsed = parsePageRange(item.range || '', count);
      if (!parsed.ok) {
        throw new Error(`Arquivo "${item.name}": ${parsed.error}`);
      }

      const copied = await outPdf.copyPages(srcDoc, parsed.indices);
      for (const p of copied) {
        outPdf.addPage(p);
        totalCopied++;
      }
      if (typeof options.onProgress === 'function') {
        options.onProgress(i + 1, entries.length);
      }
    }

    if (!totalCopied) {
      throw new Error('Nenhuma página válida selecionada para mesclar.');
    }

    const bytes = await outPdf.save();
    return { bytes, totalPages: totalCopied };
  }

  /**
   * Exporta páginas do documento como imagens PNG ou JPEG em alta nitidez.
   * Usa buildPdf() + pdf.js para garantir 100% de fidelidade com fontes, formas,
   * tabelas, sombras, campos preenchidos e PDFs importados.
   */
  async function exportImages(options = {}) {
    const format = options.format === 'jpeg' ? 'jpeg' : 'png';
    const scale = clamp(Number(options.scale) || 2, 1, 3);
    const jpegQuality = clamp(Number(options.jpegQuality) || 0.92, 0.5, 1);
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;

    const rangeParsed = parsePageRange(options.pageRange || '', S.doc.pages.length);
    if (!rangeParsed.ok) {
      toast(rangeParsed.error, true);
      return { ok: false, count: 0 };
    }

    const pdfjs = await App.pdfOcr?.loadPdfJs?.();
    if (!pdfjs) {
      toast('Não foi possível carregar o renderizador de imagens (pdf.js). Verifique sua conexão.', true);
      return { ok: false, count: 0 };
    }

    if (onProgress) onProgress('Gerando páginas vetoriais...', 10);

    const built = await buildPdf({
      pageRange: options.pageRange || '',
      embedProject: false,
      flatten: true,
      imageQuality: 'high',
    });

    const pdfDoc = await pdfjs.getDocument({ data: built.bytes.slice(0), disableWorker: true }).promise;
    const total = built.selectedIndices.length;
    const baseName = (S.doc.title || 'documento').replace(/[^a-zA-Z0-9À-ÿ _-]/g, '_').replace(/\s+/g, '_') || 'documento';
    const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
    const ext = format === 'jpeg' ? 'jpg' : 'png';
    const useZip = total > 1 && Boolean(App.zipPack?.createZipPacker);
    const zip = useZip ? App.zipPack.createZipPacker() : null;

    for (let i = 0; i < total; i++) {
      const origPageNum = built.selectedIndices[i] + 1;
      if (onProgress) {
        onProgress(`Renderizando página ${origPageNum} (${i + 1}/${total})...`, 15 + Math.round(((i + 0.5) / total) * 80));
      }

      const pView = await pdfDoc.getPage(i + 1);
      // 96/72 converte pt (72 DPI) para px (96 DPI), multiplicado pela escala escolhida (1x, 2x ou 3x)
      const renderScale = (96 / 72) * scale;
      const vp = pView.getViewport({ scale: renderScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(2, Math.round(vp.width));
      canvas.height = Math.max(2, Math.round(vp.height));
      const ctx = canvas.getContext('2d');

      // Fundo branco garantido (evita fundo preto no JPEG)
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await pView.render({ canvasContext: ctx, viewport: vp }).promise;

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, mime, format === 'jpeg' ? jpegQuality : undefined));
      if (blob) {
        const fileName = total === 1 ? `${baseName}.${ext}` : `${baseName}_pag_${origPageNum}.${ext}`;
        if (zip) {
          zip.addFile(fileName, new Uint8Array(await blob.arrayBuffer()));
        } else {
          triggerBlobDownload(blob, fileName);
        }
      }
    }

    if (zip) {
      if (onProgress) onProgress('Empacotando imagens em .zip...', 97);
      triggerBlobDownload(zip.buildBlob(), `${baseName}_imagens.zip`);
    }

    if (onProgress) onProgress(`Concluído! ${total} imagem(ns) exportada(s).`, 100);
    toast(
      zip
        ? `${total} imagens .${ext.toUpperCase()} empacotadas em "${baseName}_imagens.zip"!`
        : `Imagem .${ext.toUpperCase()} baixada!`
    );
    return { ok: true, count: total };
  }

  App.pdfExporter = {
    extractEmbeddedProject,
    runPreflight,
    buildPdf,
    exportPDF,
    splitPDF,
    exportMailMerge,
    mergePdfFiles,
    exportImages,
  };
})();
