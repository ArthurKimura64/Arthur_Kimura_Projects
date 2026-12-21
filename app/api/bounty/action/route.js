import { NextResponse } from 'next/server';
import { getSupabaseAdminClient, authenticateRequest } from '../../../../lib/supabase/admin.js';
import {
  loadRoomAndMember,
  syncAndMutateMatch,
} from '../../../../lib/bounty/matchServer.js';
import {
  sanitizeClientAction,
  checkRateLimit,
} from '../../../../lib/bounty/security.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const auth = await authenticateRequest(request, { includeProfile: false });
    if (!auth.ok) {
      return NextResponse.json({ ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } }, { status: auth.status });
    }

    const rl = checkRateLimit({ userId: auth.user.id, bucket: 'MATCH_ACTION' });
    if (!rl.ok) {
      return NextResponse.json({ ok: false, error: rl.error }, { status: 429 });
    }

    const body = await request.json().catch(() => ({}));
    const { roomId, type, payload } = body;
    if (typeof roomId !== 'string' || !roomId.trim() || typeof type !== 'string') {
      return NextResponse.json(
        { ok: false, error: { code: 'INVALID_PAYLOAD', message: 'roomId e type são obrigatórios.' } },
        { status: 400 }
      );
    }

    const sanitized = sanitizeClientAction({ type, payload });
    if (!sanitized.ok) {
      return NextResponse.json({ ok: false, error: sanitized.error }, { status: 400 });
    }

    const admin = getSupabaseAdminClient();
    const loaded = await loadRoomAndMember({ admin, roomId: roomId.trim(), userId: auth.user.id, allowCache: true });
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

    const res = await syncAndMutateMatch({
      admin,
      room,
      players,
      actorTeamId: myPlayer.team_id,
      action: sanitized.action,
      awaitBroadcast: false,
      excludeActorFromBroadcast: true,
    });

    return NextResponse.json(
      { ok: res.ok, ticked: Boolean(res.ticked), nextTickInMs: res.nextTickInMs ?? null, error: res.error, view: res.view || null },
      { status: res.status }
    );
  } catch (err) {
    console.error('[bounty/action] unexpected:', err);
    return NextResponse.json(
      { ok: false, error: { code: 'SERVER_ERROR', message: err?.message || 'Erro interno ao executar ação.' } },
      { status: 500 }
    );
  }
}
