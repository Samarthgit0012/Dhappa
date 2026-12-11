// The practice round runs on the phone; drive it with a hand-cranked clock.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceM } from '../src/geo.ts';
import * as practice from '../src/practice.ts';

const HOME = [28.57, 77.32];
let now = 1_800_000_000_000;
Date.now = () => now;
const fix = (north = 0) => ({ lat: HOME[0] + north / 111320, lng: HOME[1], acc: 8, at: now });
const after = (s, f = fix()) => { now += s * 1000; return practice.sync(f); };

beforeEach(() => practice.start());

async function begin(f = fix()) {
  await practice.ready({ rules: true });
  return practice.sync(f);
}

test('waits for the safety rules before starting', async () => {
  const v = await after(60);
  assert.equal(v.game.status, 'lobby');
  assert.equal(v.me.rules_accepted, false);
});

test('head start, pings, two tags, hunters win, replay', async () => {
  let v = await begin();
  assert.equal(v.game.status, 'running');
  assert.deepEqual(v.game.zone.center, HOME);
  assert.equal(v.pings.length, 0);
  await assert.rejects(practice.claimTag('kabir'), { code: 'NOT_HUNTING' });

  v = await after(16);
  assert.deepEqual(v.pings.map((p) => p.id).sort(), ['kabir', 'meera']);
  for (const p of v.pings) assert.ok(distanceM(HOME, [p.lat, p.lng]) < 150);
  assert.equal(v.positions.length, 1, 'only the computer hunter is shown exactly');

  await assert.rejects(practice.claimTag('zoya'), { code: 'BAD_HIDER' });
  await practice.claimTag('kabir');
  await assert.rejects(practice.claimTag('meera'), { code: 'TAG_PENDING' });
  v = await after(4);
  assert.equal(v.outgoing_tag.status, 'confirmed');
  assert.equal(v.players.find((p) => p.id === 'kabir').state, 'tagged');
  assert.deepEqual(v.pings.map((p) => p.id), ['meera']);

  await practice.claimTag('meera');
  v = await after(4);
  assert.equal(v.game.status, 'ended');
  assert.equal(v.game.winner, 'hunters');
  assert.equal(v.players.find((p) => p.id === 'you').tags, 2);

  const replay = await practice.replay();
  assert.ok(replay.tracks.you.length >= 2);
  assert.ok(replay.tracks.zoya.length >= 2);
  assert.equal(replay.events.filter((e) => e.kind === 'tag').length, 2);
});

test('hiders win when time runs out', async () => {
  await begin();
  const v = await after(15 + 180);
  assert.equal(v.game.winner, 'hiders');
  assert.equal(v.game.end_reason, 'time_up');
});

test('warns outside the zone and blocks tagging there', async () => {
  await begin();
  const v = await after(20, fix(400));
  assert.ok(v.me.outside_since);
  await assert.rejects(practice.claimTag('kabir'), { code: 'YOU_ARE_OUTSIDE' });
  assert.equal((await after(4)).me.outside_since, null);
});

test('works with location refused, and moves to the player if it arrives late', async () => {
  await begin(null);
  let v = await after(20, null);
  assert.ok(v.game.zone, 'a stand-in zone appears');
  assert.equal(v.pings.length, 2);
  assert.equal(v.me.outside_since, null);

  v = await after(4);
  assert.deepEqual(v.game.zone.center, HOME);
  assert.equal(v.me.outside_since, null);
  assert.equal(v.pings.length, 2);
  for (const p of v.pings) assert.ok(distanceM(HOME, [p.lat, p.lng]) < 150);
});

test('leaving forgets the round', async () => {
  await begin();
  await practice.leave();
  await assert.rejects(practice.sync(null), { code: 'NOT_IN_GAME' });
});
