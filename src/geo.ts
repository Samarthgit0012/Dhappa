// Mirrors game.distance_m / game.outside_m on the server, so the zone warning is instant.
import type { LatLng, Zone } from './types.ts';

const R = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, h)));
}

/** Metres outside the zone; 0 when inside. */
export function outsideM(zone: Zone | null, p: LatLng): number {
  if (!zone) return 0;
  if (zone.type === 'circle') return Math.max(0, distanceM(p, zone.center) - zone.radius);
  const ky = 111320;
  const kx = 111320 * Math.cos(rad(p[0]));
  const pts = zone.points.map(([lat, lng]) => [(lng - p[1]) * kx, (lat - p[0]) * ky] as const);
  let inside = false;
  let best = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[j]!;
    const [bx, by] = pts[i]!;
    if (ay > 0 !== by > 0 && ((bx - ax) * (0 - ay)) / (by - ay) + ax > 0) inside = !inside;
    const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / len2));
    best = Math.min(best, Math.hypot(ax + t * (bx - ax), ay + t * (by - ay)));
  }
  return inside ? 0 : best;
}

/** GPS wobble smaller than the accuracy (10 to 50 m) does not count as leaving. */
export function isOutside(zone: Zone | null, p: LatLng, acc: number): boolean {
  return outsideM(zone, p) > Math.min(50, Math.max(10, acc));
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
