// Finds a small, bright, team-coloured light in a camera frame.
// One file, no dependencies. It runs in the browser, inside the native WebView, and in Node tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ScopeDetect = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // A pixel counts as this colour when that channel clearly dominates. Ratios (not differences)
  // keep orange street lamps out of "red" and yellow-white lamps out of everything.
  var TESTS = {
    red: function (r, g, b) { return r >= 170 && g <= 0.5 * r && b <= 0.55 * r; },
    green: function (r, g, b) { return g >= 150 && r <= 0.6 * g && b <= 0.75 * g; },
    blue: function (r, g, b) { return b >= 150 && r <= 0.6 * b && g <= 0.8 * b; },
    white: function (r, g, b) { return r >= 235 && g >= 235 && b >= 235; },
  };
  var COLORS = ['red', 'green', 'blue', 'white'];

  var DEFAULTS = {
    minArea: 2,        // pixels of the right colour
    maxFrac: 0.08,     // a lit-up wall or a red jacket is bigger than a point light
    minPeak: 225,      // something in the blob must be really bright
    minContrast: 70,   // and brighter than what surrounds it
    minFill: 0.2,      // area / bounding box, rejects thin lines
    maxAspect: 4,
  };

  function opt(o, k) { return o && o[k] !== undefined ? o[k] : DEFAULTS[k]; }

  // data: RGBA bytes of the aimed-at region, w x h. Returns the best light of that colour.
  function findLight(data, w, h, color, options) {
    var test = TESTS[color];
    if (!test) throw new Error('unknown colour ' + color);
    var minArea = opt(options, 'minArea'), maxArea = opt(options, 'maxFrac') * w * h;
    var minPeak = opt(options, 'minPeak'), minContrast = opt(options, 'minContrast');
    var minFill = opt(options, 'minFill'), maxAspect = opt(options, 'maxAspect');
    var n = w * h;
    var mask = new Uint8Array(n);
    var any = 0;
    for (var i = 0, p = 0; i < n; i++, p += 4) {
      if (test(data[p], data[p + 1], data[p + 2])) { mask[i] = 1; any++; }
    }
    var out = { found: false, color: color, score: 0, x: 0, y: 0, area: 0, peak: 0, contrast: 0, blobs: 0 };
    if (!any) return out;

    var seen = new Uint8Array(n);
    var stack = new Int32Array(n);
    var best = null;
    for (var s = 0; s < n; s++) {
      if (!mask[s] || seen[s]) continue;
      var sp = 0, area = 0, sx = 0, sy = 0;
      var x0 = w, y0 = h, x1 = 0, y1 = 0;
      stack[sp++] = s; seen[s] = 1;
      while (sp) {
        var c = stack[--sp];
        var cx = c % w, cy = (c / w) | 0;
        area++; sx += cx; sy += cy;
        if (cx < x0) x0 = cx; if (cx > x1) x1 = cx;
        if (cy < y0) y0 = cy; if (cy > y1) y1 = cy;
        if (cx > 0 && mask[c - 1] && !seen[c - 1]) { seen[c - 1] = 1; stack[sp++] = c - 1; }
        if (cx < w - 1 && mask[c + 1] && !seen[c + 1]) { seen[c + 1] = 1; stack[sp++] = c + 1; }
        if (cy > 0 && mask[c - w] && !seen[c - w]) { seen[c - w] = 1; stack[sp++] = c - w; }
        if (cy < h - 1 && mask[c + w] && !seen[c + w]) { seen[c + w] = 1; stack[sp++] = c + w; }
      }
      if (area < minArea || area > maxArea) continue;
      var bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      if (area / (bw * bh) < minFill) continue;
      if (Math.max(bw, bh) / Math.min(bw, bh) > maxAspect) continue;

      // Brightest value inside the box, and the average just outside it.
      var peak = 0;
      for (var yy = y0; yy <= y1; yy++) {
        for (var xx = x0; xx <= x1; xx++) {
          var q = (yy * w + xx) * 4;
          var v = data[q] > data[q + 1] ? data[q] : data[q + 1];
          if (data[q + 2] > v) v = data[q + 2];
          if (v > peak) peak = v;
        }
      }
      if (peak < minPeak) continue;
      var sum = 0, cnt = 0, pad = 3;
      for (var ry = Math.max(0, y0 - pad); ry <= Math.min(h - 1, y1 + pad); ry++) {
        for (var rx = Math.max(0, x0 - pad); rx <= Math.min(w - 1, x1 + pad); rx++) {
          if (rx >= x0 && rx <= x1 && ry >= y0 && ry <= y1) continue;
          var o = (ry * w + rx) * 4;
          var m = data[o] > data[o + 1] ? data[o] : data[o + 1];
          if (data[o + 2] > m) m = data[o + 2];
          sum += m; cnt++;
        }
      }
      var contrast = peak - (cnt ? sum / cnt : 0);
      if (contrast < minContrast) continue;
      var score = contrast * Math.sqrt(area);
      if (!best || score > best.score) {
        best = { found: true, color: color, score: score, x: sx / area, y: sy / area, area: area, peak: peak, contrast: contrast, blobs: 0 };
      }
    }
    if (!best) return out;
    best.blobs = 1;
    return best;
  }

  // A shot looks back over the last few frames, because a hand-held phone shakes and LEDs flicker.
  function createTracker(size, need) {
    var recent = [];
    size = size || 5; need = need || 2;
    return {
      push: function (result) {
        recent.push(result);
        if (recent.length > size) recent.shift();
      },
      reset: function () { recent = []; },
      // The strongest frame, when enough frames saw a light.
      verdict: function () {
        var hits = 0, best = null;
        for (var i = 0; i < recent.length; i++) {
          if (recent[i] && recent[i].found) {
            hits++;
            if (!best || recent[i].score > best.score) best = recent[i];
          }
        }
        return { hit: hits >= need, hits: hits, frames: recent.length, best: best };
      },
    };
  }

  return { COLORS: COLORS, DEFAULTS: DEFAULTS, findLight: findLight, createTracker: createTracker };
});
