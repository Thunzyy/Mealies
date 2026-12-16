// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/filters-button.tsx,
// licensed under the GNU AGPL-3.0. Changes: the round compact ActionButton with Lucide's filter glyph in place of the
// glass SF Symbol, theme colours, and the press handed in rather than a route.
import { StyleSheet, Text, View } from 'react-native';
import ActionButton from '../ActionButton';
import { useThemedStyles, typography, type ThemeColors } from '../../theme';

/** The Filters button: opens the Filters sheet, marked by the `count` of filters in force (spoken in `label`). */
export function FiltersButton({ count = 0, label, onPress }: { count?: number; label: string; onPress: () => void }) {
  const styles = useThemedStyles(createStyles);
  return <View>
    <ActionButton label={label} icon="filter" compact onPress={onPress} />
    {count > 0 && <View style={styles.badge} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={styles.count} maxFontSizeMultiplier={1.3}>{count}</Text>
    </View>}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  badge: { position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 999,
    backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  count: { fontSize: 11, fontWeight: typography.weight.semibold, color: colors.textInverse },
});
