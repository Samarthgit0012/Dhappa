// A practice round against computer players, run entirely on this phone: no account,
// no server, and no location leaves the device. It answers the same calls as the
// online game, so every game screen works unchanged.
import { GameError } from './errors.ts';
import { isOutside } from './geo.ts';
import type { Fix, GameEvent, LatLng, Ping, Player, Replay, View, Zone } from './types.ts';

export const PRACTICE_ID = 'practice';

const HEAD_MS = 15_000;
const ROUND_MS = 180_000;
const PING_MS = 30_000;
const FUZZ_M = 30;
const RADIUS_M = 150;
const CONFIRM_MS = 3_000;
const NO_GPS_MS = 10_000;
const FALLBACK: LatLng = [40.7812, -73.9665]; // used when the phone gives no location

const BOTS = [
  { id: 'luna', name: 'Luna (computer)', role: 'hider', dist: 85, angle: 0.8 },
  { id: 'pip', name: 'Pip (computer)', role: 'hider', dist: 110, angle: 3.6 },
  { id: 'leo', name: 'Leo (computer)', role: 'hunter', dist: 45, angle: 2.2 },
] as const;

type Claim = { claim_id: string; hider_id: string; status: 'pending' | 'confirmed' | 'expired'; created_at: number; resolved_at: number | null };
type State = {
  startedAt: number | null; // null until the safety rules are accepted
  centre: LatLng | null;
  located: boolean; // the zone is around this phone, not the stand-in spot
  caught: Record<string, number>;
  claim: Claim | null;
  pings: Ping[];
  nextPing: number;
  events: GameEvent[];
  tracks: Record<string, [number, number, number][]>;
  trackedAt: number;
  sos: boolean;
  outsideSince: number | null;
  ended: { at: number; winner: 'hunters' | 'hiders' | null; reason: 'all_caught' | 'time_up' | 'host_ended' } | null;
};

let state: State | null = null;

let myName = 'You';

export function start(name = ''): void {
  myName = name.trim() || 'You';
  state = {
    startedAt: null, centre: null, located: false, caught: {}, claim: null, pings: [], nextPing: 0,
    events: [], tracks: {}, trackedAt: 0, sos: false, outsideSince: null, ended: null,
  };
}

function current(): State {
  if (!state) throw new GameError('NOT_IN_GAME', 'The practice round is over.');
  return state;
}

const zoneOf = (s: State): Zone | null => (s.centre ? { type: 'circle', center: s.centre, radius: RADIUS_M } : null);

const shift = (from: LatLng, metres: number, angle: number): LatLng => [
  from[0] + (metres * Math.cos(angle)) / 111320,
  from[1] + (metres * Math.sin(angle)) / (111320 * Math.cos((from[0] * Math.PI) / 180)),
];

/** Computer players stroll in slow circles around the middle of the zone. */
function botAt(s: State, i: number, now: number): LatLng {
  const bot = BOTS[i]!;
  const seconds = (now - (s.startedAt ?? now)) / 1000;
  return shift(s.centre ?? FALLBACK, bot.dist, bot.angle + (seconds * 0.8) / bot.dist);
}

function event(s: State, now: number, kind: string, player_id: string | null, other_id: string | null) {
  s.events.push({ id: s.events.length + 1, at: now, kind, player_id, other_id });
}

function finish(s: State, now: number, winner: 'hunters' | 'hiders' | null, reason: 'all_caught' | 'time_up' | 'host_ended') {
  s.ended = { at: now, winner, reason };
  s.pings = [];
  if (s.claim?.status === 'pending') s.claim = { ...s.claim, status: 'expired', resolved_at: now };
}

function tick(s: State, fix: Fix | null, now: number) {
  if (s.startedAt === null || s.ended) return;
  if (fix && !s.located) {
    // A late first fix moves the whole practice to where the player really is.
    s.located = true;
    s.centre = [fix.lat, fix.lng];
    s.tracks = {};
    if (s.pings.length) {
      s.pings = [];
      s.nextPing = now;
    }
  } else if (!s.centre && now - s.startedAt >= NO_GPS_MS) {
    s.centre = FALLBACK;
  }
  const huntStarts = s.startedAt + HEAD_MS;
  if (s.claim?.status === 'pending' && now - s.claim.created_at >= CONFIRM_MS) {
    s.claim = { ...s.claim, status: 'confirmed', resolved_at: now };
    s.caught[s.claim.hider_id] = now;
    s.pings = s.pings.filter((p) => p.id !== s.claim!.hider_id);
    event(s, now, 'tag', s.claim.hider_id, 'you');
  }
  const free = BOTS.map((b, i) => ({ b, i })).filter(({ b }) => b.role === 'hider' && !s.caught[b.id]);
  if (free.length === 0) return finish(s, now, 'hunters', 'all_caught');
  if (now >= huntStarts + ROUND_MS) return finish(s, now, 'hiders', 'time_up');

  if (s.centre && now >= s.nextPing) {
    s.pings = free.map(({ b, i }) => {
      const at = shift(botAt(s, i, now), FUZZ_M * (0.25 + 0.35 * Math.random()), Math.random() * 2 * Math.PI);
      return { id: b.id, lat: at[0], lng: at[1], r: FUZZ_M, taken_at: now, fix_at: now };
    });
    s.nextPing = now + PING_MS;
  }

  const zone = zoneOf(s);
  if (fix && zone && isOutside(zone, [fix.lat, fix.lng], fix.acc)) s.outsideSince ??= now;
  else s.outsideSince = null;

  if (s.centre && now - s.trackedAt >= 4_000) {
    s.trackedAt = now;
    const add = (id: string, p: LatLng) => (s.tracks[id] ??= []).push([(now - s.startedAt!) / 1000, p[0], p[1]]);
    if (fix) add('you', [fix.lat, fix.lng]);
    BOTS.forEach((b, i) => { if (!s.caught[b.id]) add(b.id, botAt(s, i, now)); });
  }
}

function view(s: State, now: number): View {
  const running = s.startedAt !== null && !s.ended;
  const huntStarts = s.startedAt === null ? null : s.startedAt + HEAD_MS;
  const base = { is_host: false, wants_hunt: false, ready: true, online: true, sos: false };
  const players: Player[] = [
    {
      ...base, id: 'you', name: myName, role: 'hunter', start_role: 'hunter', state: 'active', is_host: true,
      sos: s.sos, caught_at: null, tags: Object.keys(s.caught).length, team: null, out_until: null, deaths: 0,
    },
    ...BOTS.map((b): Player => ({
      ...base, id: b.id, name: b.name, start_role: b.role,
      role: s.caught[b.id] ? 'spectator' : b.role,
      state: s.caught[b.id] ? 'tagged' : 'active',
      caught_at: s.caught[b.id] ?? null, tags: 0, team: null, out_until: null, deaths: 0,
    })),
  ];
  const claim = s.claim && (s.claim.status === 'pending' || now - (s.claim.resolved_at ?? 0) < 15_000) ? s.claim : null;
  return {
    server_now: now,
    game: {
      id: PRACTICE_ID, code: 'PRACTICE', status: s.ended ? 'ended' : running ? 'running' : 'lobby',
      zone: zoneOf(s), round_s: ROUND_MS / 1000, head_start_s: HEAD_MS / 1000, ping_s: PING_MS / 1000,
      hunter_count: 2, tag_rule: 'spectate', fuzz_m: FUZZ_M,
      mode: 'manhunt', respawn_s: 20, team_a: 'red', team_b: 'green', score_a: 0, score_b: 0,
      started_at: s.startedAt, hunt_starts_at: huntStarts, ends_at: huntStarts === null ? null : huntStarts + ROUND_MS,
      next_ping_at: running ? s.nextPing : null, ended_at: s.ended?.at ?? null,
      winner: s.ended?.winner ?? null, end_reason: s.ended?.reason ?? null,
    },
    me: {
      id: 'you', role: 'hunter', start_role: 'hunter', state: 'active', is_host: true, wants_hunt: true,
      rules_accepted: s.startedAt !== null, outside_since: s.outsideSince, sos: s.sos, team: null, out_until: null,
    },
    players,
    positions: running && s.centre
      ? BOTS.flatMap((b, i) => {
          if (b.role !== 'hunter') return [];
          const at = botAt(s, i, now);
          return [{ id: b.id, lat: at[0], lng: at[1], acc: 5, at: now }];
        })
      : [],
    pings: s.pings,
    incoming_tag: null,
    outgoing_tag: claim,
    events: s.events.slice(-12),
  };
}

export async function ready(v: { rules?: boolean }): Promise<void> {
  const s = current();
  if (v.rules && s.startedAt === null) {
    s.startedAt = Date.now();
    s.nextPing = s.startedAt + HEAD_MS;
  }
}

export async function sync(fix: Fix | null): Promise<View> {
  const s = current();
  const now = Date.now();
  tick(s, fix, now);
  return view(s, now);
}

export async function claimTag(hider: string): Promise<void> {
  const s = current();
  const now = Date.now();
  if (s.startedAt === null || s.ended || now < s.startedAt + HEAD_MS) throw new GameError('NOT_HUNTING');
  if (s.outsideSince) throw new GameError('YOU_ARE_OUTSIDE');
  if (s.claim?.status === 'pending') throw new GameError('TAG_PENDING');
  if (!BOTS.some((b) => b.id === hider && b.role === 'hider') || s.caught[hider]) throw new GameError('BAD_HIDER');
  s.claim = { claim_id: `${PRACTICE_ID}-${now}`, hider_id: hider, status: 'pending', created_at: now, resolved_at: null };
}

export async function sos(on: boolean): Promise<void> {
  current().sos = on;
}

export async function leave(): Promise<void> {
  state = null;
}

export async function end(): Promise<void> {
  const s = current();
  if (!s.ended) finish(s, Date.now(), null, 'host_ended');
}

export async function replay(): Promise<Replay> {
  const s = current();
  const ended = s.ended?.at ?? Date.now();
  return {
    started_at: s.startedAt ?? ended, ended_at: ended, expires_at: ended + 3_600_000,
    zone: zoneOf(s), tracks: s.tracks, events: s.events,
  };
}
