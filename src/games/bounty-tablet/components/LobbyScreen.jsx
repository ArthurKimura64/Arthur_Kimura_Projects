'use client';

import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import world from '../data/worldData.json';
import {
  formatRoomCodeInput,
  getSectorCountForTeams,
  buildLobbySlots,
  getStartMatchValidation,
} from '../engine/adapters/lobbyHelpers.js';
import ui from './fieldDeck.module.css';

const BOT_DIFFICULTY_OPTIONS = [
  {
    id: 'NORMAL',
    label: 'NORMAL',
    short: 'Competente',
    desc: 'Ritmo humano em 1s: abertura otimizada, triangulação por bissecção, hacks cirúrgicos e defesa do Cofre.',
  },
  {
    id: 'HARD',
    label: 'DIFÍCIL',
    short: 'Competitivo',
    desc: 'Jogador experiente: combos de promoção pré-cerco, quebra de sinergias, bissecção rápida e Cofre blindado.',
  },
  {
    id: 'VETERAN',
    label: 'VETERANO',
    short: 'Torneio',
    desc: 'Nível torneio (100% simétrico): decisões determinísticas em 1s, combos de cerco, fortaleza total e pressão cirúrgica.',
  },
];

const TUTORIAL_HIGHLIGHTS = [
  '1. Capturar setores neutros e instalar Mineradores ($/s)',
  '2. Triangulação de Pistas (∅ Vazio / ▲ Sinal / ★ Tesouro)',
  '3. Rede Compartilhada, Contratos, Caçadores (C→S) e Hackers',
  '4. Arsenal PvP (Escudo 20s, Carga de Brecha, Purge e Doutrinas)',
  '5. Invasões em 2 Eixos (11 minigames) e Extração do Tesouro',
];

export default function LobbyScreen({
  auth,
  lobby,
  onStartSolo,
  onStartTutorial,
  onEnterRunningSession,
}) {
  const { configured, loading: authLoading, user, profile, signOut } = auth;
  const {
    openRooms,
    activeSession,
    session,
    loading: roomsLoading,
    busy,
    error,
    refreshRooms,
    createRoom,
    joinRoom,
    toggleReady,
    updateRoomSettings,
    leaveRoom,
    abandonActiveSession,
    startMatch,
    resumeActiveSession,
  } = lobby;

  // Navegação limpa em 3 visões separadas: 'hub' (menu limpo) | 'singleplayer' | 'multiplayer'
  const [hubView, setHubView] = useState('hub');
  const [soloRivals, setSoloRivals] = useState(3);
  const [soloDifficulty, setSoloDifficulty] = useState('NORMAL');
  const [newMaxPlayers, setNewMaxPlayers] = useState(4);
  const [newFillBots, setNewFillBots] = useState(true);
  const [newBotDifficulty, setNewBotDifficulty] = useState('NORMAL');
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirmAbandonRoomId, setConfirmAbandonRoomId] = useState(null);
  const copyTimerRef = useRef(null);
  const confirmAbandon = Boolean(
    activeSession?.room?.id && confirmAbandonRoomId === activeSession.room.id
  );
  const setConfirmAbandon = (next) => {
    setConfirmAbandonRoomId(next ? activeSession?.room?.id || null : null);
  };

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleConfirmAbandon = async () => {
    const fn = abandonActiveSession || (() => leaveRoom(activeSession?.room?.id));
    await fn();
    setConfirmAbandon(false);
  };

  const handleCopyCode = async (code) => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      }
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleJoinSubmit = async (e) => {
    e.preventDefault();
    const clean = formatRoomCodeInput(joinCode);
    if (clean.length !== 6) return;
    await joinRoom(clean);
  };

  // =========================================================================
  // TELA C: SALA DE ESPERA ONLINE (LOBBY MULTIPLAYER)
  // =========================================================================
  if (session?.room?.status === 'LOBBY') {
    const { room, players, myPlayer } = session;
    const isHost = Boolean(myPlayer?.isHost);
    const slots = buildLobbySlots({ room, players, botProfiles: world.rivals });
    const validation = getStartMatchValidation({ room, players, viewerUserId: user?.id });
    const sectorCount = getSectorCountForTeams(validation.totalTeams || room.maxPlayers);

    return (
      <section
        aria-labelledby="waiting-room-title"
        className={`${ui.chassis} w-full flex-1 flex flex-col min-h-[100dvh] sm:min-h-[calc(100dvh-0.75rem)] lg:min-h-[calc(100dvh-1rem)] overflow-hidden font-sans`}
      >
        <header className={`${ui.safeTop} bg-[#0c0e0c] border-b border-[#272d26] px-3 sm:px-4 pb-2.5 flex flex-wrap items-center justify-between gap-2.5 font-mono shrink-0`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <span aria-hidden="true" className={`${ui.ledPulse} w-2.5 h-2.5 inline-block bg-[#eab042] shrink-0`} />
            <h1 id="waiting-room-title" className="text-[#eab042] text-xs sm:text-sm font-black tracking-[0.14em] truncate">
              MERC-OS // SALA DE ESPERA
            </h1>
            <span className="hidden sm:inline text-[10.5px] text-[#9ca698]">
              MAPA: {sectorCount} SETORES
            </span>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={leaveRoom}
            className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 border border-[#5c2824] bg-[#211010] hover:bg-[#de5246] hover:text-[#090b09] text-[#f2958d] text-[11px] font-bold cursor-pointer disabled:opacity-50 touch-manipulation"
          >
            ← SAIR DA SALA
          </button>
        </header>

        <div className={`${ui.scrollThin} ${ui.safeBottom} flex-1 p-3 sm:p-4 md:p-6 overflow-y-auto flex flex-col items-center lg:justify-center`}>
          <div className="w-full max-w-4xl space-y-4 sm:space-y-5">
            <section aria-labelledby="room-code-label" className={`${ui.bracketBox} p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5`}>
              <div>
                <h2 id="room-code-label" className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#9ca698] font-bold">
                  CÓDIGO DE ACESSO DA OPERAÇÃO
                </h2>
                <p className="text-3xl sm:text-4xl font-mono font-black tracking-[0.26em] text-[#eab042] mt-1 select-all">
                  {room.code}
                </p>
                <p className="sm:hidden text-[10.5px] font-mono text-[#9ca698] mt-1">
                  MAPA: {sectorCount} SETORES
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyCode(room.code)}
                  className={`${ui.cutBtn} w-full sm:w-auto min-h-[44px] px-5 py-2.5 bg-[#1a201a] hover:bg-[#eab042] hover:text-[#090b09] border border-[#eab042]/70 text-[#eab042] font-mono text-xs font-black uppercase cursor-pointer`}
                >
                  {copied ? '✓ CÓDIGO COPIADO!' : 'COPIAR CÓDIGO'}
                </button>
                <output aria-live="polite" className="sr-only">
                  {copied ? `Código ${room.code} copiado para a área de transferência.` : ''}
                </output>
              </div>
            </section>

            <section aria-labelledby="squads-heading" className="space-y-2">
              <header className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#a6afa2]">
                <h2 id="squads-heading" className="font-bold">
                  ESQUADRÕES NA SALA ({validation.humanCount} HUMANO{validation.humanCount !== 1 ? 'S' : ''} + {validation.botCount} BOT{validation.botCount !== 1 ? 'S' : ''})
                </h2>
                <span className="tabular-nums">TOTAL: {validation.totalTeams} EQUIPES</span>
              </header>

              <ul className={`grid grid-cols-1 sm:grid-cols-2 ${slots.length >= 5 ? 'lg:grid-cols-3' : ''} gap-2.5 sm:gap-3`}>
                {slots.map((slot) => {
                  const isMe = Boolean(user?.id && slot.userId === user.id);
                  return (
                    <li
                      key={slot.teamId}
                      className={`${ui.cutCard} border p-3.5 flex items-center justify-between gap-3 ${
                        slot.kind === 'HUMAN'
                          ? 'bg-[#101610] border-[#344033]'
                          : slot.kind === 'BOT_PREVIEW' || slot.kind === 'BOT'
                          ? 'bg-[#131412] border-[#2d3028] border-dashed'
                          : 'bg-[#0b0d0b] border-[#222721] opacity-80'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-mono">
                          <span aria-hidden="true" className="w-3 h-3 shrink-0" style={{ backgroundColor: slot.color }} />
                          <strong className="text-sm text-[#f0eadc] truncate">{slot.codename}</strong>
                          {slot.isHost && (
                            <span className="px-1.5 py-0.5 bg-[#2a210d] border border-[#eab042] text-[#eab042] text-[9px] font-black shrink-0">
                              HOST
                            </span>
                          )}
                          {isMe && (
                            <span className="px-1.5 py-0.5 bg-[#122215] border border-[#62c370] text-[#62c370] text-[9px] font-black shrink-0">
                              VOCÊ
                            </span>
                          )}
                        </div>
                        <p className="text-[10.5px] font-mono text-[#959f90] mt-1">
                          {slot.teamId.toUpperCase()} {'//'} {slot.style}
                        </p>
                      </div>

                      <span
                        className={`px-2 py-1 font-mono text-[10px] font-black border shrink-0 ${
                          slot.kind === 'OPEN'
                            ? 'border-[#2c332b] text-[#8b9687]'
                            : slot.kind === 'BOT_PREVIEW' || slot.kind === 'BOT'
                            ? 'bg-[#1c1a12] border-[#eab042]/50 text-[#eab042]'
                            : slot.isReady
                            ? 'bg-[#122416] border-[#62c370] text-[#62c370]'
                            : 'bg-[#211a0f] border-[#d97f42] text-[#f0a56b]'
                        }`}
                      >
                        {slot.kind === 'OPEN'
                          ? 'LIVRE'
                          : slot.kind === 'BOT_PREVIEW' || slot.kind === 'BOT'
                          ? 'BOT AUTO'
                          : slot.isReady
                          ? '✓ PRONTO'
                          : 'AGUARDANDO'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section aria-label="Controles de início da sala" className={`${ui.bracketBox} p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3.5`}>
              {isHost ? (
                <menu className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 p-0 m-0 list-none font-mono text-xs">
                  <li className="flex items-center gap-1.5">
                    <span className="text-[10.5px] text-[#9ca698] mr-1">VAGAS:</span>
                    <div role="group" aria-label="Limite de vagas na sala" className="flex flex-wrap gap-1.5">
                      {[2, 3, 4, 5, 6].map((n) => (
                        <button
                          key={n}
                          type="button"
                          aria-pressed={room.maxPlayers === n}
                          disabled={busy || n < validation.humanCount}
                          onClick={() => updateRoomSettings({ maxPlayers: n, fillBots: room.fillBots })}
                          className={`min-w-[38px] min-h-[40px] sm:min-h-[34px] px-2.5 py-1 border font-bold cursor-pointer disabled:opacity-40 touch-manipulation ${
                            room.maxPlayers === n
                              ? 'bg-[#eab042] border-[#eab042] text-[#090b09]'
                              : 'bg-[#101310] border-[#2c332b] text-[#b4bdb0] hover:border-[#eab042]'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </li>

                  <li>
                    <button
                      type="button"
                      aria-pressed={room.fillBots}
                      disabled={busy}
                      onClick={() =>
                        updateRoomSettings({
                          maxPlayers: room.maxPlayers,
                          fillBots: !room.fillBots,
                          botDifficulty: room.botDifficulty || newBotDifficulty,
                        })
                      }
                      className={`w-full sm:w-auto min-h-[40px] sm:min-h-[34px] px-3 py-1.5 border text-[11px] font-bold cursor-pointer touch-manipulation ${
                        room.fillBots
                          ? 'bg-[#132416] border-[#62c370] text-[#7cd489]'
                          : 'bg-[#141714] border-[#3a4238] text-[#9ca698]'
                      }`}
                    >
                      BOTS NAS VAGAS: {room.fillBots ? 'ATIVADO' : 'DESATIVADO'}
                    </button>
                  </li>

                  {room.fillBots && (
                    <li className="flex items-center gap-1.5">
                      <span className="text-[10.5px] text-[#9ca698] mr-1">IA:</span>
                      <div role="group" aria-label="Dificuldade dos bots da sala" className="flex gap-1">
                        {BOT_DIFFICULTY_OPTIONS.map((opt) => {
                          const active = (room.botDifficulty || 'NORMAL') === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              aria-pressed={active}
                              disabled={busy}
                              title={opt.desc}
                              onClick={() => {
                                setNewBotDifficulty(opt.id);
                                updateRoomSettings({
                                  maxPlayers: room.maxPlayers,
                                  fillBots: room.fillBots,
                                  botDifficulty: opt.id,
                                });
                              }}
                              className={`min-h-[40px] sm:min-h-[34px] px-2 py-1 border text-[10.5px] font-bold cursor-pointer disabled:opacity-40 touch-manipulation ${
                                active
                                  ? 'bg-[#eab042] border-[#eab042] text-[#090b09]'
                                  : 'bg-[#101310] border-[#2c332b] text-[#b4bdb0] hover:border-[#eab042]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </li>
                  )}
                </menu>
              ) : (
                <p className="text-xs font-mono text-[#aeb6aa]">
                  Confirme <strong className="text-[#62c370]">PRONTO</strong> para o anfitrião liberar a partida.
                </p>
              )}

              <div className="flex items-center gap-2">
                {!isHost && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={toggleReady}
                    className={`${ui.cutBtn} w-full md:w-auto min-h-[48px] md:min-h-[42px] px-6 py-2.5 font-mono text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-50 ${
                      myPlayer?.isReady
                        ? 'bg-[#2a210d] border border-[#eab042] text-[#eab042]'
                        : 'bg-[#62c370] hover:bg-[#77d484] text-[#090b09]'
                    }`}
                  >
                    {myPlayer?.isReady ? 'CANCELAR PRONTO' : '✓ MARCAR PRONTO'}
                  </button>
                )}

                {isHost && (
                  <button
                    type="button"
                    disabled={busy || !validation.canStart}
                    onClick={startMatch}
                    className={`${ui.cutBtn} w-full md:w-auto min-h-[48px] md:min-h-[42px] px-6 py-2.5 bg-[#62c370] hover:bg-[#77d484] disabled:bg-[#1e231e] disabled:text-[#7c8778] text-[#090b09] font-mono text-xs font-black uppercase tracking-wider cursor-pointer disabled:cursor-not-allowed`}
                  >
                    {busy ? 'INICIANDO...' : validation.reason || 'INICIAR OPERAÇÃO ONLINE →'}
                  </button>
                )}
              </div>
            </section>

            {error && (
              <output role="alert" className="block text-xs font-mono p-3 bg-[#2a1110] border border-[#de5246] text-[#f2958d]">
                ! {error}
              </output>
            )}
          </div>
        </div>
      </section>
    );
  }

  // =========================================================================
  // CABEÇALHO COMPARTILHADO DO HUB & SUB-TELAS
  // =========================================================================
  const headerTitle =
    hubView === 'singleplayer'
      ? 'MERC-OS // SINGLEPLAYER'
      : hubView === 'multiplayer'
      ? 'MERC-OS // MULTIPLAYER'
      : 'MERC-OS // FIELD DECK';

  return (
    <section
      aria-labelledby="hub-main-title"
      className={`${ui.chassis} w-full flex-1 flex flex-col min-h-[100dvh] sm:min-h-[calc(100dvh-0.75rem)] lg:min-h-[calc(100dvh-1rem)] overflow-hidden font-sans`}
    >
      <header className={`${ui.safeTop} bg-[#0c0e0c] border-b border-[#272d26] px-3 sm:px-4 pb-2.5 flex flex-wrap items-center justify-between gap-2.5 font-mono shrink-0`}>
        <div className="flex items-center gap-2.5 min-w-0">
          {hubView !== 'hub' ? (
            <button
              type="button"
              onClick={() => setHubView('hub')}
              className="min-h-[36px] px-2.5 py-1 border border-[#3a4238] bg-[#121612] hover:border-[#eab042] text-[#eab042] text-[11px] font-black cursor-pointer touch-manipulation shrink-0"
            >
              ← MENU
            </button>
          ) : (
            <>
              <Link
                to="/jogos"
                className="min-h-[36px] inline-flex items-center px-2.5 py-1 border border-[#2c332b] bg-[#101310] hover:border-[#eab042] text-[#9ca698] hover:text-[#eab042] text-[11px] font-bold touch-manipulation shrink-0"
                title="Voltar para a Central de Jogos"
              >
                ← JOGOS
              </Link>
              <span aria-hidden="true" className={`${ui.ledPulse} w-2.5 h-2.5 inline-block bg-[#62c370] shrink-0`} />
            </>
          )}
          <h1 id="hub-main-title" className="text-[#eab042] text-xs sm:text-sm font-black tracking-[0.14em] truncate">
            {headerTitle}
          </h1>
        </div>

        <nav aria-label="Conta do operador" className="flex flex-wrap items-center gap-2 text-xs">
          {authLoading ? (
            <span role="status" className="text-[#9ca698] text-[11px]">VERIFICANDO...</span>
          ) : user ? (
            <>
              <span className="min-h-[36px] px-2.5 py-1 bg-[#121612] border border-[#2c332b] flex items-center gap-2 max-w-[160px] sm:max-w-none">
                <span aria-hidden="true" className="w-2.5 h-2.5 inline-block shrink-0" style={{ backgroundColor: profile?.avatar_color || '#62c370' }} />
                <strong className="text-[#f0eadc] truncate">{profile?.nickname || user.email}</strong>
              </span>
              <Link
                to="/jogos/login"
                className="min-h-[36px] inline-flex items-center px-2.5 py-1 border border-[#2c332b] bg-[#101310] hover:border-[#eab042] text-[#d5d0c3] text-[11px] font-bold touch-manipulation"
              >
                PERFIL
              </Link>
              <button
                type="button"
                onClick={signOut}
                className="min-h-[36px] px-2.5 py-1 border border-[#5c2824] bg-[#211010] hover:bg-[#de5246] hover:text-[#090b09] text-[#f2958d] text-[11px] font-bold cursor-pointer touch-manipulation"
              >
                SAIR
              </button>
            </>
          ) : (
            <Link
              to="/jogos/login"
              className={`${ui.cutBtn} min-h-[38px] inline-flex items-center px-3.5 py-1.5 bg-[#eab042] hover:bg-[#f5c45e] text-[#090b09] text-[11px] font-black uppercase`}
            >
              ENTRAR / CADASTRAR
            </Link>
          )}
        </nav>
      </header>

      {/* CORPO PRINCIPAL */}
      <div className={`${ui.scrollThin} ${ui.safeBottom} flex-1 p-4 sm:p-6 overflow-y-auto flex flex-col items-center justify-center`}>
        <div className="w-full max-w-4xl space-y-5">
          {/* Banner de Reconexão (sempre no topo quando há sala ativa) */}
          {activeSession?.room && (
            <aside
              aria-label="Reconectar à partida ativa"
              className="bg-[#112415] border border-[#62c370] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 font-mono"
            >
              <div>
                <span className="text-[10px] font-black text-[#62c370] uppercase tracking-widest block">
                  {activeSession.room.status === 'RUNNING' ? '★ PARTIDA ONLINE EM ANDAMENTO' : '★ SALA DE ESPERA ATIVA'}
                </span>
                <p className="text-xs text-[#ece6d8] mt-0.5">
                  Sala <strong className="text-[#eab042]">{activeSession.room.code}</strong> • Equipe{' '}
                  <strong>{activeSession.myPlayer?.codename}</strong> ({activeSession.players.length} no lobby)
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setConfirmAbandon(false);
                    if (activeSession.room.status === 'RUNNING') {
                      onEnterRunningSession(activeSession);
                    } else {
                      resumeActiveSession();
                    }
                  }}
                  className={`${ui.cutBtn} min-h-[44px] px-4 py-2 bg-[#62c370] hover:bg-[#77d484] disabled:opacity-50 text-[#090b09] text-xs font-black uppercase cursor-pointer`}
                >
                  {activeSession.room.status === 'RUNNING' ? 'RECONECTAR PARTIDA →' : 'VOLTAR À SALA →'}
                </button>

                {!confirmAbandon ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmAbandon(true)}
                    className="min-h-[44px] px-3 py-2 border border-[#5c2824] bg-[#211010] hover:bg-[#de5246] hover:text-[#090b09] text-[#f2958d] text-[11px] font-bold uppercase cursor-pointer disabled:opacity-50 touch-manipulation"
                  >
                    {activeSession.room.status === 'RUNNING' ? 'ABANDONAR' : 'SAIR'}
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleConfirmAbandon}
                      className="flex-1 sm:flex-none min-h-[44px] px-3 py-2 bg-[#de5246] hover:bg-[#eb6357] text-[#090b09] text-[10.5px] font-black uppercase cursor-pointer disabled:opacity-50 touch-manipulation"
                    >
                      {busy ? 'SAINDO...' : 'CONFIRMAR'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmAbandon(false)}
                      className="min-h-[44px] px-2.5 py-2 border border-[#3a4238] bg-[#101310] text-[#b4bdb0] text-[10.5px] font-bold uppercase cursor-pointer touch-manipulation"
                    >
                      CANCELAR
                    </button>
                  </div>
                )}
              </div>
            </aside>
          )}

          {/* =============================================================== */}
          {/* VISÃO 1: HUB PRINCIPAL LIMPO (APENAS 2 PARTES SEPARADAS)        */}
          {/* =============================================================== */}
          {hubView === 'hub' && (
            <div className="space-y-6">
              <div className="text-center space-y-1.5">
                <p className="text-[10.5px] font-mono uppercase tracking-[0.22em] text-[#959f90]">
                  SELECIONE O MODO DE OPERAÇÃO
                </p>
                <p className="text-xs sm:text-sm text-[#b4bdb0] max-w-xl mx-auto">
                  Localize, trave e extraia o Tesouro Maior antes das guildas rivais.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
                {/* PARTE 1: SINGLEPLAYER */}
                <article
                  aria-labelledby="hub-card-sp"
                  className={`${ui.bracketBox} p-5 sm:p-6 flex flex-col justify-between gap-6 hover:border-[#62c370]/70 transition`}
                >
                  <div className="space-y-2.5">
                    <span className="inline-block px-2 py-0.5 bg-[#132416] border border-[#62c370]/60 text-[#62c370] font-mono text-[10px] font-black tracking-[0.14em]">
                      01 // OFFLINE
                    </span>
                    <h2 id="hub-card-sp" className="text-xl sm:text-2xl font-mono font-black text-[#f0eadc]">
                      SINGLEPLAYER
                    </h2>
                    <p className="text-xs sm:text-sm text-[#aeb6aa] leading-relaxed">
                      Aprenda tudo no Tutorial Interativo guiado ou enfrente de 1 a 5 guildas de bots com pausa liberada e sem precisar de login.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setHubView('singleplayer')}
                    className={`${ui.cutBtn} w-full min-h-[48px] py-3 bg-[#62c370] hover:bg-[#77d484] text-[#090b09] font-mono text-xs font-black uppercase tracking-wider cursor-pointer`}
                  >
                    ABRIR SINGLEPLAYER →
                  </button>
                </article>

                {/* PARTE 2: MULTIPLAYER */}
                <article
                  aria-labelledby="hub-card-mp"
                  className={`${ui.bracketBox} p-5 sm:p-6 flex flex-col justify-between gap-6 hover:border-[#eab042]/70 transition`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-block px-2 py-0.5 bg-[#241d0c] border border-[#eab042]/60 text-[#eab042] font-mono text-[10px] font-black tracking-[0.14em]">
                        02 // ONLINE
                      </span>
                      {openRooms.length > 0 && (
                        <span className="px-2 py-0.5 bg-[#eab042] text-[#090b09] font-mono text-[10px] font-black">
                          {openRooms.length} SALA{openRooms.length > 1 ? 'S' : ''} ABERTA{openRooms.length > 1 ? 'S' : ''}
                        </span>
                      )}
                    </div>
                    <h2 id="hub-card-mp" className="text-xl sm:text-2xl font-mono font-black text-[#f0eadc]">
                      MULTIPLAYER
                    </h2>
                    <p className="text-xs sm:text-sm text-[#aeb6aa] leading-relaxed">
                      Crie uma sala com código de 6 letras ou entre em partidas PvP puras e mistas com Fog of War autoritativo em tempo real.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setHubView('multiplayer')}
                    className={`${ui.cutBtn} w-full min-h-[48px] py-3 bg-[#eab042] hover:bg-[#f5c45e] text-[#090b09] font-mono text-xs font-black uppercase tracking-wider cursor-pointer`}
                  >
                    ABRIR MULTIPLAYER →
                  </button>
                </article>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* VISÃO 2: SUB-TELA SINGLEPLAYER (TUTORIAL + SOLO VS BOTS)        */}
          {/* =============================================================== */}
          {hubView === 'singleplayer' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <article
                aria-labelledby="sp-tutorial-title"
                className={`${ui.bracketBox} p-4 sm:p-5 flex flex-col justify-between gap-5 border-[#62c370]/60 bg-[#0d150f]`}
              >
                <div className="space-y-3">
                  <header className="border-b border-[#253328] pb-2.5 flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-mono text-[#62c370] font-black tracking-[0.14em]">
                        TREINAMENTO // 10 LIÇÕES
                      </span>
                      <h2 id="sp-tutorial-title" className="text-lg font-mono font-black text-[#f0eadc] mt-0.5">
                        TUTORIAL INTERATIVO
                      </h2>
                    </div>
                    <span className="px-2 py-0.5 bg-[#152d1a] border border-[#62c370] text-[#7cd489] font-mono text-[9.5px] font-black shrink-0">
                      INICIANTE
                    </span>
                  </header>

                  <p className="text-xs text-[#c5c0b4] leading-relaxed">
                    Aprenda jogando uma partida real contra 1 rival (12 setores). O instrutor acompanha suas ações ao vivo:
                  </p>

                  <ol className="space-y-1.5 font-mono text-[11px] text-[#b4bdb0] bg-[#0a0f0b] border border-[#223025] p-3">
                    {TUTORIAL_HIGHLIGHTS.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <span aria-hidden="true" className="text-[#62c370] font-black">▸</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                <button
                  type="button"
                  onClick={() => onStartTutorial?.()}
                  className={`${ui.cutBtn} w-full min-h-[48px] py-3 bg-[#62c370] hover:bg-[#77d484] text-[#090b09] font-mono text-xs font-black uppercase tracking-wider cursor-pointer`}
                >
                  INICIAR TUTORIAL INTERATIVO →
                </button>
              </article>

              <article
                aria-labelledby="sp-free-title"
                className={`${ui.bracketBox} p-4 sm:p-5 flex flex-col justify-between gap-5`}
              >
                <div className="space-y-3">
                  <header className="border-b border-[#252b24] pb-2.5">
                    <span className="text-[10px] font-mono text-[#eab042] font-black tracking-[0.14em]">
                      PARTIDA LIVRE // OFFLINE
                    </span>
                    <h2 id="sp-free-title" className="text-lg font-mono font-black text-[#f0eadc] mt-0.5">
                      CAÇADA SOLO VS BOTS
                    </h2>
                  </header>

                  <p className="text-xs text-[#aeb6aa] leading-relaxed">
                    Jogue livremente contra 1 a 5 guildas de IA sob exatamente as mesmas regras do multiplayer, com pausa liberada.
                  </p>

                  <fieldset className="space-y-2 font-mono border-0 p-0 m-0 pt-1">
                    <legend className="text-[10px] text-[#9ca698] uppercase font-bold mb-1.5">
                      Escala do mapa e rivais
                    </legend>
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                      {[
                        [1, '1R', '12 set'],
                        [2, '2R', '16 set'],
                        [3, '3R', '20 set'],
                        [4, '4R', '24 set'],
                        [5, '5R', '28 set'],
                      ].map(([count, title, sub]) => (
                        <button
                          key={count}
                          type="button"
                          aria-pressed={soloRivals === count}
                          onClick={() => setSoloRivals(count)}
                          className={`min-h-[52px] py-2 px-1 border flex flex-col items-center justify-center gap-0.5 cursor-pointer touch-manipulation ${
                            soloRivals === count
                              ? 'bg-[#eab042] border-[#eab042] text-[#090b09]'
                              : 'bg-[#0d100d] border-[#2c332b] text-[#b4bdb0] hover:border-[#eab042]'
                          }`}
                        >
                          <span className="text-[11px] font-black">{title}</span>
                          <span className={`text-[9.5px] ${soloRivals === count ? 'text-[#2b2007] font-bold' : 'text-[#8b9687]'}`}>
                            {sub}
                          </span>
                        </button>
                      ))}
                    </div>
                  </fieldset>

                  <fieldset className="space-y-2 font-mono border-0 p-0 m-0 pt-1">
                    <legend className="text-[10px] text-[#9ca698] uppercase font-bold mb-1.5">
                      Dificuldade da IA (100% simétrica)
                    </legend>
                    <div className="grid grid-cols-3 gap-1.5">
                      {BOT_DIFFICULTY_OPTIONS.map((opt) => {
                        const selected = soloDifficulty === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setSoloDifficulty(opt.id)}
                            className={`min-h-[50px] py-1.5 px-1.5 border flex flex-col items-center justify-center gap-0.5 cursor-pointer touch-manipulation ${
                              selected
                                ? opt.id === 'VETERAN'
                                  ? 'bg-[#de5246] border-[#de5246] text-[#090b09]'
                                  : 'bg-[#eab042] border-[#eab042] text-[#090b09]'
                                : 'bg-[#0d100d] border-[#2c332b] text-[#b4bdb0] hover:border-[#eab042]'
                            }`}
                          >
                            <span className="text-[10.5px] font-black">{opt.label}</span>
                            <span
                              className={`text-[9px] ${
                                selected ? 'text-[#1b1207] font-bold' : 'text-[#8b9687]'
                              }`}
                            >
                              {opt.short}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[10.5px] text-[#959f90] leading-snug">
                      {BOT_DIFFICULTY_OPTIONS.find((o) => o.id === soloDifficulty)?.desc}
                    </p>
                  </fieldset>
                </div>

                <button
                  type="button"
                  onClick={() => onStartSolo(soloRivals, soloDifficulty)}
                  className={`${ui.cutBtn} w-full min-h-[48px] py-3 bg-[#eab042] hover:bg-[#f5c45e] text-[#090b09] font-mono text-xs font-black uppercase tracking-wider cursor-pointer`}
                >
                  INICIAR CAÇADA SOLO ({soloRivals}R • {BOT_DIFFICULTY_OPTIONS.find((o) => o.id === soloDifficulty)?.label}) →
                </button>
              </article>
            </div>
          )}

          {/* =============================================================== */}
          {/* VISÃO 3: SUB-TELA MULTIPLAYER (CRIAR SALA + ENTRAR EM SALA)     */}
          {/* =============================================================== */}
          {hubView === 'multiplayer' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <article
                aria-labelledby="mp-create-title"
                className={`${ui.bracketBox} p-4 sm:p-5 flex flex-col justify-between gap-5`}
              >
                <div className="space-y-3">
                  <header className="border-b border-[#252b24] pb-2.5">
                    <span className="text-[10px] font-mono text-[#eab042] font-black tracking-[0.14em]">
                      ANFITRIÃO // NOVA SALA
                    </span>
                    <h2 id="mp-create-title" className="text-lg font-mono font-black text-[#f0eadc] mt-0.5">
                      CRIAR SALA ONLINE
                    </h2>
                  </header>
                  <p className="text-xs text-[#aeb6aa] leading-relaxed">
                    Gere um código de 6 letras para jogar PvP puro ou misto (amigos + bots) com Fog of War real no servidor.
                  </p>

                  <div className="space-y-2.5 font-mono">
                    <fieldset className="space-y-1.5 border-0 p-0 m-0">
                      <legend className="text-[10px] text-[#9ca698] uppercase font-bold mb-1.5">
                        Capacidade da Sala (2 a 6 equipes)
                      </legend>
                      <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                        {[2, 3, 4, 5, 6].map((n) => (
                          <button
                            key={n}
                            type="button"
                            aria-pressed={newMaxPlayers === n}
                            onClick={() => setNewMaxPlayers(n)}
                            className={`min-h-[48px] py-1.5 px-1 border flex flex-col items-center justify-center gap-0.5 cursor-pointer touch-manipulation ${
                              newMaxPlayers === n
                                ? 'bg-[#eab042] border-[#eab042] text-[#090b09]'
                                : 'bg-[#0d100d] border-[#2c332b] text-[#b4bdb0] hover:border-[#eab042]'
                            }`}
                          >
                            <span className="text-[11px] font-black">{n} EQ</span>
                            <span className={`text-[9px] ${newMaxPlayers === n ? 'text-[#2b2007] font-bold' : 'text-[#8b9687]'}`}>
                              {getSectorCountForTeams(n)} set
                            </span>
                          </button>
                        ))}
                      </div>
                    </fieldset>

                    <button
                      type="button"
                      aria-pressed={newFillBots}
                      onClick={() => setNewFillBots((v) => !v)}
                      className={`w-full min-h-[44px] py-2 px-3 border text-left text-[11px] font-bold flex items-center justify-between cursor-pointer touch-manipulation ${
                        newFillBots
                          ? 'bg-[#132215] border-[#62c370] text-[#9de0a7]'
                          : 'bg-[#0d100d] border-[#2c332b] text-[#9ca698]'
                      }`}
                    >
                      <span>PREENCHER VAGAS COM BOTS</span>
                      <span>{newFillBots ? '[SIM]' : '[NÃO]'}</span>
                    </button>

                    {newFillBots && (
                      <fieldset className="space-y-1.5 border-0 p-0 m-0">
                        <legend className="text-[10px] text-[#9ca698] uppercase font-bold mb-1">
                          Dificuldade dos Bots
                        </legend>
                        <div className="grid grid-cols-3 gap-1.5">
                          {BOT_DIFFICULTY_OPTIONS.map((opt) => {
                            const selected = newBotDifficulty === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                aria-pressed={selected}
                                title={opt.desc}
                                onClick={() => setNewBotDifficulty(opt.id)}
                                className={`min-h-[40px] py-1.5 text-[10.5px] font-bold border cursor-pointer touch-manipulation ${
                                  selected
                                    ? opt.id === 'VETERAN'
                                      ? 'bg-[#de5246] border-[#de5246] text-[#090b09]'
                                      : 'bg-[#eab042] border-[#eab042] text-[#090b09]'
                                    : 'bg-[#0d100d] border-[#2c332b] text-[#b4bdb0] hover:border-[#eab042]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </fieldset>
                    )}
                  </div>
                </div>

                {!configured ? (
                  <p role="alert" className="text-[11px] font-mono text-[#f2958d] bg-[#241110] border border-[#5c2824] p-2.5 text-center">
                    Configure .env.local (Supabase) para habilitar salas online.
                  </p>
                ) : !user ? (
                  <Link
                    to="/jogos/login"
                    className={`${ui.cutBtn} min-h-[48px] flex items-center justify-center text-center w-full py-3 bg-[#eab042] hover:bg-[#f5c45e] text-[#090b09] font-mono text-xs font-black uppercase tracking-wider`}
                  >
                    FAZER LOGIN PARA CRIAR SALA →
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => createRoom({ maxPlayers: newMaxPlayers, fillBots: newFillBots, botDifficulty: newBotDifficulty })}
                    className={`${ui.cutBtn} w-full min-h-[48px] py-3 bg-[#eab042] hover:bg-[#f5c45e] disabled:bg-[#1e231e] disabled:text-[#7c8778] text-[#090b09] font-mono text-xs font-black uppercase tracking-wider cursor-pointer disabled:cursor-not-allowed`}
                  >
                    {busy ? 'CRIANDO SALA...' : 'GERAR CÓDIGO E ABRIR SALA →'}
                  </button>
                )}
              </article>

              <article
                aria-labelledby="mp-join-title"
                className={`${ui.bracketBox} p-4 sm:p-5 flex flex-col justify-between gap-4`}
              >
                <div className="space-y-3">
                  <header className="border-b border-[#252b24] pb-2.5 flex items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-mono text-[#53b0be] font-black tracking-[0.14em]">
                        CONECTAR // CÓDIGO OU LOBBY
                      </span>
                      <h2 id="mp-join-title" className="text-lg font-mono font-black text-[#f0eadc] mt-0.5">
                        ENTRAR EM SALA
                      </h2>
                    </div>
                    {user && configured && (
                      <button
                        type="button"
                        disabled={roomsLoading}
                        onClick={refreshRooms}
                        className="min-h-[36px] px-2.5 py-1 border border-[#2c332b] hover:border-[#53b0be] text-[#53b0be] font-mono text-[10.5px] font-bold cursor-pointer touch-manipulation"
                      >
                        {roomsLoading ? '...' : '↻ ATUALIZAR'}
                      </button>
                    )}
                  </header>

                  <form onSubmit={handleJoinSubmit} className="space-y-1.5">
                    <label htmlFor="join-room-code" className="block text-[10px] font-mono uppercase text-[#9ca698] font-bold">
                      Código da Sala (6 caracteres)
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        id="join-room-code"
                        type="text"
                        maxLength={6}
                        autoCapitalize="characters"
                        autoCorrect="off"
                        spellCheck={false}
                        enterKeyHint="go"
                        placeholder="EX: A1B2C3"
                        value={joinCode}
                        onChange={(e) => setJoinCode(formatRoomCodeInput(e.target.value))}
                        disabled={!user || !configured}
                        className="flex-1 min-w-0 min-h-[44px] px-3 py-2 bg-[#0b0d0b] border border-[#2c332b] focus:border-[#53b0be] focus:outline-none font-mono text-base sm:text-sm font-black tracking-[0.2em] text-[#f0eadc] uppercase disabled:opacity-50"
                      />
                      <button
                        type="submit"
                        disabled={!user || !configured || busy || joinCode.length !== 6}
                        className={`${ui.cutBtn} min-h-[44px] px-4 py-2 bg-[#53b0be] hover:bg-[#6bc5d4] disabled:bg-[#1e231e] disabled:text-[#7c8778] text-[#090b09] font-mono text-xs font-black uppercase cursor-pointer disabled:cursor-not-allowed`}
                      >
                        ENTRAR
                      </button>
                    </div>
                  </form>

                  <section aria-labelledby="open-rooms-heading" className="space-y-1.5">
                    <h3 id="open-rooms-heading" className="text-[10px] font-mono text-[#9ca698] uppercase font-bold">
                      Salas Abertas ({openRooms.length})
                    </h3>

                    {!user || !configured ? (
                      <p className="text-[11px] font-mono text-[#959f90] bg-[#0c0e0c] border border-[#222821] p-2.5">
                        Faça login em <Link to="/jogos/login" className="text-[#eab042] underline">/jogos/login</Link> para ver salas abertas e jogar online.
                      </p>
                    ) : openRooms.length === 0 ? (
                      <p className="text-[11px] font-mono text-[#959f90] bg-[#0c0e0c] border border-[#222821] p-2.5">
                        Nenhuma sala aberta no momento. Crie a primeira ao lado!
                      </p>
                    ) : (
                      <ul className={`${ui.scrollThin} max-h-48 overflow-y-auto space-y-1.5 pr-0.5`}>
                        {openRooms.map((r) => (
                          <li
                            key={r.id}
                            className="bg-[#0c0f0c] border border-[#252b24] px-2.5 py-2 flex items-center justify-between gap-2 font-mono text-xs"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <strong className="text-[#eab042] tracking-wider">{r.code}</strong>
                                <span className="text-[10.5px] text-[#aeb6aa] tabular-nums">
                                  {r.humanCount}/{r.maxPlayers}
                                </span>
                                {r.fillBots && (
                                  <span className="text-[9.5px] px-1 bg-[#162016] text-[#62c370] font-bold">+BOTS</span>
                                )}
                              </div>
                              <span className="block text-[10px] text-[#959f90] truncate">
                                Host: {r.hostCodename}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => joinRoom(r.code)}
                              className="min-h-[38px] px-3 py-1 bg-[#53b0be] hover:bg-[#6bc5d4] text-[#090b09] text-[10.5px] font-black cursor-pointer shrink-0 touch-manipulation"
                            >
                              ENTRAR
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              </article>
            </div>
          )}

          {error && (
            <output role="alert" className="block text-xs font-mono p-3 bg-[#2a1110] border border-[#de5246] text-[#f2958d]">
              ! {error}
            </output>
          )}
        </div>
      </div>
    </section>
  );
}
