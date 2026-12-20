// Pictures. Animals: Kenney "Animal Pack Remastered" (CC0). Icons: game-icons.net (CC BY 3.0).
import type { ReactNode } from 'react';
import { Image, ImageBackground, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { ICONS, type IconName } from './icons';
import { animalFor } from './animals';
import { TEAM } from './scope/types';
import { C } from './theme';

export type { IconName };

const ART = {
  bear: require('../assets/animals/bear.png'),
  buffalo: require('../assets/animals/buffalo.png'),
  chick: require('../assets/animals/chick.png'),
  chicken: require('../assets/animals/chicken.png'),
  cow: require('../assets/animals/cow.png'),
  crocodile: require('../assets/animals/crocodile.png'),
  dog: require('../assets/animals/dog.png'),
  duck: require('../assets/animals/duck.png'),
  elephant: require('../assets/animals/elephant.png'),
  frog: require('../assets/animals/frog.png'),
  giraffe: require('../assets/animals/giraffe.png'),
  goat: require('../assets/animals/goat.png'),
  gorilla: require('../assets/animals/gorilla.png'),
  hippo: require('../assets/animals/hippo.png'),
  horse: require('../assets/animals/horse.png'),
  monkey: require('../assets/animals/monkey.png'),
  moose: require('../assets/animals/moose.png'),
  narwhal: require('../assets/animals/narwhal.png'),
  owl: require('../assets/animals/owl.png'),
  panda: require('../assets/animals/panda.png'),
  parrot: require('../assets/animals/parrot.png'),
  penguin: require('../assets/animals/penguin.png'),
  pig: require('../assets/animals/pig.png'),
  rabbit: require('../assets/animals/rabbit.png'),
  rhino: require('../assets/animals/rhino.png'),
  sloth: require('../assets/animals/sloth.png'),
  snake: require('../assets/animals/snake.png'),
  walrus: require('../assets/animals/walrus.png'),
  whale: require('../assets/animals/whale.png'),
  zebra: require('../assets/animals/zebra.png'),
};

export type Side = 'hunter' | 'hider' | 'spectator' | 'red' | 'green' | 'blue';
const RING = { hunter: C.hunter, hider: C.leaf, spectator: C.spectator, red: TEAM.red.hex, green: TEAM.green.hex, blue: TEAM.blue.hex };

/** A player's animal. Give a side to put it on a round token ringed in that side's colour. */
export function Avatar({ name, side, size = 48, style }: { name: string; side?: Side; size?: number; style?: StyleProp<ViewStyle> }) {
  const ring = Math.max(2, Math.round(size / 14));
  const face = side ? size - ring * 3 : size;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        { width: size, height: size, alignItems: 'center', justifyContent: 'center' },
        side && { borderRadius: size / 2, borderWidth: ring, borderColor: RING[side], backgroundColor: '#fff' },
        style,
      ]}
    >
      <Image source={ART[animalFor(name)]} resizeMode="contain" style={{ width: face, height: face, opacity: side === 'spectator' ? 0.45 : 1 }} />
    </View>
  );
}

export function Icon({ name, size = 22, color = C.ink }: { name: IconName; size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512">
      <Path d={ICONS[name]} fill={color} />
    </Svg>
  );
}

export function Logo({ width = 260 }: { width?: number }) {
  return (
    <Image source={require('../assets/logo.png')} accessibilityLabel="Dhappa" resizeMode="contain"
      style={{ width, height: (width * 325) / 1011, alignSelf: 'center' }} />
  );
}

/** The blue paw-print wall behind every screen. */
export function Backdrop({ children }: { children: ReactNode }) {
  return (
    <ImageBackground source={require('../assets/backdrop.jpg')} resizeMode="cover" style={{ flex: 1, backgroundColor: C.sky }}>
      {children}
    </ImageBackground>
  );
}
