// Utilitários puros para o Lobby Multiplayer (testáveis offline em Node)

const ALLOWED_CODE_REGEX = /[^A-Z0-9]/g;

export function formatRoomCodeInput(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(ALLOWED_CODE_REGEX, '')
    .slice(0, 6);
}

export function getSectorCountForTeams(totalTeams) {
  const clamped = Math.max(2, Math.min(6, Number(totalTeams) || 4));
  if (clamped === 2) return 12;
  if (clamped === 3) return 16;
  if (clamped === 4) return 20;
  if (clamped === 5) return 24;
  return 28;
}

// Monta a grade visual de 2..6 vagas da Sala de Espera (Humanos + Preview de Bots + Vagas Abertas)
export function buildLobbySlots({ room, players = [], botProfiles = [] }) {
  if (!room) return [];

  const maxSlots = Math.max(2, Math.min(6, room.maxPlayers || 4));
  const byTeamId = new Map();
  for (const p of players) {
    if (p?.teamId) byTeamId.set(p.teamId, p);
  }

  const slots = [];
  let botIdx = 0;

  for (let i = 1; i <= maxSlots; i += 1) {
    const teamId = `team_${i}`;
    const existing = byTeamId.get(teamId);

    if (existing) {
      slots.push({
        teamId,
        kind: existing.isBot ? 'BOT' : 'HUMAN',
        userId: existing.userId || null,
        codename: existing.codename,
        color: existing.color || '#62c370',
        isHost: Boolean(existing.isHost),
        isReady: Boolean(existing.isReady),
        style: existing.isBot ? 'IA Tática' : 'Operador',
      });
    } else if (room.fillBots) {
      const profile = botProfiles[botIdx % Math.max(1, botProfiles.length)] || {
        codename: `Bot-${i}`,
        style: 'IA Tática',
        color: '#de5246',
      };
      botIdx += 1;
      slots.push({
        teamId,
        kind: 'BOT_PREVIEW',
        userId: null,
        codename: profile.codename,
        color: profile.color,
        isHost: false,
        isReady: true,
        style: profile.style || 'IA Tática',
      });
    } else {
      slots.push({
        teamId,
        kind: 'OPEN',
        userId: null,
        codename: 'VAGA ABERTA',
        color: '#3a4238',
        isHost: false,
        isReady: false,
        style: 'Aguardando jogador',
      });
    }
  }

  return slots;
}

// Valida se o anfitrião já pode disparar POST /api/bounty/rooms/start
export function getStartMatchValidation({ room, players = [], viewerUserId }) {
  if (!room) {
    return { canStart: false, reason: 'Sala indisponível.', humanCount: 0, botCount: 0, totalTeams: 0 };
  }

  const humans = players.filter((p) => !p.isBot);
  const humanCount = humans.length;
  const botCount = room.fillBots ? Math.max(0, room.maxPlayers - humanCount) : 0;
  const totalTeams = humanCount + botCount;
  const isHost = Boolean(viewerUserId && room.hostUserId === viewerUserId);

  if (!isHost) {
    return {
      canStart: false,
      reason: 'Aguardando o anfitrião iniciar a operação.',
      humanCount,
      botCount,
      totalTeams,
    };
  }

  const unreadyGuests = humans.filter((p) => p.userId !== room.hostUserId && !p.isReady);
  if (unreadyGuests.length > 0) {
    return {
      canStart: false,
      reason: `Aguardando PRONTO (${unreadyGuests.map((u) => u.codename).join(', ')}).`,
      humanCount,
      botCount,
      totalTeams,
    };
  }

  if (totalTeams < 2) {
    return {
      canStart: false,
      reason: 'Ative Bots ou aguarde pelo menos 2 jogadores humanos.',
      humanCount,
      botCount,
      totalTeams,
    };
  }

  return {
    canStart: true,
    reason: null,
    humanCount,
    botCount,
    totalTeams,
  };
}
