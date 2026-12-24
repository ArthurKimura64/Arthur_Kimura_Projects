import {
  getSupabaseAdminClient,
  authenticateRequest,
  generateChannelKey,
  sanitizeCodename,
  diagnoseSupabaseError,
  getPublicErrorMessage,
} from '../../../server/supabaseAdmin.js';
import {
  generateRoomCode,
  sanitizeRoomForClient,
  maybeScheduleCleanup,
  normalizeBotDifficulty,
  getMatchAssets,
} from '../../../server/matchServer.js';
import { checkRateLimit } from '../../../server/security.js';

export async function GET(request) {
  try {
    const auth = await authenticateRequest(request);
    if (!auth.ok) {
      return Response.json(
        { ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } },
        { status: auth.status }
      );
    }

    const admin = getSupabaseAdminClient();
    maybeScheduleCleanup(admin);

    // Consultas independentes em paralelo
    const [openRoomsRes, membershipsRes] = await Promise.all([
      admin
        .from('bt_rooms')
        .select('id, code, host_user_id, status, max_players, fill_bots, bot_difficulty, created_at')
        .eq('status', 'LOBBY')
        .order('created_at', { ascending: false })
        .limit(12),
      admin
        .from('bt_room_players')
        .select('room_id, team_id, channel_key')
        .eq('user_id', auth.user.id)
        .order('joined_at', { ascending: false })
        .limit(5),
    ]);

    if (openRoomsRes.error) {
      console.error('[bounty/rooms GET] bt_rooms error:', openRoomsRes.error);
      const diag = diagnoseSupabaseError(openRoomsRes.error, 'Não foi possível consultar as salas.');
      return Response.json({ ok: false, error: diag }, { status: 500 });
    }

    const openRooms = openRoomsRes.data || [];
    const myMemberships = membershipsRes.data || [];

    // Segunda leva de consultas também em paralelo
    const [openPlayersRes, myRoomsRes] = await Promise.all([
      openRooms.length
        ? admin
            .from('bt_room_players')
            .select('room_id, user_id, codename, is_bot')
            .in('room_id', openRooms.map((r) => r.id))
        : Promise.resolve({ data: [] }),
      myMemberships.length
        ? admin
            .from('bt_rooms')
            .select('*')
            .in('id', myMemberships.map((m) => m.room_id))
            .in('status', ['LOBBY', 'RUNNING'])
            .order('updated_at', { ascending: false })
            .limit(1)
        : Promise.resolve({ data: [] }),
    ]);

    const { config } = getMatchAssets();
    const byRoom = {};
    for (const p of openPlayersRes.data || []) {
      if (!byRoom[p.room_id]) byRoom[p.room_id] = [];
      byRoom[p.room_id].push(p);
    }

    const enrichedRooms = openRooms.map((r) => {
      const list = byRoom[r.id] || [];
      const humans = list.filter((p) => !p.is_bot);
      const host = humans.find((p) => p.user_id === r.host_user_id) || humans[0];
      return {
        id: r.id,
        code: r.code,
        status: r.status,
        maxPlayers: r.max_players,
        fillBots: Boolean(r.fill_bots),
        botDifficulty: normalizeBotDifficulty(r.bot_difficulty, config),
        humanCount: humans.length,
        hostCodename: host?.codename || 'Operador',
        createdAt: r.created_at,
      };
    });

    let activeSession = null;
    const activeRoom = myRoomsRes.data?.[0];
    if (activeRoom) {
      const { data: rPlayers } = await admin
        .from('bt_room_players')
        .select('*')
        .eq('room_id', activeRoom.id)
        .order('team_id', { ascending: true });
      activeSession = sanitizeRoomForClient({
        room: activeRoom,
        players: rPlayers || [],
        viewerUserId: auth.user.id,
      });
    }

    return Response.json({
      ok: true,
      rooms: enrichedRooms,
      activeSession,
    });
  } catch (err) {
    console.error('[bounty/rooms GET] unexpected:', err);
    return Response.json(
      { ok: false, error: { code: 'SERVER_ERROR', message: getPublicErrorMessage(err, 'Erro interno ao listar salas.') } },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    const auth = await authenticateRequest(request);
    if (!auth.ok) {
      return Response.json(
        { ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } },
        { status: auth.status }
      );
    }

    const rl = checkRateLimit({ userId: auth.user.id, bucket: 'ROOMS_CREATE' });
    if (!rl.ok) {
      return Response.json({ ok: false, error: rl.error }, { status: 429 });
    }

    const { config } = getMatchAssets();
    const body = await request.json().catch(() => ({}));
    const maxPlayers = Math.max(2, Math.min(6, Number(body.maxPlayers) || 4));
    const fillBots = body.fillBots !== false;
    const botDifficulty = normalizeBotDifficulty(body.botDifficulty, config);
    const tickIntervalMs = Math.max(500, Math.min(3000, Number(body.tickIntervalMs) || 1000));

    const admin = getSupabaseAdminClient();

    const { data: myMemberships } = await admin
      .from('bt_room_players')
      .select('room_id')
      .eq('user_id', auth.user.id)
      .order('joined_at', { ascending: false })
      .limit(5);

    if (myMemberships?.length) {
      const existingIds = myMemberships.map((m) => m.room_id);
      const { data: activeLobby } = await admin
        .from('bt_rooms')
        .select('id, code, status')
        .in('id', existingIds)
        .eq('status', 'LOBBY')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (activeLobby) {
        return Response.json(
          {
            ok: false,
            error: {
              code: 'ALREADY_IN_LOBBY',
              message: `Você já está na sala ativa ${activeLobby.code}. Volte para ela pelo banner no topo ou saia antes de criar outra.`,
            },
          },
          { status: 409 }
        );
      }
    }

    let createdRoom = null;
    let lastInsertError = null;

    for (let i = 0; i < 5; i += 1) {
      const code = generateRoomCode(6);
      const { data, error } = await admin
        .from('bt_rooms')
        .insert({
          code,
          host_user_id: auth.user.id,
          status: 'LOBBY',
          max_players: maxPlayers,
          fill_bots: fillBots,
          bot_difficulty: botDifficulty,
          tick_interval_ms: tickIntervalMs,
        })
        .select('*')
        .single();

      if (!error && data) {
        createdRoom = data;
        break;
      }

      lastInsertError = error;
      if (error?.code !== '23505') break;
    }

    if (!createdRoom) {
      console.error('[bounty/rooms POST] bt_rooms insert failed:', lastInsertError);
      const diag = diagnoseSupabaseError(lastInsertError, 'Não foi possível criar a sala.');
      return Response.json({ ok: false, error: diag }, { status: 500 });
    }

    const { data: hostPlayer, error: pErr } = await admin
      .from('bt_room_players')
      .insert({
        room_id: createdRoom.id,
        team_id: 'team_1',
        user_id: auth.user.id,
        codename: sanitizeCodename(auth.profile.nickname, 'Host'),
        color: auth.profile.avatar_color || '#62c370',
        is_bot: false,
        is_ready: true,
        channel_key: generateChannelKey(),
      })
      .select('*')
      .single();

    if (pErr || !hostPlayer) {
      console.error('[bounty/rooms POST] bt_room_players insert failed:', pErr);
      await admin.from('bt_rooms').delete().eq('id', createdRoom.id);
      const diag = diagnoseSupabaseError(pErr, 'Falha ao registrar anfitrião na sala.');
      return Response.json({ ok: false, error: diag }, { status: 500 });
    }

    return Response.json({
      ok: true,
      ...sanitizeRoomForClient({ room: createdRoom, players: [hostPlayer], viewerUserId: auth.user.id }),
    });
  } catch (err) {
    console.error('[bounty/rooms POST] unexpected:', err);
    return Response.json(
      { ok: false, error: { code: 'SERVER_ERROR', message: getPublicErrorMessage(err, 'Erro interno ao criar a sala.') } },
      { status: 500 }
    );
  }
}
