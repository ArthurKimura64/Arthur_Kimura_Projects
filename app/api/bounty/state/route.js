import { NextResponse } from 'next/server';
import { getSupabaseAdminClient, authenticateRequest } from '../../../../lib/supabase/admin.js';
import {
  loadRoomAndMember,
  sanitizeRoomForClient,
  syncAndMutateMatch,
} from '../../../../lib/bounty/matchServer.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const auth = await authenticateRequest(request, { includeProfile: false });
    if (!auth.ok) {
      return NextResponse.json({ ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } }, { status: auth.status });
    }

    const { searchParams } = new URL(request.url);
    const roomId = searchParams.get('roomId');
    if (!roomId) {
      return NextResponse.json({ ok: false, error: { code: 'MISSING_ROOM', message: 'Parâmetro roomId ausente.' } }, { status: 400 });
    }

    const admin = getSupabaseAdminClient();
    const loaded = await loadRoomAndMember({ admin, roomId, userId: auth.user.id, allowCache: false });
    if (!loaded.ok) {
      return NextResponse.json({ ok: false, error: loaded.error }, { status: loaded.status });
    }

    const { room, players, myPlayer } = loaded;
    const safe = sanitizeRoomForClient({ room, players, viewerUserId: auth.user.id });

    if (room.status === 'LOBBY') {
      return NextResponse.json({ ok: true, ...safe, view: null });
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
      return NextResponse.json({ ok: false, error: synced.error }, { status: synced.status });
    }

    return NextResponse.json({
      ok: true,
      ...safe,
      nextTickInMs: synced.nextTickInMs ?? null,
      view: synced.view,
    });
  } catch (err) {
    console.error('[bounty/state] unexpected:', err);
    return NextResponse.json(
      { ok: false, error: { code: 'SERVER_ERROR', message: err?.message || 'Erro interno ao sincronizar estado.' } },
      { status: 500 }
    );
  }
}
