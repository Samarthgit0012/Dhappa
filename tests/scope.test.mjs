import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startDb, rpc } from './db.mjs';

let db;
before(async () => { db = await startDb(); });
after(async () => { await db.stop(); });

const q = (sql, args) => db.pool.query(sql, args).then((r) => r.rows);
const PARK = [28.5933, 77.2197];
const at = (north, east) => ({
  p_lat: PARK[0] + north / 111320,
  p_lng: PARK[1] + east / (111320 * Math.cos((PARK[0] * Math.PI) / 180)),
});

// Pretend `s` seconds have passed.
async function forward(game, s) {
  const i = `interval '${Number(s)} seconds'`;
  await q(`update game.games set started_at = started_at - ${i}, hunt_starts_at = hunt_starts_at - ${i},
           ends_at = ends_at - ${i}, ended_at = ended_at - ${i} where id = $1`, [game]);
  await q(`update game.players set outside_since = outside_since - ${i}, out_until = out_until - ${i},
           last_fire_at = last_fire_at - ${i} where game_id = $1`, [game]);
  await q(`update game.tag_claims set created_at = created_at - ${i}, resolved_at = resolved_at - ${i} where game_id = $1`, [game]);
}

async function newUser() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}

const call = (user, fn, args) => rpc(db.pool, user, fn, args);
const sync = (user, game, pos) => call(user, 'sync', { p_game: game, ...pos });

// n players join, then the host switches the room to Scope. Teams alternate in join order:
// players 0, 2, 4 are red and 1, 3, 5 are green.
async function lobby(n = 6, settings = {}) {
  const users = [];
  for (let i = 0; i < n; i++) users.push(await newUser());
  const { game_id: game, code } = await call(users[0], 'create_game', { p_name: 'Host' });
  for (let i = 1; i < n; i++) await call(users[i], 'join_game', { p_code: code, p_name: `P${i}` });
  await call(users[0], 'update_settings', {
    p_game: game,
    p_settings: { mode: 'scope', zone: { type: 'circle', center: PARK, radius: 300 }, head_start_s: 30, round_s: 600, ...settings },
  });
  for (let i = 0; i < n; i++) await call(users[i], 'set_ready', { p_game: game, p_rules_accepted: true, p_gps_ok: true });
  return { game, code, users };
}

// Everybody stands somewhere safe, the round starts and the get-ready time is over.
async function fighting(n = 6, settings = {}) {
  const s = await lobby(n, settings);
  assert.deepEqual(await call(s.users[0], 'start_game', { p_game: s.game }), { ok: true });
  // red 0 at the origin; red 2 next to them; green 1 is 20 m north; green 3 is 200 m away; others far apart.
  s.pos = [at(0, 0), at(20, 0), at(5, 0), at(200, 0), at(-150, 100), at(-100, -200)].slice(0, n);
  for (let i = 0; i < n; i++) await sync(s.users[i], s.game, s.pos[i]);
  await forward(s.game, 31);
  s.view = (i) => sync(s.users[i], s.game, s.pos[i]);
  s.ids = [];
  for (let i = 0; i < n; i++) s.ids.push((await s.view(i)).me.id);
  return s;
}

describe('lobby', () => {
  test('switching to Scope splits the room into two teams; late joiners fill the smaller one', async () => {
    const s = await lobby(5);
    const v = await sync(s.users[0], s.game, at(0, 0));
    assert.equal(v.game.mode, 'scope');
    assert.deepEqual([v.game.team_a, v.game.team_b], ['red', 'green']);
    assert.deepEqual(v.players.map((p) => p.team), ['red', 'green', 'red', 'green', 'red']);
    assert.equal(v.me.team, 'red');
    const late = await newUser();
    await call(late, 'join_game', { p_code: s.code, p_name: 'Late' });
    const v2 = await sync(s.users[0], s.game, at(0, 0));
    assert.equal(v2.players.at(-1).team, 'green');
  });

  test('players can switch team in the lobby only, and only to a real team', async () => {
    const s = await lobby(4);
    assert.deepEqual(await call(s.users[1], 'set_team', { p_game: s.game, p_team: 'red' }), { ok: true });
    assert.equal((await sync(s.users[1], s.game, at(0, 0))).me.team, 'red');
    assert.equal((await call(s.users[1], 'set_team', { p_game: s.game, p_team: 'blue' })).error, 'BAD_TEAM');
    await call(s.users[0], 'update_settings', { p_game: s.game, p_settings: { team_b: 'blue' } });
    assert.deepEqual(await call(s.users[1], 'set_team', { p_game: s.game, p_team: 'blue' }), { ok: true });
    await call(s.users[1], 'set_team', { p_game: s.game, p_team: 'red' });
    await call(s.users[0], 'start_game', { p_game: s.game });
    assert.equal((await call(s.users[1], 'set_team', { p_game: s.game, p_team: 'blue' })).error, 'ALREADY_STARTED');
  });

  test('the same colour cannot be both teams, and bad modes are refused', async () => {
    const s = await lobby(2);
    await assert.rejects(call(s.users[0], 'update_settings', { p_game: s.game, p_settings: { team_b: 'red' } }), /BAD_SETTINGS/);
    await assert.rejects(call(s.users[0], 'update_settings', { p_game: s.game, p_settings: { mode: 'tank' } }), /BAD_SETTINGS/);
  });

  test('a start needs someone on each team', async () => {
    const s = await lobby(4);
    for (const i of [1, 3]) await call(s.users[i], 'set_team', { p_game: s.game, p_team: 'red' });
    assert.equal((await call(s.users[0], 'start_game', { p_game: s.game })).error, 'NEED_BOTH_TEAMS');
    await call(s.users[1], 'set_team', { p_game: s.game, p_team: 'green' });
    assert.deepEqual(await call(s.users[0], 'start_game', { p_game: s.game }), { ok: true });
  });

  test('switching back to Manhunt clears the teams', async () => {
    const s = await lobby(3);
    await call(s.users[0], 'update_settings', { p_game: s.game, p_settings: { mode: 'manhunt' } });
    const v = await sync(s.users[0], s.game, at(0, 0));
    assert.deepEqual(v.players.map((p) => p.team), [null, null, null]);
  });
});

describe('a round', () => {
  test('everyone starts as a fighter; you see your own team on the map and never the other team', async () => {
    const s = await fighting();
    const v = await s.view(0);
    assert.equal(v.game.status, 'running');
    assert.ok(v.players.every((p) => p.role === 'fighter' && p.state === 'active'));
    assert.deepEqual(v.positions.map((p) => p.id).sort(), [s.ids[2], s.ids[4]].sort(), 'only the other two reds');
    assert.deepEqual(v.pings, []);
    const g = await s.view(1);
    assert.deepEqual(g.positions.map((p) => p.id).sort(), [s.ids[3], s.ids[5]].sort(), 'only the other two greens');
  });

  test('nobody can shoot before the get-ready time ends', async () => {
    const s = await lobby(4);
    await call(s.users[0], 'start_game', { p_game: s.game });
    await sync(s.users[0], s.game, at(0, 0)); await sync(s.users[1], s.game, at(10, 0));
    assert.equal((await call(s.users[0], 'fire', { p_game: s.game })).error, 'NOT_FIGHTING');
  });

  test('a shot asks the nearest enemy; a teammate or a far-away enemy is never the target', async () => {
    const s = await fighting();
    // Teammate (red 2) is 5 m away, green 1 is 20 m away, green 3 is 200 m away.
    const r = await call(s.users[0], 'fire', { p_game: s.game });
    assert.equal(r.result, 'ASKED');
    assert.equal(r.target, 'P1');
    assert.equal('distance' in r, false, 'no distance is returned');
    const v = await s.view(1);
    assert.equal(v.incoming_tag.hunter_id, s.ids[0]);
    assert.equal((await s.view(0)).outgoing_tag.hider_id, s.ids[1]);
    assert.equal((await s.view(2)).incoming_tag ?? null, null, 'teammate was not asked');
  });

  test('nobody within 50 m means nothing happens', async () => {
    const s = await fighting();
    s.pos[1] = at(70, 0); await s.view(1);
    assert.equal((await call(s.users[0], 'fire', { p_game: s.game })).result, 'NO_TARGET');
    assert.equal((await q('select count(*)::int n from game.tag_claims where game_id = $1', [s.game]))[0].n, 0);
  });

  test('shots are rate limited, and one shot can be pending at a time', async () => {
    const s = await fighting();
    assert.equal((await call(s.users[0], 'fire', { p_game: s.game })).result, 'ASKED');
    assert.equal((await call(s.users[0], 'fire', { p_game: s.game })).error, 'TOO_FAST');
    await forward(s.game, 2);
    assert.equal((await call(s.users[0], 'fire', { p_game: s.game })).error, 'TAG_PENDING');
  });

  test('"yes, I was hit" scores for the shooter\'s team and sits the victim out', async () => {
    const s = await fighting();
    await call(s.users[0], 'fire', { p_game: s.game });
    const claim = (await s.view(1)).incoming_tag.claim_id;
    assert.deepEqual(await call(s.users[1], 'answer_tag', { p_claim: claim, p_yes: true }), { ok: true });
    const v = await s.view(0);
    assert.equal(v.game.score_a, 1);
    assert.equal(v.game.score_b, 0);
    const victim = v.players.find((p) => p.id === s.ids[1]);
    assert.equal(victim.state, 'tagged');
    assert.equal(victim.deaths, 1);
    assert.equal(v.players.find((p) => p.id === s.ids[0]).tags, 1);
    assert.ok(victim.out_until > v.server_now && victim.out_until <= v.server_now + 21000, 'sits out about 20 s');
    assert.ok(v.events.some((e) => e.kind === 'hit' && e.player_id === s.ids[1] && e.other_id === s.ids[0]));
    // The hit player cannot shoot, and cannot be shot.
    assert.equal((await call(s.users[1], 'fire', { p_game: s.game })).error, 'YOU_ARE_DOWN');
    await forward(s.game, 2);
    assert.equal((await call(s.users[0], 'fire', { p_game: s.game })).result, 'NO_TARGET');
  });

  test('after the respawn time the player is back in the fight', async () => {
    const s = await fighting(6, { respawn_s: 20 });
    await call(s.users[0], 'fire', { p_game: s.game });
    await call(s.users[1], 'answer_tag', { p_claim: (await s.view(1)).incoming_tag.claim_id, p_yes: true });
    await forward(s.game, 10);
    assert.equal((await s.view(1)).me.state, 'tagged');
    await forward(s.game, 11);
    const v = await s.view(1);
    assert.equal(v.me.state, 'active');
    assert.equal(v.me.out_until, null);
    assert.ok(v.events.some((e) => e.kind === 'respawn' && e.player_id === s.ids[1]));
    assert.equal((await call(s.users[1], 'fire', { p_game: s.game })).result, 'ASKED');
  });

  test('"that was not me" gives no point, and that pair has to wait before it is asked again', async () => {
    const s = await fighting();
    assert.equal((await call(s.users[0], 'fire', { p_game: s.game })).target, 'P1');
    await call(s.users[1], 'answer_tag', { p_claim: (await s.view(1)).incoming_tag.claim_id, p_yes: false });
    assert.equal((await s.view(0)).game.score_a, 0);
    await forward(s.game, 2);
    assert.equal((await call(s.users[0], 'fire', { p_game: s.game })).result, 'NO_TARGET', 'P1 was rejected and P3 is too far');
    await forward(s.game, 31);
    assert.equal((await call(s.users[0], 'fire', { p_game: s.game })).target, 'P1');
  });

  test('a shot nobody answers counts after 8 seconds', async () => {
    const s = await fighting();
    await call(s.users[0], 'fire', { p_game: s.game });
    await forward(s.game, 5);
    assert.equal((await s.view(0)).game.score_a, 0);
    await forward(s.game, 4);
    const v = await s.view(0);
    assert.equal(v.game.score_a, 1);
    assert.equal(v.players.find((p) => p.id === s.ids[1]).state, 'tagged');
  });

  test('a hit player is asked only once at a time, so two shooters cannot pile on', async () => {
    const s = await fighting();
    s.pos[2] = at(10, 5); await s.view(2);
    await call(s.users[0], 'fire', { p_game: s.game });
    assert.equal((await call(s.users[2], 'fire', { p_game: s.game })).result, 'NO_TARGET');
  });

  test('time up: the team with more hits wins; equal hits is a tie', async () => {
    let s = await fighting();
    await call(s.users[0], 'fire', { p_game: s.game });
    await call(s.users[1], 'answer_tag', { p_claim: (await s.view(1)).incoming_tag.claim_id, p_yes: true });
    await forward(s.game, 700);
    let v = await s.view(0);
    assert.equal(v.game.status, 'ended');
    assert.equal(v.game.winner, 'red');
    assert.equal(v.game.end_reason, 'time_up');

    s = await fighting();
    await forward(s.game, 700);
    v = await s.view(0);
    assert.equal(v.game.winner, 'tie');
  });

  test('a team that leaves the game loses', async () => {
    const s = await fighting(4);
    await call(s.users[1], 'leave_game', { p_game: s.game });
    assert.equal((await s.view(0)).game.status, 'running');
    await call(s.users[3], 'leave_game', { p_game: s.game });
    const v = await s.view(0);
    assert.equal(v.game.status, 'ended');
    assert.equal(v.game.winner, 'red');
    assert.equal(v.game.end_reason, 'team_empty');
  });

  test('shooting from outside the zone is refused', async () => {
    const s = await fighting();
    s.pos[0] = at(0, 400); await s.view(0);
    await forward(s.game, 70);
    s.pos[0] = at(0, 400); await s.view(0);
    assert.equal((await call(s.users[0], 'fire', { p_game: s.game })).error, 'YOU_ARE_OUTSIDE');
  });

  test('a stale or missing GPS fix cannot shoot', async () => {
    const s = await fighting();
    await q('update game.positions set updated_at = now() - interval \'60 seconds\' where player_id = $1', [s.ids[0]]);
    assert.equal((await call(s.users[0], 'fire', { p_game: s.game })).error, 'NO_FIX');
  });

  test('when the round ends every live position is deleted', async () => {
    const s = await fighting();
    await forward(s.game, 700);
    await s.view(0);
    assert.equal((await q('select count(*)::int n from game.positions po join game.players p on p.id = po.player_id where p.game_id = $1', [s.game]))[0].n, 0);
  });
});

describe('manhunt is unchanged', () => {
  test('a Manhunt room reports its mode, shows no teams, and Scope actions are refused', async () => {
    const users = [await newUser(), await newUser(), await newUser()];
    const { game_id: game, code } = await call(users[0], 'create_game', { p_name: 'Host' });
    for (const u of users.slice(1)) await call(u, 'join_game', { p_code: code, p_name: 'x' });
    await call(users[0], 'update_settings', { p_game: game, p_settings: { zone: { type: 'circle', center: PARK, radius: 300 }, hunter_count: 1 } });
    for (const u of users) await call(u, 'set_ready', { p_game: game, p_rules_accepted: true, p_gps_ok: true, p_wants_hunt: u === users[0] });
    await call(users[0], 'start_game', { p_game: game });
    const v = await sync(users[1], game, at(30, 0));
    assert.equal(v.game.mode, 'manhunt');
    assert.ok(v.players.every((p) => p.team === null));
    assert.equal((await call(users[1], 'fire', { p_game: game })).error, 'NOT_SCOPE');
    assert.equal((await call(users[1], 'set_team', { p_game: game, p_team: 'red' })).error, 'ALREADY_STARTED');
    assert.ok(v.players.every((p) => p.role !== 'fighter'));
  });
});
