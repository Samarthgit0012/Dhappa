import { LilitaOne_400Regular } from '@expo-google-fonts/lilita-one/400Regular';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, View as Box } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { api, ensureSignedIn, hasSession } from './src/api';
import { Avatar, Backdrop } from './src/art';
import { alarm } from './src/device/buzz';
import { keepScreenOn } from './src/device/keepAwake';
import { useGame, useLocation } from './src/hooks';
import * as practice from './src/practice';
import { Game } from './src/screens/Game';
import { ScopeGame } from './src/screens/ScopeGame';
import { HostSettings, SAVED_SETTINGS } from './src/screens/HostSettings';
import { AgeGate, Home, HowTo, Privacy } from './src/screens/Intro';
import { Lobby, Rules } from './src/screens/Lobby';
import { Results } from './src/screens/Results';
import { Sos } from './src/screens/Sos';
import { Button, C, Note, P, Page } from './src/ui';

const KEY = { age: 'dhappa.age', name: 'dhappa.name', dismissed: 'dhappa.dismissed' };

const urlCode =
  Platform.OS === 'web' && typeof window !== 'undefined'
    ? (new URLSearchParams(window.location.search).get('code') ?? '').toUpperCase().slice(0, 6)
    : '';

/** A face to look at while the app gets ready. */
const Waiting = ({ text }: { text: string }) => (
  <Box style={{ alignItems: 'center', gap: 14, paddingTop: 80 }}>
    <Avatar name="" size={150} />
    <P>{text}</P>
  </Box>
);

function Dhappa() {
  const [age, setAge] = useState<'loading' | 'ask' | 'ok' | 'blocked'>('loading');
  const [name, setName] = useState('');
  const [gameId, setGameId] = useState<string | null>(null);
  const [page, setPage] = useState<'howto' | 'privacy' | 'settings' | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [wantGps, setWantGps] = useState(false);
  const [sosOpen, setSosOpen] = useState(false);

  const gps = useLocation(wantGps);
  const onGone = useCallback((m: string) => {
    setGameId(null);
    setPage(null);
    setMessage(m);
  }, []);
  const { view, error, syncedAt, refresh, serverNow } = useGame(gameId, gps.fixRef, onGone);

  const status = view?.game.status;
  const playing = status === 'running' && view!.me.state === 'active' && view!.me.role !== 'spectator';
  // A downed Scope player keeps GPS on so the first fix after respawning is fresh.
  const downed = status === 'running' && view!.game.mode === 'scope' && view!.me.state === 'tagged';
  const needGps = !!view && (sosOpen || view.me.sos || (status === 'lobby' ? view.me.rules_accepted : playing || downed));
  useEffect(() => setWantGps(needGps), [needGps]);

  const stayAwake = status === 'lobby' || status === 'running' || !!view?.me.sos;
  useEffect(() => (stayAwake ? keepScreenOn() : undefined), [stayAwake]);

  // Someone else's SOS sounds on every screen: lobby, game and results.
  const others = view?.players.filter((p) => p.sos && p.id !== view.me.id).length ?? 0;
  useEffect(() => { if (others) alarm([0, 800, 200, 800]); }, [others]);

  // Tell the lobby whether this phone has a usable GPS fix.
  const gpsOk = !!gps.fix && gps.fix.acc <= 100;
  const reported = useRef('');
  useEffect(() => {
    if (status !== 'lobby' || !view?.me.rules_accepted) return;
    const key = `${view.game.id}-${gpsOk}`;
    if (reported.current === key) return;
    reported.current = key;
    api.ready(view.game.id, { gpsOk }).then(refresh).catch(() => { reported.current = ''; });
  }, [status, gpsOk, view?.me.rules_accepted, view?.game.id, syncedAt]);

  // Age check, saved name, and reopening a game after a refresh or crash.
  useEffect(() => {
    (async () => {
      const [savedAge, savedName, dismissed] = await Promise.all(
        [KEY.age, KEY.name, KEY.dismissed].map((k) => AsyncStorage.getItem(k)),
      );
      setName(savedName ?? '');
      if (savedAge === 'adult' && (await hasSession())) {
        try {
          const current = await api.currentGame();
          if (current.game_id && current.game_id !== dismissed) setGameId(current.game_id);
        } catch {
          setMessage('Could not reach the game server.');
        }
      }
      setAge(savedAge === 'adult' ? 'ok' : savedAge === 'minor' ? 'blocked' : 'ask');
    })().catch(() => setAge('ask'));
  }, []);

  const enter = async (fn: () => Promise<string>) => {
    setBusy(true);
    setMessage('');
    try {
      await ensureSignedIn();
      await AsyncStorage.setItem(KEY.name, name.trim());
      await AsyncStorage.removeItem(KEY.dismissed);
      setGameId(await fn());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Something went wrong.');
    }
    setBusy(false);
  };

  const create = () =>
    enter(async () => {
      const { game_id } = await api.create(name);
      const saved = await AsyncStorage.getItem(SAVED_SETTINGS);
      if (saved) await api.settings(game_id, JSON.parse(saved)).catch(() => {});
      return game_id;
    });

  const startPractice = () => {
    practice.start(name);
    setMessage('');
    setGameId(practice.PRACTICE_ID);
  };

  const goHome = async () => {
    if (gameId === practice.PRACTICE_ID) await practice.leave();
    else if (gameId) await AsyncStorage.setItem(KEY.dismissed, gameId);
    setGameId(null);
    setPage(null);
  };

  let screen: ReactNode;
  if (age === 'loading') {
    screen = <Page title="Dhappa" brand><Waiting text="Loading…" /></Page>;
  } else if (age !== 'ok') {
    screen = (
      <AgeGate
        blocked={age === 'blocked'}
        onResult={(adult) => {
          AsyncStorage.setItem(KEY.age, adult ? 'adult' : 'minor');
          setAge(adult ? 'ok' : 'blocked');
        }}
      />
    );
  } else if (page === 'howto') {
    screen = <HowTo onBack={() => setPage(null)} />;
  } else if (!gameId) {
    screen =
      page === 'privacy' ? (
        <Privacy onBack={() => setPage(null)} onDeleted={() => { setPage(null); setName(''); AsyncStorage.removeItem(KEY.name); setMessage('Your data has been deleted.'); }} />
      ) : (
        <Home
          name={name} initialCode={urlCode} message={message} busy={busy} onName={setName}
          onCreate={create}
          onPractice={startPractice}
          onJoin={(code) => enter(async () => (await api.join(code, name)).game_id)}
          onHowTo={() => setPage('howto')} onPrivacy={() => setPage('privacy')}
        />
      );
  } else if (!view) {
    screen = (
      <Page title="Dhappa" brand>
        {error ? <Note>{error}</Note> : <Waiting text="Joining…" />}
        <Button kind="plain" label="Back to home" onPress={goHome} />
      </Page>
    );
  } else if (view.game.status === 'lobby') {
    if (!view.me.rules_accepted) {
      screen = <Rules solo={gameId === practice.PRACTICE_ID} onAccept={() => api.ready(gameId, { rules: true }).then(refresh).catch((e: Error) => setMessage(e.message))} />;
    } else if (page === 'settings' && view.me.is_host) {
      screen = <HostSettings game={view.game} fix={gps.fix} onDone={() => { setPage(null); refresh(); }} />;
    } else {
      screen = (
        <Lobby view={view} fix={gps.fix} gpsDenied={gps.denied} error={error} onRetryGps={gps.retry}
          onSettings={() => setPage('settings')} onChanged={refresh} />
      );
    }
  } else if (view.game.status === 'running' && view.game.mode === 'scope') {
    screen = (
      <ScopeGame key={gameId} view={view} fix={gps.fix} gpsDenied={gps.denied} error={error} syncedAt={syncedAt}
        serverNow={serverNow} onRetryGps={gps.retry} onChanged={refresh} />
    );
  } else if (view.game.status === 'running') {
    screen = (
      <Game key={gameId} view={view} fix={gps.fix} gpsDenied={gps.denied} error={error} syncedAt={syncedAt}
        serverNow={serverNow} onRetryGps={gps.retry} onChanged={refresh} />
    );
  } else {
    screen = (
      <Results view={view} onHome={goHome} onChanged={refresh}
        onErase={() => api.leave(gameId).then(goHome).catch((e: Error) => setMessage(e.message))} />
    );
  }

  return (
    <Backdrop>
      <StatusBar style="light" />
      {screen}
      <Sos view={view} fix={gps.fix} onChanged={refresh} onLeft={goHome} onOpenChange={setSosOpen} />
    </Backdrop>
  );
}

/** A bug in one screen must not strand someone in a park: offer a clean reload. */
class Guard extends Component<{ children: ReactNode }, { failed: number; broken: boolean }> {
  state = { failed: 0, broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  render() {
    if (this.state.broken) {
      return (
        <Page title="Dhappa">
          <Note tone="danger">Something broke. Your game is still running.</Note>
          <Button label="Reload the game" onPress={() => this.setState((s) => ({ broken: false, failed: s.failed + 1 }))} />
          <P muted>In an emergency call 112.</P>
        </Page>
      );
    }
    return <Box key={this.state.failed} style={{ flex: 1 }}>{this.props.children}</Box>;
  }
}

export default function App() {
  // If the font is slow or cannot load, carry on with the phone's own rather than leave a blank screen.
  const [loaded, failed] = useFonts({ LilitaOne_400Regular });
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), 4000);
    return () => clearTimeout(t);
  }, []);
  if (!loaded && !failed && !late) return <Box style={{ flex: 1, backgroundColor: C.sky }} />;
  return (
    <SafeAreaProvider>
      <Guard>
        <Dhappa />
      </Guard>
    </SafeAreaProvider>
  );
}
