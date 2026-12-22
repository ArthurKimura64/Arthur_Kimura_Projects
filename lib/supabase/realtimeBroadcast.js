// Envia mensagens Realtime Broadcast diretamente via REST API do Supabase.
// Ideal para Next.js Route Handlers (serverless): zero WebSocket aberto no servidor!

export function getPrivateViewTopic({ roomId, channelKey }) {
  return `bt:view:${roomId}:${channelKey}`;
}

export function getRoomPresenceTopic({ roomId }) {
  return `bt:presence:${roomId}`;
}

export function getRoomLobbyTopic({ roomId }) {
  return `bt:lobby:${roomId}`;
}

export async function sendRealtimeBroadcastBatch(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return { ok: true };

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return { ok: false, error: 'Supabase URL/Service Key não configuradas.' };
  }

  const isOpaqueSecretKey = serviceKey.startsWith('sb_secret_');
  const buildHeaders = (includeAuth) => {
    const h = {
      'Content-Type': 'application/json',
      apikey: serviceKey,
    };
    if (includeAuth) h.Authorization = `Bearer ${serviceKey}`;
    return h;
  };

  try {
    let response = await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: buildHeaders(!isOpaqueSecretKey),
      body: JSON.stringify({ messages }),
    });

    // Fallback automático caso o cluster Realtime exija o outro formato de cabeçalho
    if ((response.status === 401 || response.status === 403)) {
      response = await fetch(`${url}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: buildHeaders(isOpaqueSecretKey),
        body: JSON.stringify({ messages }),
      });
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      const errMsg = `Broadcast falhou (${response.status}): ${text}`;
      console.warn('[realtimeBroadcast]', errMsg);
      return { ok: false, error: errMsg };
    }

    return { ok: true };
  } catch (err) {
    const errMsg = err?.message || 'Falha transitória ao enviar Broadcast.';
    console.warn('[realtimeBroadcast]', errMsg);
    return { ok: false, error: errMsg };
  }
}

// Envia uma projeção individual (Fog of War) para cada jogador humano da sala em 1 único request HTTP!
// `excludeTeamId` pula o jogador que já vai receber `{ view }` direto na resposta HTTP (economiza cota e latência).
export async function broadcastViewsToHumans({
  roomId,
  humanPlayers,
  projectForTeam,
  excludeTeamId = null,
}) {
  const messages = [];
  for (const player of humanPlayers) {
    if (player.is_bot || !player.channel_key) continue;
    if (excludeTeamId && player.team_id === excludeTeamId) continue;
    const view = projectForTeam(player.team_id);
    if (!view) continue;

    messages.push({
      topic: getPrivateViewTopic({ roomId, channelKey: player.channel_key }),
      event: 'view_update',
      payload: { view },
    });
  }

  if (messages.length === 0) return { ok: true };
  return sendRealtimeBroadcastBatch(messages);
}
