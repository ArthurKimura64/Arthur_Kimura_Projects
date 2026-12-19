(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { PRESETS, DEFAULT_PREFS } = App._mod['core/constants'];
  const { uid } = App._mod['core/utils'];
  const blankPage = () => ({
    id: uid('pg'),
    preset: 'A4',
    orientation: 'portrait',
    w: PRESETS.A4.w,
    h: PRESETS.A4.h,
    bg: '#ffffff',
    bgAssetId: '',
    bgOp: 1,
    bgPdfId: '',
    bgPdfPageIdx: 0,
    bgPdfRotate: 0,
    bookmarkTitle: '',
    notes: '',
    guides: { v: [], h: [] },
    elements: [],
  });

  const blankDoc = () => ({
    title: 'Documento sem título',
    meta: {
      author: '',
      subject: '',
      keywords: '',
      pageLayout: 'SinglePage',
      pageMode: 'UseNone',
    },
    theme: {
      primary: '#2563eb',
      accent: '#10b981',
      titleFont: 'Jost',
      bodyFont: 'Inter',
    },
    pages: [blankPage()],
  });

  const S = {
    doc: blankDoc(),
    prefs: { ...DEFAULT_PREFS },
    pageIdx: 0,
    sel: [],
    hoverId: null,
    tool: 'select',
    drawShape: 'rect',
    insertEditable: false,
    showTabOrder: false,
    tabOrderNext: 1,
    zoom: 1,
    editId: null,
    past: [],
    future: [],
    clipboard: [],
    assets: {},
    pdfAssets: {},
    localFonts: {},
    gfCache: {},
    gfMeta: {},
    gfCssLoaded: new Set(),
    saveTimer: null,
    histTimer: null,
    thumbTimer: null,
    pendingSnap: null,
    cursorPt: { x: 0, y: 0 },
    spaceDown: false,
    formatPainter: null,
    altDown: false,
    cropId: null,
    tableSel: null,     // { elId, r1, c1, r2, c2 } seleção de célula(s) em tabela
    editCell: null,     // { elId, r, c } célula atualmente em edição inline
    hoverAnchor: null,  // { elId, side, x, y } âncora magnética ativa ao conectar
    textSelection: null, // { elId, start, end } seleção parcial ativa para Rich Text Runs
    csvMerge: {
      filename: '',
      headers: [],
      rows: [],
      delimiter: ',',
      previewRowIdx: -1, // >= 0 exibe o registro correspondente ao vivo na folha
    },
    pdfTextEdit: { active: false, pageIdx: -1, source: 'pdf', blocks: [], fullText: '' },
    pageGridView: false,
    pageGridCols: 4,
    showNotes: false,
    present: {
      active: false,
      idx: 0,
      laser: false,
      curtain: '',
      transition: 'fade',
      grid: false,
      notes: false,
    },
    lastLayerClick: -1,
    currentDocId: '',
    syncMode: 'browser', // 'browser' | 'local-file'
    localFileHandle: null,
    localFileName: '',
  };

  const P = {
    mode: 'idle',
    suppressCtx: false,
    snapDoc: null,
  };

  const pg = () => S.doc.pages[S.pageIdx] || S.doc.pages[0];
  const selEls = () => pg().elements.filter((e) => S.sel.includes(e.id));

  App.S = S;
  App.P = P;
  App.pg = pg;
  App.selEls = selEls;

  App._mod['core/state'] = {
    blankPage,
    blankDoc,
    S,
    P,
    pg,
    selEls,
  };
})();
