import { NextResponse } from 'next/server';
import { getSupabaseAdminClient, authenticateRequest } from '../../../../lib/supabase/admin.js';
import {
  loadRoomAndMember,
  syncAndMutateMatch,
} from '../../../../lib/bounty/matchServer.js';
import {
  sanitizeClientActionBatch,
  checkRateLimit,
} from '../../../../lib/bounty/security.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  const reqStart = Date.now();
  try {
    const tAuth = Date.now();
    const auth = await authenticateRequest(request, { includeProfile: false });
    const authMs = Date.now() - tAuth;
    if (!auth.ok) {
      return NextResponse.json({ ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } }, { status: auth.status });
    }

    const rl = checkRateLimit({ userId: auth.user.id, bucket: 'MATCH_ACTION' });
    if (!rl.ok) {
      return NextResponse.json({ ok: false, error: rl.error }, { status: 429 });
    }

    const body = await request.json().catch(() => ({}));
    const { roomId, type, payload, actions } = body;
    if (typeof roomId !== 'string' || !roomId.trim() || (!Array.isArray(actions) && typeof type !== 'string')) {
      return NextResponse.json(
        { ok: false, error: { code: 'INVALID_PAYLOAD', message: 'roomId e type (ou actions) são obrigatórios.' } },
        { status: 400 }
      );
    }

    const sanitized = sanitizeClientActionBatch({ type, payload, actions });
    if (!sanitized.ok) {
      return NextResponse.json({ ok: false, error: sanitized.error }, { status: 400 });
    }

    const admin = getSupabaseAdminClient();
    const tRoom = Date.now();
    const loaded = await loadRoomAndMember({ admin, roomId: roomId.trim(), userId: auth.user.id, allowCache: true });
    const roomMs = Date.now() - tRoom;
    if (!loaded.ok) {
      return NextResponse.json({ ok: false, error: loaded.error }, { status: loaded.status });
    }

    const { room, players, myPlayer } = loaded;
    if (room.status !== 'RUNNING') {
      return NextResponse.json(
        { ok: false, error: { code: 'MATCH_NOT_RUNNING', message: 'A partida não está em andamento.' } },
        { status: 409 }
      );
    }

    const tSync = Date.now();
    const res = await syncAndMutateMatch({
      admin,
      room,
      players,
      actorTeamId: myPlayer.team_id,
      actions: sanitized.actions,
      awaitBroadcast: false,
      excludeActorFromBroadcast: true,
    });
    const syncMs = Date.now() - tSync;
    const totalMs = Date.now() - reqStart;

    return NextResponse.json(
      {
        ok: res.ok,
        ticked: Boolean(res.ticked),
        nextTickInMs: res.nextTickInMs ?? null,
        results: res.results || null,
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
    console.error('[bounty/action] unexpected:', err);
    return NextResponse.json(
      { ok: false, error: { code: 'SERVER_ERROR', message: err?.message || 'Erro interno ao executar ação.' } },
      { status: 500 }
    );
  }
}
