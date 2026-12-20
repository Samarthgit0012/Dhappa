// The camera view for Scope games: live picture, a crosshair box, and the light search inside the box.
// The same code runs on the web page and inside the phone's WebView, so it only touches the DOM.
// Nothing is recorded or uploaded: each frame is looked at and thrown away.
export function createCam(box, Detect, send, options) {
  var color = (options && options.color) || 'red';
  var video = document.createElement('video');
  video.setAttribute('playsinline', '');
  video.setAttribute('muted', '');
  video.muted = true;
  video.autoplay = true;
  video.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;background:#000';

  var frame = document.createElement('div');
  frame.style.cssText =
    'position:absolute;left:50%;top:42%;transform:translate(-50%,-50%);border:2px solid rgba(255,255,255,.9);' +
    'border-radius:6px;pointer-events:none;transition:box-shadow .15s,border-color .15s';
  var h = document.createElement('div');
  h.style.cssText = 'position:absolute;left:-16px;right:-16px;top:50%;height:2px;margin-top:-1px;background:rgba(255,255,255,.9)';
  var v = document.createElement('div');
  v.style.cssText = 'position:absolute;top:-16px;bottom:-16px;left:50%;width:2px;margin-left:-1px;background:rgba(255,255,255,.9)';
  frame.appendChild(h);
  frame.appendChild(v);
  box.appendChild(video);
  box.appendChild(frame);

  var ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  var tracker = Detect.createTracker(5, 2);
  var stream = null, timer = 0, seen = false, stopped = false, latest = null;

  function size() {
    var cw = box.clientWidth || 1, ch = box.clientHeight || 1;
    var bw = Math.min(cw * 0.56, 300);
    frame.style.width = bw + 'px';
    frame.style.height = bw * 0.75 + 'px';
  }

  // The crosshair box, in the camera's own pixels (the picture is cropped to fill the screen).
  function roi() {
    var vw = video.videoWidth, vh = video.videoHeight;
    var cw = video.clientWidth, ch = video.clientHeight;
    var k = Math.max(cw / vw, ch / vh);
    var r = frame.getBoundingClientRect(), vr = video.getBoundingClientRect();
    var w = Math.max(16, Math.round(r.width / k)), hh = Math.max(12, Math.round(r.height / k));
    var cx = (r.left + r.width / 2 - vr.left - cw / 2) / k + vw / 2;
    var cy = (r.top + r.height / 2 - vr.top - ch / 2) / k + vh / 2;
    w = Math.min(w, vw); hh = Math.min(hh, vh);
    return { x: Math.max(0, Math.round(cx - w / 2)), y: Math.max(0, Math.round(cy - hh / 2)), w: w, h: hh };
  }

  function look() {
    if (!video.videoWidth || stopped) return;
    var r = roi();
    ctx.canvas.width = r.w;
    ctx.canvas.height = r.h;
    ctx.drawImage(video, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    var img = ctx.getImageData(0, 0, r.w, r.h);
    latest = img;
    var res = Detect.findLight(img.data, r.w, r.h, color);
    tracker.push(res);
    if (res.found !== seen) {
      seen = res.found;
      send({ type: 'light', seen: seen });
    }
  }

  function fail(code) { send({ type: 'error', code: code }); }

  function start() {
    if (stopped) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return fail('UNSUPPORTED');
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then(function (s) {
        if (stopped) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
        stream = s;
        video.srcObject = s;
        return video.play().then(function () {
          size();
          clearInterval(timer);
          timer = setInterval(look, 90);
          send({ type: 'ready' });
        });
      })
      .catch(function (e) {
        var n = e && e.name;
        fail(n === 'NotAllowedError' || n === 'SecurityError' ? 'DENIED' : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'NO_CAMERA' : 'OTHER');
      });
  }

  function onVisible() {
    if (document.visibilityState === 'visible' && !stopped && (!stream || !stream.active)) start();
  }
  document.addEventListener('visibilitychange', onVisible);
  start();

  return {
    // Did the last few frames see an enemy light in the box?
    fire: function () {
      var d = tracker.verdict();
      var hit = d.hit;
      frame.style.borderColor = hit ? '#19c37d' : '#ff5a4d';
      frame.style.boxShadow = '0 0 0 4px ' + (hit ? 'rgba(25,195,125,.5)' : 'rgba(255,90,77,.4)');
      setTimeout(function () { frame.style.borderColor = 'rgba(255,255,255,.9)'; frame.style.boxShadow = 'none'; }, 350);
      return { hit: hit, hits: d.hits, frames: d.frames, area: d.best ? d.best.area : 0, peak: d.best ? Math.round(d.best.peak) : 0 };
    },
    setColor: function (c) { color = c; tracker.reset(); if (seen) { seen = false; send({ type: 'light', seen: false }); } },
    resize: size,
    restart: function () { if (!stream || !stream.active) start(); },
    stop: function () {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      video.srcObject = null;
      if (video.parentNode) video.parentNode.removeChild(video);
      if (frame.parentNode) frame.parentNode.removeChild(frame);
    },
  };
}
