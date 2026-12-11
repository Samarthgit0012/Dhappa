// The one map renderer, shared by the web build (imported) and the native build
// (inlined into a WebView by scripts/build-map-html.mjs). Plain ES2019, no imports.
// Items are updated in place by id, so frequent position updates stay smooth.

export function createMap(L, el, emit) {
  const map = L.map(el, { zoomControl: false, attributionControl: true, preferCanvas: true });
  map.attributionControl.setPrefix(false);
  map.setView([28.6139, 77.209], 15); // Delhi, until we know better
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap contributors',
  }).addTo(map);

  const zoneLayer = L.layerGroup().addTo(map);
  const items = new Map();
  let zoneKey = '';
  let fitKey = '';
  let state = {};

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  // Little faces inside the pins: hiders and hunters are told apart by shape and picture, not colour alone.
  const eyes = '<s></s><s></s>';
  const FACES = { hunter: eyes, hider: eyes, ping: '?', sos: '!' };

  map.on('click', (e) => emit({ type: 'tap', lat: e.latlng.lat, lng: e.latlng.lng }));
  map.on('dragstart', () => emit({ type: 'drag' }));

  // The zone as a ring of corners, so everything outside it can be shaded.
  function outline(zone) {
    if (zone.type === 'polygon') return zone.points;
    const east = 111320 * Math.cos((zone.center[0] * Math.PI) / 180);
    return Array.from({ length: 96 }, (_, i) => {
      const a = (i / 96) * 2 * Math.PI;
      return [zone.center[0] + (zone.radius * Math.cos(a)) / 111320, zone.center[1] + (zone.radius * Math.sin(a)) / east];
    });
  }

  function drawZone(zone, draft) {
    const key = JSON.stringify([zone, draft]);
    if (key === zoneKey) return;
    zoneKey = key;
    zoneLayer.clearLayers();
    const edge = (shape) => {
      L.polygon(shape, { color: '#1C1147', weight: 9, fill: false, interactive: false }).addTo(zoneLayer);
      L.polygon(shape, { color: '#FFC22B', weight: 5, fill: false, dashArray: '14 9', interactive: false }).addTo(zoneLayer);
    };
    if (zone) {
      const ring = outline(zone);
      const world = [[85, -179], [85, 179], [-85, 179], [-85, -179]];
      L.polygon([world, ring], { stroke: false, fillColor: '#2B1E73', fillOpacity: 0.42, interactive: false }).addTo(zoneLayer);
      edge(ring);
    }
    if (draft && draft.length) {
      // Once the corners make a zone, its own edge is drawn; a second line on top only muddies it.
      if (draft.length > 1 && !zone) L.polyline(draft, { color: '#1C1147', weight: 4, dashArray: '8 6', interactive: false }).addTo(zoneLayer);
      draft.forEach((p) =>
        L.circleMarker(p, { radius: 8, color: '#1C1147', weight: 3, fillColor: '#FFC22B', fillOpacity: 1, interactive: false }).addTo(zoneLayer));
    }
  }

  function upsert(key, make, change, seen) {
    seen.add(key);
    let item = items.get(key);
    if (!item) {
      item = make();
      item.layer.addTo(map);
      items.set(key, item);
    }
    change(item);
  }

  function update(next) {
    state = next;
    const seen = new Set();
    drawZone(state.zone, state.draft);

    (state.trails || []).forEach((t) =>
      upsert('t' + t.id,
        () => ({ layer: L.polyline([], { weight: 5, opacity: 0.9, interactive: false }) }),
        (i) => { i.layer.setStyle({ color: t.color }); i.layer.setLatLngs(t.points); },
        seen));

    (state.circles || []).forEach((c) =>
      upsert('c' + c.id,
        () => ({ layer: L.circle([c.lat, c.lng], { radius: c.r, weight: 3, fillOpacity: 0.22, interactive: false }) }),
        (i) => {
          i.layer.setLatLng([c.lat, c.lng]);
          i.layer.setRadius(c.r);
          i.layer.setStyle({ color: c.color, fillColor: c.color, dashArray: c.dashed ? '4 7' : null, fillOpacity: c.dashed ? 0.05 : 0.22 });
        },
        seen));

    (state.markers || []).forEach((m) =>
      upsert('m' + m.id,
        () => ({
          // Start with an empty icon: Leaflet's default pin would request image files we do not ship.
          layer: L.marker([m.lat, m.lng], { icon: L.divIcon({ className: 'pinwrap', html: '', iconSize: [0, 0] }), interactive: false, keyboard: false }),
          html: '',
        }),
        (i) => {
          i.layer.setLatLng([m.lat, m.lng]);
          i.layer.setZIndexOffset(m.kind === 'sos' ? 2000 : m.kind === 'me' ? 1000 : 0);
          const dot = m.kind === 'label' ? '' : '<i class="dot ' + esc(m.kind) + '" style="background:' + esc(m.color) + '">' + (FACES[m.kind] || '') + '</i>';
          const text = m.label ? '<b class="tag">' + esc(m.label) + '</b>' : '';
          const html = '<div class="pin">' + dot + text + '</div>';
          if (html !== i.html) {
            i.html = html;
            i.layer.setIcon(L.divIcon({ className: 'pinwrap', html: html, iconSize: [0, 0] }));
          }
        },
        seen));

    items.forEach((item, key) => {
      if (!seen.has(key)) { item.layer.remove(); items.delete(key); }
    });

    // Fit once per key (new zone, new screen); otherwise leave the view to the player.
    if (state.fitKey && state.fitKey !== fitKey && el.clientHeight > 0) {
      const bounds = zoneBounds(state.zone);
      if (bounds) { fitKey = state.fitKey; map.fitBounds(bounds, { padding: [24, 24], animate: false }); }
      else if (state.center) { fitKey = state.fitKey; map.setView(state.center, 17, { animate: false }); }
    }
    if (state.follow) map.panTo(state.follow, { animate: true });
  }

  function zoneBounds(zone) {
    if (!zone) return null;
    if (zone.type === 'circle') return L.latLng(zone.center).toBounds(zone.radius * 2);
    return L.latLngBounds(zone.points);
  }

  function resize() {
    map.invalidateSize();
    update(state);
  }

  return { update: update, resize: resize, remove: () => map.remove() };
}

export const mapCss = `
html,body,#map{height:100%;margin:0;padding:0}
.leaflet-container{background:#BFDDB4;font:12px system-ui,sans-serif}
.leaflet-tile-pane{filter:saturate(1.45) contrast(1.04)}
.leaflet-control-attribution{font-size:10px;background:rgba(255,255,255,.7)}
.pinwrap{border:0;background:none}
.pin{position:absolute;left:0;top:0;pointer-events:none}
.dot{position:absolute;box-sizing:border-box;display:flex;align-items:center;justify-content:center;gap:2px;font:900 17px system-ui,sans-serif;font-style:normal;color:#fff;border:3px solid #1C1147;box-shadow:0 0 0 2px #fff,0 4px 6px rgba(28,17,71,.45)}
.dot s{display:block;width:6px;height:8px;border-radius:50%;background:radial-gradient(circle at 55% 60%,#1C1147 0 2px,#fff 2.4px)}
.dot.me{left:-12px;top:-12px;width:24px;height:24px;border-radius:50%;animation:me 1.8s infinite}
.dot.hunter{left:-15px;top:-15px;width:30px;height:30px;border-radius:10px}
.dot.hider{left:-15px;top:-15px;width:30px;height:30px;border-radius:50%}
.dot.ping{left:-17px;top:-17px;width:34px;height:34px;border-radius:50%;animation:ping 1.6s infinite}
.dot.sos{left:-18px;top:-18px;width:36px;height:36px;border-radius:50%;animation:sos 1s infinite}
@keyframes me{0%{box-shadow:0 0 0 2px #fff,0 0 0 2px rgba(37,99,235,.7)}100%{box-shadow:0 0 0 2px #fff,0 0 0 20px rgba(37,99,235,0)}}
@keyframes ping{0%{box-shadow:0 0 0 2px #fff,0 0 0 2px rgba(12,127,91,.8)}100%{box-shadow:0 0 0 2px #fff,0 0 0 26px rgba(12,127,91,0)}}
@keyframes sos{0%{box-shadow:0 0 0 2px #fff,0 0 0 2px rgba(217,58,52,.9)}100%{box-shadow:0 0 0 2px #fff,0 0 0 30px rgba(217,58,52,0)}}
@media (prefers-reduced-motion:reduce){.dot{animation:none!important}}
.tag{position:absolute;left:0;top:18px;transform:translateX(-50%);white-space:nowrap;background:#FFF5DC;color:#1C1147;border:2px solid #1C1147;border-radius:99px;padding:1px 8px;font-weight:800;font-size:12px}
`;
