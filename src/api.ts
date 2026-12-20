import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import { SUPABASE_KEY, SUPABASE_URL } from './config';
import { GameError } from './errors';
import * as practice from './practice';
import type { Fix, Replay, Settings, Team, View } from './types';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { storage: AsyncStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (s) => {
    if (s === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

export { GameError };

export async function hasSession(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return !!data.session;
}

export async function ensureSignedIn(): Promise<void> {
  if (await hasSession()) return;
  const { error } = await supabase.auth.signInAnonymously();
  if (!error) return;
  if (/anonymous/i.test(error.message)) {
    throw new GameError('ANON_OFF', 'The game server is not open yet: anonymous sign-ins are turned off in Supabase.');
  }
  throw new GameError('SIGN_IN', 'Could not reach the game server. Check your connection.');
}

async function call<T>(fn: string, args: Record<string, unknown> = {}, timeoutMs = 9000): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    const { data, error } = await supabase.rpc(fn, args).abortSignal(abort.signal);
    if (error) {
      const code = /^[A-Z_]+$/.test(error.message) ? error.message : 'NETWORK';
      if (code !== 'NETWORK') throw new GameError(code);
      // A deleted or expired account: sign in afresh next time.
      if (error.code === 'PGRST301' || /JWT/i.test(error.message)) await supabase.auth.signOut({ scope: 'local' });
      throw new GameError('NETWORK', 'No connection to the game server. Retrying.');
    }
    if (data && typeof data === 'object' && 'error' in data) throw new GameError(String((data as { error: string }).error));
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}

const solo = (game: string) => game === practice.PRACTICE_ID; // handled on the phone

export const api = {
  currentGame: () => call<{ game_id: string | null }>('current_game'),
  create: (name: string) => call<{ game_id: string; code: string }>('create_game', { p_name: name }),
  join: (code: string, name: string) => call<{ game_id: string }>('join_game', { p_code: code, p_name: name }),
  settings: (game: string, s: Partial<Settings>) => call<void>('update_settings', { p_game: game, p_settings: s }),
  ready: (game: string, v: { rules?: boolean; wantsHunt?: boolean; gpsOk?: boolean }) =>
    solo(game) ? practice.ready(v) : call<void>('set_ready', {
      p_game: game,
      p_rules_accepted: v.rules ?? null,
      p_wants_hunt: v.wantsHunt ?? null,
      p_gps_ok: v.gpsOk ?? null,
    }),
  async start(game: string, skipUnready: boolean): Promise<{ unready: number }> {
    const { data, error } = await supabase.rpc('start_game', { p_game: game, p_skip_unready: skipUnready });
    if (error) throw new GameError(error.message);
    if (data?.error === 'NOT_ALL_READY') return { unready: data.count as number };
    if (data?.error) throw new GameError(data.error);
    return { unready: 0 };
  },
  sync: (game: string, fix: Fix | null) =>
    solo(game) ? practice.sync(fix) : call<View>('sync', { p_game: game, p_lat: fix?.lat ?? null, p_lng: fix?.lng ?? null, p_acc: fix?.acc ?? null }),
  claimTag: (game: string, hider: string) => solo(game) ? practice.claimTag(hider) : call<void>('claim_tag', { p_game: game, p_hider: hider }),
  fire: (game: string) => call<{ result: 'ASKED' | 'NO_TARGET'; target?: string }>('fire', { p_game: game }),
  setTeam: (game: string, team: Team) => call<void>('set_team', { p_game: game, p_team: team }),
  answerTag: (claim: string, yes: boolean) => call<void>('answer_tag', { p_claim: claim, p_yes: yes }),
  sos: (game: string, on: boolean, fix: Fix | null) =>
    solo(game) ? practice.sos(on) : call<void>('set_sos', { p_game: game, p_on: on, p_lat: fix?.lat ?? null, p_lng: fix?.lng ?? null, p_acc: fix?.acc ?? null }),
  leave: (game: string) => solo(game) ? practice.leave() : call<void>('leave_game', { p_game: game }),
  end: (game: string) => solo(game) ? practice.end() : call<void>('end_game', { p_game: game }),
  replay: (game: string) => solo(game) ? practice.replay() : call<Replay>('get_replay', { p_game: game }, 20000),
  async deleteMyData(): Promise<void> {
    if (await hasSession()) await call<void>('delete_my_data');
    await supabase.auth.signOut({ scope: 'local' });
  },
};
