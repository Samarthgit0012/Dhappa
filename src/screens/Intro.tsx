// Age check, home, how to play, and privacy.
import { useState, type ReactNode } from 'react';
import { Linking, Platform, Text, TextInput, View } from 'react-native';
import { api } from '../api';
import { Bush, Icon, Mascot, ParkScene } from '../art';
import { POLICY_PUBLISHED, WEB_URL } from '../config';
import { Button, C, Card, F, H, Note, P, Page, s } from '../ui';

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
      <Page title="Dhappa" brand>
        <Note tone="danger">Dhappa is only for people aged 18 and over.</Note>
      </Page>
    );
  }
  return (
    <Page title="Dhappa" brand>
      <View style={{ alignItems: 'center', marginTop: 12, marginBottom: -20, zIndex: 1 }}>
        <Bush width={220} />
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
    <Page title="Dhappa" brand>
      <ParkScene />
      <Text style={{ fontSize: 22, lineHeight: 28, fontFamily: F.display, color: C.paper, textAlign: 'center' }}>
        Hide and seek, the size of a park.
      </Text>
      {!!message && <Note>{message}</Note>}
      <TextInput style={s.input} placeholder="Your name" placeholderTextColor={C.muted} accessibilityLabel="Your name"
        maxLength={20} value={name} onChangeText={onName} autoCorrect={false} />
      <Button big icon="play" label={busy ? 'Connecting…' : 'Create a game'} onPress={onCreate} disabled={!ready} />
      <Card>
        <H>Join your friends</H>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <TextInput style={[s.input, { flex: 1, letterSpacing: 5, textAlign: 'center', fontFamily: F.display }]} placeholder="CODE"
            placeholderTextColor="#B9AD84" accessibilityLabel="Room code" autoCapitalize="characters" autoCorrect={false}
            maxLength={6} value={code} onChangeText={(t) => setCode(t.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
          <Button label="Join" kind="dark" style={{ width: 96 }} onPress={() => onJoin(code)} disabled={!ready || code.length !== 6} />
        </View>
      </Card>
      <Button kind="hider" icon="bolt" label="Practice alone (computer players)" onPress={onPractice} />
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
      <Lesson art={<Mascot role="hider" size={56} />} title="Hiders">
        Run during the head start. You always see the hunters. Stay free until time runs out and you win.
      </Lesson>
      <Lesson art={<Mascot role="hunter" size={56} />} title="Hunters">
        Wait out the head start. At each ping you get a circle for every hider: they are somewhere inside it. Touch them, then tap “I tagged someone”.
      </Lesson>
      <Lesson art={<Icon name="hand" size={44} />} title="Tags">
        The hider confirms. If they do not answer in 2 minutes, it counts only if your phones were within 40 metres.
      </Lesson>
      <Lesson art={<Icon name="zone" size={44} color={C.marigoldDeep} />} title="The zone">
        Leave it and a 60 second countdown starts. Hiders who do not get back are out. Hunters cannot tag while outside.
      </Lesson>
      <Lesson art={<Icon name="moon" size={44} color="#5440C0" />} title="Your phone">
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
