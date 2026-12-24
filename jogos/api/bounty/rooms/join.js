import {
  getSupabaseAdminClient,
  authenticateRequest,
  generateChannelKey,
  sanitizeCodename,
  diagnoseSupabaseError,
  getPublicErrorMessage,
} from '../../../server/supabaseAdmin.js';
import {
  sanitizeRoomForClient,
  broadcastLobbyState,
} from '../../../server/matchServer.js';
import { checkRateLimit } from '../../../server/security.js';

const MAX_JOIN_RETRIES = 3;

export async function POST(request) {
  try {
    const auth = await authenticateRequest(request);
    if (!auth.ok) {
      return Response.json(
        { ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } },
        { status: auth.status }
      );
    }

    const rl = checkRateLimit({ userId: auth.user.id, bucket: 'ROOMS_JOIN' });
    if (!rl.ok) {
      return Response.json({ ok: false, error: rl.error }, { status: 429 });
    }

    const body = await request.json().catch(() => ({}));
    const cleanCode = String(body.code || '').trim().toUpperCase();
    if (cleanCode.length !== 6) {
      return Response.json(
        { ok: false, error: { code: 'INVALID_CODE', message: 'Informe um código de sala de 6 caracteres.' } },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdminClient();
    const { data: room, error: roomErr } = await admin
      .from('bt_rooms')
      .select('*')
      .eq('code', cleanCode)
      .maybeSingle();

    if (roomErr) {
      console.error('[bounty/rooms/join] room lookup error:', roomErr);
      return Response.json({ ok: false, error: diagnoseSupabaseError(roomErr, 'Erro ao buscar sala.') }, { status: 500 });
    }

    if (!room) {
      return Response.json(
        { ok: false, error: { code: 'ROOM_NOT_FOUND', message: `Sala "${cleanCode}" não encontrada.` } },
        { status: 404 }
      );
    }

    let lastJoinErr = null;

    for (let attempt = 0; attempt < MAX_JOIN_RETRIES; attempt += 1) {
      const { data: existingPlayers } = await admin
        .from('bt_room_players')
        .select('*')
        .eq('room_id', room.id)
        .order('team_id', { ascending: true });

      const players = existingPlayers || [];
      const alreadyIn = players.find((p) => !p.is_bot && p.user_id === auth.user.id);

      if (alreadyIn) {
        return Response.json({
          ok: true,
          reconnected: true,
          ...sanitizeRoomForClient({ room, players, viewerUserId: auth.user.id }),
        });
      }

      if (room.status !== 'LOBBY') {
        return Response.json(
          { ok: false, error: { code: 'ROOM_STARTED', message: 'Esta partida já foi iniciada.' } },
          { status: 409 }
        );
      }

      const humans = players.filter((p) => !p.is_bot);
      if (humans.length >= room.max_players) {
        return Response.json(
          { ok: false, error: { code: 'ROOM_FULL', message: 'A sala já está lotada.' } },
          { status: 409 }
        );
      }

      const usedTeamIds = new Set(players.map((p) => p.team_id));
      let freeTeamId = null;
      for (let i = 1; i <= room.max_players; i += 1) {
        if (!usedTeamIds.has(`team_${i}`)) {
          freeTeamId = `team_${i}`;
          break;
        }
      }

      if (!freeTeamId) {
        return Response.json(
          { ok: false, error: { code: 'ROOM_FULL', message: 'A sala já está lotada.' } },
          { status: 409 }
        );
      }

      const { data: joined, error: joinErr } = await admin
        .from('bt_room_players')
        .insert({
          room_id: room.id,
          team_id: freeTeamId,
          user_id: auth.user.id,
          codename: sanitizeCodename(auth.profile.nickname, 'Operador'),
          color: auth.profile.avatar_color || '#62c370',
          is_bot: false,
          is_ready: false,
          channel_key: generateChannelKey(),
        })
        .select('*')
        .single();

      if (!joinErr && joined) {
        const allPlayers = [...players, joined].sort((a, b) => a.team_id.localeCompare(b.team_id));
        await admin.from('bt_rooms').update({ updated_at: new Date().toISOString() }).eq('id', room.id);
        await broadcastLobbyState({ room, players: allPlayers });

        return Response.json({
          ok: true,
          ...sanitizeRoomForClient({ room, players: allPlayers, viewerUserId: auth.user.id }),
        });
      }

      lastJoinErr = joinErr;
      if (joinErr?.code === '23505') {
        continue;
      }
      break;
    }

    console.error('[bounty/rooms/join] insert error:', lastJoinErr);
    return Response.json(
      { ok: false, error: diagnoseSupabaseError(lastJoinErr, 'Não foi possível entrar na sala.') },
      { status: 500 }
    );
  } catch (err) {
    console.error('[bounty/rooms/join] unexpected:', err);
    return Response.json(
      { ok: false, error: { code: 'SERVER_ERROR', message: getPublicErrorMessage(err, 'Erro interno ao entrar na sala.') } },
      { status: 500 }
    );
  }
}
