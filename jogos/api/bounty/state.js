import {
  getSupabaseAdminClient,
  authenticateRequest,
  getPublicErrorMessage,
} from '../../server/supabaseAdmin.js';
import {
  loadRoomAndMember,
  sanitizeRoomForClient,
  syncAndMutateMatch,
} from '../../server/matchServer.js';
import { checkRateLimit } from '../../server/security.js';

export async function GET(request) {
  try {
    const auth = await authenticateRequest(request, { includeProfile: false });
    if (!auth.ok) {
      return Response.json(
        { ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } },
        { status: auth.status }
      );
    }

    const rl = checkRateLimit({ userId: auth.user.id, bucket: 'MATCH_STATE' });
    if (!rl.ok) {
      return Response.json({ ok: false, error: rl.error }, { status: 429 });
    }

    const { searchParams } = new URL(request.url);
    const roomId = searchParams.get('roomId');
    if (!roomId) {
      return Response.json(
        { ok: false, error: { code: 'MISSING_ROOM', message: 'Parâmetro roomId ausente.' } },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdminClient();
    const loaded = await loadRoomAndMember({ admin, roomId, userId: auth.user.id, allowCache: false });
    if (!loaded.ok) {
      return Response.json({ ok: false, error: loaded.error }, { status: loaded.status });
    }

    const { room, players, myPlayer } = loaded;
    const safe = sanitizeRoomForClient({ room, players, viewerUserId: auth.user.id });

    if (room.status === 'LOBBY') {
      return Response.json({ ok: true, ...safe, view: null });
    }

    const synced = await syncAndMutateMatch({
      admin,
      room,
      players,
      actorTeamId: myPlayer.team_id,
      action: null,
      awaitBroadcast: false,
      excludeActorFromBroadcast: true,
    });

    if (!synced.ok && !synced.view) {
      return Response.json({ ok: false, error: synced.error }, { status: synced.status });
    }

    return Response.json({
      ok: true,
      ...safe,
      nextTickInMs: synced.nextTickInMs ?? null,
      view: synced.view,
    });
  } catch (err) {
    console.error('[bounty/state] unexpected:', err);
    return Response.json(
      { ok: false, error: { code: 'SERVER_ERROR', message: getPublicErrorMessage(err, 'Erro interno ao sincronizar estado.') } },
      { status: 500 }
    );
  }
}
