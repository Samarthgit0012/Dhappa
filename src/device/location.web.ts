// Foreground location in the browser. Needs HTTPS (or localhost).
import type { Fix } from '../types';

export type Stop = () => void;

export async function watchLocation(onFix: (f: Fix) => void, onDenied: () => void): Promise<Stop> {
  if (!navigator.geolocation) {
    onDenied();
    return () => {};
  }
  const id = navigator.geolocation.watchPosition(
    (p) => onFix({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy ?? 30, at: Date.now() }),
    (e) => {
      if (e.code === e.PERMISSION_DENIED) onDenied();
    },
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}
