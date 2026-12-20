export type LatLng = [number, number];
export type Zone =
  | { type: 'circle'; center: LatLng; radius: number }
  | { type: 'polygon'; points: LatLng[] };

export type Role = 'hunter' | 'hider' | 'spectator' | 'fighter';
export type Team = 'red' | 'green' | 'blue';
export type GameMode = 'manhunt' | 'scope';
export type PlayerState = 'active' | 'tagged' | 'out' | 'left';
export type TagRule = 'spectate' | 'join_hunters';

export type Settings = {
  zone: Zone | null;
  round_s: number;
  head_start_s: number;
  ping_s: number;
  hunter_count: number | null;
  tag_rule: TagRule;
  fuzz_m: number;
  mode: GameMode;
  respawn_s: number;
  team_a: Team;
  team_b: Team;
};

export type Game = Settings & {
  id: string;
  code: string;
  status: 'lobby' | 'running' | 'ended';
  started_at: number | null;
  hunt_starts_at: number | null;
  ends_at: number | null;
  next_ping_at: number | null;
  ended_at: number | null;
  winner: 'hunters' | 'hiders' | Team | 'tie' | null;
  end_reason: 'all_caught' | 'no_hunters' | 'time_up' | 'host_ended' | 'team_empty' | null;
  score_a: number;
  score_b: number;
};

export type Player = {
  id: string;
  name: string;
  role: Role | null;
  start_role: 'hunter' | 'hider' | 'fighter' | null;
  state: PlayerState;
  is_host: boolean;
  wants_hunt: boolean;
  ready: boolean;
  online: boolean;
  sos: boolean;
  caught_at: number | null;
  tags: number;
  team: Team | null;
  out_until: number | null;
  deaths: number;
};

export type Me = {
  id: string;
  role: Role | null;
  start_role: 'hunter' | 'hider' | 'fighter' | null;
  state: PlayerState;
  is_host: boolean;
  wants_hunt: boolean;
  rules_accepted: boolean;
  outside_since: number | null;
  sos: boolean;
  team: Team | null;
  out_until: number | null;
};

export type Position = { id: string; lat: number; lng: number; acc: number | null; at: number };
export type Ping = { id: string; lat: number; lng: number; r: number; taken_at: number; fix_at: number };
export type GameEvent = { id: number; at: number; kind: string; player_id: string | null; other_id: string | null };

export type View = {
  server_now: number;
  game: Game;
  me: Me;
  players: Player[];
  positions: Position[];
  pings: Ping[];
  incoming_tag: { claim_id: string; hunter_id: string; created_at: number } | null;
  outgoing_tag: {
    claim_id: string;
    hider_id: string;
    status: 'pending' | 'confirmed' | 'rejected' | 'expired';
    created_at: number;
    resolved_at: number | null;
  } | null;
  events: GameEvent[];
};

export type Replay = {
  started_at: number;
  ended_at: number;
  expires_at: number;
  zone: Zone | null;
  tracks: Record<string, [number, number, number][]>;
  events: GameEvent[];
};

export type Fix = { lat: number; lng: number; acc: number; at: number };
