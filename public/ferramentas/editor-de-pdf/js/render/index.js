(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { elLabel, measureTextHeightPt, renderElInner, updateElDom, syncTableCellSelection } = App._mod['render/element-renderer'];
  const { openInline, openTableCellInline, syncInlineEditor, closeInline, getInlinePlainText, getInlineSelectionOffsets, restoreInlineSelectionOffsets, selectAllInline, buildInlineRichHtml, syncRichSelectionToolbar } = App._mod['render/inline-editor'];
  const { renderHover, renderSelection, renderStage, renderRulers, updateRulerCursor, updateStatusBar, renderManualGuides, renderPdfTextOverlay, renderAnchors, showGuides, renderMeasures, showHud, hideHud, hidePopovers } = App._mod['render/stage-renderer'];
  const { scheduleThumbRender, updateActivePageThumb, renderPagesSidebar, renderLayers, renderPageGrid, syncSpeakerNotes } = App._mod['render/sidebar-renderer'];
  const { commitActiveControl, syncInspector, syncToolbarPrefs, renderAll, mutateSel, syncActiveModeBanner, syncEmptyCanvasGuide, syncToolbarScrollButtons, updateFloatingTextBar, hideFloatingTextBar } = App._mod['render/inspector-sync'];
  const render = {
    elLabel,
    measureTextHeightPt,
    renderElInner,
    updateElDom,
    syncTableCellSelection,
    renderHover,
    renderSelection,
    renderStage,
    renderRulers,
    updateRulerCursor,
    updateStatusBar,
    renderManualGuides,
    renderPdfTextOverlay,
    renderAnchors,
    showGuides,
    renderMeasures,
    showHud,
    hideHud,
    hidePopovers,
    scheduleThumbRender,
    updateActivePageThumb,
    renderPagesSidebar,
    renderLayers,
    commitActiveControl,
    syncInspector,
    syncToolbarPrefs,
    renderAll,
    mutateSel,
    openInline,
    openTableCellInline,
    syncInlineEditor,
    closeInline,
    getInlinePlainText,
    getInlineSelectionOffsets,
    restoreInlineSelectionOffsets,
    selectAllInline,
    buildInlineRichHtml,
    syncRichSelectionToolbar,
    syncActiveModeBanner,
    syncEmptyCanvasGuide,
    syncToolbarScrollButtons,
    updateFloatingTextBar,
    hideFloatingTextBar,
    renderPageGrid,
    syncSpeakerNotes,
  };

  App.render = render;

  App._mod['render/index'] = {
    render,
  };
})();
