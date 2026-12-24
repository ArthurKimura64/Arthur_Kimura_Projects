import {
  getSupabaseAdminClient,
  authenticateRequest,
  getPublicErrorMessage,
} from '../../server/supabaseAdmin.js';
import { loadRoomAndMember, syncAndMutateMatch } from '../../server/matchServer.js';
import { checkRateLimit } from '../../server/security.js';

export async function POST(request) {
  const reqStart = Date.now();
  try {
    const tAuth = Date.now();
    const auth = await authenticateRequest(request, { includeProfile: false });
    const authMs = Date.now() - tAuth;
    if (!auth.ok) {
      return Response.json(
        { ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } },
        { status: auth.status }
      );
    }

    const rl = checkRateLimit({ userId: auth.user.id, bucket: 'MATCH_TICK' });
    if (!rl.ok) {
      return Response.json({ ok: false, error: rl.error }, { status: 429 });
    }

    const body = await request.json().catch(() => ({}));
    const roomId = typeof body.roomId === 'string' ? body.roomId.trim() : '';
    if (!roomId) {
      return Response.json(
        { ok: false, error: { code: 'MISSING_ROOM', message: 'roomId obrigatório.' } },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdminClient();
    const tRoom = Date.now();
    const loaded = await loadRoomAndMember({ admin, roomId, userId: auth.user.id, allowCache: true });
    const roomMs = Date.now() - tRoom;
    if (!loaded.ok) {
      return Response.json({ ok: false, error: loaded.error }, { status: loaded.status });
    }

    const { room, players, myPlayer } = loaded;
    if (room.status !== 'RUNNING') {
      return Response.json({ ok: true, ticked: false, view: null });
    }

    const tSync = Date.now();
    const res = await syncAndMutateMatch({
      admin,
      room,
      players,
      actorTeamId: myPlayer.team_id,
      action: null,
      awaitBroadcast: false,
      excludeActorFromBroadcast: true,
    });
    const syncMs = Date.now() - tSync;
    const totalMs = Date.now() - reqStart;

    return Response.json(
      {
        ok: res.ok,
        ticked: Boolean(res.ticked),
        nextTickInMs: res.nextTickInMs ?? null,
        error: res.error,
        view: res.view || null,
      },
      {
        status: res.status,
        headers: {
          'Server-Timing': `auth;dur=${authMs}, room;dur=${roomMs}, lock;dur=${res.timings?.lockWaitMs ?? 0}, db;dur=${res.timings?.dbMs ?? 0}, sync;dur=${syncMs}, total;dur=${totalMs}`,
        },
      }
    );
  } catch (err) {
    console.error('[bounty/tick] unexpected:', err);
    return Response.json(
      { ok: false, error: { code: 'SERVER_ERROR', message: getPublicErrorMessage(err, 'Erro interno no pulso de tick.') } },
      { status: 500 }
    );
  }
}
