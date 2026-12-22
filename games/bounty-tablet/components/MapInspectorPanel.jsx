'use client';

import {
  ACTION_TYPES,
  TEAM_STATUS,
  SCAN_STATUS,
  TASK_TYPE,
} from '../engine/core/constants.js';
import { memo } from 'react';
import ui from './fieldDeck.module.css';

function MapInspectorPanel({
  context,
  vault,
  sectorInfo,
  squad,
  handlers,
  onCloseMobile = null,
}) {
  const {
    me,
    config,
    isRecovering,
    myTasks,
    contractsOnSelected,
    neighborObjects,
    reasons,
    primaryOwnAction,
    districtSynergies = null,
  } = context;
  const {
    clues,
    suspectList,
    treasureSector,
    ownsTreasure,
    allPrepsDone,
    vaultStep,
  } = vault;
  const {
    sector,
    tierInfo,
    tierColor,
    zoneLabel,
    isNeutral,
    isEnemySector,
    isMySector,
    isFrontier = false,
    siegePreview,
    incomingSiegeHere,
    activeSiegesHere = [],
    mySiegeHere = null,
    ownerColor,
    ownerLabel,
  } = sectorInfo;
  const {
    idleHunters,
    injuredHunters,
    stationedHere,
    selectedSquad,
    selectedPower,
    chosenHunters,
    firstIdle,
  } = squad;
  const {
    sendAction,
    selectSector,
    toggleHunter,
    applyAutoSelect,
    clearSelection,
    onOpenTab,
  } = handlers;
  const neutralCost = config.territory.neutralCaptureCost;
  const siegeCost = config.territory.rivalInvasionCost;
  const scanCost = config.territory.scanCost;
  const lockCost = me.lockCost ?? config.treasure.lockCost;
  const activeSynergies = districtSynergies?.activeZones || [];

  const myTaskHere = myTasks.find((t) => t.sectorId === sector.id);
  const taskProgressPct = myTaskHere
    ? Math.round(((myTaskHere.totalSeconds - myTaskHere.remaining) / Math.max(1, myTaskHere.totalSeconds)) * 100)
    : 0;

  return (
    <div className="divide-y divide-[#252b24] flex flex-col">
      {/* 01 // OPERAÇÃO TESOURO MAIOR (Stepper 4 passos semântico) */}
      <section aria-labelledby="vault-op-heading" className="p-3 space-y-2 bg-[#0c0f0c]">
        <header className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-[0.14em]">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 id="vault-op-heading" className="text-[#eab042] font-bold">TESOURO MAIOR</h2>
            {me.isPioneer && (
              <span
                title={`Bônus de Pioneiro: -$${config.treasure?.pioneerLockDiscount ?? 60} ao travar o cofre`}
                className="px-1 py-0.5 bg-[#132416] border border-[#62c370] text-[#7cd489] text-[8.5px] font-black shrink-0"
              >
                ★ PIONEIRO
              </span>
            )}
          </div>
          {treasureSector && (
            <button
              type="button"
              onClick={() => {
                selectSector(treasureSector.id, { center: true });
                onCloseMobile?.();
              }}
              className="text-[#f2958d] hover:underline font-bold cursor-pointer touch-manipulation"
            >
              ★ {treasureSector.name.toUpperCase()}
            </button>
          )}
        </header>

        <ol aria-label="Etapas do Tesouro Maior" className="grid grid-cols-4 gap-1 text-[9px] font-mono font-bold text-center">
          {[
            [1, '1.ACHAR'],
            [2, '2.TRAVAR'],
            [3, `3.PREP ${me.completedPreps.length}/3`],
            [4, '4.EXTRAIR'],
          ].map(([n, label]) => (
            <li
              key={n}
              aria-current={vaultStep === n ? 'step' : undefined}
              className={`py-1 border ${
                vaultStep > n
                  ? 'bg-[#132416] border-[#43824d] text-[#7cd489]'
                  : vaultStep === n
                  ? 'bg-[#29200b] border-[#eab042] text-[#f5c45e]'
                  : 'bg-[#0b0d0b] border-[#1f241f] text-[#788274]'
              }`}
            >
              {label}
            </li>
          ))}
        </ol>

        {!me.treasureFound && (
          <div className="space-y-1.5 text-[10.5px] font-mono">
            <dl className="flex justify-between text-[#9ca698]">
              <div className="flex gap-1"><dt>SCAN:</dt><dd className="text-[#dfd9cb] font-bold">{clues.scannedCount}</dd></div>
              <div className="flex gap-1"><dt>SINAIS:</dt><dd className="text-[#eab042] font-bold">{clues.residual.length}</dd></div>
              <div className="flex gap-1"><dt>DESC.:</dt><dd className="text-[#8b9687] font-bold">{clues.ruledOutIds.size}</dd></div>
            </dl>
            {suspectList.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {suspectList.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      selectSector(s.id, { center: true });
                      onCloseMobile?.();
                    }}
                    className="min-h-[32px] lg:min-h-0 px-2 py-0.5 bg-[#2e230b] hover:bg-[#3f300f] border border-[#eab042]/70 text-[#f5c45e] text-[10px] font-bold cursor-pointer touch-manipulation"
                  >
                    ? {s.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {me.treasureFound && !me.treasureLocked && (
          <button
            type="button"
            disabled={isRecovering || !ownsTreasure || me.credits < lockCost}
            onClick={() => sendAction(ACTION_TYPES.LOCK_TREASURE)}
            className={`${ui.cutBtn} w-full min-h-[44px] lg:min-h-[36px] py-2 text-xs font-mono font-black uppercase bg-[#de5246] hover:bg-[#eb6357] disabled:bg-[#1e231e] disabled:text-[#7c8778] text-[#090b09] cursor-pointer disabled:cursor-not-allowed`}
          >
            {!ownsTreasure
              ? `CONTROLE ${treasureSector?.name?.toUpperCase()} P/ TRAVAR`
              : me.credits < lockCost
              ? `TRAVAR COFRE ($${lockCost} • FALTA $${lockCost - me.credits})`
              : `TRAVAR COFRE ($${lockCost}${me.isPioneer ? ' • PIONEIRO' : ''})`}
          </button>
        )}

        {me.treasureLocked && !allPrepsDone && (
          <div className="space-y-1.5">
            {!ownsTreasure && (
              <p role="status" className="text-[10.5px] font-mono font-bold text-[#f2958d]">
                ! RETOMAR {treasureSector?.name?.toUpperCase()} PARA PREPARAR
              </p>
            )}
            <ul className="space-y-1">
              {config.treasure.prepTasks.map((p) => {
                const done = me.completedPreps.includes(p.id);
                const running = myTasks.find((t) => t.type === TASK_TYPE.PREP && t.prepId === p.id);
                const disabled = isRecovering || Boolean(running) || !firstIdle || !ownsTreasure || me.credits < p.cost;
                return (
                  <li key={p.id} className="flex items-center justify-between gap-2 bg-[#111411] border border-[#252b24] px-2.5 py-1.5 text-xs">
                    <span className={done ? 'text-[#62c370] line-through' : 'text-[#dfd9cb]'}>{p.name}</span>
                    {done ? (
                      <span className="text-[10px] font-mono font-bold text-[#62c370]">[OK]</span>
                    ) : (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => sendAction(ACTION_TYPES.START_PREP, { prepId: p.id, hunterId: firstIdle.id })}
                        className="min-h-[34px] lg:min-h-[26px] px-2.5 py-0.5 bg-[#eab042] hover:bg-[#f5c45e] disabled:bg-[#1f241f] disabled:text-[#788274] text-[#090b09] font-mono font-bold text-[10.5px] cursor-pointer disabled:cursor-not-allowed touch-manipulation"
                      >
                        {running ? `${running.remaining}s` : !firstIdle ? 'SEM BASE' : `$${p.cost}`}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {me.treasureLocked && allPrepsDone && (
          me.status === TEAM_STATUS.EXTRACTING ? (
            <output className="block text-center text-lg sm:text-xl font-mono font-black text-[#eab042] py-1.5 bg-[#231b0a] border border-[#eab042] tabular-nums">
              EXTRAINDO // {me.extractingRemaining}s
            </output>
          ) : (
            <button
              type="button"
              disabled={isRecovering || !ownsTreasure || me.credits < config.treasure.extractionCost}
              onClick={() => sendAction(ACTION_TYPES.START_EXTRACTION)}
              className={`${ui.cutBtn} w-full min-h-[44px] lg:min-h-[36px] py-2 text-xs font-mono font-black uppercase bg-[#62c370] hover:bg-[#77d484] disabled:bg-[#1e231e] disabled:text-[#7c8778] text-[#090b09] cursor-pointer disabled:cursor-not-allowed`}
            >
              {!ownsTreasure
                ? 'EXIGE CONTROLE DO TESOURO'
                : me.credits < config.treasure.extractionCost
                ? `EXTRAIR ($${config.treasure.extractionCost} • FALTA $${config.treasure.extractionCost - me.credits})`
                : `INICIAR EXTRAÇÃO ($${config.treasure.extractionCost})`}
            </button>
          )
        )}
      </section>

      {/* 02 // SETOR SELECIONADO */}
      <section aria-labelledby="selected-sector-heading" className="p-3 space-y-2.5 flex-1">
        <header className="space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="block text-[9.5px] font-mono uppercase tracking-[0.14em] text-[#8b9687]">
                {zoneLabel}
              </span>
              <h2 id="selected-sector-heading" className="text-base font-black text-[#f0eadc] leading-tight">
                {sector.name}
              </h2>
              <p className="text-[10.5px] font-mono" style={{ color: tierColor }}>
                NÍV.{sector.tier} {tierInfo.label.toUpperCase()} • +${tierInfo.minerIncome}/s
              </p>
            </div>
            <span
              className="text-[10px] font-mono font-black px-2 py-0.5 border shrink-0"
              style={{
                borderColor: ownerColor(sector.ownerTeamId),
                color: sector.ownerTeamId ? ownerColor(sector.ownerTeamId) : '#9ca698',
              }}
            >
              {ownerLabel(sector.ownerTeamId)}
            </span>
          </div>

          {myTaskHere && (
            <div className="bg-[#141914] border border-[#eab042]/60 px-2.5 py-1.5 space-y-1 font-mono text-[10.5px]">
              <div className="flex items-center justify-between text-[#f5c45e]">
                <span className="font-bold">{myTaskHere.label.toUpperCase()}</span>
                <time className="font-black tabular-nums">{myTaskHere.remaining}s</time>
              </div>
              <progress
                value={myTaskHere.totalSeconds - myTaskHere.remaining}
                max={Math.max(1, myTaskHere.totalSeconds)}
                aria-label={`${myTaskHere.label}: restam ${myTaskHere.remaining} segundos`}
                className="sr-only"
              />
              <div aria-hidden="true" className="w-full h-1.5 bg-[#0a0c0a]">
                <div className="h-full bg-[#eab042]" style={{ width: `${Math.max(8, taskProgressPct)}%` }} />
              </div>
            </div>
          )}

          {contractsOnSelected.length > 0 && (
            <p className="bg-[#231d0c] border border-[#eab042]/60 px-2 py-1 text-[10.5px] font-mono text-[#f5c45e]">
              ◈ CONTRATO ATIVO: <strong>{contractsOnSelected[0].title}</strong> (+${contractsOnSelected[0].reward})
            </p>
          )}

          {(sector.minerDisabledSeconds || 0) > 0 && (
            <p role="status" className="bg-[#261413] border border-[#de5246]/70 px-2 py-1 text-[10.5px] font-mono text-[#f2958d]">
              × MINERADOR SABOTADO POR BRECHA (<time className="tabular-nums">{sector.minerDisabledSeconds}s</time>)
            </p>
          )}

          {activeSiegesHere.length > 0 && (
            <div
              role={incomingSiegeHere ? 'alert' : 'status'}
              className={`border px-2.5 py-2 text-[11px] font-mono space-y-1.5 ${
                incomingSiegeHere
                  ? 'bg-[#2a1110] border-[#de5246] text-[#f2958d]'
                  : 'bg-[#22160d] border-[#d97f42] text-[#f0a56b]'
              }`}
            >
              <div className="font-black flex items-center justify-between gap-2">
                <span>
                  {activeSiegesHere.length >= 2
                    ? `⚔ DISPUTA MÚLTIPLA (${activeSiegesHere.length} INVASORES)`
                    : incomingSiegeHere
                    ? `! CERCO DE ${incomingSiegeHere.attackerCodename.toUpperCase()}`
                    : `⚔ CERCO EM CURSO`}
                </span>
                <span className="text-[10px] text-[#ece6d8] tabular-nums">DEF P{sector.garrisonPower}</span>
              </div>

              <ul className="space-y-1">
                {[...activeSiegesHere]
                  .sort((a, b) => a.remaining - b.remaining)
                  .map((sg) => {
                    const isMineAtk = sg.attackerTeamId === me.teamId;
                    const sgPct = Math.round(
                      ((sg.totalSeconds - sg.remaining) / Math.max(1, sg.totalSeconds)) * 100
                    );
                    return (
                      <li key={sg.id} className="bg-[#120b0b]/90 border border-[#3d2220] px-2 py-1 space-y-1">
                        <div className="flex items-center justify-between gap-1.5 text-[10px]">
                          <span className="flex items-center gap-1.5 min-w-0 font-bold text-[#ece6d8]">
                            <span
                              aria-hidden="true"
                              className="w-2 h-2 inline-block shrink-0"
                              style={{ backgroundColor: sg.attackerColor || '#de5246' }}
                            />
                            <span className="truncate">
                              {sg.attackerCodename.toUpperCase()}
                              {isMineAtk ? ' (VOCÊ)' : ''}
                            </span>
                            <span className="text-[#eab042] shrink-0">P{sg.attackerPower}</span>
                            {(sg.reclashCount || 0) > 0 && (
                              <span className="px-1 bg-[#d97f42] text-[#090b09] text-[8.5px] font-black shrink-0">
                                DESEMPATE
                              </span>
                            )}
                          </span>
                          <time className="font-black text-[#f2958d] tabular-nums shrink-0">{sg.remaining}s</time>
                        </div>
                        <div aria-hidden="true" className="w-full h-1 bg-[#1e1515]">
                          <div
                            className="h-full bg-[#de5246]"
                            style={{ width: `${Math.max(8, sgPct)}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
              </ul>

              <p className="text-[10px] text-[#e0bfbc]">
                {incomingSiegeHere
                  ? `Reforce até ${config.match.maxSectorGarrison}/${config.match.maxSectorGarrison} ou promova agora para dificultar a Trava!`
                  : mySiegeHere
                  ? 'Modelo B: se outro invasor assumir antes com guarnição mais forte, entra em Desempate.'
                  : 'Disputa aberta: você também pode entrar no cerco simultaneamente.'}
              </p>
            </div>
          )}
        </header>

        {/* CONTEXTO A: NEUTRO */}
        {isNeutral && (
          <div className="space-y-1.5">
            {isFrontier && (
              <p className="text-[10px] font-mono text-[#7cd489] bg-[#101e13] border border-[#34593b] px-2 py-1">
                ◆ FRONTEIRA: captura neutra -{config.territory?.frontierCaptureTimeBonusSeconds ?? 1}s mais rápida.
              </p>
            )}
            <button
              type="button"
              disabled={Boolean(reasons.capture)}
              onClick={() => sendAction(ACTION_TYPES.CAPTURE_NEUTRAL, { sectorId: sector.id, hunterId: firstIdle.id })}
              className={`${ui.cutBtn} w-full min-h-[44px] lg:min-h-[38px] py-2.5 text-xs font-mono font-black uppercase tracking-wider bg-[#62c370] hover:bg-[#77d484] disabled:bg-[#1e231e] disabled:text-[#7c8778] text-[#090b09] cursor-pointer disabled:cursor-not-allowed`}
            >
              {reasons.capture || `DOMINAR COM ${firstIdle.name} ($${neutralCost})`}
            </button>
          </div>
        )}

        {/* CONTEXTO B: INIMIGO */}
        {isEnemySector && (
          <div className="space-y-2 bg-[#1a1010] border border-[#5c2824] p-2.5">
            <div className="flex justify-between text-xs font-mono">
              <span className="text-[#c5c0b4]">
                GUARNIÇÃO ({sector.garrisonCount ?? 1}/{config.match.maxSectorGarrison})
              </span>
              <strong className="text-[#f2958d]">
                {sector.garrisonTopRank} [PODER {sector.garrisonPower}]
              </strong>
            </div>

            {siegePreview && (
              <dl className="grid grid-cols-2 gap-1.5 text-[10px] font-mono bg-[#110b0b] border border-[#3d1c19] p-2">
                <div>
                  <dt className="text-[#959f90]">EIXO A // TRAVA</dt>
                  <dd className="text-[#eab042] font-black">
                    {siegePreview.lockLabel.toUpperCase()} [N{siegePreview.lockLevel}/8]
                    {siegePreview.lockDowngrade > 0 && siegePreview.baseLockLevel && (
                      <span className="block text-[9px] text-[#7cd489] font-bold">
                        ↓ Rebaixada de N{siegePreview.baseLockLevel}
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#959f90]">EIXO B // MARGEM</dt>
                  <dd
                    className={`font-black ${
                      siegePreview.supremacySteps > 0 || siegePreview.forgivenMistakes > 0
                        ? 'text-[#8be097]'
                        : siegePreview.timeDelta < 0
                        ? 'text-[#f2958d]'
                        : 'text-[#62c370]'
                    }`}
                  >
                    {siegePreview.marginLabel.toUpperCase()} ({siegePreview.timeDelta >= 0 ? `+${siegePreview.timeDelta}s` : `${siegePreview.timeDelta}s`})
                    {siegePreview.supremacySteps > 0 && (
                      <span className="block text-[9px] text-[#eab042] font-bold">
                        ★ SUPREMACIA (+{siegePreview.supremacyTimeBonus}s)
                      </span>
                    )}
                  </dd>
                </div>
                <div className="col-span-2 text-[#b4bdb0] border-t border-[#291514] pt-1 space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span>
                      Janela: <strong className="text-[#ece6d8]">{siegePreview.timeRange}</strong> • Erro: <strong className="text-[#f2958d]">-{siegePreview.wrongPenalty}s</strong>
                    </span>
                    {siegePreview.forgivenMistakes > 0 && (
                      <span className="px-1.5 py-0.5 bg-[#11261a] border border-[#62c370] text-[#8be097] text-[9px] font-black">
                        🛡 1º ERRO LIVRE
                      </span>
                    )}
                  </div>
                  {siegePreview.modifiers?.length > 0 && (
                    <div className="text-[9.5px] text-[#eab042]">
                      Modificadores: {siegePreview.modifiers.join(' • ')}
                    </div>
                  )}
                </div>
              </dl>
            )}

            <button
              type="button"
              disabled={Boolean(reasons.siege)}
              onClick={() => {
                sendAction(ACTION_TYPES.START_SECTOR_SIEGE, {
                  sectorId: sector.id,
                  hunterIds: selectedSquad.map((h) => h.id),
                });
                onCloseMobile?.();
              }}
              className={`${ui.cutBtn} w-full min-h-[44px] lg:min-h-[38px] py-2.5 text-xs font-mono font-black uppercase tracking-wider bg-[#de5246] hover:bg-[#eb6357] disabled:bg-[#1e231e] disabled:text-[#7c8778] text-[#090b09] cursor-pointer disabled:cursor-not-allowed`}
            >
              {reasons.siege || `INVADIR (P${selectedPower} vs P${sector.garrisonPower}) • $${siegeCost}`}
            </button>

            <button
              type="button"
              disabled={Boolean(reasons.breach)}
              onClick={() => sendAction(ACTION_TYPES.USE_BREACH_CHARGE, { sectorId: sector.id })}
              className={`${ui.cutBtn} w-full min-h-[40px] lg:min-h-[34px] py-1.5 text-[11px] font-mono font-black uppercase cursor-pointer disabled:cursor-not-allowed ${
                !reasons.breach && sector.shieldSeconds > 0
                  ? 'bg-[#d97f42] hover:bg-[#ea9255] text-[#090b09]'
                  : 'bg-[#17120e] hover:border-[#d97f42] border border-[#4a3221] text-[#f0a56b] disabled:bg-[#181b18] disabled:text-[#788274] disabled:border-[#252b24]'
              }`}
            >
              {reasons.breach ||
                (sector.shieldSeconds > 0
                  ? `⚡ ESTOURAR ESCUDO (${me.inventory.breach_charge || 0} BRECHA)`
                  : `⚡ DESLIGAR MINERADOR 30s (${me.inventory.breach_charge || 0} BRECHA)`)}
            </button>
          </div>
        )}

        {/* CONTEXTO C: SEU SETOR */}
        {isMySector && (
          <div className="space-y-2">
            <div className="bg-[#0c0e0c] border border-[#252b24] p-2 space-y-1.5">
              <div className="flex justify-between text-[10.5px] font-mono text-[#9ca698]">
                <span>GUARNIÇÃO ({stationedHere.length}/{config.match.maxSectorGarrison})</span>
                <strong className="text-[#62c370]">PODER {sector.garrisonPower}</strong>
              </div>

              <ul className="space-y-1">
                {stationedHere.map((h) => {
                  const nextRank = config.ranks[h.rank]?.nextRank;
                  const promoteCost = nextRank ? config.ranks[nextRank].promoteCost : null;
                  return (
                    <li key={h.id} className="flex items-center justify-between gap-1 text-xs font-mono bg-[#131713] px-2 py-1 border border-[#222821]">
                      <span className="truncate">
                        {h.name} <strong className="text-[#eab042]">[{h.rank}:{config.ranks[h.rank].power}]</strong>
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {promoteCost && (
                          <button
                            type="button"
                            disabled={isRecovering || me.credits < promoteCost}
                            title={`Promover para Rank ${nextRank} ($${promoteCost})`}
                            onClick={() => sendAction(ACTION_TYPES.PROMOTE_HUNTER, { hunterId: h.id })}
                            className="min-h-[32px] lg:min-h-[24px] px-2 py-0.5 bg-[#2a210d] hover:bg-[#eab042] hover:text-[#090b09] disabled:opacity-40 border border-[#eab042]/60 text-[#eab042] text-[10px] font-black cursor-pointer disabled:cursor-not-allowed touch-manipulation"
                          >
                            ↑{nextRank} ${promoteCost}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isRecovering}
                          onClick={() => sendAction(ACTION_TYPES.RECALL_HUNTER, { hunterId: h.id })}
                          className="min-h-[32px] lg:min-h-[24px] px-2 py-0.5 border border-[#5c2824] text-[#f2958d] hover:bg-[#de5246] hover:text-[#090b09] text-[10px] font-bold cursor-pointer touch-manipulation"
                        >
                          REC
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {stationedHere.length < config.match.maxSectorGarrison && firstIdle && (
                <button
                  type="button"
                  disabled={isRecovering}
                  onClick={() => sendAction(ACTION_TYPES.REINFORCE_SECTOR, { sectorId: sector.id, hunterId: firstIdle.id })}
                  className="w-full min-h-[38px] lg:min-h-[30px] py-1 border border-[#323a31] bg-[#141914] hover:border-[#eab042] text-[10.5px] font-mono font-bold text-[#eab042] cursor-pointer touch-manipulation"
                >
                  + REFORÇAR COM {firstIdle.name} [{firstIdle.rank}]
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              {!me.treasureFound && sector.scanStatus === SCAN_STATUS.UNKNOWN && (
                <button
                  type="button"
                  disabled={Boolean(reasons.scan)}
                  onClick={() => sendAction(ACTION_TYPES.SCAN_SECTOR, { sectorId: sector.id })}
                  className={`${ui.cutBtn} w-full min-h-[44px] lg:min-h-[36px] py-2 text-xs font-mono font-black uppercase cursor-pointer disabled:cursor-not-allowed ${
                    primaryOwnAction === 'SCAN'
                      ? 'bg-[#eab042] hover:bg-[#f5c45e] text-[#090b09] disabled:bg-[#1e231e] disabled:text-[#7c8778]'
                      : 'bg-[#141814] hover:border-[#eab042] border border-[#3a4238] text-[#eab042] disabled:text-[#788274] disabled:border-[#232922]'
                  }`}
                >
                  {reasons.scan ||
                    (clues.ruledOutIds.has(sector.id)
                      ? `VARRER MESMO ASSIM ($${scanCost})`
                      : `VARRER PISTA ($${scanCost})`)}
                </button>
              )}

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={Boolean(reasons.miner)}
                  onClick={() => sendAction(ACTION_TYPES.INSTALL_MINER, { sectorId: sector.id })}
                  className={`${ui.cutBtn} min-h-[44px] lg:min-h-[36px] py-2 px-1 text-[10.5px] font-mono font-black uppercase cursor-pointer disabled:cursor-not-allowed ${
                    primaryOwnAction === 'MINER'
                      ? 'bg-[#62c370] hover:bg-[#77d484] text-[#090b09] disabled:bg-[#1e231e] disabled:text-[#7c8778]'
                      : 'bg-[#131713] border border-[#2f382e] text-[#62c370] disabled:text-[#788274] disabled:border-[#222821]'
                  }`}
                >
                  {reasons.miner || `MINER ($${tierInfo.minerCost})`}
                </button>

                <button
                  type="button"
                  disabled={Boolean(reasons.shield)}
                  onClick={() => sendAction(ACTION_TYPES.APPLY_SHIELD, { sectorId: sector.id })}
                  className={`${ui.cutBtn} min-h-[44px] lg:min-h-[36px] py-2 px-1 text-[10.5px] font-mono font-black uppercase cursor-pointer disabled:cursor-not-allowed bg-[#131713] hover:border-[#53b0be] border border-[#2f382e] text-[#53b0be] disabled:text-[#788274] disabled:border-[#222821]`}
                >
                  {reasons.shield || `ESCUDO 20s (${me.inventory.sector_shield})`}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Navegador Rápido de Conexões Diretas */}
        {neighborObjects.length > 0 && (
          <nav aria-label="Conexões diretas do setor" className="pt-2 border-t border-[#1f251e] space-y-1.5">
            <h3 className="text-[9.5px] font-mono uppercase tracking-[0.12em] text-[#8b9687] font-bold">
              CONEXÕES DIRETAS ({neighborObjects.length})
            </h3>
            <ul className="flex flex-wrap gap-1.5">
              {neighborObjects.map((nb) => (
                <li key={nb.id}>
                  <button
                    type="button"
                    onClick={() => selectSector(nb.id, { center: true })}
                    className="min-h-[34px] lg:min-h-[26px] px-2 py-0.5 bg-[#0c0f0c] hover:border-[#eab042] border border-[#252c24] text-[10.5px] font-mono text-[#c5c0b4] flex items-center gap-1.5 cursor-pointer touch-manipulation"
                  >
                    <span aria-hidden="true" className="w-2 h-2 inline-block" style={{ backgroundColor: ownerColor(nb.ownerTeamId) }} />
                    <span>{nb.name}</span>
                    {clues.suspectIds.has(nb.id) && <strong className="text-[#eab042]">?</strong>}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </section>

      {activeSynergies.length > 0 && (
        <section aria-label="Sinergias de distrito ativas" className="px-3 py-2 bg-[#0c120d] space-y-1 font-mono">
          <h3 className="text-[9.5px] uppercase tracking-[0.12em] text-[#62c370] font-bold">
            SINERGIAS DE DISTRITO ({activeSynergies.length})
          </h3>
          <ul className="space-y-1 text-[10px]">
            {activeSynergies.map((dz) => (
              <li key={dz.zone} className="flex items-center justify-between gap-2 text-[#c8d4c5]">
                <strong className="text-[#8be097]">◆ {dz.shortLabel}</strong>
                <span className="truncate">{dz.effect}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 03 // BASE LIVRE + ENFERMARIA */}
      <section aria-labelledby="base-roster-heading" className="p-3 space-y-2 bg-[#0d100d]">
        <header className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.12em]">
          <h2 id="base-roster-heading" className="text-[#9ca698] font-bold">
            BASE LIVRE {selectedPower > 0 ? `[SEL: P${selectedPower}]` : ''}
          </h2>
          {idleHunters.length > 0 && (
            <div className="flex gap-2.5">
              <button type="button" onClick={applyAutoSelect} className="text-[#eab042] hover:underline font-bold cursor-pointer py-1">
                AUTO
              </button>
              <button type="button" onClick={clearSelection} className="text-[#959f90] hover:text-[#dfd9cb] cursor-pointer py-1">
                LIMPAR
              </button>
            </div>
          )}
        </header>

        {idleHunters.length === 0 ? (
          <p className="text-[11px] font-mono text-[#8b9687]">
            Base vazia. Recolha um caçador ou recrute em{' '}
            <button
              type="button"
              onClick={() => {
                onCloseMobile?.();
                onOpenTab('app');
              }}
              className="text-[#eab042] underline cursor-pointer"
            >
              [2] REDE
            </button>.
          </p>
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {idleHunters.map((h) => {
              const active = chosenHunters.includes(h.id);
              const nextRank = config.ranks[h.rank]?.nextRank;
              const pCost = nextRank ? config.ranks[nextRank].promoteCost : null;
              return (
                <li key={h.id} className="inline-flex items-stretch">
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleHunter(h.id)}
                    className={`min-h-[38px] lg:min-h-[30px] px-2.5 py-1 text-[11px] font-mono font-bold border cursor-pointer touch-manipulation ${
                      active
                        ? 'bg-[#eab042] border-[#f5c45e] text-[#090b09]'
                        : 'bg-[#121612] border-[#2c332b] text-[#c7c2b4] hover:border-[#7c8578]'
                    }`}
                  >
                    {h.name} [{h.rank}:{config.ranks[h.rank].power}]
                  </button>
                  {pCost && me.credits >= pCost && !isRecovering && (
                    <button
                      type="button"
                      aria-label={`Promover ${h.name} para Rank ${nextRank} por $${pCost}`}
                      title={`Promover ${h.name} para ${nextRank} ($${pCost})`}
                      onClick={() => sendAction(ACTION_TYPES.PROMOTE_HUNTER, { hunterId: h.id })}
                      className="min-w-[32px] px-1.5 bg-[#1b201b] hover:bg-[#62c370] hover:text-[#090b09] border-y border-r border-[#2c332b] text-[#62c370] font-mono text-xs font-black cursor-pointer touch-manipulation"
                    >
                      ↑
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {injuredHunters.length > 0 && (
          <div className="pt-2 border-t border-[#222821] space-y-1.5">
            <h3 className="text-[9.5px] font-mono text-[#f2958d] font-bold">
              ENFERMARIA ({injuredHunters.length})
            </h3>
            <ul className="flex flex-wrap gap-1.5">
              {injuredHunters.map((h) => (
                <li key={h.id} className="inline-flex items-center gap-1.5 px-2 py-1 bg-[#241110] border border-[#5c2824] text-[10.5px] font-mono text-[#f2958d]">
                  <span>{h.name} [{h.rank}] <time className="tabular-nums">{h.injuryTimer}s</time></span>
                  {(me.inventory.medkit || 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => sendAction(ACTION_TYPES.HEAL_HUNTER, { hunterId: h.id })}
                      className="min-h-[28px] px-1.5 bg-[#62c370] text-[#090b09] font-black text-[10px] cursor-pointer touch-manipulation"
                    >
                      +CURAR
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}

export default memo(MapInspectorPanel);
