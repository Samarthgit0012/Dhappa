import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { api, GameError } from './api';
import { SYNC_MS } from './config';
import { watchLocation, type Stop } from './device/location';
import type { Fix, View } from './types';

/** Re-renders once a second for countdowns. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Foreground GPS. Restarts when the app comes back, so the fix is never silently stale. */
export function useLocation(enabled: boolean) {
  const [fix, setFix] = useState<Fix | null>(null);
  const [denied, setDenied] = useState(false);
  const [restart, setRestart] = useState(0);
  const ref = useRef<Fix | null>(null);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setRestart((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!enabled) {
      ref.current = null;
      setFix(null);
      return;
    }
    let stop: Stop = () => {};
    let cancelled = false;
    setDenied(false);
    watchLocation(
      (f) => {
        ref.current = f;
        setFix(f);
        setDenied(false);
      },
      () => setDenied(true),
    )
      .then((s) => {
        if (cancelled) s();
        else stop = s;
      })
      .catch(() => setDenied(true));
    return () => {
      cancelled = true;
      stop();
    };
  }, [enabled, restart]);

  return { fix, fixRef: ref, denied, retry: () => setRestart((n) => n + 1) };
}

/**
 * Keeps the game state fresh. Only one request is ever in flight, so a slow park
 * network delays updates instead of piling them up.
 */
export function useGame(gameId: string | null, fixRef: { current: Fix | null }, onGone: (message: string) => void) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState(0);
  const offset = useRef(0); // server clock minus phone clock
  const kick = useRef<() => void>(() => {});
  const gone = useRef(onGone);
  gone.current = onGone;

  useEffect(() => {
    setView(null);
    setError(null);
    if (!gameId) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    let again = false;
    let status: keyof typeof SYNC_MS = 'lobby';
    let share = false; // send my location only while playing, or while my SOS is on
    let scope = false; // Scope games sync faster: a hit has to be answered within seconds

    const run = async () => {
      if (!alive) return;
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      clearTimeout(timer);
      try {
        const sent = Date.now();
        const fix = share ? fixRef.current : null;
        const next = await api.sync(gameId, fix);
        if (!alive) return;
        offset.current = next.server_now - (sent + Date.now()) / 2;
        status = next.game.status;
        scope = next.game.mode === 'scope';
        share = next.me.sos || (status === 'running' && next.me.state === 'active' && next.me.role !== 'spectator');
        setView(next);
        setSyncedAt(Date.now());
        setError(null);
      } catch (e) {
        if (!alive) return;
        if (e instanceof GameError && e.code === 'NOT_IN_GAME') {
          alive = false;
          gone.current(e.message);
          return;
        }
        setError(e instanceof GameError ? e.message : 'No connection to the game server. Retrying.');
      } finally {
        busy = false;
      }
      if (!alive) return;
      if (again) {
        again = false;
        run();
      } else {
        timer = setTimeout(run, scope && status === 'running' ? SYNC_MS.scope : SYNC_MS[status]);
      }
    };
    kick.current = () => void run();
    run();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') run();
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      sub.remove();
    };
  }, [gameId, fixRef]);

  const refresh = useCallback(() => kick.current(), []);
  const serverNow = useCallback(() => Date.now() + offset.current, []);
  return { view, error, syncedAt, refresh, serverNow };
}
