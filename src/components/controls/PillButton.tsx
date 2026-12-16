// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/pill-button.tsx,
// licensed under the GNU AGPL-3.0. Changes: Lucide icons through AppIcon, theme colours through
// StyleSheet, the press scale, a touch area grown to 44 pt by `hitSlop`, and a `loading` spinner.
import { ActivityIndicator, StyleSheet, Text } from 'react-native';
import AppIcon, { type AppIconName } from '../AppIcon';
import { PressableScale } from './PressableScale';
import { ACCENT_PILL_HEIGHT, PILL_HEIGHT, verticalHitSlop } from './touchArea';
import { type ThemeColors, thumbSurface, useTheme, useThemedStyles } from '../../theme';

const PILL_SLOP = verticalHitSlop(PILL_HEIGHT);
const ACCENT_SLOP = verticalHitSlop(ACCENT_PILL_HEIGHT);

/** The kit's body pill: a solid 34 pt capsule (36 pt in the accent) with a small shadow, an optional accent icon before its
 * label; `danger` makes the label red, `accent` a solid accent capsule. It sits at the start of its
 * row, `centred` on it, or as wide as it with `fill`. */
export function PillButton({ label, icon, tone = 'default', centred = false, fill = false, disabled = false, loading = false,
  accessibilityLabel, testID, onPress }: {
  label: string;
  icon?: AppIconName;
  tone?: 'default' | 'danger' | 'accent';
  centred?: boolean;
  fill?: boolean;
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const inactive = disabled || loading;
  const foreground = tone === 'accent' ? colors.textInverse : tone === 'danger' ? colors.error : colors.textPrimary;
  return <PressableScale accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
    accessibilityState={{ disabled: inactive, busy: loading }} disabled={inactive} testID={testID} onPress={onPress}
    hitSlop={tone === 'accent' ? ACCENT_SLOP : PILL_SLOP}
    style={[styles.pill, tone === 'accent' && styles.accent, fill ? styles.fill : centred ? styles.centred : styles.start, inactive && styles.disabled]}>
    {loading ? <ActivityIndicator size="small" color={foreground} />
      : icon ? <AppIcon name={icon} size={17} color={tone === 'accent' ? foreground : colors.accentIcon} /> : null}
    <Text style={[styles.label, tone === 'accent' && styles.accentLabel, { color: foreground }]}>{label}</Text>
  </PressableScale>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  pill: { minHeight: PILL_HEIGHT, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
    paddingHorizontal: 14, borderRadius: 999, ...thumbSurface(colors) },
  accent: { minHeight: ACCENT_PILL_HEIGHT, paddingHorizontal: 15, backgroundColor: colors.primary },
  start: { alignSelf: 'flex-start' },
  centred: { alignSelf: 'center' },
  fill: { alignSelf: 'stretch' },
  disabled: { opacity: 0.5 },
  label: { fontSize: 15, fontWeight: '500', flexShrink: 1 },
  accentLabel: { fontWeight: '600' },
});
