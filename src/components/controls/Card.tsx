// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/card.tsx
// and slice-row.tsx, licensed under the GNU AGPL-3.0. Changes: Lucide icons through AppIcon,
// theme colours through StyleSheet instead of Tailwind classes, a hint line beside `media`.
import { useSettingsAppearance, settingsSurfaces } from '../settings/settingsAppearance';
import type { ReactNode } from 'react';
import { type AccessibilityState, Pressable, StyleSheet, Text, View } from 'react-native';
import AppIcon, { type AppIconName } from '../AppIcon';
import { type ThemeColors, useTheme, useThemedStyles, typography } from '../../theme';

/** The kit's one card: rows on a solid sand card with a hairline edge. */
export function Card({ children, testID }: { children: ReactNode; testID?: string }) {
  const styles = useThemedStyles(createStyles);
  const settings = useSettingsAppearance();
  const surfaces = useThemedStyles(settingsSurfaces);
  return <View style={[styles.card, settings && surfaces.card]} testID={testID}>{children}</View>;
}

/** A row's hairline above all but the first, from its label (after the picture, if `tall`) to the card's edge. */
export function SliceHairline({ first, tall = false, compactMedia = false }: { first: boolean; tall?: boolean; compactMedia?: boolean }) {
  const styles = useThemedStyles(createStyles);
  return first ? null : <View style={[styles.hairline, compactMedia ? styles.hairlineCompact : tall ? styles.hairlineTall : styles.hairlineShort]} />;
}

/**
 * A card row: an `icon` or a 40 pt `media` picture before the label (and a `hint` under it), then
 * `children` as the end, or a chevron where `onPress` opens something. The hairline above all but
 * the `first` starts at the label.
 */
export function CardRow({ label, hint, icon, media, compactMedia = false, first = false, disabled = false, destructive = false, selected, chevron = true,
  accessibilityLabel, accessibilityHint, accessibilityRole = 'button', accessibilityState, busy, labelLines, testID, onPress, onPressIn, onLongPress, children }: {
  label: ReactNode;
  hint?: ReactNode;
  icon?: AppIconName;
  media?: ReactNode;
  compactMedia?: boolean;
  first?: boolean;
  /** Dimmed to 40% and gives no press. */
  disabled?: boolean;
  destructive?: boolean;
  selected?: boolean;
  /** The chevron a pressable row ends with; false where its `children` end it. */
  chevron?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** A pick among rows is a `radio`, a tick a `checkbox`; their `accessibilityState` says which is on. */
  accessibilityRole?: 'button' | 'radio' | 'checkbox' | 'switch';
  accessibilityState?: AccessibilityState;
  busy?: boolean;
  labelLines?: number;
  testID?: string;
  onPress?: () => void;
  onPressIn?: () => void;
  onLongPress?: () => void;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const tall = Boolean(icon || media);
  const style = [styles.row, compactMedia ? styles.compactMedia : tall ? styles.tall : styles.short,
    accessibilityRole === 'switch' && styles.switchRow, disabled && !busy && styles.disabled];
  const content = <>
    <SliceHairline first={first} tall={tall} compactMedia={compactMedia} />
    {icon ? <View style={styles.icon}><AppIcon name={icon} size={23} color={destructive ? colors.error : colors.accentIcon} /></View> : null}
    {media}
    {hint ? <View style={styles.text}>
      <Text style={[styles.label, compactMedia && typography.listBody, destructive && styles.destructive]} numberOfLines={labelLines}>{label}</Text>
      <Text style={[styles.hint, compactMedia && typography.listDetail]}>{hint}</Text>
    </View> : <Text style={[styles.label, styles.grow, compactMedia && typography.listBody, destructive && styles.destructive]} numberOfLines={labelLines}>{label}</Text>}
    {children}
    {onPress && chevron ? <AppIcon name="chevron-right" size={16} color={colors.textSecondary} /> : null}
  </>;
  return onPress
    ? <Pressable accessibilityRole={accessibilityRole} accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled, selected, busy, ...accessibilityState }} disabled={disabled} testID={testID} onPress={onPress} onPressIn={onPressIn} onLongPress={onLongPress}
      style={({ pressed }) => [...style, pressed && styles.pressed]}>{content}</Pressable>
    : <View style={style} testID={testID}>{content}</View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  card: { overflow: 'hidden', backgroundColor: colors.sand, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth, borderRadius: 22 },
  hairline: { position: 'absolute', top: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  hairlineCompact: { left: 56 },
  compactMedia: { minHeight: 52, gap: 8, paddingVertical: 6 },
  hairlineTall: { left: 68 },
  hairlineShort: { left: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  tall: { minHeight: 60 },
  short: { minHeight: 52 },
  switchRow: { paddingVertical: 10 },
  disabled: { opacity: 0.4 },
  pressed: { backgroundColor: colors.border },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, gap: 2, paddingVertical: 8 },
  grow: { flex: 1 },
  label: { color: colors.textPrimary, fontSize: 16, lineHeight: 21 },
  destructive: { color: colors.error },
  hint: { color: colors.textSecondary, fontSize: typography.size.sm },
});
