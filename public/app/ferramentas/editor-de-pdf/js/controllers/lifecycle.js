(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { ctrlState } = App._mod['controllers/ctrl-state'];
  const { copySel, delSel, distributeSel, dupSel, fitZoom, groupSel, matchSizeSel, openGridRepeatModal, openInspectorTab, pasteSel, reorderSel, rotatePageByIndex90, setTool, setZoom, stepZoom, toggleFocusPanels, toggleSidebar, ungroupSel } = App._mod['controllers/selection-actions'];
  const { closePdfPreview, openMergePdfModal } = App._mod['controllers/file-actions'];
  const { openTemplatesModal, renderThemePresetsUI, togglePageGridView, toggleSpeakerNotes } = App._mod['controllers/text-and-tools'];
  const { bindInspectorEvents, bindPageAndLayersTabEvents, bindToolRailAndToolbarEvents, bindTopbarAndStatusEvents } = App._mod['controllers/bindings-workspace'];
  const { bindFileDropAndPasteEvents, bindKeyboardAndResizeEvents, bindModalsAndContextEvents, initModalFocusTrap } = App._mod['controllers/bindings-overlays'];
  const { CONST, S, utils, storage, fonts, render, pointer } = App;
  const { $ } = utils;

  function unmount() {
    clearTimeout(ctrlState.fitZoomTimer);
    ctrlState.fitZoomTimer = null;

    if (ctrlState.mountAbort) {
      ctrlState.mountAbort.abort();
      ctrlState.mountAbort = null;
    }
    if (ctrlState.mountResizeObserver) {
      ctrlState.mountResizeObserver.disconnect();
      ctrlState.mountResizeObserver = null;
    }

    if (S.present.active) App.presentation?.exit?.(true);
    closePdfPreview();
    render.hideFloatingTextBar?.();
    render.closeInline?.(true);
    App.pdfOcr?.cancelOcr?.();
    App.docsManager?.cancelPendingTimers?.();
    storage.flushSaveSync?.();
    $('colorPop')?.remove();

    document.querySelectorAll('link[data-gf-family]').forEach((lnk) => lnk.remove());
    S.gfCssLoaded?.clear?.();

    S.spaceDown = false;
    S.altDown = false;
    S.hoverId = null;
    S.formatPainter = null;
  }

  async function mount() {
    unmount();

    const controller = new AbortController();
    ctrlState.mountAbort = controller;
    const { signal } = controller;

    if (!ctrlState.dataLoadedOnce) {
      await storage.loadSavedState();
      await fonts.loadSavedFontsFromIDB();
      ctrlState.dataLoadedOnce = true;
    }
    if (signal.aborted) return;

    // Sincroniza tema inicial com o site ou com a preferência do sistema
    try {
      const siteTheme = localStorage.getItem('ak_theme');
      if (siteTheme === 'light' || siteTheme === 'dark') {
        S.prefs.darkMode = siteTheme === 'dark';
      } else {
        S.prefs.darkMode = document.documentElement.dataset.theme === 'dark';
      }
    } catch {}

    const fams = new Set(S.prefs.googleFonts || []);
    if (S.doc.theme?.titleFont && !CONST.STD_FONTS.includes(S.doc.theme.titleFont)) fams.add(S.doc.theme.titleFont);
    if (S.doc.theme?.bodyFont && !CONST.STD_FONTS.includes(S.doc.theme.bodyFont)) fams.add(S.doc.theme.bodyFont);
    S.doc.pages.forEach((p) =>
      p.elements.forEach((el) =>
        [el.fontFamily, el.fieldFont].forEach((f) => {
          if (f && !CONST.STD_FONTS.includes(f) && !S.localFonts[f]) fams.add(f);
        })
      )
    );
    fams.forEach(fonts.loadGoogleFontCss);

    if (document.fonts) {
      document.fonts.addEventListener('loadingdone', () => {
        if (!$('stage')) return;
        render.renderStage();
        render.scheduleThumbRender();
      }, { signal });
      document.fonts.ready.then(() => {
        if (signal.aborted || !$('stage')) return;
        render.renderStage();
        render.scheduleThumbRender();
      });
    }

    window.addEventListener('beforeunload', storage.flushSaveSync, { signal });
    window.addEventListener('pagehide', storage.flushSaveSync, { signal });

    fonts.refreshFontSelects();
    renderThemePresetsUI();
    App.docsManager?.syncHeaderUI?.();
    bindTopbarAndStatusEvents();
    bindToolRailAndToolbarEvents(signal);
    bindInspectorEvents();
    bindPageAndLayersTabEvents();
    bindModalsAndContextEvents(signal);
    App.colorPicker?.init?.(signal);
    App.presentation?.bindEvents?.(signal);
    bindFileDropAndPasteEvents(signal);
    bindKeyboardAndResizeEvents(signal);
    pointer.initPointerEngine(signal);
    initModalFocusTrap(signal);

    if (window.innerWidth <= 820) {
      $('pagesSidebar')?.classList.add('collapsed');
      $('btnTogglePages')?.classList.remove('active');
      $('inspectorSidebar')?.classList.add('collapsed');
    }
    const inspClosed = Boolean($('inspectorSidebar')?.classList.contains('collapsed'));
    $('btnFormatDrawer')?.classList.toggle('active', !inspClosed);
    $('btnToggleInspector')?.classList.toggle('active', !inspClosed);

    const dpr = window.devicePixelRatio || 1;
    const rH = $('rulerH');
    const rV = $('rulerV');
    if (rH) {
      rH.width = Math.max(1, Math.round(rH.getBoundingClientRect().width * dpr));
      rH.height = Math.round(20 * dpr);
    }
    if (rV) {
      rV.width = Math.round(20 * dpr);
      rV.height = Math.max(1, Math.round(rV.getBoundingClientRect().height * dpr));
    }

    render.renderAll();
    render.syncToolbarScrollButtons?.();
    ctrlState.fitZoomTimer = setTimeout(() => {
      if (!signal.aborted && $('viewport')) {
        fitZoom();
        render.syncToolbarScrollButtons?.();
      }
    }, 60);
  }

  App.actions = {
    setTool,
    setZoom,
    stepZoom,
    fitZoom,
    toggleSidebar,
    toggleFocusPanels,
    openInspectorTab,
    copySel,
    pasteSel,
    dupSel,
    delSel,
    groupSel,
    ungroupSel,
    reorderSel,
    distributeSel,
    matchSizeSel,
    openGridRepeatModal,
    rotatePageByIndex90,
    openTemplatesModal,
    openMergePdfModal,
    togglePageGridView,
    toggleSpeakerNotes,
    startPresentation: () => App.presentation?.start?.(),
    exitPresentation: (skip) => App.presentation?.exit?.(skip),
  };

  App.mount = mount;
  App.unmount = unmount;

  App._mod['controllers/lifecycle'] = {
    mount,
    unmount,
  };
})();
