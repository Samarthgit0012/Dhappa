// The phone warns and the server enforces, so their zone maths must agree.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { clock, distanceM, isOutside, outsideM } from '../src/geo.ts';
import { startDb } from './db.mjs';

const PARK = [28.5933, 77.2197];
const circle = { type: 'circle', center: PARK, radius: 250 };
// An L shape, so "inside" is not just a bounding box.
const poly = {
  type: 'polygon',
  points: [[28.592, 77.218], [28.596, 77.218], [28.596, 77.22], [28.594, 77.22], [28.594, 77.223], [28.592, 77.223]],
};

let db;
before(async () => { db = await startDb(); });
after(async () => { await db.stop(); });

test('phone and server agree on how far outside a point is', async () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let outside = 0;
  for (const zone of [circle, poly]) {
    for (let n = 0; n < 150; n++) {
      const p = [28.589 + random() * 0.01, 77.215 + random() * 0.011];
      const { rows } = await db.pool.query('select game.outside_m($1, $2, $3) as m', [JSON.stringify(zone), ...p]);
      assert.ok(Math.abs(rows[0].m - outsideM(zone, p)) < 0.01, `${zone.type} ${p}: ${rows[0].m} vs ${outsideM(zone, p)}`);
      if (rows[0].m > 0) outside++;
    }
  }
  assert.ok(outside > 50 && outside < 280, 'the sample covers both inside and outside');
});

test('GPS wobble inside the accuracy circle is not leaving', () => {
  const justOut = [PARK[0] + 265 / 111195, PARK[1]];
  assert.ok(Math.abs(distanceM(PARK, justOut) - 265) < 1);
  assert.equal(isOutside(circle, justOut, 30), false);
  assert.equal(isOutside(circle, justOut, 5), true);
});

test('countdown clock', () => {
  assert.equal(clock(0), '0:00');
  assert.equal(clock(-5000), '0:00');
  assert.equal(clock(61000), '1:01');
  assert.equal(clock(3661000), '1:01:01');
});
