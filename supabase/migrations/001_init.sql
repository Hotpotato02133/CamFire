-- CamFire Phase 2 Initial Schema (Supabase Free Tier)

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (char_length(code) between 4 and 8),
  host_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'lobby' check (status in ('lobby', 'active', 'ended')),
  mode text not null default 'skirmish' check (mode in ('skirmish', 'quickdraw', 'ffa')),
  max_players int not null default 6 check (max_players between 2 and 12),
  created_at timestamptz not null default now()
);

create table if not exists public.room_players (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  callsign text not null check (char_length(callsign) between 2 and 16),
  weapon_id text not null default 'pistol_9mm',
  hp int not null default 100 check (hp between 0 and 100),
  kills int not null default 0,
  deaths int not null default 0,
  is_in_cover boolean not null default false,
  is_alive boolean not null default true,
  yaw_offset_deg real not null default 0,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table if not exists public.match_summaries (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  winner_id uuid references auth.users(id),
  duration_sec int not null,
  summary jsonb not null default '{}'::jsonb,
  ended_at timestamptz not null default now()
);

alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.match_summaries enable row level security;

create policy "rooms_select" on public.rooms for select to authenticated using (true);
create policy "rooms_insert" on public.rooms for insert to authenticated with check (auth.uid() = host_id);
create policy "rooms_update_host" on public.rooms for update to authenticated using (auth.uid() = host_id);

create policy "players_select" on public.room_players for select to authenticated using (true);
create policy "players_upsert_self" on public.room_players for insert to authenticated with check (auth.uid() = user_id);
create policy "players_update_self" on public.room_players for update to authenticated using (auth.uid() = user_id);
create policy "players_delete_host_or_self" on public.room_players for delete to authenticated
  using (
    auth.uid() = user_id
    or exists (select 1 from public.rooms r where r.id = room_id and r.host_id = auth.uid())
  );

create policy "summaries_select" on public.match_summaries for select to authenticated using (true);
create policy "summaries_insert_host" on public.match_summaries for insert to authenticated
  with check (exists (select 1 from public.rooms r where r.id = room_id and r.host_id = auth.uid()));
