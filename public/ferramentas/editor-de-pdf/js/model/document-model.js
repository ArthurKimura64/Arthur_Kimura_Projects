(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { MM_TO_PT, PRESETS, SHAPES } = App._mod['core/constants'];
  const { clamp, uid, isFieldEl, isAcroField, normalizeHex, sanitizeColor, sanitizeFontName, sanitizeImageSrc } = App._mod['core/utils'];
  const { blankPage, blankDoc, S } = App._mod['core/state'];
  const { normalizeRatios, buildDefaultTableCells, normalizeTableCells } = App._mod['model/table-model'];
  const { sanitizeAnchor, syncConnectorBounds } = App._mod['model/connector-model'];
  function registerAsset(rawSrc, preferredId = '') {
    const safe = sanitizeImageSrc(rawSrc);
    if (!safe) return '';

    if (preferredId && S.assets[preferredId] === safe) return preferredId;

    for (const [id, existing] of Object.entries(S.assets)) {
      if (existing === safe) return id;
    }

    const id = preferredId && /^[a-zA-Z0-9_-]+$/.test(preferredId) ? preferredId : uid('img');
    S.assets[id] = safe;
    App.storage?.saveAsset?.(id, safe);
    return id;
  }

  function resolveAsset(assetIdOrSrc) {
    if (!assetIdOrSrc) return '';
    if (S.assets[assetIdOrSrc]) return S.assets[assetIdOrSrc];
    return sanitizeImageSrc(assetIdOrSrc);
  }

  function uniqueDefaultFieldName(prefix) {
    const used = collectFieldNames();
    let seq = 1;
    let candidate = `${prefix}_${seq}`;
    while (used.has(candidate)) {
      seq++;
      candidate = `${prefix}_${seq}`;
    }
    return candidate;
  }

  function createEl(type, ov = {}) {
    const mode = S.prefs.defaultFieldMode || 'auto';
    const needsFldName = !ov.fieldName && ['textfield', 'dropdown', 'checkbox', 'button', 'shape'].includes(type);
    const defaultPrefix =
      type === 'checkbox' ? 'check' :
      type === 'dropdown' ? 'lista' :
      type === 'button' ? 'botao' : 'campo';
    const autoFieldName = needsFldName ? uniqueDefaultFieldName(defaultPrefix) : (ov.fieldName || 'campo_1');
    const base = {
      id: uid(type),
      type,
      name: '',
      x: 40,
      y: 40,
      w: 140,
      h: 36,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      groupId: '',
      lockRatio: false,
      repeatAllPages: false,
      linkType: 'none',
      linkUrl: '',
      linkPage: 1,
      flipX: false,
      flipY: false,
      fill: '#ffffff',
      fillTransparent: false,
      fillMode: 'solid',
      gradType: 'linear',
      gradColor2: '#6366f1',
      gradAngle: 135,
      stroke: '#1e293b',
      strokeTransparent: false,
      strokeWidth: 1,
      borderStyle: 'solid',
      shadowOn: false,
      shadowAboveHighlight: false,
      shadowColor: '#0f172a',
      shadowBlur: 8,
      shadowX: 2,
      shadowY: 4,
      lineStartX: 0,
      lineStartY: 0.5,
      lineEndX: 1,
      lineEndY: 0.5,
      themeFill: 'none',
      themeText: 'none',
      themeFont: 'none',
    };

    const txtBase = {
      text: 'Texto',
      runs: null,
      isPdfCover: false,
      fontFamily: 'Jost',
      fontSize: 14,
      bold: false,
      italic: false,
      underline: false,
      strike: false,
      color: '#0f172a',
      align: 'left',
      vAlign: 'top',
      textCase: 'none',
      listType: 'none',
      letterSpacing: 0,
      lineHeight: 1.25,
      paragraphSpacingBefore: 0,
      highlight: 'transparent',
      textStrokeOn: false,
      textStrokeColor: '#000000',
      textStrokeWidth: 0.75,
    };

    const fldBase = {
      fieldName: autoFieldName,
      placeholder: '',
      fieldFont: 'Jost',
      fieldSizeMode: mode,
      fieldFontSize: 12,
      multiline: mode === 'autoMax',
      fieldAlign: 'left',
      fieldColor: '#0f172a',
      bold: false,
      italic: false,
      maxLength: 0,
      comb: false,
      readOnly: false,
      tabOrder: 0,
    };

    if (type === 'text') {
      return { ...base, ...txtBase, w: 180, h: 34, fillTransparent: true, strokeTransparent: true, strokeWidth: 0, ...ov };
    }
    if (type === 'textfield') {
      return { ...base, ...fldBase, w: 160, h: 28, stroke: '#3b82f6', ...ov };
    }
    if (type === 'checkbox') {
      return {
        ...base,
        w: 18,
        h: 18,
        fieldName: autoFieldName,
        checked: false,
        readOnly: false,
        tabOrder: 0,
        strokeWidth: 1.2,
        ...ov,
      };
    }
    if (type === 'radio') {
      return {
        ...base,
        w: 18,
        h: 18,
        fieldName: 'grupo_radio_1',
        radioValue: nextRadioValue('grupo_radio_1', 'opcao_1'),
        checked: false,
        readOnly: false,
        tabOrder: 0,
        strokeWidth: 1.4,
        ...ov,
      };
    }
    if (type === 'dropdown') {
      return {
        ...base, ...fldBase, w: 150, h: 26, stroke: '#3b82f6',
        fieldName: autoFieldName,
        options: ['Opção 1', 'Opção 2', 'Opção 3'],
        placeholder: 'Opção 1',
        multiline: false,
        comb: false,
        ...ov,
      };
    }
    if (type === 'button') {
      return {
        ...base,
        w: 130,
        h: 30,
        fill: '#2563eb',
        stroke: '#1d4ed8',
        strokeWidth: 1,
        fieldName: autoFieldName,
        buttonLabel: 'Limpar Formulário',
        buttonAction: 'reset',
        fieldFont: 'Jost',
        fieldFontSize: 12,
        fieldColor: '#ffffff',
        bold: true,
        italic: false,
        readOnly: false,
        tabOrder: 0,
        ...ov,
      };
    }
    if (type === 'shape') {
      const sh = ov.shape || 'rect';
      const isLine = sh === 'line';
      return {
        ...base, ...txtBase, ...fldBase,
        text: '', align: 'center', vAlign: 'middle',
        w: isLine ? 140 : 100, h: isLine ? 16 : 60,
        shape: sh, borderRadius: 10, sides: 6,
        fillTransparent: isLine, strokeWidth: isLine ? 2 : 1.5,
        editableField: false, padH: 0, padV: 0,
        ...ov,
      };
    }
    if (type === 'connector') {
      const x1 = Number.isFinite(Number(ov.x1)) ? Number(ov.x1) : (Number(ov.x) || 40);
      const y1 = Number.isFinite(Number(ov.y1)) ? Number(ov.y1) : (Number(ov.y) || 60);
      const x2 = Number.isFinite(Number(ov.x2)) ? Number(ov.x2) : x1 + 140;
      const y2 = Number.isFinite(Number(ov.y2)) ? Number(ov.y2) : y1;
      const conn = {
        ...base,
        x1,
        y1,
        x2,
        y2,
        rotation: 0,
        fillTransparent: true,
        stroke: '#1e293b',
        strokeTransparent: false,
        strokeWidth: 1.8,
        borderStyle: 'solid',
        connStyle: 'straight',
        startHead: 'none',
        endHead: 'arrow',
        headSize: 8,
        startAnchor: null,
        endAnchor: null,
        ...ov,
      };
      syncConnectorBounds(conn);
      return conn;
    }
    if (type === 'table') {
      const rows = clamp(Math.round(Number(ov.rows) || 4), 1, 40);
      const cols = clamp(Math.round(Number(ov.cols) || 3), 1, 20);
      const headerRow = ov.headerRow !== undefined ? !!ov.headerRow : true;
      return {
        ...base,
        w: 360,
        h: 120,
        rows,
        cols,
        colWidths: normalizeRatios(ov.colWidths, cols),
        rowHeights: normalizeRatios(ov.rowHeights, rows),
        fill: '#ffffff',
        fillTransparent: false,
        stroke: '#94a3b8',
        strokeTransparent: false,
        strokeWidth: 0.75,
        borderStyle: 'solid',
        gridBorderMode: 'all',
        cellPadX: 5,
        cellPadY: 3,
        headerRow,
        headerBg: '#1e293b',
        headerColor: '#ffffff',
        zebraOn: true,
        zebraColor: '#f8fafc',
        fontFamily: 'Jost',
        fontSize: 10,
        color: '#0f172a',
        bold: false,
        italic: false,
        align: 'left',
        vAlign: 'middle',
        cells: Array.isArray(ov.cells) ? normalizeTableCells(ov.cells, rows, cols) : buildDefaultTableCells(rows, cols, headerRow),
        ...ov,
      };
    }
    if (type === 'image') {
      return {
        ...base,
        w: 140,
        h: 100,
        lockRatio: true,
        natW: 0,
        natH: 0,
        fillTransparent: true,
        strokeTransparent: true,
        strokeWidth: 0,
        assetId: '',
        imgMask: 'none',
        imgRadius: 0,
        cropT: 0,
        cropR: 0,
        cropB: 0,
        cropL: 0,
        brightness: 100,
        contrast: 100,
        saturate: 100,
        ...ov,
      };
    }
    return { ...base, ...ov };
  }

  function normalizeElement(raw, scale = 1) {
    const f = { ...(raw?.style || {}), ...(raw || {}) };
    const type = f.type === 'text-field' ? 'textfield' : (f.type || 'shape');
    const b = createEl(type, { shape: f.shape || f.shapeType || 'rect' });
    const num = (v, fb) => (Number.isFinite(Number(v)) ? Number(v) : fb);

    const fillR = f.fill ?? f.bg ?? f.backgroundColor;
    const strR = f.stroke ?? f.borderColor;
    let mode = f.fieldSizeMode || b.fieldSizeMode || 'auto';
    if (mode === 'auto12') mode = 'autoMax';

    let assetId = '';
    if (type === 'image') {
      if (f.assetId && S.assets[f.assetId]) assetId = f.assetId;
      else if (f.src) assetId = registerAsset(f.src, f.assetId || '');
    }

    const validBorderStyles = ['solid', 'dashed', 'dotted'];
    const validShapes = SHAPES.map((s) => s[0]);
    const isFieldLike = isAcroField({ type, editableField: !!f.editableField, shape: f.shape || f.shapeType });

    return {
      ...b,
      id: typeof f.id === 'string' && /^[a-zA-Z0-9_-]{2,64}$/.test(f.id) ? f.id : uid(type),
      type,
      name: String(f.name || '').trim().slice(0, 60),
      x: num(f.x, b.x) * scale,
      y: num(f.y, b.y) * scale,
      w: Math.max(4, num(f.w ?? f.width, b.w) * scale),
      h: Math.max(4, num(f.h ?? f.height, b.h) * scale),
      rotation: num(f.rotation, 0),
      opacity: clamp(num(f.opacity, 1), 0, 1),
      locked: !!f.locked,
      visible: f.visible !== false,
      groupId: typeof f.groupId === 'string' ? f.groupId.slice(0, 64) : '',
      lockRatio: f.lockRatio !== undefined ? !!f.lockRatio : type === 'image',
      natW: Math.max(0, Number(f.natW) || 0),
      natH: Math.max(0, Number(f.natH) || 0),
      repeatAllPages: !isFieldLike && !!f.repeatAllPages,
      linkType: ['none', 'url', 'page'].includes(f.linkType) ? f.linkType : 'none',
      linkUrl: String(f.linkUrl || '').trim().slice(0, 500),
      linkPage: Math.max(1, Math.round(num(f.linkPage, 1))),
      buttonLabel: String(f.buttonLabel ?? b.buttonLabel ?? 'Botão').slice(0, 80),
      buttonAction: ['reset', 'print', 'url', 'page'].includes(f.buttonAction) ? f.buttonAction : (b.buttonAction || 'reset'),
      flipX: !!f.flipX,
      flipY: !!f.flipY,
      fill: (fillR && fillR !== 'transparent' && fillR !== 'none') ? normalizeHex(fillR, b.fill) : b.fill,
      fillTransparent: !!(f.fillTransparent ?? (fillR === 'transparent' || fillR === 'none')),
      fillMode: f.fillMode === 'gradient' ? 'gradient' : 'solid',
      gradType: f.gradType === 'radial' ? 'radial' : 'linear',
      gradColor2: normalizeHex(f.gradColor2 || '#6366f1', '#6366f1'),
      gradAngle: ((Math.round(num(f.gradAngle, 135)) % 360) + 360) % 360,
      stroke: (strR && strR !== 'transparent' && strR !== 'none') ? normalizeHex(strR, b.stroke) : b.stroke,
      strokeTransparent: !!(f.strokeTransparent ?? (strR === 'transparent' || strR === 'none')),
      strokeWidth: clamp(num(f.strokeWidth ?? f.borderWidth, b.strokeWidth), 0, 40),
      borderStyle: validBorderStyles.includes(f.borderStyle) ? f.borderStyle : 'solid',
      shadowOn: !!f.shadowOn,
      shadowAboveHighlight: !!f.shadowAboveHighlight,
      shadowColor: normalizeHex(f.shadowColor || '#0f172a', '#0f172a'),
      shadowBlur: clamp(num(f.shadowBlur, 8), 0, 40),
      shadowX: clamp(num(f.shadowX, 2), -30, 30),
      shadowY: clamp(num(f.shadowY, 4), -30, 30),
      themeFill: ['none', 'primary', 'accent'].includes(f.themeFill) ? f.themeFill : 'none',
      themeText: ['none', 'primary', 'accent'].includes(f.themeText) ? f.themeText : 'none',
      themeFont: ['none', 'title', 'body'].includes(f.themeFont) ? f.themeFont : 'none',
      shape: validShapes.includes(f.shape || f.shapeType) ? (f.shape || f.shapeType) : (b.shape || 'rect'),
      lineStartX: clamp(num(f.lineStartX, b.lineStartX), 0, 1),
      lineStartY: clamp(num(f.lineStartY, b.lineStartY), 0, 1),
      lineEndX: clamp(num(f.lineEndX, b.lineEndX), 0, 1),
      lineEndY: clamp(num(f.lineEndY, b.lineEndY), 0, 1),
      borderRadius: clamp(num(f.borderRadius ?? f.radius, b.borderRadius ?? 10), 0, 200),
      sides: clamp(Math.round(num(f.sides, 6)), 3, 12),
      text: Array.isArray(f.runs) && f.runs.length && App.richText
        ? App.richText.runsToPlainText(App.richText.normalizeRuns(f.runs))
        : String(f.text ?? b.text ?? ''),
      runs: Array.isArray(f.runs) && f.runs.length && App.richText
        ? App.richText.normalizeRuns(f.runs)
        : null,
      isPdfCover: !!f.isPdfCover,
      fontFamily: sanitizeFontName(f.fontFamily || b.fontFamily || 'Jost', 'Jost'),
      fontSize: clamp(num(f.fontSize, b.fontSize || 14), 4, 200),
      bold: !!(f.bold || f.fontWeight === 'bold' || Number(f.fontWeight) >= 600),
      italic: !!(f.italic || f.fontStyle === 'italic'),
      underline: !!f.underline,
      strike: !!(f.strike || f.strikethrough),
      color: normalizeHex(f.color || b.color || '#0f172a', '#0f172a'),
      align: ['left', 'center', 'right', 'justify'].includes(f.align) ? f.align : (b.align || 'left'),
      vAlign: ['top', 'middle', 'bottom'].includes(f.vAlign) ? f.vAlign : (b.vAlign || 'top'),
      textCase: ['none', 'uppercase', 'lowercase', 'capitalize'].includes(f.textCase) ? f.textCase : 'none',
      listType: ['none', 'bullet', 'number'].includes(f.listType) ? f.listType : 'none',
      letterSpacing: clamp(num(f.letterSpacing, 0), -10, 50),
      lineHeight: clamp(num(f.lineHeight, 1.25), 0.5, 4),
      paragraphSpacingBefore: clamp(num(f.paragraphSpacingBefore, 0), 0, 80),
      highlight: sanitizeColor(f.highlight || f.highlightColor, 'transparent', true),
      textStrokeOn: !!(f.textStrokeOn || f.textStroke),
      textStrokeColor: normalizeHex(f.textStrokeColor || '#000000', '#000000'),
      textStrokeWidth: clamp(num(f.textStrokeWidth, 0.75), 0, 15),
      editableField: !!f.editableField,
      padH: clamp(num(f.padH, 0), -10, 40),
      padV: clamp(num(f.padV, 0), -10, 40),
      fieldName: String(f.fieldName || b.fieldName || uid('campo')).slice(0, 80),
      radioValue: String(f.radioValue ?? b.radioValue ?? 'opcao_1').slice(0, 80),
      placeholder: String(f.placeholder ?? f.defaultValue ?? ''),
      fieldFont: sanitizeFontName(f.fieldFont || f.fontFamily || 'Jost', 'Jost'),
      fieldSizeMode: ['auto', 'autoMax', 'fixed'].includes(mode) ? mode : 'auto',
      fieldFontSize: clamp(num(f.fieldFontSize, 12), 4, 200),
      multiline: type === 'dropdown' ? false : (f.multiline !== undefined ? !!f.multiline : mode === 'autoMax'),
      fieldAlign: ['left', 'center', 'right'].includes(f.fieldAlign || f.align) ? (f.fieldAlign || f.align) : 'left',
      fieldColor: normalizeHex(f.fieldColor || f.color || '#0f172a', '#0f172a'),
      maxLength: clamp(Math.round(num(f.maxLength, 0)), 0, 500),
      comb: type === 'dropdown' ? false : !!f.comb,
      readOnly: !!f.readOnly,
      tabOrder: Math.max(0, Math.round(num(f.tabOrder, 0))),
      checked: !!f.checked,
      options: Array.isArray(f.options) ? f.options.map((o) => String(o ?? '')) : (b.options || ['Opção 1', 'Opção 2']),
      assetId,
      imgMask: ['none', 'rounded', 'ellipse', 'diamond', 'hexagon', 'triangle', 'star'].includes(f.imgMask) ? f.imgMask : 'none',
      imgRadius: clamp(num(f.imgRadius, 0), 0, 200),
      cropT: clamp(num(f.cropT, 0), 0, 45),
      cropR: clamp(num(f.cropR, 0), 0, 45),
      cropB: clamp(num(f.cropB, 0), 0, 45),
      cropL: clamp(num(f.cropL, 0), 0, 45),
      brightness: clamp(num(f.brightness, 100), 20, 200),
      contrast: clamp(num(f.contrast, 100), 20, 200),
      saturate: clamp(num(f.saturate, 100), 0, 200),
      ...(type === 'connector'
        ? (() => {
            const x1 = num(f.x1, num(f.x, b.x1)) * scale;
            const y1 = num(f.y1, num(f.y, b.y1)) * scale;
            const x2 = num(f.x2, x1 + num(f.w ?? f.width, 140) * scale);
            const y2 = num(f.y2, y1);
            const validHeads = ['none', 'arrow', 'open', 'dot', 'diamond'];
            return {
              x1,
              y1,
              x2,
              y2,
              x: Math.min(x1, x2),
              y: Math.min(y1, y2),
              w: Math.max(12, Math.abs(x2 - x1)),
              h: Math.max(12, Math.abs(y2 - y1)),
              rotation: 0,
              fillTransparent: true,
              connStyle: ['straight', 'elbow', 'curved'].includes(f.connStyle) ? f.connStyle : 'straight',
              startHead: validHeads.includes(f.startHead) ? f.startHead : 'none',
              endHead: validHeads.includes(f.endHead) ? f.endHead : 'arrow',
              headSize: clamp(Math.round(num(f.headSize, 8)), 4, 24),
              startAnchor: sanitizeAnchor(f.startAnchor),
              endAnchor: sanitizeAnchor(f.endAnchor),
            };
          })()
        : {}),
            ...(type === 'table'
        ? (() => {
            const rows = clamp(Math.round(num(f.rows, 4)), 1, 40);
            const cols = clamp(Math.round(num(f.cols, 3)), 1, 20);
            const headerRow = f.headerRow !== undefined ? !!f.headerRow : true;
            return {
              rows,
              cols,
              colWidths: normalizeRatios(f.colWidths, cols),
              rowHeights: normalizeRatios(f.rowHeights, rows),
              gridBorderMode: ['all', 'horizontal', 'outer', 'none'].includes(f.gridBorderMode) ? f.gridBorderMode : 'all',
              cellPadX: clamp(num(f.cellPadX, 5), 0, 24),
              cellPadY: clamp(num(f.cellPadY, 3), 0, 24),
              headerRow,
              headerBg: normalizeHex(f.headerBg || '#1e293b', '#1e293b'),
              headerColor: normalizeHex(f.headerColor || '#ffffff', '#ffffff'),
              zebraOn: f.zebraOn !== undefined ? !!f.zebraOn : true,
              zebraColor: normalizeHex(f.zebraColor || '#f8fafc', '#f8fafc'),
              cells: Array.isArray(f.cells)
                ? normalizeTableCells(f.cells, rows, cols)
                : buildDefaultTableCells(rows, cols, headerRow),
            };
          })()
        : {}),
    };
  }

  function normalizeDoc(raw) {
    if (!raw || typeof raw !== 'object') return blankDoc();

    const importedAssets = raw.assets && typeof raw.assets === 'object' ? raw.assets : null;
    if (importedAssets) {
      for (const [id, dataUrl] of Object.entries(importedAssets)) {
        registerAsset(dataUrl, id);
      }
    }

    const importedPdfs = raw.pdfAssets && typeof raw.pdfAssets === 'object' ? raw.pdfAssets : null;
    if (importedPdfs) {
      for (const [id, b64] of Object.entries(importedPdfs)) {
        const bytes = base64ToBytes(b64);
        if (bytes) registerPdfAsset(bytes, id);
      }
    }

    const src = Array.isArray(raw)
      ? { pages: raw }
      : (raw.doc?.pages ? raw.doc : raw.project?.pages ? raw.project : raw);

    const unit = raw.unit || src.unit;
    const scale = unit === 'mm' ? MM_TO_PT : unit === 'px96' ? (72 / 96) : 1;
    const pages = Array.isArray(src.pages) && src.pages.length ? src.pages : [blankPage()];
    const rawMeta = src.meta || raw.meta || {};
    const rawTheme = src.theme || raw.theme || {};

    return {
      title: String(src.title || raw.title || 'Documento sem título').slice(0, 120),
      meta: {
        author: String(rawMeta.author || '').slice(0, 120),
        subject: String(rawMeta.subject || '').slice(0, 200),
        keywords: String(rawMeta.keywords || '').slice(0, 240),
        pageLayout: ['SinglePage', 'OneColumn', 'TwoPageLeft'].includes(rawMeta.pageLayout) ? rawMeta.pageLayout : 'SinglePage',
        pageMode: ['UseNone', 'UseOutlines', 'FullScreen'].includes(rawMeta.pageMode) ? rawMeta.pageMode : 'UseNone',
      },
      theme: {
        primary: normalizeHex(rawTheme.primary || '#2563eb', '#2563eb'),
        accent: normalizeHex(rawTheme.accent || '#10b981', '#10b981'),
        titleFont: sanitizeFontName(rawTheme.titleFont || 'Jost', 'Jost'),
        bodyFont: sanitizeFontName(rawTheme.bodyFont || 'Inter', 'Inter'),
      },
      pages: pages.map((p) => {
        const w = Math.max(100, Number(p.w ?? p.width ?? PRESETS.A4.w) * scale);
        const h = Math.max(100, Number(p.h ?? p.height ?? PRESETS.A4.h) * scale);
        let bgAssetId = '';
        if (p.bgAssetId && S.assets[p.bgAssetId]) bgAssetId = p.bgAssetId;
        else if (p.bgImg) bgAssetId = registerAsset(p.bgImg, p.bgAssetId || '');

        return {
          id: typeof p.id === 'string' && /^[a-zA-Z0-9_-]{2,64}$/.test(p.id) ? p.id : uid('pg'),
          preset: PRESETS[p.preset] || p.preset === 'CUSTOM' ? p.preset : 'CUSTOM',
          orientation: w > h ? 'landscape' : 'portrait',
          w,
          h,
          bg: normalizeHex(p.bg || p.backgroundColor || '#ffffff', '#ffffff'),
          bgAssetId,
          bgOp: Number.isFinite(Number(p.bgOp)) ? clamp(Number(p.bgOp), 0.05, 1) : 1,
          bgPdfId: typeof p.bgPdfId === 'string' && S.pdfAssets[p.bgPdfId] ? p.bgPdfId : '',
          bgPdfPageIdx: Math.max(0, Math.round(Number(p.bgPdfPageIdx) || 0)),
          bgPdfRotate: ((Math.round(Number(p.bgPdfRotate) || 0) % 360) + 360) % 360,
          bookmarkTitle: String(p.bookmarkTitle || '').trim().slice(0, 120),
          notes: String(p.notes || '').slice(0, 8000),
          guides: {
            v: Array.isArray(p.guides?.v)
              ? p.guides.v.map(Number).filter((n) => Number.isFinite(n))
              : [],
            h: Array.isArray(p.guides?.h)
              ? p.guides.h.map(Number).filter((n) => Number.isFinite(n))
              : [],
          },
          elements: Array.isArray(p.elements) ? p.elements.map((e) => normalizeElement(e, scale)) : [],
        };
      }),
    };
  }

  // =========================================================================
  // 4. HELPERS DE CAMPOS ACROFORM, CORES, PDF BASE, FÓRMULAS E TEMA GLOBAL
  // =========================================================================
  function collectFieldNames(excludeIds = new Set()) {
    const used = new Set();
    for (const page of S.doc.pages || []) {
      for (const el of page.elements || []) {
        if (el.type === 'table' && Array.isArray(el.cells)) {
          for (let r = 0; r < el.rows; r++) {
            for (let c = 0; c < el.cols; c++) {
              const cell = el.cells[r]?.[c];
              if (cell && !cell.mergedInto && cell.editable && cell.fieldName) {
                if (!excludeIds.has(`${el.id}:${r}:${c}`)) used.add(String(cell.fieldName));
              }
            }
          }
        } else if (!excludeIds.has(el.id) && isAcroField(el) && el.fieldName) {
          used.add(String(el.fieldName));
        }
      }
    }
    return used;
  }

  function hasTableCellNameConflict(tableEl, r, c) {
    const cell = tableEl?.cells?.[r]?.[c];
    if (!cell || !cell.editable || !cell.fieldName) return false;
    const used = collectFieldNames(new Set([`${tableEl.id}:${r}:${c}`]));
    return used.has(String(cell.fieldName));
  }

  function hasFieldNameConflict(targetEl) {
    if (!targetEl || !isAcroField(targetEl) || !targetEl.fieldName) return false;
    const name = String(targetEl.fieldName);
    for (const page of S.doc.pages || []) {
      for (const el of page.elements || []) {
        if (el.type === 'table' && Array.isArray(el.cells)) {
          for (let r = 0; r < el.rows; r++) {
            for (let c = 0; c < el.cols; c++) {
              const cell = el.cells[r]?.[c];
              if (cell && !cell.mergedInto && cell.editable && String(cell.fieldName) === name) return true;
            }
          }
          continue;
        }
        if (el.id === targetEl.id || !isAcroField(el)) continue;
        if (String(el.fieldName) !== name) continue;
        if (targetEl.type === 'radio' && el.type === 'radio') continue;
        return true;
      }
    }
    return false;
  }

  function hasRadioValueConflict(targetEl) {
    if (!targetEl || targetEl.type !== 'radio') return false;
    const group = String(targetEl.fieldName || '');
    const val = String(targetEl.radioValue || '');
    if (!group || !val) return false;
    for (const page of S.doc.pages || []) {
      for (const el of page.elements || []) {
        if (el.id === targetEl.id || el.type !== 'radio') continue;
        if (String(el.fieldName) === group && String(el.radioValue) === val) return true;
      }
    }
    return false;
  }

  function nextRadioValue(groupName, rawValue = 'opcao_1', extraUsed = null) {
    const used = extraUsed || new Set();
    if (!extraUsed) {
      for (const page of S.doc.pages || []) {
        for (const el of page.elements || []) {
          if (el.type === 'radio' && String(el.fieldName) === String(groupName) && el.radioValue) {
            used.add(String(el.radioValue));
          }
        }
      }
    }

    const base = String(rawValue || 'opcao_1').trim();
    if (!used.has(base)) {
      used.add(base);
      return base;
    }

    const match = base.match(/^(.*?)_(\d+)$/);
    const root = match && match[1] ? match[1] : base;
    let seq = match ? Number(match[2]) + 1 : 2;
    let candidate = `${root}_${seq}`;
    while (used.has(candidate)) {
      seq++;
      candidate = `${root}_${seq}`;
    }
    used.add(candidate);
    return candidate;
  }

  function nextFieldName(rawName, extraUsed = null) {
    const used = extraUsed || collectFieldNames();
    const cleaned = String(rawName || 'campo')
      .trim()
      .replace(/(?:_copia|_copy)+$/i, '') || 'campo';

    const match = cleaned.match(/^(.*?)_(\d+)$/);
    const root = match && match[1] ? match[1] : cleaned;
    let seq = match ? Number(match[2]) + 1 : 2;

    let candidate = `${root}_${seq}`;
    while (used.has(candidate)) {
      seq++;
      candidate = `${root}_${seq}`;
    }
    used.add(candidate);
    return candidate;
  }

  function getOrderedAcroFields(page) {
    const indexed = [];
    (page?.elements || []).forEach((el, idx) => {
      if (el.visible === false || !isAcroField(el)) return;
      indexed.push({ el, idx });
    });

    indexed.sort((a, b) => {
      const ta = a.el.tabOrder > 0 ? a.el.tabOrder : Number.MAX_SAFE_INTEGER;
      const tb = b.el.tabOrder > 0 ? b.el.tabOrder : Number.MAX_SAFE_INTEGER;
      if (ta !== tb) return ta - tb;
      return a.idx - b.idx;
    });

    return indexed.map((item) => item.el);
  }

  function collectDocumentColors() {
    const colors = new Set();
    const addIfValid = (raw, isTransparent = false) => {
      if (isTransparent || !raw || raw === 'transparent' || raw === 'none') return;
      const hex = normalizeHex(raw, '');
      if (hex) colors.add(hex);
    };

    for (const page of S.doc.pages || []) {
      addIfValid(page.bg);
      for (const el of page.elements || []) {
        addIfValid(el.fill, el.fillTransparent);
        if (!el.fillTransparent && el.fillMode === 'gradient') addIfValid(el.gradColor2);
        addIfValid(el.stroke, el.strokeTransparent || !el.strokeWidth);
        if (el.type === 'text' || (el.type === 'shape' && !el.editableField && el.text && el.text.trim())) {
          addIfValid(el.color);
          addIfValid(el.highlight);
          if (el.textStrokeOn) addIfValid(el.textStrokeColor);
        }
        if (el.type === 'table') {
          if (el.headerRow) { addIfValid(el.headerBg); addIfValid(el.headerColor); }
          if (el.zebraOn) addIfValid(el.zebraColor);
          addIfValid(el.color);
          for (let r = 0; r < el.rows; r++) {
            for (let c = 0; c < el.cols; c++) {
              const cell = el.cells?.[r]?.[c];
              if (cell && !cell.mergedInto) { addIfValid(cell.bg); addIfValid(cell.color); }
            }
          }
        }
        if (isFieldEl(el) || el.type === 'button') {
          addIfValid(el.fieldColor);
        }
      }
    }

    return Array.from(colors).slice(0, 18);
  }

  function bytesToBase64(bytes) {
    if (!bytes || !bytes.length) return '';
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    if (typeof b64 !== 'string' || !b64.trim()) return null;
    try {
      const bin = atob(b64.trim());
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch {
      return null;
    }
  }

  function registerPdfAsset(rawBytes, preferredId = '') {
    const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes || 0);
    if (!bytes.byteLength) return '';
    const id = preferredId && /^[a-zA-Z0-9_-]+$/.test(preferredId) ? preferredId : uid('pdf');
    S.pdfAssets[id] = bytes;
    App.storage?.savePdfAsset?.(id, bytes);
    return id;
  }

  function resolvePdfAsset(pdfId) {
    return pdfId && S.pdfAssets[pdfId] ? S.pdfAssets[pdfId] : null;
  }

  function resolveTemplateVars(text, pageIdx = S.pageIdx, mergeRowOverride = undefined, rowInfoOverride = null) {
    const total = S.doc.pages?.length || 1;
    const today = new Date().toLocaleDateString('pt-BR');
    const { row, info } = App.csv?.getActiveMergeContext?.(mergeRowOverride, rowInfoOverride) || { row: null, info: null };

    let out = String(text ?? '')
      .replace(/\{\{\s*page\s*\}\}/gi, String(pageIdx + 1))
      .replace(/\{\{\s*totalPages\s*\}\}/gi, String(total))
      .replace(/\{\{\s*title\s*\}\}/gi, S.doc.title || 'Documento sem título')
      .replace(/\{\{\s*date\s*\}\}/gi, today);

    if (info) {
      out = out
        .replace(/\{\{\s*row\s*\}\}/gi, String(info.rowNum))
        .replace(/\{\{\s*totalRows\s*\}\}/gi, String(info.totalRows));
    }

    if (row) {
      out = out.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (full, colName) => {
        const val = App.csv?.lookupRowValue?.(row, colName);
        return val !== undefined ? String(val) : full;
      });
    }

    return out;
  }

  function getMasterElementsForPage(targetPageIdx) {
    const masters = [];
    (S.doc.pages || []).forEach((page, idx) => {
      if (idx === targetPageIdx) return;
      for (const el of page.elements || []) {
        if (el.visible !== false && el.repeatAllPages && !isAcroField(el)) {
          masters.push({ el, sourcePageIdx: idx });
        }
      }
    });
    return masters;
  }

  function applyThemeToDoc() {
    const th = S.doc.theme;
    if (!th) return;

    for (const page of S.doc.pages || []) {
      for (const el of page.elements || []) {
        if (el.themeFill === 'primary' || el.themeFill === 'accent') {
          if (el.type === 'table') el.headerBg = th[el.themeFill];
          else if (el.type === 'connector') { el.stroke = th[el.themeFill]; el.strokeTransparent = false; }
          else { el.fill = th[el.themeFill]; el.fillTransparent = false; }
        }
        if (el.themeText === 'primary' || el.themeText === 'accent') {
          const col = th[el.themeText];
          if (isFieldEl(el) || el.type === 'button') el.fieldColor = col;
          else el.color = col;
        }
        if (el.themeFont === 'title' || el.themeFont === 'body') {
          const fm = el.themeFont === 'title' ? th.titleFont : th.bodyFont;
          if (isFieldEl(el) || el.type === 'button') el.fieldFont = fm;
          else el.fontFamily = fm;
        }
      }
    }
  }

  function extractPaintStyle(el) {
    if (!el) return null;
    const isF = isFieldEl(el) || el.type === 'button';
    return {
      opacity: el.opacity,
      fill: el.fill,
      fillTransparent: el.fillTransparent,
      fillMode: el.fillMode,
      gradType: el.gradType,
      gradColor2: el.gradColor2,
      gradAngle: el.gradAngle,
      stroke: el.stroke,
      strokeTransparent: el.strokeTransparent,
      strokeWidth: el.strokeWidth,
      borderStyle: el.borderStyle,
      borderRadius: el.borderRadius,
      shadowOn: el.shadowOn,
      shadowAboveHighlight: el.shadowAboveHighlight,
      shadowColor: el.shadowColor,
      shadowBlur: el.shadowBlur,
      shadowX: el.shadowX,
      shadowY: el.shadowY,
      fontFamily: isF ? el.fieldFont : el.fontFamily,
      fontSize: isF ? el.fieldFontSize : el.fontSize,
      color: isF ? el.fieldColor : el.color,
      align: isF ? el.fieldAlign : el.align,
      bold: el.bold,
      italic: el.italic,
      underline: el.underline,
      strike: el.strike,
      vAlign: el.vAlign,
      lineHeight: el.lineHeight,
      paragraphSpacingBefore: el.paragraphSpacingBefore,
      letterSpacing: el.letterSpacing,
      highlight: el.highlight,
      textStrokeOn: el.textStrokeOn,
      textStrokeColor: el.textStrokeColor,
      textStrokeWidth: el.textStrokeWidth,
      themeFill: el.themeFill,
      themeText: el.themeText,
      themeFont: el.themeFont,
    };
  }

  function applyPaintStyle(target, style) {
    if (!target || !style || target.locked) return;
    Object.assign(target, {
      opacity: style.opacity,
      fill: style.fill,
      fillTransparent: style.fillTransparent,
      fillMode: style.fillMode,
      gradType: style.gradType,
      gradColor2: style.gradColor2,
      gradAngle: style.gradAngle,
      stroke: style.stroke,
      strokeTransparent: style.strokeTransparent,
      strokeWidth: style.strokeWidth,
      borderStyle: style.borderStyle,
      shadowOn: style.shadowOn,
      shadowAboveHighlight: style.shadowAboveHighlight,
      shadowColor: style.shadowColor,
      shadowBlur: style.shadowBlur,
      shadowX: style.shadowX,
      shadowY: style.shadowY,
      themeFill: style.themeFill,
      themeText: style.themeText,
      themeFont: style.themeFont,
    });

    if (target.type === 'shape' && target.shape === 'rounded-rect') {
      target.borderRadius = style.borderRadius;
    }

    const isF = isFieldEl(target) || target.type === 'button';
    if (isF) {
      target.fieldFont = style.fontFamily;
      target.fieldColor = style.color;
      target.fieldAlign = style.align;
      if (target.type === 'button' || target.fieldSizeMode !== 'auto') {
        target.fieldFontSize = style.fontSize;
      }
      target.bold = style.bold;
      target.italic = style.italic;
    } else if (target.type === 'text' || (target.type === 'shape' && !target.editableField)) {
      App.richText?.clearRuns?.(target);
      target.fontFamily = style.fontFamily;
      target.fontSize = style.fontSize;
      target.color = style.color;
      target.align = style.align;
      target.bold = style.bold;
      target.italic = style.italic;
      target.underline = style.underline;
      target.strike = style.strike;
      target.vAlign = style.vAlign;
      target.lineHeight = style.lineHeight;
      target.paragraphSpacingBefore = style.paragraphSpacingBefore;
      target.letterSpacing = style.letterSpacing;
      target.highlight = style.highlight;
      target.textStrokeOn = style.textStrokeOn;
      target.textStrokeColor = style.textStrokeColor;
      target.textStrokeWidth = style.textStrokeWidth;
    }
  }

  const model = {
    blankPage,
    blankDoc,
    createEl,
    normalizeElement,
    normalizeDoc,
    registerAsset,
    resolveAsset,
    bytesToBase64,
    base64ToBytes,
    registerPdfAsset,
    resolvePdfAsset,
    resolveTemplateVars,
    getMasterElementsForPage,
    applyThemeToDoc,
    extractPaintStyle,
    applyPaintStyle,
    collectFieldNames,
    hasFieldNameConflict,
    hasRadioValueConflict,
    nextRadioValue,
    nextFieldName,
    getOrderedAcroFields,
    collectDocumentColors,
    hasTableCellNameConflict,
  };

  App.model = model;

  App._mod['model/document-model'] = {
    model,
  };
})();
