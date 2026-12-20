// A Scope game: aim the camera at an enemy's light, press FIRE, and the enemy confirms the hit.
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View as Box } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '../api';
import { animalFor } from '../animals';
import { Avatar } from '../art';
import { ZONE_GRACE_S } from '../config';
import { alarm, buzz } from '../device/buzz';
import { clock, isOutside, outsideM } from '../geo';
import { useNow } from '../hooks';
import GameMap from '../map/GameMap';
import type { MapState } from '../map/types';
import ScopeCam from '../scope/ScopeCam';
import { TEAM, type CamError, type CamHandle } from '../scope/types';
import type { Fix, Player, View } from '../types';
import { Button, C, Choice, F, H, Note, P, Sheet, shout } from '../ui';
import { describe, sosText } from './Game';

export const MAGAZINE = 10;
const RELOAD_MS = 3000;
const COOLDOWN_MS = 1600;
const CONFIRM_S = 8; // matches the server: an unanswered hit counts after this long

const CAM_PROBLEM: Record<CamError, string> = {
  DENIED: 'The camera is blocked. Allow it for this app (on a phone browser: the lock icon next to the address), then retry.',
  NO_CAMERA: 'This phone has no usable camera.',
  UNSUPPORTED: 'This browser cannot open the camera. Use the installed app, Chrome on Android, or Safari on iPhone.',
  OTHER: 'The camera did not start. Close other apps that use it, then retry.',
};

export function ScopeGame({
  view, fix, gpsDenied, error, syncedAt, serverNow, onRetryGps, onChanged,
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
  useNow(500);
  const insets = useSafeAreaInsets();
  const now = serverNow();
  const { game, me, players } = view;
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null) => (id ? byId.get(id)?.name ?? 'Someone' : 'Someone');
  const myName = byId.get(me.id)?.name ?? '';
  const team = me.team ?? game.team_a;
  const enemy = team === game.team_a ? game.team_b : game.team_a;
  const mine = TEAM[team];
  const theirs = TEAM[enemy];

  const [tab, setTab] = useState<'scope' | 'map'>('scope');
  const [revealed, setRevealed] = useState(false);
  const [listing, setListing] = useState(false);
  const [endConfirm, setEndConfirm] = useState(false);
  const [follow, setFollow] = useState(false);
  const [refit, setRefit] = useState(0);
  const [problem, setProblem] = useState('');
  const [toast, setToast] = useState('');
  const [stamp, setStamp] = useState('');
  const [camReady, setCamReady] = useState(false);
  const [camError, setCamError] = useState<CamError | null>(null);
  const [camKey, setCamKey] = useState(0);
  const [lightSeen, setLightSeen] = useState(false);
  const [ammo, setAmmo] = useState(MAGAZINE);
  const [reloadAt, setReloadAt] = useState(0);
  const [cooling, setCooling] = useState(false);
  const [shot, setShot] = useState<{ text: string; tone: 'warn' | 'ok' | 'danger' } | null>(null);
  const cam = useRef<CamHandle>(null);
  const localOutside = useRef<number | null>(null);

  const phase = now < game.hunt_starts_at! ? 'ready' : now < game.ends_at! ? 'fight' : 'final';
  const state = me.state;
  const alive = state === 'active';
  const down = state === 'tagged';
  const gone = state === 'out' || state === 'left';
  const camOn = tab === 'scope' && alive;

  const here = fix ? ([fix.lat, fix.lng] as [number, number]) : null;
  const outside = alive && !!here && isOutside(game.zone, here, fix!.acc);
  if (!outside) localOutside.current = null;
  else if (localOutside.current === null) localOutside.current = now;
  const outsideSince = me.outside_since ?? localOutside.current;
  const zoneLeft = outsideSince ? Math.max(0, ZONE_GRACE_S * 1000 - (now - outsideSince)) : 0;

  const sosOthers = players.filter((p) => p.sos && p.id !== me.id);
  const stale = syncedAt > 0 && Date.now() - syncedAt > 14000;
  const reloading = reloadAt > Date.now();
  const canFire = alive && phase === 'fight' && camReady && !camError && !cooling && !reloading && !outside;

  // A new camera starts each time the scope opens.
  useEffect(() => { if (!camOn) { setCamReady(false); setLightSeen(false); } }, [camOn]);
  useEffect(() => { setLightSeen(false); }, [enemy]);

  // Reloading.
  useEffect(() => {
    if (!reloadAt) return;
    const t = setTimeout(() => { setAmmo(MAGAZINE); setReloadAt(0); buzz(120); }, Math.max(0, reloadAt - Date.now()));
    return () => clearTimeout(t);
  }, [reloadAt]);

  useEffect(() => { if (shot) { const t = setTimeout(() => setShot(null), 4500); return () => clearTimeout(t); } }, [shot]);

  // Things a player must not miss.
  useEffect(() => { if (view.incoming_tag) alarm([0, 400, 150, 400]); }, [view.incoming_tag?.claim_id]);
  useEffect(() => { if (outside) alarm([0, 300, 150, 300, 150, 300]); }, [outside]);
  useEffect(() => { if (phase === 'fight') buzz(600); }, [phase]);
  useEffect(() => { if (down) buzz([0, 500, 100, 200]); }, [down]);

  const lastEvent = view.events[view.events.length - 1];
  const seenEvent = useRef(lastEvent?.id ?? 0);
  useEffect(() => {
    if (!lastEvent || lastEvent.id <= seenEvent.current) return;
    seenEvent.current = lastEvent.id;
    const text = lastEvent.kind === 'hit' && lastEvent.player_id === me.id ? null : describe(lastEvent, name);
    if (!text) return;
    setToast(text);
    const t = setTimeout(() => setToast(''), 5000);
    return () => clearTimeout(t);
  }, [lastEvent?.id]);

  const out = view.outgoing_tag;
  const hitClaim = out?.status === 'confirmed' ? out.claim_id : null;
  const stamped = useRef(hitClaim);
  useEffect(() => {
    if (!hitClaim || stamped.current === hitClaim) return;
    stamped.current = hitClaim;
    setStamp(name(out!.hider_id));
    buzz(300);
  }, [hitClaim]);
  useEffect(() => { if (stamp) { const t = setTimeout(() => setStamp(''), 2200); return () => clearTimeout(t); } }, [stamp]);

  const act = async (fn: () => Promise<unknown>) => {
    setProblem('');
    try { await fn(); } catch (e) { setProblem(e instanceof Error ? e.message : 'Try again.'); }
    onChanged();
  };

  const fire = async () => {
    if (!canFire) return;
    setProblem('');
    setCooling(true);
    setTimeout(() => setCooling(false), COOLDOWN_MS);
    const left = ammo - 1;
    setAmmo(left);
    if (left <= 0) setReloadAt(Date.now() + RELOAD_MS);
    const r = await cam.current?.fire();
    if (!r?.hit) {
      const near = r && r.hits > 0 ? ` Seen in ${r.hits} of ${r.frames} frames: hold steady.` : '';
      setShot({ text: `Miss. No ${theirs.label.toLowerCase()} light in the box.${near}`, tone: 'warn' });
      return;
    }
    try {
      const res = await api.fire(game.id);
      if (res.result === 'ASKED') setShot({ text: `Hit sent. Waiting for ${res.target} to confirm.`, tone: 'ok' });
      else setShot({ text: 'You saw a light, but no enemy is close by GPS. Get within about 50 m.', tone: 'warn' });
    } catch (e) {
      setShot({ text: e instanceof Error ? e.message : 'Try again.', tone: 'danger' });
    }
    onChanged();
  };

  const mapState: MapState = {
    zone: game.zone,
    fitKey: `${game.id}-${refit}`,
    follow: follow ? here : null,
    circles: fix ? [{ id: 'acc', lat: fix.lat, lng: fix.lng, r: Math.min(fix.acc, 80), color: C.me, dashed: true }] : [],
    markers: [
      ...view.positions.map((p) => {
        const player = byId.get(p.id);
        return {
          id: p.id, lat: p.lat, lng: p.lng, color: mine.hex, kind: player?.sos ? ('sos' as const) : ('hider' as const),
          avatar: animalFor(player?.name ?? ''), label: `${player?.sos ? 'SOS ' : ''}${player?.name ?? ''}`,
        };
      }),
      ...(fix ? [{ id: 'me', lat: fix.lat, lng: fix.lng, color: C.me, kind: 'me' as const, label: 'You', avatar: animalFor(myName) }] : []),
    ],
  };

  const mates = players.filter((p) => p.team === team && p.start_role === 'fighter');
  const foes = players.filter((p) => p.team === enemy && p.start_role === 'fighter');
  const title = phase === 'ready' ? 'Get ready' : phase === 'fight' ? 'Time left' : 'Time! Checking last hits';
  const timer = clock((phase === 'ready' ? game.hunt_starts_at! : game.ends_at!) - now);
  const urgent = phase === 'fight' && game.ends_at! - now < 60000;
  const scoreMine = team === game.team_a ? game.score_a : game.score_b;
  const scoreTheirs = team === game.team_a ? game.score_b : game.score_a;
  const respawnIn = me.out_until ? Math.max(0, Math.ceil((me.out_until - now) / 1000)) : 0;
  const answerBy = view.incoming_tag ? Math.max(0, Math.ceil(CONFIRM_S - (now - view.incoming_tag.created_at) / 1000)) : 0;
  const reloadLeft = Math.max(0, Math.ceil((reloadAt - Date.now()) / 1000));

  return (
    <Box style={{ flex: 1, paddingTop: insets.top }}>
      <Box style={g.header}>
        <Box style={g.who}>
          <Avatar name={myName} side={team} size={50} />
          <Text style={g.role}>{mine.label}</Text>
        </Box>
        <Box style={{ flex: 1, alignItems: 'center' }}>
          <Text style={g.small}>{title}</Text>
          <Text style={[g.timer, urgent && { color: C.marigold }]}>{timer}</Text>
        </Box>
      </Box>

      <Box style={g.score} accessibilityLabel={`Score: ${mine.label} ${scoreMine}, ${theirs.label} ${scoreTheirs}`}>
        <Box style={[g.scoreSide, { backgroundColor: mine.hex }]}>
          <Text style={[g.scoreName, shout]}>{mine.label} (you)</Text>
          <Text style={[g.scoreNum, shout]}>{scoreMine}</Text>
        </Box>
        <Box style={[g.scoreSide, { backgroundColor: theirs.hex }]}>
          <Text style={[g.scoreNum, shout]}>{scoreTheirs}</Text>
          <Text style={[g.scoreName, shout]}>{theirs.label}</Text>
        </Box>
      </Box>

      <Box style={g.main}>
        {camOn ? (
          <ScopeCam
            key={camKey}
            ref={cam}
            color={enemy}
            onLight={setLightSeen}
            onReady={() => { setCamReady(true); setCamError(null); }}
            onError={setCamError}
          />
        ) : (
          tab === 'map' && <GameMap state={mapState} onDrag={() => setFollow(false)} />
        )}

        <Box style={g.banners} pointerEvents="box-none">
          {outside && (
            <Note tone="danger">
              OUTSIDE THE ZONE ({Math.round(outsideM(game.zone, here!))} m). Get back in {clock(zoneLeft)} or you are out. You cannot shoot until you are back.
            </Note>
          )}
          {sosOthers.map((p) => <Note key={p.id} tone="danger">{sosText(p, view.positions, here)}</Note>)}
          {me.sos && (
            <>
              <Note tone="danger">Your SOS is on. Everyone in the game sees where you are.</Note>
              <Button small kind="dark" label="I'm OK now" onPress={() => act(() => api.sos(game.id, false, null))} />
            </>
          )}
          {camError && camOn && (
            <>
              <Note tone="danger">{CAM_PROBLEM[camError]}</Note>
              <Button small kind="dark" label="Retry camera" onPress={() => { setCamError(null); setCamKey((k) => k + 1); }} />
            </>
          )}
          {out?.status === 'rejected' && <Note>{name(out.hider_id)} says you missed.</Note>}
          {out?.status === 'expired' && <Note>The hit on {name(out.hider_id)} did not count.</Note>}
          {!!shot && <Note tone={shot.tone}>{shot.text}</Note>}
          {alive && gpsDenied && (
            <>
              <Note tone="danger">Location is blocked. Allow it, then retry.</Note>
              <Button small kind="dark" label="Retry location" onPress={onRetryGps} />
            </>
          )}
          {alive && !gpsDenied && (!fix || fix.acc > 60) && <Note>Weak GPS. Hits need a fix within about 50 m.</Note>}
          {(stale || !!error) && <Note>Reconnecting. Scores may be old.</Note>}
          {!!problem && <Note tone="danger">{problem}</Note>}
          {!!toast && <Note tone="ok">{toast}</Note>}
        </Box>

        {camOn && (
          <Box style={g.hud} pointerEvents="none">
            <Box style={[g.light, { backgroundColor: lightSeen ? theirs.hex : 'rgba(0,0,0,0.55)' }]}>
              <Text style={g.lightText}>
                {!camReady ? 'Starting camera…' : lightSeen ? `${theirs.label} light in the box` : `Looking for a ${theirs.label.toLowerCase()} light`}
              </Text>
            </Box>
          </Box>
        )}
        {tab === 'map' && (
          <Box style={g.mapButtons}>
            <Button small icon="pin" kind={follow ? 'primary' : 'plain'} label="Me" onPress={() => setFollow(true)} />
            <Button small icon="zone" kind="plain" label="Zone" onPress={() => { setFollow(false); setRefit(refit + 1); }} />
          </Box>
        )}

        {down && (
          <Box style={[g.cover, { backgroundColor: mine.hex }]} pointerEvents="none">
            <Avatar name={myName} size={120} />
            <Text style={[g.big, shout]}>You are down</Text>
            <Text style={[g.count, shout]}>{respawnIn}</Text>
            <Text style={g.coverText}>Back in {respawnIn} second{respawnIn === 1 ? '' : 's'}. Stay where you are.</Text>
          </Box>
        )}
        {gone && (
          <Box style={[g.cover, { backgroundColor: C.night }]}>
            <Text style={[g.big, shout]}>You are out</Text>
            <Text style={g.coverText}>
              {state === 'out' ? 'You stayed outside the zone too long.' : 'You left the game.'} Your location is off. The scores keep updating here.
            </Text>
          </Box>
        )}
      </Box>

      <Box style={[g.bottom, { paddingBottom: 12 + insets.bottom }]}>
        {tab === 'scope' && alive && (
          <>
            <Box style={g.ammoRow} accessibilityLabel={`${ammo} of ${MAGAZINE} shots`}>
              {Array.from({ length: MAGAZINE }, (_, i) => (
                <Box key={i} style={[g.pip, i < ammo ? { backgroundColor: C.marigold } : { backgroundColor: 'transparent' }]} />
              ))}
              <Text style={g.ammoText}>{reloading ? `Reloading ${reloadLeft}s` : `${ammo}/${MAGAZINE}`}</Text>
            </Box>
            <Button big icon="hunt" kind="danger" disabled={!canFire}
              label={phase === 'ready' ? 'Shooting opens soon' : reloading ? 'Reloading' : 'FIRE'} onPress={fire} />
          </>
        )}
        <Box style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Box style={{ flex: 1.3 }}>
            <Choice options={[{ value: 'scope', label: 'Scope' }, { value: 'map', label: 'Map' }]} value={tab} onChange={setTab} />
          </Box>
          <Button small icon="people" kind="plain" label="Players" style={{ flex: 1 }} onPress={() => setListing(true)} />
        </Box>
      </Box>

      {listing && (
        <Sheet onClose={() => { setListing(false); setEndConfirm(false); }}>
          <Squad title={`${mine.label} (your team)`} color={mine.hex} side={team} players={mates} meId={me.id} />
          <Squad title={theirs.label} color={theirs.hex} side={enemy} players={foes} meId={me.id} />
          {me.is_host && (endConfirm
            ? <Button kind="danger" label="Yes, end it for everyone" onPress={() => act(() => api.end(game.id))} />
            : <Button kind="plain" label="End game for everyone" onPress={() => setEndConfirm(true)} />)}
          <Button kind="dark" label="Close" onPress={() => { setListing(false); setEndConfirm(false); }} />
        </Sheet>
      )}

      {view.incoming_tag && (
        <Sheet z={200}>
          <Box style={{ alignItems: 'center' }}><Avatar name={name(view.incoming_tag.hunter_id)} side={enemy} size={104} /></Box>
          <H style={g.centre}>{name(view.incoming_tag.hunter_id)} says they hit you</H>
          <P style={g.centre}>Be fair. If their shot was on you, you are down. No answer counts as a hit in {answerBy}s.</P>
          <Button big kind="danger" label="Yes, I'm hit" onPress={() => act(() => api.answerTag(view.incoming_tag!.claim_id, true))} />
          <Button kind="plain" label="No, they missed" onPress={() => act(() => api.answerTag(view.incoming_tag!.claim_id, false))} />
        </Sheet>
      )}

      {!!stamp && (
        <Box pointerEvents="none" style={g.stampWrap}>
          <Box style={g.stamp}>
            <Avatar name={stamp} side={enemy} size={96} />
            <Text style={[g.stampWord, shout, { color: C.marigold }]}>Hit!</Text>
            <Text style={g.stampLine}>{stamp} is down</Text>
          </Box>
        </Box>
      )}

      {!revealed && (
        <Box style={[g.reveal, { backgroundColor: mine.hex, paddingTop: insets.top + 70, paddingBottom: 20 + insets.bottom }]}>
          <Box style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
            <Avatar name={myName} side={team} size={190} />
            <Text style={[g.revealWord, shout]}>You are {mine.label}</Text>
            <Text style={g.revealHelp}>
              Wear a {mine.label.toLowerCase()} light where others can see it: clip a small LED to your chest or cap.
              Hunt the {theirs.label.toLowerCase()} lights: put one in the box, then press FIRE.
            </Text>
            <Text style={g.revealHelp}>Best at dusk or after dark. Stay inside the zone and never run on roads.</Text>
          </Box>
          <Button big label="Got it" onPress={() => setRevealed(true)} />
        </Box>
      )}
    </Box>
  );
}

function Squad({ title, color, side, players, meId }: { title: string; color: string; side: 'red' | 'green' | 'blue'; players: Player[]; meId: string }) {
  const sorted = [...players].sort((a, b) => b.tags - a.tags);
  return (
    <Box style={{ gap: 6 }}>
      <Box style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Box style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: color, borderWidth: 2, borderColor: C.ink }} />
        <H>{title}</H>
      </Box>
      {sorted.length === 0 && <P muted>Nobody</P>}
      {sorted.map((p) => (
        <Box key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, opacity: p.state === 'active' ? 1 : 0.55 }}>
          <Avatar name={p.name} side={side} size={38} />
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: F.display, fontSize: 18, color: C.ink }}>
            {p.name}{p.id === meId ? ' (you)' : ''}{p.state === 'tagged' ? ' · down' : p.state === 'out' || p.state === 'left' ? ' · out' : ''}
          </Text>
          <Text style={{ fontFamily: F.display, fontSize: 17, color: C.ink, fontVariant: ['tabular-nums'] }}>{p.tags} hit{p.tags === 1 ? '' : 's'} · {p.deaths} down</Text>
        </Box>
      ))}
    </Box>
  );
}

const g = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: 10, paddingRight: 80, minHeight: 76 },
  who: { width: 72, alignItems: 'center' },
  role: { fontFamily: F.display, fontSize: 15, lineHeight: 19, ...shout },
  small: { color: C.mist, fontSize: 13, fontWeight: '700', lineHeight: 16 },
  timer: { fontSize: 44, lineHeight: 50, fontFamily: F.display, fontVariant: ['tabular-nums'], ...shout },
  score: { flexDirection: 'row', marginHorizontal: 10, marginBottom: 8, borderWidth: 3, borderBottomWidth: 5, borderColor: C.ink, borderRadius: 12, overflow: 'hidden' },
  scoreSide: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 4, minHeight: 50 },
  scoreName: { fontFamily: F.display, fontSize: 16 },
  scoreNum: { fontFamily: F.display, fontSize: 32, lineHeight: 38, fontVariant: ['tabular-nums'] },
  main: { flex: 1, overflow: 'hidden', borderTopWidth: 3, borderColor: C.ink, backgroundColor: '#000' },
  banners: { position: 'absolute', top: 10, left: 10, right: 10, gap: 8, zIndex: 5 },
  hud: { position: 'absolute', left: 10, bottom: 10, zIndex: 4 },
  light: { borderRadius: 99, paddingHorizontal: 14, paddingVertical: 7, borderWidth: 2, borderColor: '#fff' },
  lightText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  mapButtons: { position: 'absolute', right: 10, bottom: 14, gap: 8, zIndex: 5 },
  cover: { ...StyleSheet.absoluteFill, zIndex: 8, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  big: { fontFamily: F.display, fontSize: 40, lineHeight: 48, textAlign: 'center' },
  count: { fontFamily: F.display, fontSize: 84, lineHeight: 92, fontVariant: ['tabular-nums'] },
  coverText: { color: '#fff', fontSize: 17, fontWeight: '700', textAlign: 'center', maxWidth: 320 },
  bottom: { padding: 12, gap: 10, backgroundColor: C.night, borderTopWidth: 3, borderColor: C.ink },
  ammoRow: { flexDirection: 'row', alignItems: 'center', gap: 5, justifyContent: 'center' },
  pip: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: C.marigold },
  ammoText: { color: C.mist, fontWeight: '800', fontSize: 14, marginLeft: 8, minWidth: 90, fontVariant: ['tabular-nums'] },
  centre: { textAlign: 'center' },
  stampWrap: { ...StyleSheet.absoluteFill, zIndex: 190, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(2,12,40,0.45)' },
  stamp: { backgroundColor: C.night, borderWidth: 4, borderBottomWidth: 8, borderColor: C.ink, borderRadius: 18, paddingHorizontal: 34, paddingVertical: 16, alignItems: 'center', maxWidth: '88%' },
  stampWord: { fontFamily: F.display, fontSize: 52, lineHeight: 62 },
  stampLine: { fontSize: 17, fontWeight: '700', color: '#fff', textAlign: 'center' },
  reveal: { ...StyleSheet.absoluteFill, zIndex: 150, paddingHorizontal: 20 },
  revealWord: { fontSize: 42, lineHeight: 52, fontFamily: F.display, textAlign: 'center' },
  revealHelp: { fontSize: 17, lineHeight: 24, fontWeight: '600', color: '#fff', textAlign: 'center', maxWidth: 340 },
});
