// Shared look: high contrast for sunlight, big touch targets for running thumbs.
import { type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const C = {
  ink: '#14231B',
  paper: '#F6F3EA',
  card: '#FFFFFF',
  line: '#DDD7C6',
  muted: '#56625A',
  marigold: '#F2A900',
  hunter: '#C7291F',
  hider: '#0B6E5A',
  spectator: '#5A5F68',
  me: '#1D5FD6',
  warnBg: '#FFF1C7',
  dangerBg: '#FDE0DD',
};

export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled,
  small,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'dark' | 'danger' | 'plain' | 'hider';
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const bg = { primary: C.marigold, dark: C.ink, danger: C.hunter, plain: C.card, hider: C.hider }[kind];
  const fg = kind === 'primary' || kind === 'plain' ? C.ink : '#fff';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        small && s.small,
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
        kind === 'plain' && { borderWidth: 2, borderColor: C.ink },
        style,
      ]}
    >
      <Text style={[s.buttonText, small && { fontSize: 14 }, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

/** A page with a header that leaves room for the SOS button in the top-right corner. */
export function Page({
  title,
  onBack,
  children,
  footer,
}: {
  title: string;
  onBack?: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={s.header}>
        {onBack && (
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={s.back}>
            <Text style={s.backText}>‹</Text>
          </Pressable>
        )}
        <Text style={s.headerText} numberOfLines={1}>
          {title}
        </Text>
      </View>
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      {footer && <View style={[s.footer, { paddingBottom: 12 + insets.bottom }]}>{footer}</View>}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export const H = ({ children }: { children: ReactNode }) => <Text style={s.h}>{children}</Text>;
export const P = ({ children, muted }: { children: ReactNode; muted?: boolean }) => (
  <Text style={[s.p, muted && { color: C.muted, fontSize: 14 }]}>{children}</Text>
);

export function Note({ children, tone = 'warn' }: { children: ReactNode; tone?: 'warn' | 'danger' | 'ok' }) {
  const bg = tone === 'danger' ? C.dangerBg : tone === 'ok' ? '#DCF2E9' : C.warnBg;
  return (
    <View accessibilityRole="alert" style={[s.note, { backgroundColor: bg }]}>
      <Text style={s.noteText}>{children}</Text>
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
          style={[s.option, o.value === value && { backgroundColor: C.ink }]}
        >
          <Text style={[s.optionText, o.value === value && { color: '#fff' }]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A panel over the current screen. Not a native Modal, so the SOS button stays on top. */
export function Sheet({ children, onClose, z = 100 }: { children: ReactNode; onClose?: () => void; z?: number }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[StyleSheet.absoluteFill, s.scrim, { zIndex: z }]}>
      <Pressable style={{ flex: 1, minHeight: insets.top + 64 }} onPress={onClose} accessibilityLabel="Close panel" />
      <View style={[s.sheet, { paddingBottom: 16 + insets.bottom }]}>
        <ScrollView contentContainerStyle={{ gap: 10 }} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </View>
    </View>
  );
}

export const s = StyleSheet.create({
  button: { minHeight: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  small: { minHeight: 42, borderRadius: 10, paddingHorizontal: 12 },
  buttonText: { fontSize: 17, fontWeight: '800', textAlign: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingLeft: 16, paddingRight: 80, gap: 4 },
  back: { width: 36, height: 44, justifyContent: 'center' },
  backText: { fontSize: 34, color: C.ink, lineHeight: 36 },
  headerText: { fontSize: 22, fontWeight: '900', color: C.ink, flexShrink: 1 },
  body: { padding: 16, paddingTop: 4, gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center' },
  footer: { padding: 12, gap: 8, borderTopWidth: 1, borderColor: C.line, width: '100%', maxWidth: 560, alignSelf: 'center' },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 14, gap: 8, borderWidth: 1, borderColor: C.line },
  h: { fontSize: 17, fontWeight: '800', color: C.ink },
  p: { fontSize: 16, color: C.ink, lineHeight: 22 },
  note: { borderRadius: 12, padding: 12 },
  noteText: { color: C.ink, fontSize: 15, fontWeight: '700', lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  rowLabel: { flex: 1, fontSize: 16, color: C.ink, fontWeight: '600' },
  step: { width: 44, height: 44, borderRadius: 10, borderWidth: 2, borderColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 24, fontWeight: '800', color: C.ink, lineHeight: 28 },
  value: { minWidth: 72, textAlign: 'center', fontSize: 17, fontWeight: '800', color: C.ink },
  choice: { flexDirection: 'row', borderWidth: 2, borderColor: C.ink, borderRadius: 12, overflow: 'hidden' },
  option: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  optionText: { fontWeight: '800', color: C.ink, fontSize: 14, textAlign: 'center' },
  scrim: { backgroundColor: 'rgba(10,20,14,0.55)' },
  sheet: { backgroundColor: C.paper, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16, maxHeight: '85%', width: '100%', maxWidth: 560, alignSelf: 'center' },
  input: { minWidth: 0, minHeight: 52, borderWidth: 2, borderColor: C.ink, borderRadius: 12, paddingHorizontal: 14, fontSize: 18, color: C.ink, backgroundColor: C.card },
});
