'use client';

import { useEffect, useReducer, useState, useMemo, useCallback } from 'react';
import config from '../data/gameConfig.json';
import world from '../data/worldData.json';
import { buildUniqueEdges } from '../engine/utils';
import { getRivalView } from '../engine/rivals';
import {
  STATUS,
  matchReducer,
  getIdleHunters,
  getPlayerIncomeBreakdown,
  getProgressPercent,
  getObjective,
  isRequestReady,
} from '../engine/matchEngine';

export function useMatchEngine() {
  const [mounted, setMounted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [state, dispatch] = useReducer(matchReducer, null);

  useEffect(() => {
    dispatch({ type: 'RESET', payload: { rivalCount: config.match.defaultRivalCount }, config, world });
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || !state || paused) return;
    if (state.status === STATUS.WON || state.status === STATUS.LOST_RIVAL) return;
    const id = setInterval(() => dispatch({ type: 'TICK', config, world }), config.match.tickMs);
    return () => clearInterval(id);
  }, [mounted, paused, state?.status]);

  const act = useCallback((type, payload) => dispatch({ type, payload, config, world }), []);

  const edges = useMemo(() => (state ? buildUniqueEdges(state.sectors) : []), [state?.rivalCount, Boolean(state)]);

  const derived = state
    ? {
        idleHunters: getIdleHunters(state),
        ...getPlayerIncomeBreakdown(state, config),
        progressPercent: getProgressPercent(state, config),
        objective: getObjective(state, config),
        readyRequestsCount: state.requests.filter((r) => isRequestReady(r, state, config)).length,
        injuredCount: state.hunters.filter((h) => h.status === 'INJURED').length,
        rivalsView: state.rivals.map((r) => ({ rival: r, view: getRivalView({ rival: r, sectors: state.sectors, config }) })),
      }
    : null;

  return {
    ready: mounted && Boolean(state),
    paused,
    togglePause: () => setPaused((p) => !p),
    state,
    derived,
    edges,
    config,
    act,
  };
}
