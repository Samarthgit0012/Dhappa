// Shared look: arcade buttons and panels, high contrast for sunlight, big touch targets for running thumbs.
import { createContext, useContext, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, Logo, type IconName } from './art';
import { C, F } from './theme';

export { C, F };

/** White arcade lettering: a true outline on the web, a hard drop shadow on phones. */
export const shout: TextStyle = Platform.select<TextStyle>({
  web: { color: '#fff', textShadow: '-1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000, 0 3.5px 0 #000' } as TextStyle,
  default: { color: '#fff', textShadowColor: '#000', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 1 },
})!;

/** True where content sits straight on the blue, false on a white panel. */
const OnSky = createContext(false);

// Face, lower half, and whether the lettering is white.
const KINDS = {
  primary: { bg: C.marigold, low: '#FFAE00', white: true },
  dark: { bg: '#2E9BFF', low: '#1478E8', white: true },
  danger: { bg: '#F4453B', low: '#D62A20', white: true },
  plain: { bg: '#FFFFFF', low: '#E4EAF7', white: false },
  hider: { bg: '#38C426', low: '#279E18', white: true },
};

export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled,
  small,
  big,
  icon,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: keyof typeof KINDS;
  disabled?: boolean;
  small?: boolean;
  big?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const { bg, low, white } = disabled ? { bg: '#C6CDE0', low: '#B3BBD2', white: false } : KINDS[kind];
  const fg = disabled ? '#5C6580' : white ? '#fff' : C.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} style={style}>
      {({ pressed }) => (
        // The thick bottom edge is the side of the button; pressing pushes it down into it.
        <View style={[s.button, small && s.small, big && s.big, { backgroundColor: bg }, pressed && s.pressed]}>
          <View pointerEvents="none" style={[s.low, { backgroundColor: low }]} />
          {icon && <Icon name={icon} size={big ? 30 : small ? 18 : 22} color={fg} />}
          <Text style={[s.buttonText, small && { fontSize: 16 }, big && { fontSize: 27 }, white && !disabled ? shout : { color: fg }]}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

/** A page with a header that leaves room for the SOS button in the top-right corner. */
export function Page({
  title,
  onBack,
  children,
  footer,
  brand,
  head,
}: {
  title?: string;
  /** Anything to show in the header instead of a title. */
  head?: ReactNode;
  /** Show the game's logo instead of a title. */
  brand?: boolean;
  onBack?: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <OnSky.Provider value>
      <View style={{ flex: 1, paddingTop: insets.top }}>
        <View style={s.header}>
          {onBack && (
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={s.back}>
              <Text style={s.backText}>‹</Text>
            </Pressable>
          )}
          {head ?? (brand ? <Logo width={170} /> : (
            <Text style={s.headerText} numberOfLines={1}>
              {title}
            </Text>
          ))}
        </View>
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {footer && <View style={[s.footer, { paddingBottom: 14 + insets.bottom }]}>{footer}</View>}
      </View>
    </OnSky.Provider>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <OnSky.Provider value={false}>
      <View style={[s.card, style]}>{children}</View>
    </OnSky.Provider>
  );
}

export function H({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const sky = useContext(OnSky);
  return <Text style={[s.h, sky && shout, style]}>{children}</Text>;
}

export function P({ children, muted, style }: { children: ReactNode; muted?: boolean; style?: StyleProp<TextStyle> }) {
  const sky = useContext(OnSky);
  return <Text style={[s.p, muted && s.muted, sky ? { color: C.mist } : muted && { color: C.muted }, style]}>{children}</Text>;
}

export function Note({ children, tone = 'warn' }: { children: ReactNode; tone?: 'warn' | 'danger' | 'ok' }) {
  const bg = tone === 'danger' ? C.dangerBg : tone === 'ok' ? C.okBg : C.warnBg;
  return (
    <View accessibilityRole="alert" style={[s.note, { backgroundColor: bg }]}>
      <Text style={s.noteText}>{children}</Text>
    </View>
  );
}

/** A small fact with a picture: "2 hiding", "30 min hunt". */
export function Chip({ icon, label, color = C.card, ink = C.ink }: { icon?: IconName; label: string; color?: string; ink?: string }) {
  return (
    <View style={[s.chip, { backgroundColor: color }]}>
      {icon && <Icon name={icon} size={15} color={ink} />}
      <Text style={[s.chipText, { color: ink }]}>{label}</Text>
    </View>
  );
}

export function Stepper({
  label,
  value,
  onLess,
  onMore,
}: {
  label: string;
  value: string;
  onLess: () => void;
  onMore: () => void;
}) {
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Less ${label}`} onPress={onLess} style={s.step}>
        <Text style={s.stepText}>−</Text>
      </Pressable>
      <Text style={s.value}>{value}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`More ${label}`} onPress={onMore} style={s.step}>
        <Text style={s.stepText}>+</Text>
      </Pressable>
    </View>
  );
}

export function Choice<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={s.choice}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="button"
          accessibilityState={{ selected: o.value === value }}
          onPress={() => onChange(o.value)}
          style={[s.option, o.value === value && s.chosen]}
        >
          <Text style={s.optionText}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A panel over the current screen. Not a native Modal, so the SOS button stays on top. */
export function Sheet({ children, onClose, z = 100 }: { children: ReactNode; onClose?: () => void; z?: number }) {
  const insets = useSafeAreaInsets();
  return (
    <OnSky.Provider value={false}>
      <View style={[StyleSheet.absoluteFill, s.scrim, { zIndex: z }]}>
        <Pressable style={{ flex: 1, minHeight: insets.top + 64 }} onPress={onClose} accessibilityLabel="Close panel" />
        <View style={[s.sheet, { paddingBottom: 18 + insets.bottom }]}>
          <ScrollView contentContainerStyle={{ gap: 11 }} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </View>
      </View>
    </OnSky.Provider>
  );
}

const edge = { borderWidth: 3, borderBottomWidth: 6, borderColor: C.ink };

export const s = StyleSheet.create({
  button: { ...edge, minHeight: 58, borderRadius: 12, flexDirection: 'row', gap: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, overflow: 'hidden' },
  low: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '46%' },
  small: { minHeight: 46, borderRadius: 10, paddingHorizontal: 12, gap: 6 },
  big: { minHeight: 72, borderRadius: 14 },
  pressed: { borderBottomWidth: 3, marginTop: 3 },
  buttonText: { fontSize: 20, fontFamily: F.display, textAlign: 'center', flexShrink: 1 },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 62, paddingLeft: 16, paddingRight: 84, gap: 10 },
  back: { ...edge, borderBottomWidth: 5, width: 42, height: 42, borderRadius: 10, backgroundColor: C.paper, alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: 28, color: C.ink, lineHeight: 30, fontFamily: F.display, marginTop: -4 },
  headerText: { fontSize: 26, fontFamily: F.display, flexShrink: 1, ...shout },
  body: { padding: 16, paddingTop: 4, gap: 14, width: '100%', maxWidth: 560, alignSelf: 'center' },
  footer: { padding: 14, gap: 10, backgroundColor: C.night, width: '100%', maxWidth: 560, alignSelf: 'center', borderTopWidth: 3, borderColor: C.ink },
  card: { ...edge, backgroundColor: C.paper, borderRadius: 14, padding: 16, gap: 10 },
  h: { fontSize: 21, fontFamily: F.display, color: C.ink },
  p: { fontSize: 16, color: C.ink, lineHeight: 22 },
  muted: { fontSize: 14, lineHeight: 19 },
  note: { borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 3, borderColor: C.ink },
  noteText: { color: C.ink, fontSize: 15, fontWeight: '600', lineHeight: 20 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 3, borderWidth: 2, borderColor: C.ink },
  chipText: { fontSize: 15, fontFamily: F.display, lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50 },
  rowLabel: { flex: 1, fontSize: 17, color: C.ink, fontWeight: '600' },
  step: { ...edge, borderBottomWidth: 5, width: 46, height: 46, borderRadius: 10, backgroundColor: C.marigold, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 26, fontFamily: F.display, color: C.ink, lineHeight: 30 },
  value: { minWidth: 74, textAlign: 'center', fontSize: 20, fontFamily: F.display, color: C.ink },
  choice: { flexDirection: 'row', borderWidth: 3, borderColor: C.ink, borderRadius: 12, padding: 4, gap: 4, backgroundColor: C.card },
  option: { flex: 1, minHeight: 46, borderRadius: 7, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  chosen: { backgroundColor: C.marigold },
  optionText: { fontFamily: F.display, color: C.ink, fontSize: 16, textAlign: 'center' },
  scrim: { backgroundColor: 'rgba(2,12,40,0.68)' },
  sheet: { backgroundColor: C.paper, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderTopWidth: 4, borderColor: C.ink, padding: 18, maxHeight: '85%', width: '100%', maxWidth: 560, alignSelf: 'center' },
  input: { minWidth: 0, minHeight: 58, borderWidth: 3, borderColor: C.ink, borderRadius: 12, paddingHorizontal: 14, fontSize: 20, fontWeight: '600', color: C.ink, backgroundColor: C.card },
});
