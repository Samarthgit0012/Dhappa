// Every host setting on one screen, with the zone drawn on the map.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '../api';
import GameMap from '../map/GameMap';
import { TEAM } from '../scope/types';
import type { Fix, Game, GameMode, LatLng, Settings, TagRule, Team } from '../types';
import { Button, C, Card, Choice, F, H, Note, P, Page, Stepper } from '../ui';

export const SAVED_SETTINGS = 'dhappa.settings';
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const PINGS = [30, 60, 120, 180, 240, 300, 420, 600];
const COLOUR_OPTIONS = (['red', 'green', 'blue'] as const).map((t) => ({ value: t, label: TEAM[t].label }));

export function HostSettings({ game, fix, onDone }: { game: Game; fix: Fix | null; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const start: LatLng | null = fix ? [fix.lat, fix.lng] : null;
  const [shape, setShape] = useState<'circle' | 'polygon'>(game.zone?.type ?? 'circle');
  const [center, setCenter] = useState<LatLng | null>(game.zone?.type === 'circle' ? game.zone.center : start);
  const [radius, setRadius] = useState(game.zone?.type === 'circle' ? game.zone.radius : 250);
  const [points, setPoints] = useState<LatLng[]>(game.zone?.type === 'polygon' ? game.zone.points : []);
  const [round, setRound] = useState(game.round_s);
  const [head, setHead] = useState(game.head_start_s);
  const [ping, setPing] = useState(game.ping_s);
  const [hunters, setHunters] = useState(game.hunter_count ?? 0); // 0 = automatic
  const [rule, setRule] = useState<TagRule>(game.tag_rule);
  const [fuzz, setFuzz] = useState(game.fuzz_m);
  const [mode, setMode] = useState<GameMode>(game.mode);
  const [respawn, setRespawn] = useState(game.respawn_s);
  const [teamA, setTeamA] = useState<Team>(game.team_a);
  const [teamB, setTeamB] = useState<Team>(game.team_b);
  const scope = mode === 'scope';
  const [editingMap, setEditingMap] = useState(!game.zone);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [firstFit] = useState(() => `edit-${Date.now()}`);

  // Use the GPS fix as the centre if it arrived after the screen opened.
  const circleCenter = center ?? start;
  const zone: Settings['zone'] =
    shape === 'circle'
      ? circleCenter && { type: 'circle', center: circleCenter, radius }
      : points.length >= 3 ? { type: 'polygon', points } : null;

  const map = useMemo(
    () => ({
      zone,
      draft: shape === 'polygon' ? points : undefined,
      markers: fix ? [{ id: 'me', lat: fix.lat, lng: fix.lng, color: C.me, kind: 'me' as const, label: 'You' }] : [],
      center: circleCenter,
      // Fit once on opening (and again when the first GPS fix arrives), never while drawing.
      fitKey: `${firstFit}-${game.zone || fix ? 1 : 0}`,
    }),
    [JSON.stringify(zone), JSON.stringify(points), shape, fix?.lat, fix?.lng],
  );

  const tap = (p: LatLng) => {
    if (shape === 'circle') setCenter(p);
    else if (points.length < 30) setPoints([...points, p]);
  };

  const save = async () => {
    if (!zone) return setError(shape === 'polygon' ? 'Tap at least 3 corners on the map.' : 'Tap the map to place the zone.');
    setBusy(true);
    setError('');
    const rest = {
      round_s: round, head_start_s: head, ping_s: ping, hunter_count: hunters || null, tag_rule: rule, fuzz_m: fuzz,
      mode, respawn_s: respawn, team_a: teamA, team_b: teamB,
    };
    try {
      await api.settings(game.id, { zone, ...rest });
      await AsyncStorage.setItem(SAVED_SETTINGS, JSON.stringify(rest));
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
      setBusy(false);
    }
  };

  const mapControls = (
    <>
      <Choice
        options={[{ value: 'circle', label: 'Circle' }, { value: 'polygon', label: 'Draw corners' }]}
        value={shape}
        onChange={setShape}
      />
      {shape === 'circle' ? (
        <Stepper label="Radius" value={`${radius} m`}
          onLess={() => setRadius(clamp(radius - 25, 50, 2000))} onMore={() => setRadius(clamp(radius + 25, 50, 2000))} />
      ) : (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button small kind="plain" label="Undo corner" style={{ flex: 1 }} onPress={() => setPoints(points.slice(0, -1))} />
          <Button small kind="plain" label="Clear" style={{ flex: 1 }} onPress={() => setPoints([])} />
        </View>
      )}
    </>
  );

  // Full-screen drawing: a map inside a scrolling page fights with the thumb.
  if (editingMap) {
    return (
      <View style={{ flex: 1, paddingTop: insets.top }}>
        <Text style={{ fontSize: 21, lineHeight: 27, fontFamily: F.display, color: C.paper, padding: 16, paddingRight: 84 }}>
          {shape === 'circle' ? 'Tap the centre of the zone' : 'Tap each corner in order'}
        </Text>
        <View style={{ flex: 1 }}>
          <GameMap state={map} onTap={tap} />
        </View>
        <View style={{ padding: 12, paddingBottom: 12 + insets.bottom, gap: 10, backgroundColor: C.paper, borderTopWidth: 4, borderColor: C.ink }}>
          {mapControls}
          <Button label="Use this zone" disabled={!zone} onPress={() => setEditingMap(false)} />
          <Button small kind="plain" label="Back" onPress={() => (game.zone ? setEditingMap(false) : onDone())} />
        </View>
      </View>
    );
  }

  return (
    <Page title="Zone & settings" onBack={onDone}
      footer={<Button label={busy ? 'Saving…' : 'Save'} disabled={busy} onPress={save} />}>
      {!!error && <Note tone="danger">{error}</Note>}
      <Card>
        <H>Play zone</H>
        <P muted>Keep it inside the park, away from roads and water.</P>
        <View style={{ height: 180, borderRadius: 16, overflow: 'hidden', borderWidth: 3, borderColor: C.ink }}>
          <GameMap state={{ zone, fitKey: JSON.stringify(zone), center: circleCenter }} />
        </View>
        <Button small kind="dark" label="Edit zone on map" onPress={() => setEditingMap(true)} />
      </Card>
      <Card>
        <H>Game type</H>
        <Choice options={[{ value: 'manhunt', label: 'Manhunt' }, { value: 'scope', label: 'Scope' }]} value={mode} onChange={setMode} />
        <P muted>
          {scope
            ? 'Two teams wear coloured lights. Aim the phone camera at an enemy light and press FIRE. Best at dusk or after dark.'
            : 'Hunters find the hiders. Hiders get fuzzy ping circles.'}
        </P>
      </Card>
      <Card>
        <Stepper label={scope ? 'Game length' : 'Hunt length'} value={`${round / 60} min`}
          onLess={() => setRound(clamp(round - 300, 300, 5400))} onMore={() => setRound(clamp(round + 300, 300, 5400))} />
        <Stepper label={scope ? 'Get-ready time' : 'Head start'} value={`${head / 60} min`}
          onLess={() => setHead(clamp(head - 60, 60, 900))} onMore={() => setHead(clamp(head + 60, 60, 900))} />
        {scope ? (
          <Stepper label="Back in after a hit" value={`${respawn} s`}
            onLess={() => setRespawn(clamp(respawn - 5, 5, 120))} onMore={() => setRespawn(clamp(respawn + 5, 5, 120))} />
        ) : (
          <>
            <Stepper label="Ping every" value={ping < 60 ? `${ping} s` : `${ping / 60} min`}
              onLess={() => setPing([...PINGS].reverse().find((p) => p < ping) ?? ping)}
              onMore={() => setPing(PINGS.find((p) => p > ping) ?? ping)} />
            <Stepper label="Hunters" value={hunters ? String(hunters) : 'Auto'}
              onLess={() => setHunters(clamp(hunters - 1, 0, 12))} onMore={() => setHunters(clamp(hunters + 1, 0, 12))} />
          </>
        )}
      </Card>
      {scope ? (
        <Card>
          <H>First team light</H>
          <Choice options={COLOUR_OPTIONS} value={teamA} onChange={(c) => { if (c === teamB) setTeamB(teamA); setTeamA(c); }} />
          <H>Second team light</H>
          <Choice options={COLOUR_OPTIONS} value={teamB} onChange={(c) => { if (c === teamA) setTeamA(teamB); setTeamB(c); }} />
          <P muted>Red and green are easiest for the camera. Everyone needs a light in their team colour.</P>
        </Card>
      ) : (
        <Card>
          <H>Tagged hiders</H>
          <Choice options={[{ value: 'spectate', label: 'Watch' }, { value: 'join_hunters', label: 'Join hunters' }]}
            value={rule} onChange={setRule} />
          <H>Ping circle size</H>
          <Choice options={[{ value: 50, label: '50 m' }, { value: 75, label: '75 m' }, { value: 120, label: '120 m' }]}
            value={fuzz} onChange={setFuzz} />
        </Card>
      )}
    </Page>
  );
}
