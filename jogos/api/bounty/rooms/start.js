import {
  getSupabaseAdminClient,
  authenticateRequest,
  generateChannelKey,
  diagnoseSupabaseError,
  getPublicErrorMessage,
} from '../../../server/supabaseAdmin.js';
import {
  getMatchAssets,
  loadRoomAndMember,
  buildMatchParticipants,
  createAuthoritativeInitialState,
  seedMatchCache,
  sanitizeRoomForClient,
  broadcastLobbyState,
  normalizeBotDifficulty,
} from '../../../server/matchServer.js';
import { projectClientView } from '../../../src/games/bounty-tablet/engine/core/index.js';
import { broadcastViewsToHumans } from '../../../server/realtimeBroadcast.js';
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

    const { room, players, myPlayer } = loaded;
    if (room.host_user_id !== auth.user.id) {
      return Response.json(
        { ok: false, error: { code: 'HOST_ONLY', message: 'Apenas o anfitrião pode iniciar a partida.' } },
        { status: 403 }
      );
    }
    if (room.status !== 'LOBBY') {
      return Response.json(
        { ok: false, error: { code: 'ALREADY_STARTED', message: 'A partida já foi iniciada.' } },
        { status: 409 }
      );
    }

    const humanPlayers = players.filter((p) => !p.is_bot);
    const notReady = humanPlayers.filter((p) => p.user_id !== room.host_user_id && !p.is_ready);
    if (notReady.length > 0) {
      return Response.json(
        { ok: false, error: { code: 'PLAYERS_NOT_READY', message: 'Aguarde todos os jogadores marcarem PRONTO.' } },
        { status: 400 }
      );
    }

    if (!room.fill_bots && humanPlayers.length < 2) {
      return Response.json(
        { ok: false, error: { code: 'NEED_MORE_PLAYERS', message: 'Ative Bots ou aguarde pelo menos 2 jogadores humanos.' } },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();
    // Claim atômico: evita condição de corrida em clique duplo no botão "Iniciar"
    const { data: claimedRoom, error: claimErr } = await admin
      .from('bt_rooms')
      .update({ status: 'RUNNING', updated_at: nowIso })
      .eq('id', room.id)
      .eq('status', 'LOBBY')
      .select('*')
      .maybeSingle();

    if (claimErr) {
      return Response.json(
        { ok: false, error: diagnoseSupabaseError(claimErr, 'Não foi possível iniciar a partida.') },
        { status: 500 }
      );
    }

    if (!claimedRoom) {
      return Response.json(
        { ok: false, error: { code: 'ALREADY_STARTED', message: 'A partida já foi iniciada.' } },
        { status: 409 }
      );
    }

    const rollbackLobby = async (insertedBotIds = []) => {
      if (insertedBotIds.length > 0) {
        await admin.from('bt_room_players').delete().in('id', insertedBotIds);
      }
      await admin
        .from('bt_rooms')
        .update({ status: 'LOBBY', updated_at: new Date().toISOString() })
        .eq('id', room.id);
    };

    const { config, world } = getMatchAssets();
    const { participants, botRowsToInsert } = buildMatchParticipants({
      humanPlayers,
      maxPlayers: claimedRoom.max_players,
      fillBots: claimedRoom.fill_bots,
      world,
      config,
    });

    let finalPlayers = [...humanPlayers];
    let insertedBotIds = [];
    if (botRowsToInsert.length > 0) {
      const { data: insertedBots, error: botErr } = await admin
        .from('bt_room_players')
        .insert(
          botRowsToInsert.map((b) => ({
            ...b,
            room_id: claimedRoom.id,
            channel_key: generateChannelKey(),
          }))
        )
        .select('*');

      if (botErr) {
        console.error('[bounty/rooms/start] bot insert error:', botErr);
        await rollbackLobby();
        return Response.json(
          { ok: false, error: diagnoseSupabaseError(botErr, 'Erro ao preencher vagas com bots.') },
          { status: 500 }
        );
      }
      insertedBotIds = (insertedBots || []).map((b) => b.id);
      finalPlayers = [...humanPlayers, ...(insertedBots || [])].sort((a, b) => a.team_id.localeCompare(b.team_id));
    }

    const botDifficulty = normalizeBotDifficulty(body.botDifficulty || claimedRoom.bot_difficulty, config);
    const serverState = createAuthoritativeInitialState({
      roomId: claimedRoom.id,
      participants,
      botDifficulty,
      config,
      world,
    });

    const { error: matchErr } = await admin
      .from('bt_matches')
      .insert({
        room_id: claimedRoom.id,
        server_state: serverState,
        version: serverState.version,
        last_tick_at: nowIso,
        updated_at: nowIso,
      });

    if (matchErr) {
      console.error('[bounty/rooms/start] bt_matches insert error:', matchErr);
      await rollbackLobby(insertedBotIds);
      return Response.json(
        { ok: false, error: diagnoseSupabaseError(matchErr, 'Não foi possível criar o estado da partida.') },
        { status: 500 }
      );
    }

    seedMatchCache({
      roomId: claimedRoom.id,
      serverState,
      version: serverState.version,
      lastTickAt: nowIso,
    });

    await broadcastLobbyState({ room: claimedRoom, players: finalPlayers });
    await broadcastViewsToHumans({
      roomId: claimedRoom.id,
      humanPlayers,
      projectForTeam: (tid) => projectClientView({ state: serverState, viewerTeamId: tid, config }),
    });

    return Response.json({
      ok: true,
      ...sanitizeRoomForClient({ room: claimedRoom, players: finalPlayers, viewerUserId: auth.user.id }),
      view: projectClientView({ state: serverState, viewerTeamId: myPlayer.team_id, config }),
    });
  } catch (err) {
    console.error('[bounty/rooms/start] unexpected:', err);
    return Response.json(
      { ok: false, error: { code: 'SERVER_ERROR', message: getPublicErrorMessage(err, 'Erro interno ao iniciar partida.') } },
      { status: 500 }
    );
  }
}
