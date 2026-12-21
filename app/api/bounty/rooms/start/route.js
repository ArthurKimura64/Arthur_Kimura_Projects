import { NextResponse } from 'next/server';
import {
  getSupabaseAdminClient,
  authenticateRequest,
  generateChannelKey,
  diagnoseSupabaseError,
} from '../../../../../lib/supabase/admin.js';
import {
  getMatchAssets,
  loadRoomAndMember,
  buildMatchParticipants,
  createAuthoritativeInitialState,
  seedMatchCache,
  sanitizeRoomForClient,
  broadcastLobbyState,
} from '../../../../../lib/bounty/matchServer.js';
import { projectClientView } from '../../../../../games/bounty-tablet/engine/core/index.js';
import { broadcastViewsToHumans } from '../../../../../lib/supabase/realtimeBroadcast.js';
import { checkRateLimit } from '../../../../../lib/bounty/security.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/bounty/rooms/start — Anfitrião inicia a partida autoritativa no servidor
export async function POST(request) {
  try {
    const auth = await authenticateRequest(request);
    if (!auth.ok) {
      return NextResponse.json(
        { ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } },
        { status: auth.status }
      );
    }

    const rl = checkRateLimit({ userId: auth.user.id, bucket: 'ROOMS_MUTATE' });
    if (!rl.ok) {
      return NextResponse.json({ ok: false, error: rl.error }, { status: 429 });
    }

    const body = await request.json().catch(() => ({}));
    const roomId = body.roomId;
    if (!roomId) {
      return NextResponse.json({ ok: false, error: { code: 'MISSING_ROOM', message: 'roomId obrigatório.' } }, { status: 400 });
    }

    const admin = getSupabaseAdminClient();
    const loaded = await loadRoomAndMember({ admin, roomId, userId: auth.user.id });
    if (!loaded.ok) {
      return NextResponse.json({ ok: false, error: loaded.error }, { status: loaded.status });
    }

    const { room, players, myPlayer } = loaded;
    if (room.host_user_id !== auth.user.id) {
      return NextResponse.json({ ok: false, error: { code: 'HOST_ONLY', message: 'Apenas o anfitrião pode iniciar a partida.' } }, { status: 403 });
    }
    if (room.status !== 'LOBBY') {
      return NextResponse.json({ ok: false, error: { code: 'ALREADY_STARTED', message: 'A partida já foi iniciada.' } }, { status: 409 });
    }

    const humanPlayers = players.filter((p) => !p.is_bot);
    const notReady = humanPlayers.filter((p) => p.user_id !== room.host_user_id && !p.is_ready);
    if (notReady.length > 0) {
      return NextResponse.json(
        { ok: false, error: { code: 'PLAYERS_NOT_READY', message: 'Aguarde todos os jogadores marcarem PRONTO.' } },
        { status: 400 }
      );
    }

    if (!room.fill_bots && humanPlayers.length < 2) {
      return NextResponse.json(
        { ok: false, error: { code: 'NEED_MORE_PLAYERS', message: 'Ative Bots ou aguarde pelo menos 2 jogadores humanos.' } },
        { status: 400 }
      );
    }

    const { config, world } = getMatchAssets();
    const { participants, botRowsToInsert } = buildMatchParticipants({
      humanPlayers,
      maxPlayers: room.max_players,
      fillBots: room.fill_bots,
      world,
      config,
    });

    let finalPlayers = [...humanPlayers];
    if (botRowsToInsert.length > 0) {
      const { data: insertedBots, error: botErr } = await admin
        .from('bt_room_players')
        .insert(
          botRowsToInsert.map((b) => ({
            ...b,
            room_id: room.id,
            channel_key: generateChannelKey(),
          }))
        )
        .select('*');

      if (botErr) {
        console.error('[bounty/rooms/start] bot insert error:', botErr);
        return NextResponse.json(
          { ok: false, error: diagnoseSupabaseError(botErr, 'Erro ao preencher vagas com bots.') },
          { status: 500 }
        );
      }
      finalPlayers = [...humanPlayers, ...(insertedBots || [])].sort((a, b) => a.team_id.localeCompare(b.team_id));
    }

    const serverState = createAuthoritativeInitialState({
      roomId: room.id,
      participants,
      config,
      world,
    });

    const nowIso = new Date().toISOString();
    const { error: matchErr } = await admin
      .from('bt_matches')
      .insert({
        room_id: room.id,
        server_state: serverState,
        version: serverState.version,
        last_tick_at: nowIso,
        updated_at: nowIso,
      });

    if (matchErr) {
      console.error('[bounty/rooms/start] bt_matches insert error:', matchErr);
      return NextResponse.json(
        { ok: false, error: diagnoseSupabaseError(matchErr, 'Não foi possível criar o estado da partida.') },
        { status: 500 }
      );
    }

    seedMatchCache({
      roomId: room.id,
      serverState,
      version: serverState.version,
      lastTickAt: nowIso,
    });

    const { data: runningRoom } = await admin
      .from('bt_rooms')
      .update({ status: 'RUNNING', updated_at: nowIso })
      .eq('id', room.id)
      .select('*')
      .single();

    const activeRoom = runningRoom || { ...room, status: 'RUNNING' };

    await broadcastLobbyState({ room: activeRoom, players: finalPlayers });
    await broadcastViewsToHumans({
      roomId: activeRoom.id,
      humanPlayers,
      projectForTeam: (tid) => projectClientView({ state: serverState, viewerTeamId: tid, config }),
    });

    return NextResponse.json({
      ok: true,
      ...sanitizeRoomForClient({ room: activeRoom, players: finalPlayers, viewerUserId: auth.user.id }),
      view: projectClientView({ state: serverState, viewerTeamId: myPlayer.team_id, config }),
    });
  } catch (err) {
    console.error('[bounty/rooms/start] unexpected:', err);
    return NextResponse.json(
      { ok: false, error: { code: 'SERVER_ERROR', message: err?.message || 'Erro interno ao iniciar partida.' } },
      { status: 500 }
    );
  }
}
