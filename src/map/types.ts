import type { LatLng, Zone } from '../types';

export type MapMarker = {
  id: string;
  lat: number;
  lng: number;
  color: string;
  kind: 'me' | 'hunter' | 'hider' | 'ping' | 'sos' | 'label';
  label?: string;
  /** Animal to draw in the pin. */
  avatar?: string;
};
export type MapCircle = { id: string; lat: number; lng: number; r: number; color: string; dashed?: boolean };
export type MapTrail = { id: string; points: LatLng[]; color: string };

export type MapState = {
  zone: Zone | null;
  draft?: LatLng[];
  markers?: MapMarker[];
  circles?: MapCircle[];
  trails?: MapTrail[];
  /** Change this to re-fit the map to the zone (or to `center` if there is no zone). */
  fitKey: string;
  center?: LatLng | null;
  follow?: LatLng | null;
};

export type MapProps = {
  state: MapState;
  onTap?: (p: LatLng) => void;
  onDrag?: () => void;
};
