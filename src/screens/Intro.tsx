// Age check, home, how to play, and privacy.
import { useState } from 'react';
import { Linking, Platform, Text, TextInput, View } from 'react-native';
import { api } from '../api';
import { POLICY_PUBLISHED, WEB_URL } from '../config';
import { Button, C, Card, H, Note, P, Page, s } from '../ui';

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
      <Page title="Dhappa">
        <Note tone="danger">Dhappa is only for people aged 18 and over.</Note>
      </Page>
    );
  }
  return (
    <Page title="Dhappa">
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
    <Page title="Dhappa">
      <Text style={{ fontSize: 30, fontWeight: '900', color: C.ink, lineHeight: 34 }}>
        Hide and seek, the size of a park.
      </Text>
      {!!message && <Note>{message}</Note>}
      <TextInput style={s.input} placeholder="Your name" placeholderTextColor={C.muted} accessibilityLabel="Your name"
        maxLength={20} value={name} onChangeText={onName} autoCorrect={false} />
      <Button label={busy ? 'Connecting…' : 'Create a game'} onPress={onCreate} disabled={!ready} />
      <Card>
        <H>Join your friends</H>
        <TextInput style={[s.input, { letterSpacing: 6, textAlign: 'center', fontWeight: '900' }]} placeholder="CODE"
          placeholderTextColor={C.line} accessibilityLabel="Room code" autoCapitalize="characters" autoCorrect={false}
          maxLength={6} value={code} onChangeText={(t) => setCode(t.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
        <Button label="Join" kind="dark" onPress={() => onJoin(code)} disabled={!ready || code.length !== 6} />
      </Card>
      <Button kind="plain" label="Practice alone (computer players)" onPress={onPractice} />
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

export function HowTo({ onBack }: { onBack: () => void }) {
  return (
    <Page title="How to play" onBack={onBack}>
      <Card><H>Hiders</H><P>Run during the head start. You always see the hunters. Stay free until time runs out and you win.</P></Card>
      <Card><H>Hunters</H><P>Wait out the head start. At each ping you get a circle for every hider: they are somewhere inside it. Touch them, then tap “I tagged someone”.</P></Card>
      <Card><H>Tags</H><P>The hider confirms. If they do not answer in 2 minutes, it counts only if your phones were within 40 metres.</P></Card>
      <Card><H>The zone</H><P>Leave it and a 60 second countdown starts. Hiders who do not get back are out. Hunters cannot tag while outside.</P></Card>
      <Card><H>Your phone</H><P>Keep Dhappa open. Use Pocket mode to black out the screen and save battery; locking the phone stops your location.</P></Card>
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
