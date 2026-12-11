// The live game.
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View as Box } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '../api';
import { Bush, Confetti, Eyes, Mascot, Pop, Radar } from '../art';
import { ZONE_GRACE_S } from '../config';
import { alarm, buzz } from '../device/buzz';
import { clock, distanceM, isOutside, outsideM } from '../geo';
import { useNow } from '../hooks';
import GameMap from '../map/GameMap';
import type { MapState } from '../map/types';
import { PRACTICE_ID } from '../practice';
import type { Fix, GameEvent, Player, View } from '../types';
import { Button, C, Chip, F, H, Note, P, Sheet } from '../ui';

const ROLE = {
  hunter: { label: 'Hunter', color: C.hunter, reveal: 'You’re a hunter' },
  hider: { label: 'Hiding', color: C.hider, reveal: 'You’re hiding' },
  spectator: { label: 'Watching', color: C.spectator, reveal: 'You’re watching' },
};
const ago = (ms: number) => (ms < 60000 ? `${Math.max(0, Math.round(ms / 1000))}s ago` : `${Math.round(ms / 60000)}m ago`);

export function describe(e: GameEvent, name: (id: string | null) => string): string | null {
  switch (e.kind) {
    case 'tag': return `${name(e.other_id)} tagged ${name(e.player_id)}`;
    case 'tag_rejected': return `${name(e.player_id)} says ${name(e.other_id)} missed`;
    case 'out_zone': return `${name(e.player_id)} left the zone and is out`;
    case 'left': return `${name(e.player_id)} left the game`;
    case 'sos_clear': return `${name(e.player_id)} is OK again`;
    default: return null;
  }
}

export function sosText(p: Player, positions: View['positions'], here: [number, number] | null): string {
  const at = positions.find((x) => x.id === p.id);
  if (!at) return `SOS: ${p.name} needs help. Their location is not available yet: call them.`;
  const away = here ? `, ${Math.round(distanceM(here, [at.lat, at.lng]))} m away` : '';
  return `SOS: ${p.name} needs help${away}. Stop and go to them.`;
}

export function Game({
  view,
  fix,
  gpsDenied,
  error,
  syncedAt,
  serverNow,
  onRetryGps,
  onChanged,
}: {
  view: View;
  fix: Fix | null;
  gpsDenied: boolean;
  error: string | null;
  syncedAt: number;
  serverNow: () => number;
  onRetryGps: () => void;
  onChanged: () => void;
}) {
  useNow();
  const insets = useSafeAreaInsets();
  const now = serverNow();
  const { game, me, players } = view;
  const role = me.role ?? 'spectator';
  const solo = game.id === PRACTICE_ID;
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null) => (id ? byId.get(id)?.name ?? 'Someone' : 'Someone');

  const [revealed, setRevealed] = useState(false);
  const [picking, setPicking] = useState(false);
  const [chosen, setChosen] = useState<Player | null>(null);
  const [listing, setListing] = useState(false);
  const [endConfirm, setEndConfirm] = useState(false);
  const [pocket, setPocket] = useState(false);
  const [follow, setFollow] = useState(false);
  const [refit, setRefit] = useState(0);
  const [problem, setProblem] = useState('');
  const [toast, setToast] = useState('');
  const [stamp, setStamp] = useState('');
  const localOutside = useRef<number | null>(null);

  const phase = now < game.hunt_starts_at! ? 'head' : now < game.ends_at! ? 'hunt' : 'final';
  const playing = role !== 'spectator' && me.state === 'active';

  // Zone: judged on the phone for an instant warning; the server decides what happens.
  const here = fix ? ([fix.lat, fix.lng] as [number, number]) : null;
  const outside = playing && !!here && isOutside(game.zone, here, fix!.acc);
  if (!outside) localOutside.current = null;
  else if (localOutside.current === null) localOutside.current = now;
  const outsideSince = me.outside_since ?? localOutside.current;
  const zoneLeft = outsideSince ? Math.max(0, ZONE_GRACE_S * 1000 - (now - outsideSince)) : 0;

  const sosOthers = players.filter((p) => p.sos && p.id !== me.id);
  const stale = syncedAt > 0 && Date.now() - syncedAt > 14000;
  const pingStamp = view.pings.reduce((m, p) => Math.max(m, p.taken_at), 0);

  // Wake a pocketed phone for the things a player must not miss.
  useEffect(() => { if (view.incoming_tag) { setPocket(false); alarm([0, 500, 200, 500]); } }, [view.incoming_tag?.claim_id]);
  useEffect(() => { if (outside) { setPocket(false); alarm([0, 300, 150, 300, 150, 300]); } }, [outside]);
  useEffect(() => { if (sosOthers.length) setPocket(false); }, [sosOthers.length]); // the app root sounds the alarm
  useEffect(() => { if (pingStamp && role !== 'spectator') buzz(200); }, [pingStamp]);
  useEffect(() => { if (phase === 'hunt') buzz(600); }, [phase]);

  const lastEvent = view.events[view.events.length - 1];
  const seenEvent = useRef(lastEvent?.id ?? 0);
  useEffect(() => {
    if (!lastEvent || lastEvent.id <= seenEvent.current) return;
    seenEvent.current = lastEvent.id;
    const text = lastEvent.kind === 'tag' && lastEvent.other_id === me.id ? null : describe(lastEvent, name);
    if (!text) return;
    setToast(text);
    const t = setTimeout(() => setToast(''), 6000);
    return () => clearTimeout(t);
  }, [lastEvent?.id]);

  const caughtClaim = view.outgoing_tag?.status === 'confirmed' ? view.outgoing_tag.claim_id : null;
  const stamped = useRef(caughtClaim);
  useEffect(() => {
    if (!caughtClaim || stamped.current === caughtClaim) return;
    stamped.current = caughtClaim;
    setStamp(`${name(view.outgoing_tag!.hider_id)} is caught`);
    buzz(400);
  }, [caughtClaim]);
  useEffect(() => {
    if (!stamp) return;
    const t = setTimeout(() => setStamp(''), 2600);
    return () => clearTimeout(t);
  }, [stamp]);

  const act = async (fn: () => Promise<unknown>) => {
    setProblem('');
    try {
      await fn();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Try again.');
    }
    onChanged();
  };

  const mapState: MapState = {
    zone: game.zone,
    fitKey: `${game.id}-${refit}`,
    follow: follow ? here : null,
    circles: [
      ...view.pings.map((p) => ({ id: `p${p.id}`, lat: p.lat, lng: p.lng, r: p.r, color: C.hider, dashed: p.id === me.id })),
      ...(fix ? [{ id: 'acc', lat: fix.lat, lng: fix.lng, r: Math.min(fix.acc, 80), color: C.me, dashed: true }] : []),
    ],
    markers: [
      ...view.pings.map((p) => ({
        id: `l${p.id}`, lat: p.id === me.id ? p.lat - p.r / 111320 : p.lat, lng: p.lng, color: C.hider,
        kind: p.id === me.id ? ('label' as const) : ('ping' as const),
        label: p.id === me.id ? `Hunters saw you here` : `${name(p.id)} · ${ago(now - p.fix_at)}`,
      })),
      ...view.positions.map((p) => {
        const player = byId.get(p.id);
        const old = now - p.at > 20000 ? ` · ${ago(now - p.at)}` : '';
        return {
          id: p.id, lat: p.lat, lng: p.lng, color: C.hunter,
          kind: player?.sos ? ('sos' as const) : ('hunter' as const),
          label: `${player?.sos ? 'SOS ' : ''}${player?.name ?? ''}${old}`,
        };
      }),
      ...(fix ? [{ id: 'me', lat: fix.lat, lng: fix.lng, color: C.me, kind: 'me' as const, label: 'You' }] : []),
    ],
  };

  const free = players.filter((p) => p.role === 'hider' && p.state === 'active');
  const hunters = players.filter((p) => p.role === 'hunter' && p.state === 'active');
  const caught = players.filter((p) => p.start_role === 'hider' && !(p.role === 'hider' && p.state === 'active'));
  const out = view.outgoing_tag;

  const title = phase === 'head' ? 'Head start' : phase === 'hunt' ? 'Time left' : 'Time! Checking last tags';
  const timer = clock((phase === 'head' ? game.hunt_starts_at! : game.ends_at!) - now);
  const nextPing = phase === 'hunt' && game.next_ping_at ? game.next_ping_at - now : null;
  const sub =
    phase === 'head'
      ? role === 'hider' ? 'Go and hide!' : role === 'hunter' ? 'Wait here. Hiders are getting away.' : ''
      : nextPing !== null ? `Next ping in ${clock(nextPing)}` : '';
  const urgent = phase === 'hunt' && game.ends_at! - now < 60000;

  return (
    <Box style={{ flex: 1, paddingTop: insets.top }}>
      <Box style={g.header}>
        <Box style={g.who}>
          <Mascot role={role} size={46} />
          <Text style={g.role}>{ROLE[role].label}</Text>
        </Box>
        <Box style={{ flex: 1, alignItems: 'center' }}>
          <Text style={g.small}>{solo ? `Practice, ${title.toLowerCase()}` : title}</Text>
          <Text style={[g.timer, urgent && { color: C.marigold }]}>{timer}</Text>
        </Box>
      </Box>

      <Box style={g.chips}>
        <Chip icon="eye" label={`${free.length} hiding`} color={C.okBg} />
        <Chip icon="hand" label={`${caught.length} caught`} />
        <Chip icon="torch" label={`${hunters.length} hunting`} color={C.dangerBg} />
      </Box>
      {!!sub && (
        <Box style={g.ping}>
          {nextPing !== null ? <Radar size={34} progress={1 - nextPing / (game.ping_s * 1000)} /> : <Eyes size={13} />}
          <Text style={g.sub}>{sub}</Text>
        </Box>
      )}

      <Box style={g.mapFrame}>
        <GameMap state={mapState} onDrag={() => setFollow(false)} />
        <Box style={g.banners} pointerEvents="box-none">
          {outside && (
            <Note tone="danger">
              {role === 'hider'
                ? `OUTSIDE THE ZONE (${Math.round(outsideM(game.zone, here!))} m). Get back in ${clock(zoneLeft)} or you are out.`
                : `OUTSIDE THE ZONE (${Math.round(outsideM(game.zone, here!))} m). You cannot tag until you are back.`}
            </Note>
          )}
          {sosOthers.map((p) => (
            <Note key={p.id} tone="danger">{sosText(p, view.positions, here)}</Note>
          ))}
          {me.sos && (
            <>
              <Note tone="danger">Your SOS is on. Everyone sees where you are.</Note>
              <Button small kind="dark" label="I'm OK now" onPress={() => act(() => api.sos(game.id, false, null))} />
            </>
          )}
          {out?.status === 'pending' && <Note>Waiting for {name(out.hider_id)} to confirm your tag.</Note>}
          {out?.status === 'confirmed' && <Note tone="ok">Dhappa! You caught {name(out.hider_id)}.</Note>}
          {out?.status === 'rejected' && <Note>{name(out.hider_id)} says you missed.</Note>}
          {out?.status === 'expired' && <Note>Tag on {name(out.hider_id)} did not count.</Note>}
          {playing && gpsDenied && (
            <>
              <Note tone="danger">Location is blocked. Allow it, then retry.</Note>
              <Button small kind="dark" label="Retry location" onPress={onRetryGps} />
            </>
          )}
          {playing && !gpsDenied && (!fix || fix.acc > 60) && <Note>Weak GPS. Move away from walls and thick trees.</Note>}
          {(stale || !!error) && <Note>Reconnecting. Positions may be old.</Note>}
          {!!problem && <Note tone="danger">{problem}</Note>}
          {!!toast && <Note tone="ok">{toast}</Note>}
        </Box>
        <Box style={g.mapButtons}>
          <Button small icon="pin" kind={follow ? 'primary' : 'plain'} label="Me" onPress={() => setFollow(true)} />
          <Button small icon="zone" kind="plain" label="Zone" onPress={() => { setFollow(false); setRefit(refit + 1); }} />
        </Box>
      </Box>

      <Box style={[g.bottom, { paddingBottom: 12 + insets.bottom }]}>
        {role === 'hunter' && (
          <Button big icon="hand" kind="danger" label="I tagged someone" disabled={phase !== 'hunt' || out?.status === 'pending' || outside}
            onPress={() => { setProblem(''); setChosen(null); setPicking(true); }} />
        )}
        {role === 'spectator' && <Text style={g.outText}>You are out. You see what the hunters see. Your location is off.</Text>}
        <Box style={{ flexDirection: 'row', gap: 10 }}>
          {playing && <Button small icon="moon" kind="dark" label="Pocket mode" style={{ flex: 1 }} onPress={() => setPocket(true)} />}
          <Button small icon="people" kind="plain" label="Players" style={{ flex: 1 }} onPress={() => setListing(true)} />
        </Box>
      </Box>

      {picking && (
        <Sheet onClose={() => setPicking(false)}>
          {chosen ? (
            <>
              <Box style={{ alignItems: 'center' }}><Mascot role="hider" size={88} /></Box>
              <H style={g.centre}>Did you touch {chosen.name}?</H>
              <Button big kind="danger" label={`Yes, I tagged ${chosen.name}`}
                onPress={() => { setPicking(false); act(() => api.claimTag(game.id, chosen.id)); }} />
              <Button kind="plain" label="Back" onPress={() => setChosen(null)} />
            </>
          ) : (
            <>
              <H>Who did you tag?</H>
              {solo && <P muted>In practice you can tag from anywhere. Computer players always agree.</P>}
              {free.map((p) => (
                <Pressable key={p.id} accessibilityRole="button" onPress={() => setChosen(p)}
                  style={({ pressed }) => [g.pick, pressed && { backgroundColor: C.okBg }]}>
                  <Mascot role="hider" size={40} />
                  <Text style={g.pickName}>{p.name}</Text>
                </Pressable>
              ))}
              <Button kind="dark" label="Cancel" onPress={() => setPicking(false)} />
            </>
          )}
        </Sheet>
      )}

      {listing && (
        <Sheet onClose={() => { setListing(false); setEndConfirm(false); }}>
          <Team role="hunter" title="Hunters" names={hunters.map((p) => p.name)} empty="None" />
          <Team role="hider" title="Still hiding" names={free.map((p) => `${p.name}${p.online ? '' : ' (signal lost)'}`)} empty="Nobody" />
          <Team role="spectator" title="Out of the hunt" empty="Nobody yet"
            names={caught.map((p) => `${p.name}${p.state === 'out' ? ' (left zone)' : p.state === 'left' ? ' (quit)' : ''}`)} />
          {me.is_host && (endConfirm
            ? <Button kind="danger" label="Yes, end it for everyone" onPress={() => act(() => api.end(game.id))} />
            : <Button kind="plain" label={solo ? 'Finish practice' : 'End game for everyone'}
                onPress={solo ? () => act(() => api.end(game.id)) : () => setEndConfirm(true)} />)}
          <Button kind="dark" label="Close" onPress={() => { setListing(false); setEndConfirm(false); }} />
        </Sheet>
      )}

      {view.incoming_tag && (
        <Sheet z={200}>
          <Box style={{ alignItems: 'center' }}><Pop><Mascot role="hunter" size={104} /></Pop></Box>
          <H style={g.centre}>{name(view.incoming_tag.hunter_id)} says they tagged you</H>
          <P style={g.centre}>Be fair. If they touched you, you are caught.</P>
          <Button big kind="danger" label="Yes, I'm caught"
            onPress={() => act(() => api.answerTag(view.incoming_tag!.claim_id, true))} />
          <Button kind="plain" label="No, they didn't"
            onPress={() => act(() => api.answerTag(view.incoming_tag!.claim_id, false))} />
        </Sheet>
      )}

      {!!stamp && (
        <Box pointerEvents="none" style={g.stampWrap}>
          <Confetti />
          <Pop>
            <Box style={g.stamp}>
              <Text style={g.stampWord}>धप्पा!</Text>
              <Text style={g.stampLine}>{stamp}</Text>
            </Box>
          </Pop>
        </Box>
      )}

      {pocket && (
        <Pressable style={g.pocket} delayLongPress={700} onLongPress={() => setPocket(false)}
          accessibilityRole="button" accessibilityLabel="Hold to leave pocket mode">
          <Box style={{ opacity: 0.35, marginBottom: 24 }}><Eyes size={26} /></Box>
          <Text style={[g.pocketText, { fontSize: 17 }]}>{ROLE[role].label}, {title.toLowerCase()}</Text>
          <Text style={[g.pocketText, { fontSize: 60, lineHeight: 70 }]}>{timer}</Text>
          <Text style={g.pocketText}>{sub}</Text>
          <Text style={[g.pocketText, { marginTop: 40 }]}>Press and hold to unlock</Text>
          <Text style={[g.pocketText, { fontSize: 14 }]}>Do not press the power button: locking stops your location.</Text>
        </Pressable>
      )}

      {!revealed && phase === 'head' && (
        <Box style={[g.revealWrap, { backgroundColor: ROLE[role].color, paddingTop: insets.top + 70, paddingBottom: 20 + insets.bottom }]}>
          <Box style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 }}>
            <Pop>{role === 'hider' ? <Bush width={270} /> : <Mascot role={role} size={190} />}</Pop>
            <Text style={g.reveal}>{ROLE[role].reveal}</Text>
            <Text style={g.revealHelp}>
              {role === 'hunter'
                ? 'Stay where you are until the head start ends. Then use the ping circles to find them.'
                : 'Go now. Stay inside the marked zone. You can see the hunters on your map.'}
            </Text>
          </Box>
          <Button big label="Got it" onPress={() => setRevealed(true)} />
        </Box>
      )}
    </Box>
  );
}

function Team({ role, title, names, empty }: { role: 'hunter' | 'hider' | 'spectator'; title: string; names: string[]; empty: string }) {
  return (
    <Box style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
      <Mascot role={role} size={40} />
      <Box style={{ flex: 1 }}>
        <H>{title}</H>
        <P>{names.join(', ') || empty}</P>
      </Box>
    </Box>
  );
}

const g = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingRight: 80, minHeight: 74 },
  who: { width: 68, alignItems: 'center' },
  role: { color: C.paper, fontFamily: F.display, fontSize: 14, lineHeight: 18 },
  small: { color: C.mist, fontSize: 13, fontFamily: F.text, lineHeight: 16 },
  timer: { color: C.paper, fontSize: 40, lineHeight: 46, fontFamily: F.display, fontVariant: ['tabular-nums'] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center', paddingHorizontal: 8 },
  ping: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 12, minHeight: 50 },
  sub: { color: C.paper, fontFamily: F.display, fontSize: 17, flexShrink: 1, textAlign: 'center' },
  mapFrame: { flex: 1, borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden', borderTopWidth: 3, borderColor: C.ink, marginTop: 2 },
  banners: { position: 'absolute', top: 10, left: 10, right: 10, gap: 8 },
  mapButtons: { position: 'absolute', right: 10, bottom: 28, gap: 8 },
  bottom: { padding: 12, gap: 10, backgroundColor: C.night, borderTopWidth: 3, borderColor: C.ink },
  outText: { color: C.mist, fontFamily: F.text, fontSize: 15, textAlign: 'center' },
  centre: { textAlign: 'center' },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 62, paddingHorizontal: 14, borderRadius: 18, borderWidth: 3, borderBottomWidth: 6, borderColor: C.ink, backgroundColor: C.card },
  pickName: { fontFamily: F.display, fontSize: 20, color: C.ink },
  stampWrap: { ...StyleSheet.absoluteFill, zIndex: 190, alignItems: 'center', justifyContent: 'center' },
  stamp: { transform: [{ rotate: '-7deg' }], backgroundColor: C.marigold, borderWidth: 5, borderBottomWidth: 10, borderColor: C.ink, borderRadius: 28, paddingHorizontal: 34, paddingVertical: 12, alignItems: 'center' },
  stampWord: { fontFamily: F.display, fontSize: 64, lineHeight: 92, color: C.ink },
  stampLine: { fontFamily: F.display, fontSize: 20, color: C.ink },
  pocket: { ...StyleSheet.absoluteFill, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', padding: 24, zIndex: 180 },
  pocketText: { color: '#7A7498', fontSize: 18, fontFamily: F.text, textAlign: 'center', marginTop: 8, fontVariant: ['tabular-nums'] },
  revealWrap: { ...StyleSheet.absoluteFill, zIndex: 150, paddingHorizontal: 20 },
  reveal: { fontSize: 42, lineHeight: 50, fontFamily: F.display, color: '#fff', textAlign: 'center' },
  revealHelp: { fontSize: 19, lineHeight: 26, fontFamily: F.text, color: '#fff', textAlign: 'center', maxWidth: 340 },
});
