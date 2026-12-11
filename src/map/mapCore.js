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

  map.on('click', (e) => emit({ type: 'tap', lat: e.latlng.lat, lng: e.latlng.lng }));
  map.on('dragstart', () => emit({ type: 'drag' }));

  function drawZone(zone, draft) {
    const key = JSON.stringify([zone, draft]);
    if (key === zoneKey) return;
    zoneKey = key;
    zoneLayer.clearLayers();
    const style = { color: '#14231B', weight: 3, dashArray: '8 6', fillColor: '#F2A900', fillOpacity: 0.08, interactive: false };
    if (zone && zone.type === 'circle') L.circle(zone.center, Object.assign({ radius: zone.radius }, style)).addTo(zoneLayer);
    if (zone && zone.type === 'polygon') L.polygon(zone.points, style).addTo(zoneLayer);
    if (draft && draft.length) {
      if (draft.length > 1) L.polyline(draft, style).addTo(zoneLayer);
      draft.forEach((p) =>
        L.circleMarker(p, { radius: 6, color: '#14231B', weight: 2, fillColor: '#F2A900', fillOpacity: 1, interactive: false }).addTo(zoneLayer));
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
        () => ({ layer: L.polyline([], { weight: 3, opacity: 0.8, interactive: false }) }),
        (i) => { i.layer.setStyle({ color: t.color }); i.layer.setLatLngs(t.points); },
        seen));

    (state.circles || []).forEach((c) =>
      upsert('c' + c.id,
        () => ({ layer: L.circle([c.lat, c.lng], { radius: c.r, weight: 2, fillOpacity: 0.18, interactive: false }) }),
        (i) => {
          i.layer.setLatLng([c.lat, c.lng]);
          i.layer.setRadius(c.r);
          i.layer.setStyle({ color: c.color, fillColor: c.color, dashArray: c.dashed ? '4 6' : null, fillOpacity: c.dashed ? 0.05 : 0.18 });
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
          const dot = m.kind === 'label' ? '' : '<i class="dot ' + esc(m.kind) + '" style="background:' + esc(m.color) + '"></i>';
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
.leaflet-container{background:#E9E5D8;font:12px system-ui,sans-serif}
.pinwrap{border:0;background:none}
.pin{position:absolute;left:0;top:0;pointer-events:none}
.dot{position:absolute;left:-9px;top:-9px;width:14px;height:14px;border:2px solid #fff;border-radius:50%;box-shadow:0 1px 4px rgba(0,0,0,.45)}
.dot.hunter{border-radius:4px}
.dot.sos{left:-13px;top:-13px;width:22px;height:22px;animation:pulse 1s infinite}
@keyframes pulse{0%{box-shadow:0 0 0 0 rgba(215,54,43,.8)}100%{box-shadow:0 0 0 22px rgba(215,54,43,0)}}
.tag{position:absolute;left:0;top:10px;transform:translateX(-50%);white-space:nowrap;background:rgba(255,255,255,.92);color:#14231B;border-radius:6px;padding:1px 6px;font-weight:700;font-size:12px}
`;
