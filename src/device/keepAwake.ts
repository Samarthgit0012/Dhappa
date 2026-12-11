import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

export function keepScreenOn(): () => void {
  activateKeepAwakeAsync('dhappa').catch(() => {});
  return () => {
    deactivateKeepAwake('dhappa').catch(() => {});
  };
}
