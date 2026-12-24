'use client';

import { memo } from 'react';
import { ACTION_TYPES, TEAM_STATUS } from '../engine/core/constants.js';
import { getConsumableCost, getActiveDistrictSynergies } from '../engine/utils.js';
import ui from './fieldDeck.module.css';

const TAG_STYLE = {
  TEMPO:    'bg-[#192019] border-[#62c370]/60 text-[#62c370]',
  ECONOMIA: 'bg-[#241d0c] border-[#eab042]/60 text-[#eab042]',
  ATAQUE:   'bg-[#291312] border-[#de5246]/60 text-[#f2958d]',
  DEFESA:   'bg-[#112226] border-[#53b0be]/60 text-[#53b0be]',
  COUNTER:  'bg-[#2a1a0d] border-[#d97f42]/70 text-[#f0a56b]',
  CIBER:    'bg-[#211526] border-[#b483d9]/60 text-[#d3b0f0]',
};

function EquipmentTab({ view, config, sendAction, isActive: _isActive = true }) {
  const { me } = view;
  const isRecovering = me.status === TEAM_STATUS.RECOVERING;
  const synergies =
    me.districtSynergies ||
    getActiveDistrictSynergies({ sectorsMap: view.sectors, teamId: me.teamId, config });
  const consumableDiscount = synergies.consumableDiscountPercent || 0;
  const escalationStep = config.match?.consumableEscalationStepPercent ?? 30;

  const fw1 = config.upgrades.find((u) => u.id === 'firewall_1');
  const fw2 = config.upgrades.find((u) => u.id === 'firewall_2');
  const hasFw1 = me.upgrades.includes('firewall_1');
  const hasFw2 = me.upgrades.includes('firewall_2');
  const standaloneUpgrades = config.upgrades.filter((u) => u.id !== 'firewall_1' && u.id !== 'firewall_2');

  const activeFwCard = hasFw1 && fw2 ? fw2 : fw1;
  const fwMaxed = hasFw1 && hasFw2;

  return (
    <div className="space-y-3 sm:space-y-4 max-w-6xl mx-auto pb-2">
      {/* 01 // CONSUMÍVEIS TÁTICOS */}
      <section aria-labelledby="arsenal-consumables-heading" className={`${ui.bracketBox} p-3 sm:p-4 space-y-3`}>
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#252b24] pb-2">
          <div>
            <h2 id="arsenal-consumables-heading" className="text-xs font-mono font-black uppercase tracking-[0.14em] text-[#eab042]">
              01 // REQUISIÇÃO DE CAMPO (COUNTERPLAY PVP)
            </h2>
            <p className="text-[11px] font-mono text-[#959f90] mt-0.5">
              Itens de uso imediato sem RNG • Cada compra repetida do mesmo item sobe +{escalationStep}%.
              {consumableDiscount > 0 && (
                <strong className="text-[#62c370] ml-1.5">[SETOR SUL -{consumableDiscount}%]</strong>
              )}
            </p>
          </div>
          <span className="text-[11px] font-mono text-[#b4bdb0] border border-[#2a3129] bg-[#0c0e0c] px-2.5 py-1 tabular-nums">
            CRÉDITOS: <strong className="text-[#eab042]">${me.credits}</strong>
          </span>
        </header>

        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          {config.consumables.map((c) => {
            const stock = me.inventory[c.id] || 0;
            const purchasedCount = me.consumablePurchases?.[c.id] || 0;
            const liveCost = getConsumableCost({
              baseCost: c.cost,
              purchaseCount: purchasedCount,
              config,
              discountPercent: consumableDiscount,
            });
            const full = stock >= c.maxStack;
            const reason = isRecovering
              ? `CONGELADO (${me.recoverRemaining}s)`
              : full
              ? 'ESTOQUE CHEIO'
              : me.credits < liveCost
              ? `FALTA $${liveCost - me.credits} ($${liveCost})`
              : null;

            return (
              <li key={c.id}>
                <article className={`${ui.cutCard} h-full bg-[#0c0f0c] border border-[#2a3129] p-3.5 flex flex-col justify-between gap-3`}>
                  <div className="space-y-2">
                    <header className="flex items-center justify-between gap-2">
                      <span className={`px-1.5 py-0.5 border font-mono text-[9.5px] font-black ${TAG_STYLE[c.tag] || TAG_STYLE.TEMPO}`}>
                        {c.tag || 'CAMPO'}
                      </span>
                      <div className="flex items-center gap-1">
                        <meter
                          min={0}
                          max={c.maxStack}
                          value={stock}
                          aria-label={`Estoque de ${c.name}: ${stock} de ${c.maxStack}`}
                          className="sr-only"
                        />
                        <span aria-hidden="true" className="flex items-center gap-1">
                          {Array.from({ length: c.maxStack }, (_, i) => (
                            <span
                              key={i}
                              className={`w-2.5 h-2.5 border ${i < stock ? 'bg-[#eab042] border-[#eab042]' : 'border-[#3a4238]'}`}
                            />
                          ))}
                        </span>
                        <span className="text-[10.5px] font-mono text-[#9ca698] ml-0.5 tabular-nums">
                          {stock}/{c.maxStack}
                        </span>
                      </div>
                    </header>
                    <h3 className="text-sm font-bold text-[#ece6d8] leading-snug">{c.name}</h3>
                    <p className="text-xs text-[#aeb6aa] leading-relaxed">{c.desc}</p>
                    {(purchasedCount > 0 || consumableDiscount > 0) && (
                      <p className="text-[10px] font-mono text-[#9ca698] tabular-nums">
                        {purchasedCount > 0
                          ? `COMPRAS: ${purchasedCount} (+${purchasedCount * escalationStep}%)`
                          : `BASE $${c.cost}`}
                        {consumableDiscount > 0 && (
                          <span className="text-[#62c370] ml-1.5">• SUL -{consumableDiscount}%</span>
                        )}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={Boolean(reason)}
                    onClick={() => sendAction(ACTION_TYPES.BUY_CONSUMABLE, { itemId: c.id })}
                    className={`${ui.cutBtn} w-full min-h-[44px] lg:min-h-[36px] py-2 text-xs font-mono font-black uppercase bg-[#eab042] hover:bg-[#f5c45e] disabled:bg-[#1e231e] disabled:text-[#7c8778] text-[#090b09] cursor-pointer disabled:cursor-not-allowed`}
                  >
                    {reason || `REQUISITAR ($${liveCost})`}
                  </button>
                </article>
              </li>
            );
          })}
        </ul>
      </section>

      {/* 02 // DOUTRINAS & INFRAESTRUTURA */}
      <section aria-labelledby="arsenal-doctrines-heading" className={`${ui.bracketBox} p-3 sm:p-4 space-y-3`}>
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#252b24] pb-2">
          <div>
            <h2 id="arsenal-doctrines-heading" className="text-xs font-mono font-black uppercase tracking-[0.14em] text-[#62c370]">
              02 // DOUTRINA & INFRAESTRUTURA (100% DETERMINÍSTICO)
            </h2>
            <p className="text-[11px] font-mono text-[#959f90] mt-0.5">
              Zero bloqueio por sorte: cada melhoria altera tempos, saque, Lockdown e margem de minigame em PvP e PvBot.
            </p>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-mono text-[#9ca698]">
            <meter
              min={0}
              max={config.upgrades.length}
              value={me.upgrades.length}
              aria-label={`Doutrinas instaladas: ${me.upgrades.length} de ${config.upgrades.length}`}
              className="sr-only"
            />
            <span className="tabular-nums">
              INSTALADOS: <strong className="text-[#62c370]">{me.upgrades.length}/{config.upgrades.length}</strong>
            </span>
          </div>
        </header>

        <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
          {standaloneUpgrades.map((u) => {
            const owned = me.upgrades.includes(u.id);
            const reason = isRecovering
              ? `CONGELADO (${me.recoverRemaining}s)`
              : me.credits < u.cost
              ? `FALTA $${u.cost - me.credits} ($${u.cost})`
              : null;

            return (
              <li key={u.id}>
                <article
                  className={`${ui.cutCard} h-full border p-3.5 flex flex-col justify-between gap-3 ${
                    owned ? 'bg-[#111f14] border-[#43824d]' : 'bg-[#0c0f0c] border-[#2a3129]'
                  }`}
                >
                  <div className="space-y-2">
                    <header className="flex items-center justify-between gap-2">
                      <span className={`px-1.5 py-0.5 border font-mono text-[9.5px] font-black ${TAG_STYLE[u.category] || TAG_STYLE.TEMPO}`}>
                        {u.category || 'SISTEMA'}
                      </span>
                      {owned && <span className="text-[10px] font-mono font-black text-[#62c370]">[ATIVO]</span>}
                    </header>
                    <h3 className="text-sm font-bold text-[#ece6d8]">{u.name}</h3>
                    <p className="text-xs text-[#aeb6aa] leading-relaxed">{u.desc}</p>
                  </div>

                  {!owned && (
                    <button
                      type="button"
                      disabled={Boolean(reason)}
                      onClick={() => sendAction(ACTION_TYPES.BUY_UPGRADE, { upgradeId: u.id })}
                      className={`${ui.cutBtn} w-full min-h-[44px] lg:min-h-[36px] py-2 text-xs font-mono font-black uppercase bg-[#62c370] hover:bg-[#77d484] disabled:bg-[#1e231e] disabled:text-[#7c8778] text-[#090b09] cursor-pointer disabled:cursor-not-allowed`}
                    >
                      {reason || `INSTALAR ($${u.cost})`}
                    </button>
                  )}
                </article>
              </li>
            );
          })}

          {activeFwCard && (
            <li>
              <article
                className={`${ui.cutCard} h-full border p-3.5 flex flex-col justify-between gap-3 ${
                  fwMaxed
                    ? 'bg-[#111f14] border-[#43824d]'
                    : hasFw1
                    ? 'bg-[#17121c] border-[#b483d9]/60'
                    : 'bg-[#0c0f0c] border-[#2a3129]'
                }`}
              >
                <div className="space-y-2">
                  <header className="flex items-center justify-between gap-2">
                    <span className={`px-1.5 py-0.5 border font-mono text-[9.5px] font-black ${TAG_STYLE.CIBER}`}>
                      CIBER // NÍV.{me.firewallLevel}/2
                    </span>
                    {fwMaxed ? (
                      <span className="text-[10px] font-mono font-black text-[#62c370]">[MÁXIMO]</span>
                    ) : hasFw1 ? (
                      <span className="text-[10px] font-mono font-bold text-[#eab042]">NÍV.1 ATIVO</span>
                    ) : null}
                  </header>
                  <h3 className="text-sm font-bold text-[#ece6d8]">
                    {fwMaxed ? 'Firewall Determinístico Nív. 2' : activeFwCard.name}
                  </h3>
                  <p className="text-xs text-[#aeb6aa] leading-relaxed">{activeFwCard.desc}</p>
                </div>

                {!fwMaxed && (
                  <button
                    type="button"
                    disabled={isRecovering || me.credits < activeFwCard.cost}
                    onClick={() => sendAction(ACTION_TYPES.BUY_UPGRADE, { upgradeId: activeFwCard.id })}
                    className={`${ui.cutBtn} w-full min-h-[44px] lg:min-h-[36px] py-2 text-xs font-mono font-black uppercase bg-[#62c370] hover:bg-[#77d484] disabled:bg-[#1e231e] disabled:text-[#7c8778] text-[#090b09] cursor-pointer disabled:cursor-not-allowed`}
                  >
                    {isRecovering
                      ? `CONGELADO (${me.recoverRemaining}s)`
                      : me.credits < activeFwCard.cost
                      ? `FALTA $${activeFwCard.cost - me.credits} ($${activeFwCard.cost})`
                      : hasFw1
                      ? `EVOLUIR NÍV. 2 ($${activeFwCard.cost})`
                      : `INSTALAR NÍV. 1 ($${activeFwCard.cost})`}
                  </button>
                )}
              </article>
            </li>
          )}
        </ul>
      </section>
    </div>
  );
}

function areEquipmentPropsEqual(prev, next) {
  if (!prev.isActive && !next.isActive) return true;
  if (prev.isActive !== next.isActive) return false;
  if (prev.config !== next.config || prev.sendAction !== next.sendAction) return false;

  const pm = prev.view?.me;
  const nm = next.view?.me;
  if (!pm || !nm) return pm === nm;

  if (
    pm.credits !== nm.credits ||
    pm.status !== nm.status ||
    pm.recoverRemaining !== nm.recoverRemaining ||
    pm.firewallLevel !== nm.firewallLevel
  ) {
    return false;
  }

  const pi = pm.inventory || {};
  const ni = nm.inventory || {};
  if (
    (pi.medkit || 0) !== (ni.medkit || 0) ||
    (pi.sector_shield || 0) !== (ni.sector_shield || 0) ||
    (pi.breach_charge || 0) !== (ni.breach_charge || 0) ||
    (pi.auto_purge || 0) !== (ni.auto_purge || 0)
  ) {
    return false;
  }

  const pp = pm.consumablePurchases || {};
  const np = nm.consumablePurchases || {};
  if (
    (pp.medkit || 0) !== (np.medkit || 0) ||
    (pp.sector_shield || 0) !== (np.sector_shield || 0) ||
    (pp.breach_charge || 0) !== (np.breach_charge || 0) ||
    (pp.auto_purge || 0) !== (np.auto_purge || 0)
  ) {
    return false;
  }

  if (
    (pm.districtSynergies?.consumableDiscountPercent || 0) !==
    (nm.districtSynergies?.consumableDiscountPercent || 0)
  ) {
    return false;
  }

  const pu = pm.upgrades || [];
  const nu = nm.upgrades || [];
  if (pu.length !== nu.length) return false;
  for (let i = 0; i < pu.length; i += 1) {
    if (pu[i] !== nu[i]) return false;
  }

  return true;
}

export default memo(EquipmentTab, areEquipmentPropsEqual);
