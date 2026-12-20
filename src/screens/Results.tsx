// Winner, survival times and the map replay.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View as Box, type GestureResponderEvent } from 'react-native';
import { api } from '../api';
import { animalFor } from '../animals';
import { Avatar, Icon, type Side } from '../art';
import { clock } from '../geo';
import GameMap from '../map/GameMap';
import type { MapState } from '../map/types';
import { PRACTICE_ID } from '../practice';
import { TEAM } from '../scope/types';
import type { LatLng, Player, Replay, View } from '../types';
import { Button, C, Card, F, H, Note, P, Page, shout } from '../ui';
import { describe, sosText } from './Game';

const COLORS = ['#E5352E', '#00935F', '#2563EB', '#9333EA', '#EA6A00', '#0891B2', '#DB2777', '#7C4A21', '#4D7C0F', '#1E1B8F', '#A07800', '#334155'];
const REASON = {
  all_caught: 'Every hider was caught or out.',
  no_hunters: 'No hunters were left.',
  time_up: 'Time ran out with hiders still free.',
  host_ended: 'The host ended the game early.',
  team_empty: 'One team had nobody left.',
};

export function Results({
  view,
  onHome,
  onErase,
  onChanged,
}: {
  view: View;
  onHome: () => void;
  onErase: () => void;
  onChanged: () => void;
}) {
  const { game, players, me } = view;
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null) => (id ? byId.get(id)?.name ?? 'Someone' : 'Someone');
  const [replay, setReplay] = useState<Replay | null>(null);
  const [error, setError] = useState('');
  const [erase, setErase] = useState(false);

  const load = () => {
    setError('');
    api.replay(game.id).then(setReplay).catch((e: Error) => setError(e.message));
  };
  useEffect(load, [game.id]);

  const scope = game.mode === 'scope';
  const survival = (p: Player) => Math.max(0, Math.min(p.caught_at ?? game.ended_at!, game.ends_at!) - game.hunt_starts_at!);
  const hiders = players.filter((p) => p.start_role === 'hider').sort((a, b) => survival(b) - survival(a));
  const hunters = players.filter((p) => p.role === 'hunter' || p.tags > 0).sort((a, b) => b.tags - a.tags);
  const isTeam = game.winner === 'red' || game.winner === 'green' || game.winner === 'blue';
  const winTeam = isTeam ? TEAM[game.winner as 'red' | 'green' | 'blue'] : null;
  const winner = winTeam ? `${winTeam.label} wins` : game.winner === 'tie' ? 'A draw' : game.winner === 'hunters' ? 'Hunters win' : game.winner === 'hiders' ? 'Hiders win' : 'Game ended';
  const champions =
    scope ? players.filter((p) => p.team === game.winner).sort((a, b) => b.tags - a.tags) : game.winner === 'hunters' ? hunters : game.winner === 'hiders' ? hiders.filter((p) => !p.caught_at) : players;

  return (
    <Page title="Results" footer={<Button label="Back to home" onPress={onHome} />}>
      <Card style={{ alignItems: 'center', backgroundColor: winTeam ? winTeam.hex : game.winner === 'hunters' ? C.hunter : game.winner === 'hiders' ? C.hider : C.night }}>
        <Box style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end' }}>
          {champions.slice(0, 5).map((p, i) => (
            <Avatar key={p.id} name={p.name} size={i === 0 ? 108 : 68} />
          ))}
        </Box>
        <Text style={[{ fontSize: 42, lineHeight: 50, fontFamily: F.display, textAlign: 'center' }, shout]}>{winner}</Text>
        {scope && <Text style={[{ fontSize: 30, lineHeight: 38, fontFamily: F.display }, shout]}>{TEAM[game.team_a].label} {game.score_a} – {game.score_b} {TEAM[game.team_b].label}</Text>}
        <Text style={{ color: '#fff', fontSize: 15, fontWeight: '700', textAlign: 'center' }}>{game.end_reason ? (scope && game.end_reason === 'time_up' ? 'Time ran out.' : REASON[game.end_reason]) : ''}</Text>
      </Card>

      {players.filter((p) => p.sos && p.id !== me.id).map((p) => (
        <Note key={p.id} tone="danger">{sosText(p, view.positions, null)}</Note>
      ))}
      {me.sos && (
        <>
          <Note tone="danger">Your SOS is still on.</Note>
          <Button small kind="dark" label="I'm OK now" onPress={() => api.sos(game.id, false, null).then(onChanged)} />
        </>
      )}

      {scope ? (
        <Card>
          {([game.team_a, game.team_b] as const).map((t) => (
            <Box key={t} style={{ gap: 4 }}>
              <H>{TEAM[t].label}: hits and downs</H>
              {players.filter((p) => p.team === t).sort((a, b) => b.tags - a.tags).map((p, i) => (
                <Row key={p.id} role={t} best={i === 0 && p.tags > 0} left={p.name} right={`${p.tags} hit${p.tags === 1 ? '' : 's'} · ${p.deaths} down`} />
              ))}
            </Box>
          ))}
        </Card>
      ) : (
      <Card>
        <H>Hiders: how long they lasted</H>
        {hiders.map((p, i) => (
          <Row key={p.id} role="hider" best={i === 0 && hiders.length > 1} left={p.name}
            right={game.hunt_starts_at! > game.ended_at! ? '—' : `${clock(survival(p))}${p.caught_at ? '' : ' survived'}`} />
        ))}
        <H>Hunters: tags</H>
        {hunters.map((p, i) => <Row key={p.id} role="hunter" best={i === 0 && p.tags > 0 && hunters.length > 1} left={p.name} right={String(p.tags)} />)}
      </Card>
      )}

      {error ? (
        <>
          <Note>{error}</Note>
          <Button small kind="plain" label="Load replay again" onPress={load} />
        </>
      ) : !replay ? (
        <P muted>Loading replay…</P>
      ) : Object.keys(replay.tracks).length === 0 ? (
        <Note>There is no replay: paths are deleted 1 hour after a game.</Note>
      ) : (
        <ReplayMap replay={replay} players={players} sos={view.positions} scope={scope} />
      )}

      {replay && replay.events.some((e) => describe(e, name)) && (
        <Card>
          <H>What happened</H>
          {replay.events.map((e) => {
            const text = describe(e, name);
            return text ? <Row key={e.id} left={text} right={clock(e.at - replay.started_at)} /> : null;
          })}
        </Card>
      )}

      {game.id === PRACTICE_ID ? (
        <P muted>That was practice. Create a game to play with friends.</P>
      ) : erase ? (
        <>
          <Note>This removes your path from everyone's replay and you leave this game.</Note>
          <Button kind="danger" label="Yes, erase my path" onPress={onErase} />
          <Button kind="plain" label="Cancel" onPress={() => setErase(false)} />
        </>
      ) : (
        <Button kind="plain" label="Erase my path now" onPress={() => setErase(true)} />
      )}
    </Page>
  );
}

const Row = ({ left, right, role, best }: { left: string; right: string; role?: Side; best?: boolean }) => (
  <Box style={{ flexDirection: 'row', gap: 8, alignItems: 'center', minHeight: role ? 36 : 24 }}>
    {role && <Avatar name={left} side={role} size={34} />}
    <Text style={{ flexShrink: 1, color: C.ink, fontSize: role ? 18 : 15, fontFamily: role ? F.display : F.text }}>{left}</Text>
    {best && <Icon name="trophy" size={18} color={C.marigoldDeep} />}
    <Text style={{ marginLeft: 'auto', color: C.ink, fontSize: 17, fontFamily: F.display, fontVariant: ['tabular-nums'] }}>{right}</Text>
  </Box>
);

function ReplayMap({ replay, players, sos, scope }: { replay: Replay; players: Player[]; sos: View['positions']; scope?: boolean }) {
  const end = Math.max(1, (replay.ended_at - replay.started_at) / 1000);
  const [t, setT] = useState(end);
  const [playing, setPlaying] = useState(false);
  const [only, setOnly] = useState<string | null>(null);
  const width = useRef(1);
  const ids = Object.keys(replay.tracks);
  const color = (id: string) => {
    const team = scope ? players.find((p) => p.id === id)?.team : null;
    return team ? TEAM[team].hex : COLORS[Math.max(0, players.findIndex((p) => p.id === id)) % COLORS.length]!;
  };

  // The whole game plays in about 30 seconds.
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setT((v) => Math.min(end, v + end / 300)), 100);
    return () => clearInterval(timer);
  }, [playing, end]);
  useEffect(() => { if (t >= end) setPlaying(false); }, [t, end]);

  const state: MapState = useMemo(() => {
    const trails: NonNullable<MapState['trails']> = [];
    const markers: NonNullable<MapState['markers']> = [];
    for (const id of ids) {
      if (only && only !== id) continue;
      const seen = replay.tracks[id]!.filter((p) => p[0] <= t);
      const last = seen[seen.length - 1];
      if (!last) continue;
      const player = players.find((p) => p.id === id);
      trails.push({ id, color: color(id), points: seen.map((p) => [p[1], p[2]] as LatLng) });
      markers.push({
        id, lat: last[1], lng: last[2], color: color(id), label: player?.name, avatar: animalFor(player?.name ?? ''),
        kind: player?.start_role === 'hunter' ? 'hunter' : 'hider',
      });
    }
    for (const p of sos) markers.push({ id: `sos${p.id}`, lat: p.lat, lng: p.lng, color: C.hunter, kind: 'sos', label: 'SOS' });
    return { zone: replay.zone, trails, markers, fitKey: 'replay' };
  }, [replay, t, only, sos.length]);

  const seek = (e: GestureResponderEvent) => {
    setPlaying(false);
    setT(Math.max(0, Math.min(1, e.nativeEvent.locationX / width.current)) * end);
  };

  return (
    <Card>
      <H>Replay</H>
      <Box style={{ height: 340, borderRadius: 16, overflow: 'hidden', borderWidth: 3, borderColor: C.ink }}>
        <GameMap state={state} />
      </Box>
      <Box style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Button small kind="primary" label={playing ? 'Pause' : 'Play'}
          onPress={() => { if (!playing && t >= end) setT(0); setPlaying(!playing); }} />
        <Box
          accessibilityLabel="Replay position"
          style={{ flex: 1, height: 44, justifyContent: 'center' }}
          onLayout={(e) => { width.current = e.nativeEvent.layout.width; }}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={seek}
          onResponderMove={seek}
        >
          <Box pointerEvents="none" style={{ height: 14, borderRadius: 7, backgroundColor: C.card, borderWidth: 2, borderColor: C.ink, overflow: 'hidden' }}>
            <Box style={{ height: 10, backgroundColor: C.leaf, width: `${(t / end) * 100}%` }} />
          </Box>
        </Box>
        <Text style={{ color: C.ink, fontFamily: F.display, fontSize: 17, fontVariant: ['tabular-nums'] }}>{clock(t * 1000)}</Text>
      </Box>
      <Box style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {ids.map((id) => (
          <Pressable key={id} accessibilityRole="button" onPress={() => setOnly(only === id ? null : id)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 99, borderWidth: 2, borderColor: only === id ? C.ink : C.line, backgroundColor: only === id ? C.card : 'transparent' }}>
            <Box style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color(id) }} />
            <Text style={{ color: C.ink, fontFamily: F.text }}>{players.find((p) => p.id === id)?.name}</Text>
          </Pressable>
        ))}
      </Box>
      <P muted>{scope ? 'Colours are the teams. ' : 'Square = hunter, round = hider. '}Tap a name to follow one player. Paths are deleted 1 hour after the game.</P>
    </Card>
  );
}
