// Browsers drop the wake lock whenever the page is hidden, so ask again on return.
export function keepScreenOn(): () => void {
  let lock: { release(): Promise<void> } | null = null;
  let on = true;
  const request = async () => {
    try {
      const wakeLock = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<typeof lock> } }).wakeLock;
      if (on && wakeLock && document.visibilityState === 'visible') lock = await wakeLock.request('screen');
    } catch {
      // Low-power mode can refuse; the player is told to keep the screen on.
    }
  };
  request();
  document.addEventListener('visibilitychange', request);
  return () => {
    on = false;
    document.removeEventListener('visibilitychange', request);
    lock?.release().catch(() => {});
  };
}
