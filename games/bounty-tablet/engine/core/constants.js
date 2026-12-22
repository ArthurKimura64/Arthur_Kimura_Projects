// Contratos e enumeradores centrais do motor simétrico (PvP + PvBot)

export const MATCH_MODE = {
  SOLO: 'SOLO',
  MULTIPLAYER: 'MULTIPLAYER',
};

export const BOT_DIFFICULTY = {
  NORMAL: 'NORMAL',
  HARD: 'HARD',
  VETERAN: 'VETERAN',
};

export const MATCH_STATUS = {
  RUNNING: 'RUNNING',
  FINISHED: 'FINISHED',
};

export const TEAM_STATUS = {
  ACTIVE: 'ACTIVE',
  EXTRACTING: 'EXTRACTING',
  RECOVERING: 'RECOVERING',
};

export const HUNTER_STATUS = {
  IDLE: 'IDLE',
  STATIONED: 'STATIONED',
  BUSY: 'BUSY',
  INJURED: 'INJURED',
};

export const SCAN_STATUS = {
  UNKNOWN: 'UNKNOWN',
  NEGATIVE: 'NEGATIVE',
  RESIDUAL: 'RESIDUAL',
  CONFIRMED: 'CONFIRMED',
};

export const TASK_TYPE = {
  CAPTURE: 'CAPTURE',
  SCAN: 'SCAN',
  PREP: 'PREP',
};

export const SIEGE_STATUS = {
  ACTIVE: 'ACTIVE',
  RESOLVED: 'RESOLVED',
  CANCELLED: 'CANCELLED',
};

export const HACK_STATUS = {
  IN_PROGRESS: 'IN_PROGRESS',
  SUCCEEDED: 'SUCCEEDED',
  BLOCKED: 'BLOCKED',
};

export const LOG_SCOPE = {
  GLOBAL: 'GLOBAL',
  TEAM: 'TEAM',
};

// Contrato único de ações aceitas por dispatchAction({ state, actorTeamId, action, config, world })
// Tanto o modo Solo quanto POST /api/bounty/action usam exatamente estes tipos.
export const ACTION_TYPES = {
  // Etapa 1A — Equipe, Roster e Equipamentos
  HIRE_HUNTER_OFFER: 'HIRE_HUNTER_OFFER',
  PROMOTE_HUNTER: 'PROMOTE_HUNTER',
  DISMISS_HUNTER: 'DISMISS_HUNTER',
  HEAL_HUNTER: 'HEAL_HUNTER',
  BUY_CONSUMABLE: 'BUY_CONSUMABLE',
  BUY_UPGRADE: 'BUY_UPGRADE',

  // Etapa 1B — Mapa Simétrico, Cercos, Tesouro e Contratos
  CAPTURE_NEUTRAL: 'CAPTURE_NEUTRAL',
  REINFORCE_SECTOR: 'REINFORCE_SECTOR',
  RECALL_HUNTER: 'RECALL_HUNTER',
  START_SECTOR_SIEGE: 'START_SECTOR_SIEGE',
  INSTALL_MINER: 'INSTALL_MINER',
  APPLY_SHIELD: 'APPLY_SHIELD',
  USE_BREACH_CHARGE: 'USE_BREACH_CHARGE',
  SCAN_SECTOR: 'SCAN_SECTOR',
  LOCK_TREASURE: 'LOCK_TREASURE',
  START_PREP: 'START_PREP',
  START_EXTRACTION: 'START_EXTRACTION',
  CLAIM_REQUEST: 'CLAIM_REQUEST',

  // Etapa 1C — Hackers Simétricos e Minigames em 2 Eixos
  HIRE_HACKER_OFFER: 'HIRE_HACKER_OFFER',
  MODAL_ANSWER: 'MODAL_ANSWER',
  USE_AUTO_PURGE: 'USE_AUTO_PURGE',
};
