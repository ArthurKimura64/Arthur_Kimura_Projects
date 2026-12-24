(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  App._mod = App._mod || {};

  const { pg } = App._mod['core/state'];
  function sanitizeAnchor(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const elId = typeof raw.elId === 'string' && /^[a-zA-Z0-9_-]{2,64}$/.test(raw.elId) ? raw.elId : '';
    const side = ['n', 'e', 's', 'w'].includes(raw.side) ? raw.side : '';
    return elId && side ? { elId, side } : null;
  }

  function syncConnectorBounds(el) {
    if (!el || el.type !== 'connector') return;
    const x1 = Number.isFinite(Number(el.x1)) ? Number(el.x1) : (Number(el.x) || 40);
    const y1 = Number.isFinite(Number(el.y1)) ? Number(el.y1) : (Number(el.y) || 60);
    const x2 = Number.isFinite(Number(el.x2)) ? Number(el.x2) : x1 + (Number(el.w) || 140);
    const y2 = Number.isFinite(Number(el.y2)) ? Number(el.y2) : y1;
    el.x1 = x1;
    el.y1 = y1;
    el.x2 = x2;
    el.y2 = y2;
    el.x = Math.min(x1, x2);
    el.y = Math.min(y1, y2);
    el.w = Math.max(12, Math.abs(x2 - x1));
    el.h = Math.max(12, Math.abs(y2 - y1));
    el.rotation = 0;
  }

  function moveConnectorBy(el, dx, dy) {
    if (!el || el.type !== 'connector') return;
    el.x1 = (Number(el.x1) || 0) + dx;
    el.y1 = (Number(el.y1) || 0) + dy;
    el.x2 = (Number(el.x2) || 0) + dx;
    el.y2 = (Number(el.y2) || 0) + dy;
    syncConnectorBounds(el);
  }

  /**
   * Atualiza todas as pontas de conectores ligados a elementos da página.
   * Retorna a lista de conectores cujas coordenadas mudaram para atualização rápida do DOM.
   */
  function syncAllConnectors(page) {
    const p = page || pg();
    if (!p || !Array.isArray(p.elements)) return [];
    const byId = new Map();
    for (const el of p.elements) byId.set(el.id, el);

    const updated = [];
    for (const el of p.elements) {
      if (el.type !== 'connector') continue;
      let changed = false;

      if (el.startAnchor) {
        const target = byId.get(el.startAnchor.elId);
        if (!target || target.type === 'connector') {
          el.startAnchor = null;
          changed = true;
        } else if (App.geom?.getAnchorPoint) {
          const pt = App.geom.getAnchorPoint(target, el.startAnchor.side);
          if (pt && (Math.abs(el.x1 - pt.x) > 0.05 || Math.abs(el.y1 - pt.y) > 0.05)) {
            el.x1 = pt.x;
            el.y1 = pt.y;
            changed = true;
          }
        }
      }

      if (el.endAnchor) {
        const target = byId.get(el.endAnchor.elId);
        if (!target || target.type === 'connector') {
          el.endAnchor = null;
          changed = true;
        } else if (App.geom?.getAnchorPoint) {
          const pt = App.geom.getAnchorPoint(target, el.endAnchor.side);
          if (pt && (Math.abs(el.x2 - pt.x) > 0.05 || Math.abs(el.y2 - pt.y) > 0.05)) {
            el.x2 = pt.x;
            el.y2 = pt.y;
            changed = true;
          }
        }
      }

      if (changed) {
        syncConnectorBounds(el);
        updated.push(el);
      }
    }
    return updated;
  }

  function remapConnectorAnchors(elements, idMap) {
    for (const el of elements || []) {
      if (el.type !== 'connector') continue;
      if (el.startAnchor) {
        if (idMap && idMap[el.startAnchor.elId]) {
          el.startAnchor = { elId: idMap[el.startAnchor.elId], side: el.startAnchor.side };
        } else {
          el.startAnchor = null;
        }
      }
      if (el.endAnchor) {
        if (idMap && idMap[el.endAnchor.elId]) {
          el.endAnchor = { elId: idMap[el.endAnchor.elId], side: el.endAnchor.side };
        } else {
          el.endAnchor = null;
        }
      }
    }
  }

  const connectorModel = {
    sanitizeAnchor,
    syncBounds: syncConnectorBounds,
    moveBy: moveConnectorBy,
    syncAll: syncAllConnectors,
    remapAnchors: remapConnectorAnchors,
  };

  App.connector = connectorModel;

  App._mod['model/connector-model'] = {
    connectorModel,
    sanitizeAnchor,
    syncConnectorBounds,
    moveConnectorBy,
    syncAllConnectors,
    remapConnectorAnchors,
  };
})();
