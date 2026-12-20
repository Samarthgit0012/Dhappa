import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { findLight, createTracker, COLORS } = createRequire(import.meta.url)('../src/scope/detect.js');

// Small deterministic random numbers so a failure can be reproduced.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

// A dark park at night: low brightness with sensor noise.
function night(w, h, seed = 1, base = 28) {
  const r = rng(seed), d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = base + (r() - 0.5) * 14;
    d[i * 4] = v; d[i * 4 + 1] = v * 1.05; d[i * 4 + 2] = v * 0.95; d[i * 4 + 3] = 255;
  }
  return d;
}

const TINT = { red: [1, 0.06, 0.06], green: [0.08, 1, 0.12], blue: [0.1, 0.25, 1], orange: [1, 0.6, 0.12], warm: [1, 0.92, 0.7] };

// A phone camera burns out the middle of a bright LED to white and leaves a coloured halo.
function addLight(d, w, h, cx, cy, sigma, tint, power = 520) {
  const R = Math.ceil(sigma * 4);
  for (let y = Math.max(0, cy - R); y <= Math.min(h - 1, cy + R); y++) {
    for (let x = Math.max(0, cx - R); x <= Math.min(w - 1, cx + R); x++) {
      const I = Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * sigma * sigma));
      const burn = I > 0.8 ? (I - 0.8) * 900 : 0;
      const p = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) d[p + k] = Math.min(255, d[p + k] + I * power * tint[k] + burn);
    }
  }
}

function patch(d, w, x0, y0, bw, bh, rgb) {
  for (let y = y0; y < y0 + bh; y++) for (let x = x0; x < x0 + bw; x++) {
    const p = (y * w + x) * 4;
    d[p] = rgb[0]; d[p + 1] = rgb[1]; d[p + 2] = rgb[2];
  }
}

const W = 240, H = 180;

test('finds a red, a green and a blue light, and names the right colour only', () => {
  for (const c of ['red', 'green', 'blue']) {
    const d = night(W, H, 7);
    addLight(d, W, H, 120, 90, 2.2, TINT[c]);
    const hit = findLight(d, W, H, c);
    assert.equal(hit.found, true, c);
    assert.ok(Math.abs(hit.x - 120) < 3 && Math.abs(hit.y - 90) < 3, `${c} position`);
    for (const other of ['red', 'green', 'blue'].filter((o) => o !== c)) {
      assert.equal(findLight(d, W, H, other).found, false, `${c} light must not read as ${other}`);
    }
  }
});

test('a very small, far-away light is still found', () => {
  const d = night(W, H, 3);
  addLight(d, W, H, 80, 60, 1.0, TINT.red);
  assert.equal(findLight(d, W, H, 'red').found, true);
});

test('an empty night scene never reports a light (500 noisy frames)', () => {
  for (let s = 0; s < 500; s++) {
    const d = night(W, H, 100 + s, 20 + (s % 5) * 12);
    for (const c of COLORS) assert.equal(findLight(d, W, H, c).found, false, `${c} frame ${s}`);
  }
});

test('things that are not team lights are ignored', () => {
  // Orange street lamp is not red.
  let d = night(W, H, 11);
  addLight(d, W, H, 100, 80, 3, TINT.orange);
  assert.equal(findLight(d, W, H, 'red').found, false, 'orange lamp');
  assert.equal(findLight(d, W, H, 'green').found, false, 'orange lamp as green');

  // Warm white lamp is not a coloured light.
  d = night(W, H, 12);
  addLight(d, W, H, 100, 80, 3, TINT.warm);
  for (const c of ['red', 'green', 'blue']) assert.equal(findLight(d, W, H, c).found, false, `warm lamp as ${c}`);

  // A big bright red surface (a jacket, a wall) is too large to be a point light.
  d = night(W, H, 13);
  patch(d, W, 40, 30, 90, 90, [230, 40, 40]);
  assert.equal(findLight(d, W, H, 'red').found, false, 'red wall');

  // A dim red object does not stand out enough.
  d = night(W, H, 14);
  patch(d, W, 100, 80, 6, 6, [150, 20, 20]);
  assert.equal(findLight(d, W, H, 'red').found, false, 'dim red object');

  // A thin bright red line (a neon strip, a cable) is not a blob.
  d = night(W, H, 15);
  patch(d, W, 20, 90, 120, 1, [255, 30, 30]);
  assert.equal(findLight(d, W, H, 'red').found, false, 'thin line');
});

test('with two lights, the brighter and bigger one wins', () => {
  const d = night(W, H, 21);
  addLight(d, W, H, 60, 60, 1.2, TINT.red, 420);
  addLight(d, W, H, 170, 110, 3, TINT.red, 600);
  const hit = findLight(d, W, H, 'red');
  assert.ok(Math.abs(hit.x - 170) < 4 && Math.abs(hit.y - 110) < 4);
});

test('a light in a brightly lit scene (street lamp glow behind) is still found, a washed-out one is not', () => {
  let d = night(W, H, 31, 90);
  addLight(d, W, H, 120, 90, 2.5, TINT.green, 600);
  assert.equal(findLight(d, W, H, 'green').found, true);
  d = night(W, H, 32, 200);
  addLight(d, W, H, 120, 90, 2.5, TINT.green, 100);
  assert.equal(findLight(d, W, H, 'green').found, false);
});

test('the shot looks back over a few frames and needs two to agree', () => {
  const t = createTracker(5, 2);
  const lit = night(W, H, 41); addLight(lit, W, H, 120, 90, 2, TINT.red);
  const dark = night(W, H, 42);
  t.push(findLight(dark, W, H, 'red'));
  t.push(findLight(lit, W, H, 'red'));
  assert.equal(t.verdict().hit, false, 'one frame is a flicker');
  t.push(findLight(dark, W, H, 'red'));
  t.push(findLight(lit, W, H, 'red'));
  assert.equal(t.verdict().hit, true);
  assert.equal(t.verdict().hits, 2);
  t.reset();
  assert.equal(t.verdict().hit, false);
});

test('one frame of the aimed-at box is fast enough for a cheap phone', () => {
  const w = 256, h = 192;
  const d = night(w, h, 51); addLight(d, w, h, 128, 96, 2, TINT.red);
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 100; i++) findLight(d, w, h, 'red');
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 100;
  assert.ok(ms < 8, `took ${ms.toFixed(2)} ms per frame`);
});
