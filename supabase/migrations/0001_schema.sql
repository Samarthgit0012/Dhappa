-- Dhappa: schema.
-- Everything lives in the private "game" schema, which the API does not expose.
-- Phones can only call the functions in 0003_api.sql.

create schema if not exists game;
revoke all on schema game from public, anon, authenticated;

create table game.games (
  id             uuid primary key default gen_random_uuid(),
  code           text not null unique,
  status         text not null default 'lobby' check (status in ('lobby','running','ended')),
  zone           jsonb,
  round_s        int  not null default 1800 check (round_s between 120 and 7200),
  head_start_s   int  not null default 180  check (head_start_s between 30 and 900),
  ping_s         int  not null default 180  check (ping_s between 30 and 600),
  hunter_count   int  check (hunter_count between 1 and 23),   -- null = 1 per 5 players
  tag_rule       text not null default 'spectate' check (tag_rule in ('spectate','join_hunters')),
  fuzz_m         int  not null default 75 check (fuzz_m between 40 and 300),
  started_at     timestamptz,
  hunt_starts_at timestamptz,
  ends_at        timestamptz,
  next_ping_at   timestamptz,
  ended_at       timestamptz,
  winner         text check (winner in ('hunters','hiders')),
  end_reason     text,
  created_at     timestamptz not null default now()
);

create table game.players (
  id                uuid primary key default gen_random_uuid(),
  game_id           uuid not null references game.games(id) on delete cascade,
  user_id           uuid not null,
  name              text not null,
  is_host           boolean not null default false,
  role              text check (role in ('hunter','hider','spectator')),
  start_role        text check (start_role in ('hunter','hider')),
  state             text not null default 'active' check (state in ('active','tagged','out','left')),
  wants_hunt        boolean not null default false,
  rules_accepted_at timestamptz,
  gps_ok            boolean not null default false,
  last_seen_at      timestamptz not null default now(),
  outside_since     timestamptz,
  sos_at            timestamptz,
  caught_at         timestamptz,
  joined_at         timestamptz not null default now(),
  unique (game_id, user_id)
);
create index players_user_idx on game.players (user_id);

-- Latest position only: one row per player, updated in place.
create table game.positions (
  player_id  uuid primary key references game.players(id) on delete cascade,
  lat        double precision not null,
  lng        double precision not null,
  acc        double precision,
  updated_at timestamptz not null default now()
);

-- A point roughly every 10 s, kept only for the replay.
create table game.tracks (
  id        bigint generated always as identity primary key,
  game_id   uuid not null references game.games(id) on delete cascade,
  player_id uuid not null references game.players(id) on delete cascade,
  at        timestamptz not null default now(),
  lat       double precision not null,
  lng       double precision not null
);
create index tracks_player_idx on game.tracks (player_id, at desc);
create index tracks_game_idx on game.tracks (game_id);

-- The last blurred location of each hider. true_lat/true_lng never leave the server.
create table game.pings (
  player_id uuid primary key references game.players(id) on delete cascade,
  game_id   uuid not null references game.games(id) on delete cascade,
  lat       double precision not null,
  lng       double precision not null,
  radius_m  int not null,
  taken_at  timestamptz not null,
  fix_at    timestamptz not null,
  true_lat  double precision not null,
  true_lng  double precision not null
);
create index pings_game_idx on game.pings (game_id);

create table game.tag_claims (
  id          uuid primary key default gen_random_uuid(),
  game_id     uuid not null references game.games(id) on delete cascade,
  hunter_id   uuid not null references game.players(id) on delete cascade,
  hider_id    uuid not null references game.players(id) on delete cascade,
  status      text not null default 'pending' check (status in ('pending','confirmed','rejected','expired')),
  distance_m  double precision,  -- server only
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index one_pending_per_hunter on game.tag_claims (hunter_id) where status = 'pending';
create unique index one_pending_per_hider  on game.tag_claims (hider_id)  where status = 'pending';
create index tag_claims_game_idx on game.tag_claims (game_id);

create table game.events (
  id        bigint generated always as identity primary key,
  game_id   uuid not null references game.games(id) on delete cascade,
  at        timestamptz not null default now(),
  kind      text not null,
  player_id uuid references game.players(id) on delete cascade,
  other_id  uuid references game.players(id) on delete cascade
);
create index events_game_idx on game.events (game_id, id desc);

-- Slows down guessing of room codes.
create table game.join_failures (
  user_id uuid not null,
  at      timestamptz not null default now()
);
create index join_failures_user_idx on game.join_failures (user_id, at);

-- Defence in depth: RLS on, no policies, so nothing is readable even if a grant slips.
alter table game.games         enable row level security;
alter table game.players       enable row level security;
alter table game.positions     enable row level security;
alter table game.tracks        enable row level security;
alter table game.pings         enable row level security;
alter table game.tag_claims    enable row level security;
alter table game.events        enable row level security;
alter table game.join_failures enable row level security;
