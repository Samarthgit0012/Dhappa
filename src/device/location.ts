// Foreground location on iPhone and Android. (location.web.ts is used in browsers.)
import * as Location from 'expo-location';
import type { Fix } from '../types';

export type Stop = () => void;

export async function watchLocation(onFix: (f: Fix) => void, onDenied: () => void): Promise<Stop> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') {
    onDenied();
    return () => {};
  }
  const sub = await Location.watchPositionAsync(
    { accuracy: Location.Accuracy.High, timeInterval: 3000, distanceInterval: 0 },
    (p) => onFix({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy ?? 30, at: Date.now() }),
  );
  return () => sub.remove();
}
