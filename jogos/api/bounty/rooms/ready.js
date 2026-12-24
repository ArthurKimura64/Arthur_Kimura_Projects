import {
  getSupabaseAdminClient,
  authenticateRequest,
  getPublicErrorMessage,
} from '../../../server/supabaseAdmin.js';
import {
  loadRoomAndMember,
  sanitizeRoomForClient,
  broadcastLobbyState,
  invalidateRoomCache,
  normalizeBotDifficulty,
  getMatchAssets,
} from '../../../server/matchServer.js';
import { checkRateLimit } from '../../../server/security.js';

export async function POST(request) {
  try {
    const auth = await authenticateRequest(request);
    if (!auth.ok) {
      return Response.json(
        { ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } },
        { status: auth.status }
      );
    }

    const rl = checkRateLimit({ userId: auth.user.id, bucket: 'ROOMS_MUTATE' });
    if (!rl.ok) {
      return Response.json({ ok: false, error: rl.error }, { status: 429 });
    }

    const body = await request.json().catch(() => ({}));
    const roomId = body.roomId;
    if (!roomId) {
      return Response.json(
        { ok: false, error: { code: 'MISSING_ROOM', message: 'roomId obrigatório.' } },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdminClient();
    const loaded = await loadRoomAndMember({ admin, roomId, userId: auth.user.id });
    if (!loaded.ok) {
      return Response.json({ ok: false, error: loaded.error }, { status: loaded.status });
    }

    let { room, players, myPlayer } = loaded;

    // Permite abandonar tanto em LOBBY quanto em RUNNING (corrige bug do banner de sessão ativa)
    if (body.leave === true) {
      const remainingHumans = players.filter((p) => !p.is_bot && p.user_id !== auth.user.id);

      if (room.status === 'RUNNING') {
        await admin.from('bt_room_players').delete().eq('id', myPlayer.id);
        invalidateRoomCache(room.id);

        if (remainingHumans.length === 0) {
          await admin
            .from('bt_rooms')
            .update({ status: 'FINISHED', updated_at: new Date().toISOString() })
            .eq('id', room.id);
          return Response.json({ ok: true, left: true, roomClosed: true });
        }

        if (room.host_user_id === auth.user.id) {
          await admin
            .from('bt_rooms')
            .update({ host_user_id: remainingHumans[0].user_id, updated_at: new Date().toISOString() })
            .eq('id', room.id);
        }
        return Response.json({ ok: true, left: true, roomClosed: false });
      }

      if (room.status !== 'LOBBY') {
        return Response.json({ ok: true, left: true, roomClosed: true });
      }

      if (remainingHumans.length === 0) {
        await admin.from('bt_rooms').delete().eq('id', room.id);
        return Response.json({ ok: true, left: true, roomClosed: true });
      }

      await admin.from('bt_room_players').delete().eq('id', myPlayer.id);
      if (room.host_user_id === auth.user.id) {
        const nextHost = remainingHumans[0];
        const { data: updatedRoom } = await admin
          .from('bt_rooms')
          .update({ host_user_id: nextHost.user_id, updated_at: new Date().toISOString() })
          .eq('id', room.id)
          .select('*')
          .single();
        if (updatedRoom) room = updatedRoom;
      }

      const updatedPlayers = players.filter((p) => p.id !== myPlayer.id);
      await broadcastLobbyState({ room, players: updatedPlayers });
      return Response.json({ ok: true, left: true, roomClosed: false });
    }

    if (room.status !== 'LOBBY') {
      return Response.json(
        { ok: false, error: { code: 'NOT_IN_LOBBY', message: 'A sala já saiu do Lobby.' } },
        { status: 409 }
      );
    }

    if (typeof body.isReady === 'boolean') {
      await admin
        .from('bt_room_players')
        .update({ is_ready: body.isReady })
        .eq('id', myPlayer.id);
      players = players.map((p) => (p.id === myPlayer.id ? { ...p, is_ready: body.isReady } : p));
    }

    const isHost = room.host_user_id === auth.user.id;
    const hasSettingsUpdate =
      typeof body.fillBots === 'boolean' ||
      typeof body.maxPlayers === 'number' ||
      typeof body.botDifficulty === 'string';

    if (isHost && hasSettingsUpdate) {
      const { config } = getMatchAssets();
      const patch = { updated_at: new Date().toISOString() };
      if (typeof body.fillBots === 'boolean') patch.fill_bots = body.fillBots;
      if (typeof body.botDifficulty === 'string') {
        patch.bot_difficulty = normalizeBotDifficulty(body.botDifficulty, config);
      }
      if (typeof body.maxPlayers === 'number') {
        const humanCount = players.filter((p) => !p.is_bot).length;
        patch.max_players = Math.max(Math.max(2, humanCount), Math.min(6, Math.floor(body.maxPlayers)));
      }
      const { data: updatedRoom } = await admin
        .from('bt_rooms')
        .update(patch)
        .eq('id', room.id)
        .select('*')
        .single();
      if (updatedRoom) room = updatedRoom;
    }

    await broadcastLobbyState({ room, players });

    return Response.json({
      ok: true,
      ...sanitizeRoomForClient({ room, players, viewerUserId: auth.user.id }),
    });
  } catch (err) {
    console.error('[bounty/rooms/ready] unexpected:', err);
    return Response.json(
      { ok: false, error: { code: 'SERVER_ERROR', message: getPublicErrorMessage(err, 'Erro interno no lobby.') } },
      { status: 500 }
    );
  }
}
