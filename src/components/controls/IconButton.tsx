// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/icon-button.tsx,
// licensed under the GNU AGPL-3.0. Changes: Lucide icons through AppIcon, theme colours through
// StyleSheet, a touch area grown to 48 pt, `IconCircle` for a circle inside a pressable row, and `busy`.
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import AppIcon, { type AppIconName } from '../AppIcon';
import { type ThemeColors, thumbSurface, useTheme, useThemedStyles } from '../../theme';

type Tone = 'default' | 'accent' | 'danger';

function useToneColor(tone: Tone) {
  const { colors } = useTheme();
  return tone === 'accent' ? colors.accentIcon : tone === 'danger' ? colors.error : colors.textPrimary;
}

/** The circle of an icon button: solid with a small shadow; `filled` shows a done state in the accent. */
export function IconCircle({ icon, tone = 'default', filled = false, children }: { icon?: AppIconName; tone?: Tone; filled?: boolean; children?: React.ReactNode }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const color = useToneColor(tone);
  return <View style={[styles.circle, filled && styles.filled]}>
    {children ?? (icon ? <AppIcon name={icon} size={20} color={filled ? colors.textInverse : color} /> : null)}
  </View>;
}

/** The kit's body icon button: a solid 40 pt circle with a small shadow; `busy` spins in it. */
export function IconButton({ icon, label, tone = 'default', disabled = false, busy = false, testID, onPress }: {
  icon: AppIconName; label: string; tone?: Tone; disabled?: boolean; busy?: boolean; testID?: string; onPress: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  const color = useToneColor(tone);
  const inactive = disabled || busy;
  return <Pressable accessibilityLabel={label} accessibilityRole="button" accessibilityState={{ disabled: inactive, busy }} disabled={inactive}
    hitSlop={4} testID={testID} onPress={onPress} style={disabled && !busy && styles.disabled}>
    {busy ? <IconCircle tone={tone}><ActivityIndicator size="small" color={color} /></IconCircle> : <IconCircle icon={icon} tone={tone} />}
  </Pressable>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  circle: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', ...thumbSurface(colors) },
  filled: { backgroundColor: colors.primary },
  disabled: { opacity: 0.4 },
});
