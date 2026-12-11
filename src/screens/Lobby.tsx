// Safety rules and the waiting room.
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Platform, Share, Text, View as Box } from 'react-native';
import { api } from '../api';
import { WEB_URL } from '../config';
import GameMap from '../map/GameMap';
import { sosText } from './Game';
import type { Fix, Settings, View } from '../types';
import { Button, C, Card, H, Note, P, Page } from '../ui';

const RULES = [
  'I am 18 or older.',
  'Public ground only. No trespassing, and no closed or staff-only areas.',
  'No climbing monuments, walls, fences or trees.',
  'Stay off roads and car parks. Never cross a road during a game.',
  'A tag is a light touch. No grabbing, tripping or tackling.',
  'Follow park timings, guards and signs. Leave other visitors alone.',
  'Look where you are going, carry water, and stop if you feel unsafe or unwell.',
];

export function Rules({ solo, onAccept }: { solo?: boolean; onAccept: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <Page
      title="Before you play"
      footer={<Button label={busy ? 'Saving…' : 'I agree to all of these'} disabled={busy}
        onPress={() => { setBusy(true); onAccept().finally(() => setBusy(false)); }} />}
    >
      {RULES.map((r) => (
        <Card key={r}><P>{r}</P></Card>
      ))}
      <P muted>
        {solo
          ? 'Practice runs only on this phone. Your location is not sent anywhere. You are a hunter, and computer players hide.'
          : 'Your location will be shared with the players in this game while it runs.'}
      </P>
    </Page>
  );
}

export function summary(g: Settings, players: number): string {
  const hunters = g.hunter_count ?? Math.max(1, Math.round(players / 5));
  return [
    `${g.round_s / 60} min hunt after a ${g.head_start_s / 60} min head start`,
    `Ping every ${g.ping_s < 60 ? `${g.ping_s} s` : `${g.ping_s / 60} min`}, ${g.fuzz_m} m circles`,
    `${Math.min(hunters, Math.max(1, players - 1))} hunter${hunters === 1 ? '' : 's'}`,
    g.tag_rule === 'spectate' ? 'Tagged hiders watch' : 'Tagged hiders join the hunters',
  ].join(' · ');
}

export function Lobby({
  view,
  fix,
  gpsDenied,
  error,
  onRetryGps,
  onSettings,
  onChanged,
}: {
  view: View;
  fix: Fix | null;
  gpsDenied: boolean;
  error: string | null;
  onRetryGps: () => void;
  onSettings: () => void;
  onChanged: () => void;
}) {
  const { game, me, players } = view;
  const [unready, setUnready] = useState(0);
  const [problem, setProblem] = useState('');
  const [copied, setCopied] = useState(false);
  const readyCount = players.filter((p) => p.ready).length;

  const act = async (fn: () => Promise<unknown>) => {
    setProblem('');
    try {
      await fn();
      onChanged();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Try again.');
    }
  };

  const start = (skip: boolean) =>
    act(async () => {
      const r = await api.start(game.id, skip);
      setUnready(r.unready);
    });

  const invite = async () => {
    const message = `Join my Dhappa game. Code: ${game.code}\n${WEB_URL}?code=${game.code}`;
    try {
      if (Platform.OS === 'web' && !navigator.share) throw new Error('no share sheet');
      await Share.share({ message });
    } catch {
      await Clipboard.setStringAsync(message);
      setCopied(true);
    }
  };

  return (
    <Page
      title="Waiting room"
      footer={
        me.is_host ? (
          unready > 0 ? (
            <>
              <Note>{unready} player{unready === 1 ? ' is' : 's are'} not ready and will be removed.</Note>
              <Button label="Start without them" onPress={() => start(true)} />
              <Button kind="plain" label="Wait" onPress={() => setUnready(0)} />
            </>
          ) : (
            <>
              <Button kind="plain" label="Zone & settings" onPress={onSettings} />
              <Button label={game.zone ? `Start game (${readyCount} ready)` : 'Set the play zone first'}
                disabled={!game.zone} onPress={() => start(false)} />
            </>
          )
        ) : (
          <P muted>The host starts the game when everyone is ready. Stay on this screen.</P>
        )
      }
    >
      <Card style={{ alignItems: 'center' }}>
        <P muted>Room code</P>
        <Text selectable style={{ fontSize: 44, fontWeight: '900', letterSpacing: 8, color: C.ink }}>{game.code}</Text>
        <Button small kind="dark" label={copied ? 'Invite copied' : 'Invite friends'} onPress={invite} />
      </Card>

      {players.filter((p) => p.sos && p.id !== me.id).map((p) => (
        <Note key={p.id} tone="danger">{sosText(p, view.positions, fix ? [fix.lat, fix.lng] : null)}</Note>
      ))}
      {me.sos && <Note tone="danger">Your SOS is on. Tap SOS to cancel it.</Note>}
      {!!error && <Note>{error}</Note>}
      {!!problem && <Note tone="danger">{problem}</Note>}
      {gpsDenied ? (
        <>
          <Note tone="danger">
            Location is blocked, so you cannot play. Allow it for this app (iPhone browser: Settings › Privacy &amp; Security ›
            Location Services › Safari Websites; Android: lock icon › Permissions), then retry.
          </Note>
          <Button small kind="plain" label="Retry location" onPress={onRetryGps} />
        </>
      ) : fix ? (
        <Note tone={fix.acc <= 30 ? 'ok' : 'warn'}>
          GPS {fix.acc <= 30 ? 'ready' : 'weak'}: accurate to about {Math.round(fix.acc)} m
        </Note>
      ) : (
        <Note>Waiting for GPS. Step into the open sky.</Note>
      )}

      <Button
        kind={me.wants_hunt ? 'danger' : 'plain'}
        label={me.wants_hunt ? '✓ I want to hunt' : 'I want to hunt'}
        onPress={() => act(() => api.ready(game.id, { wantsHunt: !me.wants_hunt }))}
      />

      <Card>
        <H>Players ({players.length})</H>
        {players.map((p) => (
          <Box key={p.id} style={{ flexDirection: 'row', gap: 8, minHeight: 28, alignItems: 'center' }}>
            <Text style={{ flex: 1, fontSize: 16, color: C.ink, fontWeight: p.id === me.id ? '900' : '500' }}>
              {p.name}{p.id === me.id ? ' (you)' : ''}{p.is_host ? ' · host' : ''}{p.wants_hunt ? ' · wants to hunt' : ''}
            </Text>
            <Text style={{ color: p.ready ? C.hider : C.muted, fontWeight: '800' }}>
              {p.ready ? 'Ready' : p.online ? 'Not ready' : 'Offline'}
            </Text>
          </Box>
        ))}
      </Card>

      <Card>
        <H>This game</H>
        <P>{summary(game, players.length)}</P>
        {game.zone && (
          <Box style={{ height: 200, borderRadius: 12, overflow: 'hidden' }}>
            <GameMap state={{ zone: game.zone, fitKey: JSON.stringify(game.zone) }} />
          </Box>
        )}
      </Card>
    </Page>
  );
}
