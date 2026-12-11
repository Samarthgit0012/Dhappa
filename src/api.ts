import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import { SUPABASE_KEY, SUPABASE_URL } from './config';
import type { Fix, Replay, Settings, View } from './types';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { storage: AsyncStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (s) => {
    if (s === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

const MESSAGES: Record<string, string> = {
  GAME_NOT_FOUND: 'No game with that code. Check the letters with your host.',
  ALREADY_STARTED: 'That game has already started.',
  GAME_FULL: 'That game is full (24 players).',
  YOU_LEFT: 'You already left this game.',
  SLOW_DOWN: 'Too many tries. Wait a few minutes.',
  BAD_NAME: 'Type a name first.',
  BAD_ZONE: 'That zone is too small, too big or incomplete.',
  BAD_SETTINGS: 'One of those settings is out of range.',
  HOST_ONLY: 'Only the host can do that.',
  NO_ZONE: 'Draw a play zone first.',
  NEED_TWO: 'You need at least 2 ready players.',
  HOST_NOT_READY: 'Accept the rules and allow location first.',
  NOT_HUNTING: 'Tagging opens after the head start.',
  NOT_A_HUNTER: 'Only hunters can tag.',
  YOU_ARE_OUTSIDE: 'Get back inside the zone before tagging.',
  BAD_HIDER: 'That player is not hiding any more.',
  TAG_PENDING: 'A tag is already waiting for an answer.',
  TOO_SOON: 'They said no. Wait 30 seconds before trying again.',
  ALREADY_SETTLED: 'That tag was already settled.',
  NOT_IN_GAME: 'You are no longer in that game.',
};

export class GameError extends Error {
  code: string;
  constructor(code: string, message?: string) {
    super(message ?? MESSAGES[code] ?? 'Something went wrong. Try again.');
    this.code = code;
  }
}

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

export const api = {
  currentGame: () => call<{ game_id: string | null }>('current_game'),
  create: (name: string) => call<{ game_id: string; code: string }>('create_game', { p_name: name }),
  join: (code: string, name: string) => call<{ game_id: string }>('join_game', { p_code: code, p_name: name }),
  settings: (game: string, s: Partial<Settings>) => call<void>('update_settings', { p_game: game, p_settings: s }),
  ready: (game: string, v: { rules?: boolean; wantsHunt?: boolean; gpsOk?: boolean }) =>
    call<void>('set_ready', {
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
    call<View>('sync', { p_game: game, p_lat: fix?.lat ?? null, p_lng: fix?.lng ?? null, p_acc: fix?.acc ?? null }),
  claimTag: (game: string, hider: string) => call<void>('claim_tag', { p_game: game, p_hider: hider }),
  answerTag: (claim: string, yes: boolean) => call<void>('answer_tag', { p_claim: claim, p_yes: yes }),
  sos: (game: string, on: boolean, fix: Fix | null) =>
    call<void>('set_sos', { p_game: game, p_on: on, p_lat: fix?.lat ?? null, p_lng: fix?.lng ?? null, p_acc: fix?.acc ?? null }),
  leave: (game: string) => call<void>('leave_game', { p_game: game }),
  end: (game: string) => call<void>('end_game', { p_game: game }),
  replay: (game: string) => call<Replay>('get_replay', { p_game: game }, 20000),
  async deleteMyData(): Promise<void> {
    if (await hasSession()) await call<void>('delete_my_data');
    await supabase.auth.signOut({ scope: 'local' });
  },
};
