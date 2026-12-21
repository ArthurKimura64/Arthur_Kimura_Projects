import { NextResponse } from 'next/server';
import {
  getSupabaseAdminClient,
  authenticateRequest,
  generateChannelKey,
  sanitizeCodename,
  diagnoseSupabaseError,
} from '../../../../lib/supabase/admin.js';
import {
  generateRoomCode,
  sanitizeRoomForClient,
} from '../../../../lib/bounty/matchServer.js';
import { checkRateLimit } from '../../../../lib/bounty/security.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/bounty/rooms — Lista salas abertas em LOBBY + sala ativa do jogador (reconexão)
export async function GET(request) {
  try {
    const auth = await authenticateRequest(request);
    if (!auth.ok) {
      return NextResponse.json(
        { ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } },
        { status: auth.status }
      );
    }

    const admin = getSupabaseAdminClient();

    try {
      await admin.rpc('bt_cleanup_stale_rooms', { max_age_hours: 12 });
    } catch {
      // Ignora se RPC de limpeza não estiver disponível
    }

    const { data: openRooms, error: openRoomsErr } = await admin
      .from('bt_rooms')
      .select('id, code, host_user_id, status, max_players, fill_bots, created_at')
      .eq('status', 'LOBBY')
      .order('created_at', { ascending: false })
      .limit(12);

    if (openRoomsErr) {
      console.error('[bounty/rooms GET] bt_rooms error:', openRoomsErr);
      const diag = diagnoseSupabaseError(openRoomsErr, 'Não foi possível consultar as salas.');
      return NextResponse.json({ ok: false, error: diag }, { status: 500 });
    }

    let enrichedRooms = [];
    if (openRooms?.length) {
      const openIds = openRooms.map((r) => r.id);
      const { data: openPlayers } = await admin
        .from('bt_room_players')
        .select('room_id, user_id, codename, is_bot')
        .in('room_id', openIds);

      const byRoom = {};
      for (const p of openPlayers || []) {
        if (!byRoom[p.room_id]) byRoom[p.room_id] = [];
        byRoom[p.room_id].push(p);
      }

      enrichedRooms = openRooms.map((r) => {
        const list = byRoom[r.id] || [];
        const humans = list.filter((p) => !p.is_bot);
        const host = humans.find((p) => p.user_id === r.host_user_id) || humans[0];
        return {
          id: r.id,
          code: r.code,
          status: r.status,
          maxPlayers: r.max_players,
          fillBots: Boolean(r.fill_bots),
          humanCount: humans.length,
          hostCodename: host?.codename || 'Operador',
          createdAt: r.created_at,
        };
      });
    }

    // Verifica se o jogador já está em alguma sala ativa (LOBBY ou RUNNING)
    const { data: myMemberships } = await admin
      .from('bt_room_players')
      .select('room_id, team_id, channel_key')
      .eq('user_id', auth.user.id)
      .order('joined_at', { ascending: false })
      .limit(5);

    let activeSession = null;
    if (myMemberships?.length) {
      const roomIds = myMemberships.map((m) => m.room_id);
      const { data: myRooms } = await admin
        .from('bt_rooms')
        .select('*')
        .in('id', roomIds)
        .in('status', ['LOBBY', 'RUNNING'])
        .order('updated_at', { ascending: false })
        .limit(1);

      if (myRooms?.[0]) {
        const r = myRooms[0];
        const { data: rPlayers } = await admin
          .from('bt_room_players')
          .select('*')
          .eq('room_id', r.id)
          .order('team_id', { ascending: true });
        activeSession = sanitizeRoomForClient({ room: r, players: rPlayers || [], viewerUserId: auth.user.id });
      }
    }

    return NextResponse.json({
      ok: true,
      rooms: enrichedRooms,
      activeSession,
    });
  } catch (err) {
    console.error('[bounty/rooms GET] unexpected:', err);
    return NextResponse.json(
      { ok: false, error: { code: 'SERVER_ERROR', message: err?.message || 'Erro interno ao listar salas.' } },
      { status: 500 }
    );
  }
}

// POST /api/bounty/rooms — Cria uma nova sala online com código de 6 letras
export async function POST(request) {
  try {
    const auth = await authenticateRequest(request);
    if (!auth.ok) {
      return NextResponse.json(
        { ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } },
        { status: auth.status }
      );
    }

    const rl = checkRateLimit({ userId: auth.user.id, bucket: 'ROOMS_CREATE' });
    if (!rl.ok) {
      return NextResponse.json({ ok: false, error: rl.error }, { status: 429 });
    }

    const body = await request.json().catch(() => ({}));
    const maxPlayers = Math.max(2, Math.min(4, Number(body.maxPlayers) || 4));
    const fillBots = body.fillBots !== false;
    const tickIntervalMs = Math.max(500, Math.min(3000, Number(body.tickIntervalMs) || 1000));

    const admin = getSupabaseAdminClient();

    // Impede spam de salas: verifica se o jogador já pertence a uma sala ativa em LOBBY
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
        return NextResponse.json(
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
          tick_interval_ms: tickIntervalMs,
        })
        .select('*')
        .single();

      if (!error && data) {
        createdRoom = data;
        break;
      }

      lastInsertError = error;
      // Só tenta outro código se for colisão de UNIQUE (23505); qualquer outro erro para imediatamente!
      if (error?.code !== '23505') break;
    }

    if (!createdRoom) {
      console.error('[bounty/rooms POST] bt_rooms insert failed:', lastInsertError);
      const diag = diagnoseSupabaseError(lastInsertError, 'Não foi possível criar a sala.');
      return NextResponse.json({ ok: false, error: diag }, { status: 500 });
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
      return NextResponse.json({ ok: false, error: diag }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      ...sanitizeRoomForClient({ room: createdRoom, players: [hostPlayer], viewerUserId: auth.user.id }),
    });
  } catch (err) {
    console.error('[bounty/rooms POST] unexpected:', err);
    return NextResponse.json(
      { ok: false, error: { code: 'SERVER_ERROR', message: err?.message || 'Erro interno ao criar a sala.' } },
      { status: 500 }
    );
  }
}
