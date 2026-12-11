// Age check, home, how to play, and privacy.
import { useState, type ReactNode } from 'react';
import { Linking, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { api } from '../api';
import { Avatar, Icon, Logo } from '../art';
import { POLICY_PUBLISHED, WEB_URL } from '../config';
import { Button, C, Card, F, H, Note, P, Page, s, shout } from '../ui';

export function AgeGate({ blocked, onResult }: { blocked: boolean; onResult: (adult: boolean) => void }) {
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [error, setError] = useState('');

  const check = () => {
    const m = Number(month);
    const y = Number(year);
    const now = new Date();
    if (!(m >= 1 && m <= 12 && y >= 1900 && y <= now.getFullYear())) return setError('Enter your birth month (1-12) and year.');
    // In the birthday month we cannot tell the day, so count it as not yet reached.
    const age = now.getFullYear() - y - (now.getMonth() + 1 <= m ? 1 : 0);
    onResult(age >= 18);
  };

  if (blocked) {
    return (
      <Page head={<View />}>
        <Logo width={290} />
        <Note tone="danger">Dhappa is only for people aged 18 and over.</Note>
      </Page>
    );
  }
  return (
    <Page head={<View />}>
      <Logo width={290} />
      <View style={h.crew}>
        <Avatar name="Luna" size={92} />
        <Avatar name="" size={128} />
        <Avatar name="Leo" size={92} />
      </View>
      <Card>
        <H>When were you born?</H>
        <P muted>Used once to check your age. It is not saved or sent anywhere.</P>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <TextInput style={[s.input, { flex: 1 }]} placeholder="Month" placeholderTextColor={C.muted} accessibilityLabel="Birth month"
            keyboardType="number-pad" maxLength={2} value={month} onChangeText={setMonth} />
          <TextInput style={[s.input, { flex: 2 }]} placeholder="Year" placeholderTextColor={C.muted} accessibilityLabel="Birth year"
            keyboardType="number-pad" maxLength={4} value={year} onChangeText={setYear} />
        </View>
        {!!error && <Note>{error}</Note>}
        <Button label="Continue" onPress={check} />
      </Card>
    </Page>
  );
}

export function Home({
  name,
  initialCode,
  message,
  busy,
  onName,
  onCreate,
  onJoin,
  onPractice,
  onHowTo,
  onPrivacy,
}: {
  name: string;
  initialCode: string;
  message: string;
  busy: boolean;
  onName: (n: string) => void;
  onCreate: () => void;
  onJoin: (code: string) => void;
  onPractice: () => void;
  onHowTo: () => void;
  onPrivacy: () => void;
}) {
  const [code, setCode] = useState(initialCode);
  const ready = name.trim().length > 0 && !busy;
  return (
    <Page
      head={
        <View style={h.player}>
          <Avatar name={name} size={40} />
          <TextInput style={h.name} placeholder="Your name" placeholderTextColor={C.muted} accessibilityLabel="Your name"
            maxLength={20} value={name} onChangeText={onName} autoCorrect={false} />
        </View>
      }
    >
      <Logo width={270} />
      <View style={{ alignItems: 'center' }}>
        <View style={h.floor} />
        <Avatar name={name} size={156} />
      </View>
      <Text style={[h.tagline, shout]}>{name.trim() ? 'This is you in the game' : 'Type your name to get your animal'}</Text>
      {!!message && <Note>{message}</Note>}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <TextInput style={[s.input, h.code]} placeholder="CODE" placeholderTextColor="#8D97B3" accessibilityLabel="Room code"
          autoCapitalize="characters" autoCorrect={false} maxLength={6} value={code}
          onChangeText={(t) => setCode(t.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
        <Button label="Join" kind="dark" style={{ width: 112 }} onPress={() => onJoin(code)} disabled={!ready || code.length !== 6} />
      </View>
      <Button small kind="hider" icon="bot" label="Practice alone (computer players)" onPress={onPractice} />
      <Button big icon="play" label={busy ? 'Connecting…' : 'Create a game'} onPress={onCreate} disabled={!ready} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button small kind="plain" label="How to play" onPress={onHowTo} style={{ flex: 1 }} />
        <Button small kind="plain" label="Privacy & my data" onPress={onPrivacy} style={{ flex: 1 }} />
      </View>
      {Platform.OS === 'web' && (
        <P muted>Tip: use Add to Home Screen for a full-screen app. Allow location when asked.</P>
      )}
    </Page>
  );
}

const h = StyleSheet.create({
  crew: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', gap: 6 },
  player: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.night, borderWidth: 3, borderColor: C.ink, borderRadius: 12, paddingLeft: 4, paddingRight: 4, paddingVertical: 3 },
  name: { flex: 1, minWidth: 0, height: 40, borderRadius: 7, backgroundColor: '#fff', paddingHorizontal: 10, fontSize: 18, fontWeight: '700', color: C.ink },
  floor: { position: 'absolute', bottom: -4, width: 150, height: 30, borderRadius: 75, backgroundColor: 'rgba(0,20,70,0.35)' },
  tagline: { fontSize: 18, fontFamily: F.display, textAlign: 'center' },
  code: { flex: 1, letterSpacing: 6, textAlign: 'center', fontSize: 24, fontFamily: F.display },
});

function Lesson({ art, title, children }: { art: ReactNode; title: string; children: string }) {
  return (
    <Card style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
      <View style={{ width: 56, alignItems: 'center' }}>{art}</View>
      <View style={{ flex: 1, gap: 4 }}>
        <H>{title}</H>
        <P>{children}</P>
      </View>
    </Card>
  );
}

export function HowTo({ onBack }: { onBack: () => void }) {
  return (
    <Page title="How to play" onBack={onBack}>
      <Lesson art={<Avatar name="Luna" side="hider" size={56} />} title="Hiders">
        Run during the head start. You always see the hunters. Stay free until time runs out and you win.
      </Lesson>
      <Lesson art={<Avatar name="Leo" side="hunter" size={56} />} title="Hunters">
        Wait out the head start. At each ping you get a circle for every hider: they are somewhere inside it. Touch them, then tap “I tagged someone”.
      </Lesson>
      <Lesson art={<Icon name="grab" size={46} />} title="Tags">
        The hider confirms. If they do not answer in 2 minutes, it counts only if your phones were within 40 metres.
      </Lesson>
      <Lesson art={<Icon name="zone" size={46} color={C.marigoldDeep} />} title="The zone">
        Leave it and a 60 second countdown starts. Hiders who do not get back are out. Hunters cannot tag while outside.
      </Lesson>
      <Lesson art={<Icon name="sleep" size={46} color={C.blue} />} title="Your phone">
        Keep Dhappa open. Use Pocket mode to black out the screen and save battery; locking the phone stops your location.
      </Lesson>
    </Page>
  );
}

export function Privacy({ onBack, onDeleted }: { onBack: () => void; onDeleted: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const remove = async () => {
    try {
      await api.deleteMyData();
      onDeleted();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete. Try again.');
    }
  };
  return (
    <Page title="Privacy & my data" onBack={onBack}>
      <Card>
        <H>What is collected</H>
        <P>The name you type, an anonymous account ID, and your location while a game you joined is being played (or while your SOS is on).</P>
        <H>Who can see it</H>
        <P>Only players in your game. Hiders see hunters live. Hunters see blurred circles for hiders. After the game, those players can replay everyone’s path.</P>
        <H>When it is deleted</H>
        <P>Live positions: when the game ends (an open SOS stays until cancelled, at most about an hour). Paths: 1 hour after the game. Game records and names: within 24 hours.</P>
        <P muted>Map images come from OpenStreetMap, which sees the area your map shows. No ads, no analytics.</P>
        <P muted>Art: animals by Kenney (CC0). Icons by Lorc, Delapouite and others at game-icons.net (CC BY 3.0).</P>
      </Card>
      {POLICY_PUBLISHED && <Button kind="plain" label="Full privacy policy" onPress={() => Linking.openURL(`${WEB_URL}privacy.html`)} />}
      {!!error && <Note tone="danger">{error}</Note>}
      {confirm ? (
        <>
          <Note tone="danger">This erases your location and name from all games and removes your account. It cannot be undone.</Note>
          <Button kind="danger" label="Yes, delete my data" onPress={remove} />
          <Button kind="plain" label="Cancel" onPress={() => setConfirm(false)} />
        </>
      ) : (
        <Button kind="plain" label="Delete my data" onPress={() => setConfirm(true)} />
      )}
    </Page>
  );
}
