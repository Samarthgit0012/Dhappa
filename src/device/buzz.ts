import { Vibration } from 'react-native';

/** A gentle nudge: new ping, head start over. */
export const buzz = (pattern: number | number[]) => Vibration.vibrate(pattern);

/** Must not be missed: tag prompt, leaving the zone, SOS. */
export const alarm = (pattern: number | number[]) => Vibration.vibrate(pattern);
