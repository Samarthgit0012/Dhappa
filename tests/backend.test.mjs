import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startDb, rpc } from './db.mjs';

let db;
before(async () => { db = await startDb(); });
after(async () => { await db.stop(); });

const q = (sql, args) => db.pool.query(sql, args).then((r) => r.rows);
const PARK = [28.5933, 77.2197]; // Lodhi Garden, Delhi
const at = (north, east) => ({
  p_lat: PARK[0] + north / 111320,
  p_lng: PARK[1] + east / (111320 * Math.cos((PARK[0] * Math.PI) / 180)),
});
const meters = (a, b) =>
  Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180));

// Pretend `s` seconds have passed.
async function forward(game, s) {
  const i = `interval '${Number(s)} seconds'`;
  await q(`update game.games set started_at = started_at - ${i}, hunt_starts_at = hunt_starts_at - ${i},
           ends_at = ends_at - ${i}, next_ping_at = next_ping_at - ${i}, ended_at = ended_at - ${i} where id = $1`, [game]);
  await q(`update game.players set outside_since = outside_since - ${i} where game_id = $1`, [game]);
  await q(`update game.tag_claims set created_at = created_at - ${i}, resolved_at = resolved_at - ${i} where game_id = $1`, [game]);
  await q(`update game.tracks set at = at - ${i} where game_id = $1`, [game]);
}

async function newUser() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}

async function setup(n = 4, settings = {}) {
  const users = [];
  for (let i = 0; i < n; i++) users.push(await newUser());
  const { game_id: game, code } = await rpc(db.pool, users[0], 'create_game', { p_name: 'Host' });
  for (let i = 1; i < n; i++) {
    const r = await rpc(db.pool, users[i], 'join_game', { p_code: code.toLowerCase(), p_name: `P${i}` });
    assert.equal(r.game_id, game);
  }
  await rpc(db.pool, users[0], 'update_settings', {
    p_game: game,
    p_settings: { zone: { type: 'circle', center: PARK, radius: 300 }, hunter_count: 1, ...settings },
  });
  for (let i = 0; i < n; i++) {
    await rpc(db.pool, users[i], 'set_ready', { p_game: game, p_rules_accepted: true, p_gps_ok: true, p_wants_hunt: i === 0 });
  }
  return { game, code, users };
}

const sync = (user, game, pos) => rpc(db.pool, user, 'sync', { p_game: game, ...pos });

// Host (user 0) volunteers, so is the single hunter. Hiders are spread out.
async function running(n = 4, settings = {}) {
  const s = await setup(n, settings);
  assert.deepEqual(await rpc(db.pool, s.users[0], 'start_game', { p_game: s.game }), { ok: true });
  s.pos = s.users.map((_, i) => (i === 0 ? at(0, 0) : at(60 * i, 40 * i)));
  for (let i = 0; i < n; i++) await sync(s.users[i], s.game, s.pos[i]);
  s.view = (i) => sync(s.users[i], s.game, s.pos[i]);
  s.ids = [];
  for (let i = 0; i < n; i++) s.ids.push((await s.view(i)).me.id);
  return s;
}

describe('lobby', () => {
  test('codes avoid look-alike characters; wrong codes are counted and throttled', async () => {
    const { code } = await setup(2);
    assert.match(code, /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/);
    const guesser = await newUser();
    for (let i = 0; i < 10; i++) {
      assert.equal((await rpc(db.pool, guesser, 'join_game', { p_code: 'ZZZZZZ', p_name: 'x' })).error, 'GAME_NOT_FOUND');
    }
    assert.equal((await rpc(db.pool, guesser, 'join_game', { p_code: code, p_name: 'x' })).error, 'SLOW_DOWN');
  });

  test('only the host changes settings; bad zones and values are refused', async () => {
    const { game, users } = await setup(2);
    await assert.rejects(rpc(db.pool, users[1], 'update_settings', { p_game: game, p_settings: { round_s: 600 } }), /HOST_ONLY/);
    await assert.rejects(rpc(db.pool, users[0], 'update_settings', { p_game: game, p_settings: { round_s: 5 } }), /BAD_SETTINGS/);
    await assert.rejects(
      rpc(db.pool, users[0], 'update_settings', { p_game: game, p_settings: { zone: { type: 'circle', center: PARK, radius: 9e9 } } }),
      /BAD_ZONE/);
  });

  test('start needs everyone ready, or an explicit skip', async () => {
    const { game, code, users } = await setup(3);
    const late = await newUser();
    await rpc(db.pool, late, 'join_game', { p_code: code, p_name: 'Late' });
    assert.deepEqual(await rpc(db.pool, users[0], 'start_game', { p_game: game }), { error: 'NOT_ALL_READY', count: 1 });
    assert.deepEqual(await rpc(db.pool, users[0], 'start_game', { p_game: game, p_skip_unready: true }), { ok: true });
    assert.equal((await sync(late, game, {})).error, 'NOT_IN_GAME');
  });

  test('no location is stored in the lobby', async () => {
    const { game, users } = await setup(2);
    await sync(users[0], game, at(0, 0));
    const [{ n }] = await q('select count(*)::int n from game.positions po join game.players p on p.id = po.player_id where p.game_id = $1', [game]);
    assert.equal(n, 0);
  });
});

describe('privacy and fairness', () => {
  test('a hunter never receives exact hider coordinates', async () => {
    const s = await running(5);
    let v = await s.view(0);
    assert.equal(v.pings.length, 0, 'no pings during head start');
    await forward(s.game, 181);
    for (let i = 1; i < 5; i++) await s.view(i);
    v = await s.view(0);
    assert.equal(v.pings.length, 4);
    const text = JSON.stringify(v);
    for (let i = 1; i < 5; i++) {
      assert.ok(!text.includes(String(s.pos[i].p_lat)) && !text.includes(String(s.pos[i].p_lng)));
      const ping = v.pings.find((p) => p.id === s.ids[i]);
      const off = meters([ping.lat, ping.lng], [s.pos[i].p_lat, s.pos[i].p_lng]);
      assert.ok(off >= 17 && off <= 46, `offset ${off} should be 25-60% of 75 m`);
      assert.equal(ping.true_lat, undefined);
    }
    assert.equal(v.positions.length, 0, 'the lone hunter sees no exact positions');
  });

  test('hiders see hunters live, not each other, and only their own ping', async () => {
    const s = await running(4);
    await forward(s.game, 181);
    const v = await s.view(1);
    assert.deepEqual(v.positions.map((p) => p.id), [s.ids[0]]);
    assert.deepEqual(v.pings.map((p) => p.id), [s.ids[1]]);
  });

  test('a still hider keeps the same circle; moving gets a new one', async () => {
    const s = await running(3, { ping_s: 60 });
    await forward(s.game, 181);
    const get = async () => (await s.view(0)).pings.find((p) => p.id === s.ids[1]);
    const first = await get();
    for (let k = 0; k < 4; k++) {
      await forward(s.game, 60);
      await s.view(1);
      const again = await get();
      assert.deepEqual([again.lat, again.lng], [first.lat, first.lng]);
    }
    s.pos[1] = at(160, 40);
    await forward(s.game, 60);
    await s.view(1);
    const moved = await get();
    assert.notEqual(moved.lat, first.lat);
    assert.ok(meters([moved.lat, moved.lng], [s.pos[1].p_lat, s.pos[1].p_lng]) < 75);
  });

  test('players cannot read tables, and strangers see nothing', async () => {
    const s = await running(3);
    const stranger = await newUser();
    assert.equal((await sync(stranger, s.game, at(0, 0))).error, 'NOT_IN_GAME');
    await assert.rejects(rpc(db.pool, stranger, 'get_replay', { p_game: s.game }), /NOT_IN_GAME/);
    const c = await db.pool.connect();
    try {
      for (const role of ['authenticated', 'anon']) {
        await c.query(`set role ${role}`);
        await assert.rejects(c.query('select * from game.positions'), /permission denied/);
        await assert.rejects(c.query('select game.purge()'), /permission denied/);
      }
      await assert.rejects(c.query("select public.create_game('x')"), /permission denied/);
    } finally {
      await c.query('reset role');
      c.release();
    }
  });
});

describe('tagging', () => {
  test('confirmed tag makes a spectator; last tag ends the game for the hunters', async () => {
    const s = await running(3);
    assert.equal((await rpc(db.pool, s.users[0], 'claim_tag', { p_game: s.game, p_hider: s.ids[1] })).error, 'NOT_HUNTING');
    await forward(s.game, 181);
    await s.view(0);
    assert.deepEqual(await rpc(db.pool, s.users[0], 'claim_tag', { p_game: s.game, p_hider: s.ids[1] }), { ok: true });
    assert.equal((await rpc(db.pool, s.users[0], 'claim_tag', { p_game: s.game, p_hider: s.ids[2] })).error, 'TAG_PENDING');
    const claim = (await s.view(1)).incoming_tag.claim_id;
    await assert.rejects(rpc(db.pool, s.users[2], 'answer_tag', { p_claim: claim, p_yes: true }), /NOT_YOURS/);
    await rpc(db.pool, s.users[1], 'answer_tag', { p_claim: claim, p_yes: true });
    const v = await s.view(1);
    assert.equal(v.me.role, 'spectator');
    assert.equal(v.me.state, 'tagged');
    assert.equal(v.game.status, 'running');

    await rpc(db.pool, s.users[0], 'claim_tag', { p_game: s.game, p_hider: s.ids[2] });
    await rpc(db.pool, s.users[2], 'answer_tag', { p_claim: (await s.view(2)).incoming_tag.claim_id, p_yes: true });
    const end = await s.view(0);
    assert.equal(end.game.winner, 'hunters');
    assert.equal(end.players.find((p) => p.id === s.ids[0]).tags, 2);
    assert.equal(end.pings.length, 0);
  });

  test('a rejected tag changes nothing and has a cooldown', async () => {
    const s = await running(3);
    await forward(s.game, 181);
    await s.view(0);
    await rpc(db.pool, s.users[0], 'claim_tag', { p_game: s.game, p_hider: s.ids[1] });
    await rpc(db.pool, s.users[1], 'answer_tag', { p_claim: (await s.view(1)).incoming_tag.claim_id, p_yes: false });
    assert.equal((await s.view(1)).me.role, 'hider');
    assert.equal((await s.view(0)).outgoing_tag.status, 'rejected');
    assert.equal((await rpc(db.pool, s.users[0], 'claim_tag', { p_game: s.game, p_hider: s.ids[1] })).error, 'TOO_SOON');
  });

  test('silence counts as a tag only when the phones were close', async () => {
    const s = await running(4, { tag_rule: 'join_hunters' });
    await forward(s.game, 181);
    s.pos[1] = at(10, 5); // next to the hunter
    await s.view(1);
    await s.view(0);
    await rpc(db.pool, s.users[0], 'claim_tag', { p_game: s.game, p_hider: s.ids[1] });
    await forward(s.game, 121);
    let v = await s.view(1);
    assert.equal(v.me.role, 'hunter', 'close: counted, and joins the hunters');
    assert.equal(v.me.state, 'active');

    await rpc(db.pool, s.users[0], 'claim_tag', { p_game: s.game, p_hider: s.ids[2] }); // ~144 m away
    await forward(s.game, 121);
    v = await s.view(2);
    assert.equal(v.me.role, 'hider', 'far: the claim expires');
  });
});

describe('zone, time and endings', () => {
  test('GPS wobble is ignored; staying outside for 60 s knocks a hider out', async () => {
    const s = await running(3);
    s.pos[1] = { ...at(0, 315), p_acc: 30 };
    assert.equal((await s.view(1)).me.outside_since, null, '15 m out with 30 m accuracy');
    s.pos[1] = { ...at(0, 380), p_acc: 8 };
    assert.ok((await s.view(1)).me.outside_since);
    await forward(s.game, 30);
    assert.equal((await s.view(1)).me.state, 'active');
    await forward(s.game, 31);
    const v = await s.view(1);
    assert.equal(v.me.state, 'out');
    assert.ok(v.events.some((e) => e.kind === 'out_zone'));
  });

  test('coming back resets the countdown; polygon zones work', async () => {
    const square = { type: 'polygon', points: [-200, 200].flatMap((n, i) =>
      (i === 0 ? [-200, 200] : [200, -200]).map((e) => [at(n, e).p_lat, at(n, e).p_lng])) };
    const s = await running(3, { zone: square });
    s.pos[1] = at(0, 260);
    assert.ok((await s.view(1)).me.outside_since);
    s.pos[1] = at(0, 150);
    assert.equal((await s.view(1)).me.outside_since, null);
  });

  test('time up: hiders win, live positions are erased, replay lasts one hour', async () => {
    const s = await running(3);
    await assert.rejects(rpc(db.pool, s.users[0], 'get_replay', { p_game: s.game }), /NOT_ENDED/);
    await forward(s.game, 60);
    for (let i = 0; i < 3; i++) await s.view(i);
    await forward(s.game, 2000);
    const v = await s.view(0);
    assert.equal(v.game.status, 'ended');
    assert.equal(v.game.winner, 'hiders');
    assert.equal(v.game.end_reason, 'time_up');
    const count = async (t) => (await q(
      `select count(*)::int n from game.${t} x join game.players p on p.id = x.player_id where p.game_id = $1`, [s.game]))[0].n;
    assert.equal(await count('positions'), 0);
    await sync(s.users[0], s.game, at(0, 0));
    assert.equal(await count('positions'), 0, 'nothing is recorded after the end');

    const replay = await rpc(db.pool, s.users[1], 'get_replay', { p_game: s.game });
    assert.equal(Object.keys(replay.tracks).length, 3);
    assert.ok(replay.tracks[s.ids[1]].length >= 2);

    await forward(s.game, 3601);
    assert.deepEqual((await rpc(db.pool, s.users[1], 'get_replay', { p_game: s.game })).tracks, {});
    await q('select game.purge()');
    assert.equal(await count('tracks'), 0);
  });

  test('a last-second tag gets 30 s to be answered', async () => {
    const s = await running(3);
    await forward(s.game, 181 + 1795);
    await s.view(0);
    assert.deepEqual(await rpc(db.pool, s.users[0], 'claim_tag', { p_game: s.game, p_hider: s.ids[1] }), { ok: true });
    await forward(s.game, 10);
    assert.equal((await s.view(1)).game.status, 'running');
    await forward(s.game, 25);
    assert.equal((await s.view(1)).game.status, 'ended');
  });

  test('purge finishes a game that every phone abandoned', async () => {
    const s = await running(3);
    await forward(s.game, 4000);
    await q('select game.purge()');
    const [g] = await q('select status from game.games where id = $1', [s.game]);
    assert.equal(g.status, 'ended');
  });
});

describe('safety and deletion', () => {
  test('SOS shows the exact position to the whole group, even after the game ends', async () => {
    const s = await running(3);
    await rpc(db.pool, s.users[1], 'set_sos', { p_game: s.game, p_on: true, ...s.pos[1] });
    let v = await s.view(0);
    assert.ok(v.positions.some((p) => p.id === s.ids[1] && p.lat === s.pos[1].p_lat));
    await rpc(db.pool, s.users[0], 'end_game', { p_game: s.game });
    v = await sync(s.users[2], s.game, {});
    assert.deepEqual(v.positions.map((p) => p.id), [s.ids[1]]);
    await rpc(db.pool, s.users[1], 'set_sos', { p_game: s.game, p_on: false });
    assert.equal((await sync(s.users[2], s.game, {})).positions.length, 0);
  });

  test('"end game for me" erases my location and hands over the host', async () => {
    const s = await running(4);
    await rpc(db.pool, s.users[0], 'leave_game', { p_game: s.game });
    for (const t of ['positions', 'tracks']) {
      const [{ n }] = await q(`select count(*)::int n from game.${t} where player_id = $1`, [s.ids[0]]);
      assert.equal(n, 0);
    }
    const [g] = await q('select status, winner, end_reason from game.games where id = $1', [s.game]);
    assert.deepEqual(g, { status: 'ended', winner: 'hiders', end_reason: 'no_hunters' });
    const v = await sync(s.users[1], s.game, {});
    assert.equal(v.me.is_host, true);
    assert.equal((await sync(s.users[0], s.game, {})).error, 'NOT_IN_GAME');
  });

  test('delete my data removes the account and the name', async () => {
    const s = await running(3);
    await rpc(db.pool, s.users[2], 'delete_my_data');
    const [{ n }] = await q('select count(*)::int n from auth.users where id = $1', [s.users[2]]);
    assert.equal(n, 0);
    const [p] = await q('select name from game.players where id = $1', [s.ids[2]]);
    assert.equal(p.name, 'Deleted player');
  });
});

describe('load', () => {
  test('24 phones syncing at once through a ping and tags: no errors', async () => {
    const s = await running(24, { hunter_count: 5 });
    await forward(s.game, 181);
    const started = Date.now();
    for (let round = 0; round < 8; round++) {
      const views = await Promise.all(s.users.map((_, i) => s.view(i)));
      const hunters = views.map((v, i) => [v, i]).filter(([v]) => v.me.role === 'hunter');
      const hiders = views.map((v, i) => [v, i]).filter(([v]) => v.me.role === 'hider');
      await Promise.all(hunters.slice(0, hiders.length).map(([, i], k) =>
        rpc(db.pool, s.users[i], 'claim_tag', { p_game: s.game, p_hider: hiders[k][0].me.id })));
      const pending = await Promise.all(hiders.map(([, i]) => s.view(i).then((v) => [v.incoming_tag, i])));
      await Promise.all([
        ...pending.filter(([t]) => t).map(([t, i]) => rpc(db.pool, s.users[i], 'answer_tag', { p_claim: t.claim_id, p_yes: true })),
        ...s.users.map((_, i) => s.view(i)),
      ]);
      if ((await s.view(0)).game.status === 'ended') break;
    }
    const v = await s.view(0);
    assert.equal(v.game.winner, 'hunters');
    assert.ok(Date.now() - started < 20000);
  });
});
