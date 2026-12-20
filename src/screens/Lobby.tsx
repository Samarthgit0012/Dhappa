// Safety rules and the waiting room.
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Platform, Share, StyleSheet, Text, View as Box } from 'react-native';
import { api } from '../api';
import { Avatar, Icon } from '../art';
import { WEB_URL } from '../config';
import GameMap from '../map/GameMap';
import { sosText } from './Game';
import { TEAM } from '../scope/types';
import type { Fix, Settings, Team, View } from '../types';
import { Button, C, Card, Chip, F, H, Note, P, Page, shout } from '../ui';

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
      <Card style={{ gap: 14 }}>
        {RULES.map((r) => (
          <Box key={r} style={{ flexDirection: 'row', gap: 12 }}>
            <Icon name="shield" size={24} color={C.hider} />
            <P style={{ flex: 1 }}>{r}</P>
          </Box>
        ))}
      </Card>
      <P muted>
        {solo
          ? 'Practice runs only on this phone. Your location is not sent anywhere. You are a hunter, and computer players hide.'
          : 'Your location will be shared with the players in this game while it runs.'}
      </P>
    </Page>
  );
}

export function summary(g: Settings, players: number): string[] {
  if (g.mode === 'scope') {
    return [
      'Scope game',
      `${TEAM[g.team_a].label} vs ${TEAM[g.team_b].label}`,
      `${g.round_s / 60} min game`,
      `${g.head_start_s / 60} min get ready`,
      `Back in after ${g.respawn_s} s`,
    ];
  }
  const hunters = g.hunter_count ?? Math.max(1, Math.round(players / 5));
  const count = Math.min(hunters, Math.max(1, players - 1));
  return [
    `${g.round_s / 60} min hunt`,
    `${g.head_start_s / 60} min head start`,
    `Ping every ${g.ping_s < 60 ? `${g.ping_s} s` : `${g.ping_s / 60} min`}`,
    `${g.fuzz_m} m circles`,
    `${count} hunter${count === 1 ? '' : 's'}`,
    g.tag_rule === 'spectate' ? 'Tagged hiders watch' : 'Tagged hiders join the hunters',
  ];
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
  const scope = game.mode === 'scope';
  const teamCount = (t: Team) => players.filter((p) => p.team === t).length;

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
      <Card style={{ alignItems: 'center', gap: 4, backgroundColor: C.night }}>
        <Text style={ticket.label}>Room code</Text>
        <Text selectable style={ticket.code}>{game.code}</Text>
        <Button small icon="send" kind="primary" label={copied ? 'Invite copied' : 'Invite friends'} onPress={invite} />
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

      {scope ? (
        <Card>
          <H>Pick your team</H>
          <Box style={{ flexDirection: 'row', gap: 10 }}>
            {([game.team_a, game.team_b] as const).map((t) => (
              <Button key={t} style={{ flex: 1 }} kind={me.team === t ? 'primary' : 'plain'}
                label={`${me.team === t ? '✓ ' : ''}${TEAM[t].label} (${teamCount(t)})`}
                onPress={() => act(() => api.setTeam(game.id, t))} />
            ))}
          </Box>
          {me.team && (
            <P>
              You wear a {TEAM[me.team].label.toLowerCase()} light, such as a small clip-on LED on your chest or cap.
              You hunt the {TEAM[me.team === game.team_a ? game.team_b : game.team_a].label.toLowerCase()} lights with your phone camera.
            </P>
          )}
        </Card>
      ) : (
        <Button
          icon="hunt"
          kind={me.wants_hunt ? 'danger' : 'plain'}
          label={me.wants_hunt ? '✓ I want to hunt' : 'I want to hunt'}
          onPress={() => act(() => api.ready(game.id, { wantsHunt: !me.wants_hunt }))}
        />
      )}

      <H>Players ({players.length})</H>
      <Box style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {players.map((p) => (
          <Box key={p.id} style={[ticket.player, p.id === me.id && { backgroundColor: C.marigold }]}>
            <Avatar name={p.name} side={scope && p.team ? p.team : p.wants_hunt ? 'hunter' : p.ready ? 'hider' : 'spectator'} size={54} />
            <Text numberOfLines={1} style={ticket.name}>{p.name}</Text>
            <Text numberOfLines={1} style={ticket.state}>
              {p.id === me.id ? 'You, ' : p.is_host ? 'Host, ' : ''}{scope && p.team ? `${TEAM[p.team].label}, ` : ''}{p.ready ? 'ready' : p.online ? 'not ready' : 'offline'}
            </Text>
          </Box>
        ))}
      </Box>

      <Card>
        <H>This game</H>
        <Box style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {summary(game, players.length).map((fact) => <Chip key={fact} label={fact} />)}
        </Box>
        {game.zone && (
          <Box style={{ height: 200, borderRadius: 16, overflow: 'hidden', borderWidth: 3, borderColor: C.ink }}>
            <GameMap state={{ zone: game.zone, fitKey: JSON.stringify(game.zone) }} />
          </Box>
        )}
      </Card>
    </Page>
  );
}

const ticket = StyleSheet.create({
  label: { fontSize: 15, color: C.mist, fontWeight: '700' },
  code: { fontSize: 52, lineHeight: 62, fontFamily: F.display, letterSpacing: 9, marginRight: -9, ...shout, color: C.marigold },
  player: { flexBasis: '31%', flexGrow: 1, maxWidth: '32%', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 4, borderRadius: 12, borderWidth: 3, borderBottomWidth: 5, borderColor: C.ink, backgroundColor: C.paper },
  name: { fontFamily: F.display, fontSize: 16, color: C.ink, maxWidth: '100%' },
  state: { fontSize: 12, color: C.ink, maxWidth: '100%' },
});
