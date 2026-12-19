(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const MM_TO_PT = 72 / 25.4;
  const PT_TO_MM = 25.4 / 72;
  const TEXT_PAD_X = 2;
  const TEXT_PAD_Y = 1;

  const STORAGE_DOC = 'slidepdf_v12_doc';
  const STORAGE_DOC_LEGACY = 'slidepdf_v11_doc';
  const STORAGE_PREFS = 'slidepdf_v12_prefs';
  const STORAGE_PREFS_LEGACY = 'slidepdf_v11_prefs';
  const IDB_NAME = 'SlidePDF_v10_Fonts';
  const IDB_VERSION = 4;
  const MAX_HISTORY = 50;

  const PRESETS = {
    A4: { w: 210 * MM_TO_PT, h: 297 * MM_TO_PT },
    LETTER: { w: 612, h: 792 },
    A5: { w: 148 * MM_TO_PT, h: 210 * MM_TO_PT },
    SLIDE169: { w: 720, h: 405 },
  };

  const ZOOM_LEVELS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
  const STD_FONTS = ['Helvetica', 'Times', 'Courier'];
  const POPULAR_GF = [
    'Jost', 'Inter', 'Roboto', 'Open Sans', 'Montserrat', 'Poppins',
    'Lato', 'Oswald', 'Playfair Display', 'Cinzel', 'Merriweather', 'Bebas Neue',
  ];

  const COMM_ALTS = {
    futura: { alt: 'Jost', note: 'Futura é comercial. Use Jost ou importe o .ttf/.otf local.' },
    arial: { alt: 'Inter', note: 'Use Helvetica/Inter ou importe o .ttf local.' },
    calibri: { alt: 'Lato', note: 'Use Lato ou importe o .ttf local.' },
    gotham: { alt: 'Montserrat', note: 'Use Montserrat ou importe o .ttf local.' },
  };

  const SHAPES = [
    ['rect', 'Retângulo'], ['rounded-rect', 'Arredondado'], ['ellipse', 'Círculo'], ['triangle', 'Triângulo'],
    ['diamond', 'Losango'], ['pentagon', 'Pentágono'], ['hexagon', 'Hexágono'], ['octagon', 'Octógono'],
    ['star', 'Estrela'], ['arrow', 'Seta'], ['line', 'Linha'], ['polygon', 'Polígono N'],
  ];

  const PALETTE = [
    '#ffffff', '#f8fafc', '#e2e8f0', '#94a3b8', '#334155', '#0f172a', '#000000', '#1e1b4b', '#172554',
    '#fef2f2', '#fee2e2', '#ef4444', '#f97316', '#f59e0b', '#10b981', '#06b6d4', '#3b82f6', '#8b5cf6',
  ];

  const DEFAULT_PREFS = {
    darkMode: true,
    showGrid: false,
    snapGrid: true,
    snapRadiusMm: 1.0,
    gridStepMm: 5,
    smartGuides: true,
    showRulers: true,
    showManualGuides: true,
    showMargins: false,
    showBadges: true,
    adobeNoHighlight: true,
    embedEditableProject: true,
    ocrEngine: 'local',
    ocrLang: 'por',
    ocrPreprocess: 'auto',
    defaultFieldMode: 'auto',
    googleFonts: ['Jost', 'Inter'],
  };

  const CONST = {
    MM_TO_PT,
    PT_TO_MM,
    TEXT_PAD_X,
    TEXT_PAD_Y,
    STORAGE_DOC,
    STORAGE_DOC_LEGACY,
    STORAGE_PREFS,
    STORAGE_PREFS_LEGACY,
    IDB_NAME,
    IDB_VERSION,
    MAX_HISTORY,
    PRESETS,
    ZOOM_LEVELS,
    STD_FONTS,
    POPULAR_GF,
    COMM_ALTS,
    SHAPES,
    PALETTE,
    DEFAULT_PREFS,
  };

  App.CONST = CONST;

  App._mod['core/constants'] = {
    CONST,
    MM_TO_PT,
    PT_TO_MM,
    TEXT_PAD_X,
    TEXT_PAD_Y,
    STORAGE_DOC,
    STORAGE_DOC_LEGACY,
    STORAGE_PREFS,
    STORAGE_PREFS_LEGACY,
    IDB_NAME,
    IDB_VERSION,
    MAX_HISTORY,
    PRESETS,
    ZOOM_LEVELS,
    STD_FONTS,
    POPULAR_GF,
    COMM_ALTS,
    SHAPES,
    PALETTE,
    DEFAULT_PREFS,
  };
})();
