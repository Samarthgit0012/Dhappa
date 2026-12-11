// The SOS button is drawn by the app root, above every screen and overlay.
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '../api';
import { PRACTICE_ID } from '../practice';
import type { Fix, View } from '../types';
import { Button, C, F, H, Note, P, Sheet } from '../ui';

export function Sos({
  view,
  fix,
  onChanged,
  onLeft,
  onOpenChange,
}: {
  view: View | null;
  fix: Fix | null;
  onChanged: () => void;
  onLeft: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  const insets = useSafeAreaInsets();
  const [open, setOpenState] = useState(false);
  // Opening the panel starts GPS, so a spectator's alert has a location to send.
  const setOpen = (v: boolean) => { setOpenState(v); onOpenChange(v); };
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [error, setError] = useState('');
  const close = () => { setOpen(false); setConfirmLeave(false); setError(''); };
  const solo = view?.game.id === PRACTICE_ID;

  const alertGroup = async (on: boolean) => {
    setError('');
    try {
      await api.sos(view!.game.id, on, fix);
      onChanged();
      close();
    } catch {
      setError('Could not reach the game server. Call 112 or phone a friend.');
    }
  };

  const leave = async () => {
    setError('');
    try {
      await api.leave(view!.game.id);
      close();
      onLeft();
    } catch {
      setError('No connection. Close the app to stop sharing your location, then try again.');
    }
  };

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="SOS or end game for me" onPress={() => setOpen(true)}
        style={[x.button, { top: insets.top + 8 }]}>
        <Text style={x.text}>SOS</Text>
      </Pressable>
      {open && (
        <Sheet z={1100} onClose={close}>
          <H>Are you safe?</H>
          <Button kind="danger" label="Call 112 (emergency)" onPress={() => Linking.openURL('tel:112')} />
          {solo && (
            <Note>This is practice, so nobody is alerted. In a real game, this panel can tell your group where you are.</Note>
          )}
          {view && !solo && (view.me.sos ? (
            <Button kind="dark" label="I'm OK now: cancel my alert" onPress={() => alertGroup(false)} />
          ) : (
            <>
              <Button kind="dark" label="Alert my group" onPress={() => alertGroup(true)} />
              <P muted>
                Everyone in this game will see exactly where you are until you cancel.
                {fix ? '' : ' Still finding your location. If it is urgent, also call someone and say where you are.'}
              </P>
            </>
          ))}
          {solo && <Button kind="plain" label="End practice" onPress={leave} />}
          {view && !solo && (confirmLeave ? (
            <>
              <Note>Your location stops being shared and your path is erased. You cannot rejoin a running game.</Note>
              <Button kind="danger" label="Yes, end game for me" onPress={leave} />
            </>
          ) : (
            <Button kind="plain" label="End game for me" onPress={() => setConfirmLeave(true)} />
          ))}
          {!!error && <Note tone="danger">{error}</Note>}
          <Button kind="plain" label="Close" onPress={close} />
        </Sheet>
      )}
    </>
  );
}

const x = StyleSheet.create({
  button: {
    position: 'absolute', right: 12, width: 60, height: 46, borderRadius: 16, backgroundColor: C.hunter,
    alignItems: 'center', justifyContent: 'center', zIndex: 1000, borderWidth: 3, borderColor: '#fff',
    boxShadow: '0px 0px 0px 2px #1C1147',
  },
  text: { color: '#fff', fontFamily: F.display, fontSize: 17, letterSpacing: 1 },
});
