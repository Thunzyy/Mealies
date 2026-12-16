// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/checkmark.tsx
// and tick.tsx, licensed under the GNU AGPL-3.0. Changes: themed selection and completion marks.
import AppIcon from '../AppIcon';
import { StyleSheet, View } from 'react-native';
import { type ThemeColors, useTheme, useThemedStyles } from '../../theme';

/** The kit's single-pick mark at the end of the row that is picked: an accent ring with its dot. */
export function Checkmark() {
  const styles = useThemedStyles(createStyles);
  return <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.pick}>
    <View style={styles.pickDot} />
  </View>;
}

/** Recipe and shopping checklists use a check. Other selections retain the dot. */
export function Tick({ selected, completion = false }: { selected: boolean; completion?: boolean }) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  return <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
    style={[styles.tick, selected ? styles.ticked : styles.empty]}>
    {selected && (completion
      ? <AppIcon name="check" size={16} strokeWidth={3.5} color={colors.textInverse} />
      : <View style={styles.tickDot} />)}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  empty: { borderColor: colors.textSecondary },
  ticked: { backgroundColor: colors.primary, borderColor: colors.outline },
  tickDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.textInverse },
  pick: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.outline, alignItems: 'center', justifyContent: 'center' },
  pickDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
});
