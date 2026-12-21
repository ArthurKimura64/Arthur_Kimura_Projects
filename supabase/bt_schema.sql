-- ============================================================================
-- MERC-OS // BOUNTY TABLET — SUPABASE SCHEMA (FREE TIER READY)
-- ============================================================================
-- Execute este arquivo inteiro no SQL Editor do seu projeto Supabase.
-- Ele é IDEMPOTENTE (pode rodar mais de uma vez sem erro) e usa:
--   1. `game_profiles`: perfil compartilhado para TODOS os jogos em `/jogos`.
--   2. Prefixo `bt_`: tabelas isoladas do Bounty Tablet para coexistir com
--      outros protótipos no mesmo projeto Supabase gratuito.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. PERFIL GLOBAL DA ÁREA /jogos (compartilhado entre todos os seus jogos)
-- ----------------------------------------------------------------------------
create table if not exists public.game_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null check (char_length(trim(nickname)) between 2 and 24),
  avatar_color text not null default '#62c370',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.game_profiles enable row level security;

drop policy if exists "game_profiles_select_auth" on public.game_profiles;
create policy "game_profiles_select_auth"
  on public.game_profiles
  for select
  to authenticated
  using (true);

drop policy if exists "game_profiles_insert_own" on public.game_profiles;
create policy "game_profiles_insert_own"
  on public.game_profiles
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "game_profiles_update_own" on public.game_profiles;
create policy "game_profiles_update_own"
  on public.game_profiles
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Trigger automático: ao criar usuário no Supabase Auth, cria seu game_profile
create or replace function public.handle_new_game_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  raw_nick text;
  raw_color text;
begin
  raw_nick := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'nickname'), ''),
    split_part(coalesce(new.email, 'agente'), '@', 1)
  );
  if char_length(raw_nick) < 2 then
    raw_nick := 'Agente_' || substr(new.id::text, 1, 4);
  end if;
  raw_nick := left(raw_nick, 24);

  raw_color := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'avatar_color'), ''),
    '#62c370'
  );

  insert into public.game_profiles (user_id, nickname, avatar_color)
  values (new.id, raw_nick, raw_color)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_game_profile on auth.users;
create trigger on_auth_user_created_game_profile
  after insert on auth.users
  for each row execute function public.handle_new_game_user();

-- ----------------------------------------------------------------------------
-- 2. SALAS MULTIPLAYER DO BOUNTY TABLET (`bt_rooms`)
-- ----------------------------------------------------------------------------
create table if not exists public.bt_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (char_length(code) = 6),
  host_user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'LOBBY' check (status in ('LOBBY', 'RUNNING', 'FINISHED')),
  max_players int not null default 4 check (max_players between 2 and 4),
  fill_bots boolean not null default true,
  tick_interval_ms int not null default 1000 check (tick_interval_ms between 500 and 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_bt_rooms_code on public.bt_rooms (code);
create index if not exists idx_bt_rooms_status_updated on public.bt_rooms (status, updated_at desc);

alter table public.bt_rooms enable row level security;

-- Apenas leitura pública de salas em LOBBY para usuários logados; toda escrita é via API (service_role)
drop policy if exists "bt_rooms_select_lobby" on public.bt_rooms;
create policy "bt_rooms_select_lobby"
  on public.bt_rooms
  for select
  to authenticated
  using (status = 'LOBBY');

-- ----------------------------------------------------------------------------
-- 3. JOGADORES E BOTS DA SALA (`bt_room_players`)
-- ----------------------------------------------------------------------------
create table if not exists public.bt_room_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.bt_rooms(id) on delete cascade,
  team_id text not null,
  user_id uuid references auth.users(id) on delete set null,
  codename text not null check (char_length(trim(codename)) between 2 and 24),
  color text not null default '#62c370',
  is_bot boolean not null default false,
  bot_profile_id text,
  is_ready boolean not null default false,
  -- Segredo individual para assinar o canal Realtime privado do jogador (Fog of War)
  channel_key text not null default md5(random()::text || clock_timestamp()::text),
  joined_at timestamptz not null default now(),
  unique (room_id, team_id),
  unique (room_id, user_id)
);

create index if not exists idx_bt_room_players_room on public.bt_room_players (room_id);
create index if not exists idx_bt_room_players_user on public.bt_room_players (user_id);

alter table public.bt_room_players enable row level security;

-- BLOQUEADA PARA CLIENTE: nenhuma policy de SELECT/INSERT/UPDATE/DELETE para anon/authenticated.
-- Motivo: impede que outro jogador leia o `channel_key` privado dos adversários.
-- O Next.js Route Handler (com SUPABASE_SERVICE_ROLE_KEY) filtra e retorna apenas dados seguros.

-- ----------------------------------------------------------------------------
-- 4. ESTADO AUTORITATIVO DA PARTIDA (`bt_matches`)
-- ----------------------------------------------------------------------------
create table if not exists public.bt_matches (
  room_id uuid primary key references public.bt_rooms(id) on delete cascade,
  server_state jsonb not null,
  version int not null default 1,
  last_tick_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.bt_matches enable row level security;

-- BLOQUEADA 100% PARA CLIENTE (ZERO POLICIES).
-- Nenhum navegador pode consultar `server_state` (onde está `treasureSectorId` e pistas rivais).
-- Apenas o servidor Next.js via `service_role` acessa esta tabela.

-- ----------------------------------------------------------------------------
-- 5. FUNÇÃO DE LIMPEZA DE SALAS ANTIGAS (mantém o banco enxuto no Free Tier)
-- ----------------------------------------------------------------------------
create or replace function public.bt_cleanup_stale_rooms(max_age_hours int default 12)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count int;
begin
  delete from public.bt_rooms
  where updated_at < now() - make_interval(hours => max_age_hours);

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;
