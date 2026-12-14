// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/toggle-chip.tsx
// and chip-row.tsx, licensed under the GNU AGPL-3.0. Changes: Lucide icons through AppIcon, theme
// colours through StyleSheet, a touch area grown to 44 pt by a vertical `hitSlop` (the 8 pt gaps keep
// neighbours' areas apart), and a heavier label while it applies.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import AppIcon, { type AppIconName } from '../AppIcon';
import { PressableScale } from './PressableScale';
import { CHIP_GAP, CHIP_HEIGHT, verticalHitSlop } from './touchArea';
import { type ThemeColors, useTheme, useThemedStyles } from '../../theme';

const CHIP_SLOP = verticalHitSlop(CHIP_HEIGHT);

/** The kit's chip, 36 pt tall, such as a filter or a category: sand with a hairline, filled in the accent while it applies. */
export function ToggleChip({ label, icon, active, even = false, solid = false, disabled = false, accessibilityLabel, testID, onPress }: {
  label: string;
  icon?: AppIconName;
  active: boolean;
  /** Share the row evenly with its siblings, the label centred. */
  even?: boolean;
  /** Inactive, a solid fill without the hairline, as on a page rather than a sheet. */
  solid?: boolean;
  /** Dimmed and not pressable; a screen reader reads it as disabled. */
  disabled?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const color = active ? colors.textInverse : colors.textPrimary;
  return <PressableScale accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
    accessibilityState={{ selected: active, disabled }} disabled={disabled} testID={testID} onPress={onPress} hitSlop={CHIP_SLOP}
    style={[styles.chip, even ? styles.even : styles.hug, active ? styles.active : solid ? styles.solid : styles.sand, disabled && styles.disabled]}>
    {icon ? <AppIcon name={icon} size={15} color={active ? color : colors.accentIcon} /> : null}
    <Text style={[styles.label, active && styles.activeLabel, { color }]}>{label}</Text>
  </PressableScale>;
}

/** Chips side by side, wrapping onto the next line, 8 pt apart. */
export function ChipRow({ children }: { children: ReactNode }) {
  const styles = useThemedStyles(createStyles);
  return <View style={styles.row}>{children}</View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  chip: { minHeight: CHIP_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999 },
  hug: { flexGrow: 0, flexShrink: 0, paddingHorizontal: 14 },
  even: { flex: 1, justifyContent: 'center', paddingHorizontal: 8 },
  sand: { backgroundColor: colors.sand, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth },
  solid: { backgroundColor: colors.surfaceElevated },
  active: { backgroundColor: colors.primary },
  disabled: { opacity: 0.5 },
  label: { fontSize: 15, fontWeight: '500' },
  activeLabel: { fontWeight: '600' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: CHIP_GAP },
});
