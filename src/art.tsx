// All the artwork is drawn here in code: the park at dusk, the eyes in the bushes, the players.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { C } from './theme';

const NATIVE = Platform.OS !== 'web';

/** True when the phone asks for less motion: loops and flourishes then stay still. */
export function useStill() {
  const [still, setStill] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setStill).catch(() => {});
  }, []);
  return still;
}

/** A pair of eyes that blink now and then and glance about. The one thing Dhappa is known by. */
export function Eyes({ size = 22, calm }: { size?: number; calm?: boolean }) {
  const still = useStill();
  const lid = useRef(new Animated.Value(1)).current;
  const look = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still || calm) return;
    const to = (v: Animated.Value, toValue: number, duration: number) =>
      Animated.timing(v, { toValue, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE });
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(1400),
        to(lid, 0.08, 80), to(lid, 1, 110),
        Animated.delay(700),
        to(look, -1, 180), Animated.delay(900), to(look, 1, 260), Animated.delay(900), to(look, 0, 180),
        Animated.delay(500),
        to(lid, 0.08, 80), to(lid, 1, 110), to(lid, 0.08, 80), to(lid, 1, 110),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [still, calm]);
  const eye = (key: string) => (
    <View key={key} style={{ width: size, height: size * 1.2, borderRadius: size, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        style={{
          width: size * 0.5, height: size * 0.5, borderRadius: size, backgroundColor: C.ink,
          transform: [{ translateX: look.interpolate({ inputRange: [-1, 1], outputRange: [-size * 0.2, size * 0.2] }) }],
        }}
      />
    </View>
  );
  return (
    <Animated.View style={{ flexDirection: 'row', gap: size * 0.22, transform: [{ scaleY: lid }] }}>
      {[eye('l'), eye('r')]}
    </Animated.View>
  );
}

/** A clump of leaves, drawn in a 200 x 110 box. */
function BushShape() {
  const clump = (fill: string, circles: [number, number, number][]) => (
    <G>{circles.map(([x, y, r]) => <Circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={fill} />)}</G>
  );
  return (
    <G>
      {clump(C.ink, [[40, 74, 37], [74, 48, 39], [118, 44, 43], [160, 70, 38], [100, 80, 46]])}
      {clump('#0F6B4B', [[40, 74, 33], [74, 48, 35], [118, 44, 39], [160, 70, 34], [100, 80, 42]])}
      {clump('#189466', [[46, 66, 24], [76, 44, 26], [116, 40, 28], [152, 62, 24]])}
      {clump('#2CBB82', [[66, 36, 10], [108, 26, 12], [148, 50, 8], [40, 58, 7]])}
      <Rect x="3" y="82" width="196" height="28" rx="12" fill="#0F6B4B" />
    </G>
  );
}

/** A bush with someone in it. */
export function Bush({ width = 200, calm }: { width?: number; calm?: boolean }) {
  const k = width / 200;
  return (
    <View style={{ width, height: 110 * k }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={width} height={110 * k} viewBox="0 0 200 110">
        <BushShape />
        <Ellipse cx="100" cy="68" rx="37" ry="22" fill={C.ink} />
      </Svg>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 54 * k, alignItems: 'center' }}>
        <Eyes size={20 * k} calm={calm} />
      </View>
    </View>
  );
}

/** The home screen scene: moon, trees, a torch beam sweeping and someone hiding from it. */
export function ParkScene({ children }: { children?: ReactNode }) {
  const still = useStill();
  const sweep = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return;
    const to = (toValue: number) => Animated.timing(sweep, { toValue, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: NATIVE });
    const loop = Animated.loop(Animated.sequence([to(1), to(0)]));
    loop.start();
    return () => loop.stop();
  }, [still]);
  return (
    <View style={art.scene} accessibilityElementsHidden>
      <Svg width="100%" height="100%" viewBox="0 0 360 230" preserveAspectRatio="xMidYMax slice">
        <Defs>
          <LinearGradient id="dusk" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={C.night} />
            <Stop offset="0.65" stopColor="#4B2E9E" />
            <Stop offset="1" stopColor="#E9719B" />
          </LinearGradient>
        </Defs>
        <Rect width="360" height="230" fill="url(#dusk)" />
        <Circle cx="68" cy="60" r="34" fill={C.marigold} opacity="0.22" />
        <Circle cx="68" cy="60" r="24" fill="#FFD76A" />
        {[[132, 30], [168, 66], [24, 24], [214, 22], [322, 96], [118, 92], [262, 56]].map(([x, y]) => (
          <Circle key={`${x}`} cx={x} cy={y} r="1.8" fill="#FFF5DC" />
        ))}
        <Path d="M0 170 Q20 120 48 150 Q62 96 100 138 Q128 108 150 156 Q190 130 214 160 Q244 100 280 142 Q306 112 328 140 Q346 126 360 142 V230 H0 Z" fill="#33206F" />
        <Path d="M0 196 Q90 172 180 192 T360 188 V230 H0 Z" fill="#241659" />
      </Svg>
      <Animated.View
        pointerEvents="none"
        style={[art.beam, { transform: [{ rotate: sweep.interpolate({ inputRange: [0, 1], outputRange: ['-9deg', '13deg'] }) }] }]}
      >
        <Svg width="230" height="110" viewBox="0 0 230 110">
          <Path d="M222 55 L0 4 L0 106 Z" fill="#FFF0A8" opacity="0.2" />
        </Svg>
      </Animated.View>
      <View style={art.hunterSpot}><Mascot role="hunter" size={74} /></View>
      <View style={art.bushSpot}><Bush width={176} /></View>
      {children}
    </View>
  );
}

/** The three kinds of player, as little characters. */
export function Mascot({ role, size = 64 }: { role: 'hunter' | 'hider' | 'spectator'; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      {role === 'hunter' && (
        <G>
          <Circle cx="50" cy="56" r="40" fill={C.hunter} stroke={C.ink} strokeWidth="5" />
          <Path d="M13 42 Q50 24 87 42" stroke={C.ink} strokeWidth="9" fill="none" />
          <Circle cx="50" cy="29" r="15" fill={C.marigold} stroke={C.ink} strokeWidth="5" />
          <Circle cx="50" cy="29" r="6" fill="#FFF5DC" />
          <Ellipse cx="36" cy="57" rx="9" ry="11" fill="#fff" />
          <Ellipse cx="64" cy="57" rx="9" ry="11" fill="#fff" />
          <Circle cx="38" cy="59" r="5" fill={C.ink} />
          <Circle cx="62" cy="59" r="5" fill={C.ink} />
          <Path d="M24 44 L45 50 M76 44 L55 50" stroke={C.ink} strokeWidth="5" strokeLinecap="round" />
          <Path d="M36 76 Q50 86 64 76" stroke={C.ink} strokeWidth="5" fill="none" strokeLinecap="round" />
        </G>
      )}
      {role === 'hider' && (
        <G>
          <Path d="M10 78 Q0 58 18 50 Q10 28 34 28 Q38 6 58 14 Q80 8 80 32 Q100 34 90 56 Q104 76 82 84 Q74 98 56 90 Q40 100 28 90 Q10 94 10 78 Z" fill="#189466" stroke={C.ink} strokeWidth="5" strokeLinejoin="round" />
          <Ellipse cx="50" cy="60" rx="30" ry="21" fill={C.ink} />
          <Ellipse cx="39" cy="58" rx="8" ry="10" fill="#fff" />
          <Ellipse cx="61" cy="58" rx="8" ry="10" fill="#fff" />
          <Circle cx="42" cy="59" r="4.5" fill={C.ink} />
          <Circle cx="64" cy="59" r="4.5" fill={C.ink} />
          <Path d="M58 16 Q66 2 80 6 Q76 20 62 22 Z" fill={C.leaf} stroke={C.ink} strokeWidth="4" strokeLinejoin="round" />
        </G>
      )}
      {role === 'spectator' && (
        <G>
          <Path d="M16 90 V48 Q16 12 50 12 Q84 12 84 48 V90 L72 80 L61 90 L50 80 L39 90 L28 80 Z" fill="#B7AEE8" stroke={C.ink} strokeWidth="5" strokeLinejoin="round" />
          <Ellipse cx="38" cy="46" rx="8" ry="10" fill="#fff" />
          <Ellipse cx="62" cy="46" rx="8" ry="10" fill="#fff" />
          <Circle cx="38" cy="50" r="4.5" fill={C.ink} />
          <Circle cx="62" cy="50" r="4.5" fill={C.ink} />
        </G>
      )}
    </Svg>
  );
}

const ICONS = {
  hand: 'M8 12V5.5a1.5 1.5 0 0 1 3 0V11V4a1.5 1.5 0 0 1 3 0v7V5.5a1.5 1.5 0 0 1 3 0V12v-3a1.5 1.5 0 0 1 3 0v5c0 4.5-2.7 8-7 8c-3 0-4.6-1.3-6-3.6L3.4 14a1.6 1.6 0 0 1 2.7-1.7Z',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z',
  people: 'M9 11a4 4 0 1 0 0-8a4 4 0 0 0 0 8Zm8 1a3 3 0 1 0 0-6a3 3 0 0 0 0 6ZM2 20c0-4 3-7 7-7s7 3 7 7Zm15 0c0-2.4-.8-4.4-2.2-6c.7-.3 1.4-.5 2.200-.5c3 0 5 2.5 5 6.500Z',
  torch: 'M6 2h12v2.500l-2.500 4V21a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V8.500L6 4.500ZM12 11a1.500 1.500 0 1 0 0 3a1.500 1.500 0 0 0 0-3Z',
  eye: 'M12 5c5 0 9 4 10.5 7c-1.500 3-5.5 7-10.5 7S3 15 1.5 12C3 9 7 5 12 5Zm0 3.500a3.500 3.500 0 1 0 0 7a3.500 3.500 0 0 0 0-7Z',
  pin: 'M12 2a7.5 7.5 0 0 1 7.500 7.500C19.500 15 12 22 12 22S4.500 15 4.500 9.500A7.500 7.500 0 0 1 12 2Zm0 4.800a2.800 2.800 0 1 0 0 5.600a2.800 2.800 0 0 0 0-5.600Z',
  zone: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18Zm0 5a4 4 0 1 1 0 8a4 4 0 0 1 0-8Z',
  play: 'M7 4l13 8l-13 8Z',
  send: 'M3 11.500L21 3l-6.500 18l-3-7.500Z',
  bolt: 'M13 2L4 14h6l-1 8l9-12h-6Z',
  shield: 'M12 2l8 3v6c0 5-3.500 9-8 11c-4.500-2-8-6-8-11V5Zm-1 13.500l6-6l-1.800-1.800l-4.200 4.200l-2-2l-1.800 1.800Z',
  trophy: 'M7 3h10v2h4v3c0 2.500-1.800 4.500-4.200 5c-.8 1.800-2.200 3-3.800 3.400V19h3v3H8v-3h3v-2.600c-1.600-.4-3-1.600-3.800-3.400C4.800 12.500 3 10.500 3 8V5h4ZM5 7v1c0 1.200.8 2.300 2 2.800V7Zm12 0v3.800c1.200-.5 2-1.600 2-2.800V7Z',
};
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 22, color = C.ink }: { name: IconName; size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={ICONS[name]} fill={color} fillRule="evenodd" />
    </Svg>
  );
}

/** How close the next ping is, as a radar dial that fills up. */
export function Radar({ progress, size = 44 }: { progress: number; size?: number }) {
  const r = 18;
  const around = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress));
  const angle = p * 2 * Math.PI - Math.PI / 2;
  return (
    <Svg width={size} height={size} viewBox="0 0 44 44">
      <Circle cx="22" cy="22" r="21" fill={C.night} />
      <Circle cx="22" cy="22" r="10" fill="none" stroke="#fff" strokeOpacity="0.18" strokeWidth="1.5" />
      <Circle cx="22" cy="22" r={r} fill="none" stroke="#fff" strokeOpacity="0.16" strokeWidth="5" />
      <Circle cx="22" cy="22" r={r} fill="none" stroke={C.leaf} strokeWidth="5" strokeLinecap="round"
        strokeDasharray={`${around * p} ${around}`} rotation="-90" origin="22, 22" />
      <Path d={`M22 22 L${22 + r * Math.cos(angle)} ${22 + r * Math.sin(angle)}`} stroke={C.leaf} strokeWidth="2" />
      <Circle cx="22" cy="22" r="3" fill={C.leaf} />
    </Svg>
  );
}

const BITS = Array.from({ length: 36 }, (_, i) => ({
  left: (i * 137) % 100,
  delay: (i * 83) % 700,
  fall: 1500 + ((i * 211) % 900),
  color: [C.marigold, C.leaf, '#FF7A70', '#7FB4FF', '#FFF5DC'][i % 5]!,
  spin: i % 2 ? '520deg' : '-420deg',
  wide: i % 3 === 0 ? 7 : 11,
}));

/** One burst of paper, for a catch or a win. */
export function Confetti({ height = 640 }: { height?: number }) {
  const still = useStill();
  const t = useRef(BITS.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    if (still) return;
    Animated.parallel(
      BITS.map((b, i) => Animated.timing(t[i]!, { toValue: 1, delay: b.delay, duration: b.fall, easing: Easing.in(Easing.quad), useNativeDriver: NATIVE })),
    ).start();
  }, [still]);
  if (still) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      {BITS.map((b, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute', top: -20, left: `${b.left}%`, width: b.wide, height: 14, borderRadius: 3, backgroundColor: b.color,
            opacity: t[i]!.interpolate({ inputRange: [0, 0.01, 0.9, 1], outputRange: [0, 1, 1, 0] }),
            transform: [
              { translateY: t[i]!.interpolate({ inputRange: [0, 1], outputRange: [0, height] }) },
              { rotate: t[i]!.interpolate({ inputRange: [0, 1], outputRange: ['0deg', b.spin] }) },
            ],
          }}
        />
      ))}
    </View>
  );
}

/** Springs its child in, like a rubber stamp. */
export function Pop({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  const still = useStill();
  const scale = useRef(new Animated.Value(0.4)).current;
  useEffect(() => {
    if (still) return scale.setValue(1);
    Animated.spring(scale, { toValue: 1, delay, friction: 5, tension: 90, useNativeDriver: NATIVE }).start();
  }, [still]);
  return <Animated.View style={{ transform: [{ scale }], alignItems: 'center' }}>{children}</Animated.View>;
}

const art = StyleSheet.create({
  scene: { height: 230, borderRadius: 26, overflow: 'hidden', borderWidth: 3, borderColor: C.ink, backgroundColor: C.night },
  beam: { position: 'absolute', right: 36, bottom: 6, width: 230, height: 110, transformOrigin: 'right center' },
  hunterSpot: { position: 'absolute', right: 8, bottom: 14 },
  bushSpot: { position: 'absolute', left: 18, bottom: -8 },
});
