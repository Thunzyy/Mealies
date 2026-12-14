// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/servings-stepper.tsx,
// licensed under the GNU AGPL-3.0. Changes: react-i18next labels, the count shown as written (`servings`),
// the caller's floor (`canDecrement`), and a count that opens a picker.
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AnimatedNumber } from './AnimatedNumber';
import { Stepper } from './Stepper';
import { type ThemeColors, useThemedStyles } from '../../theme';

/** A servings stepper over a count shown as written (`servings`), rolling as it changes; its value's
 * testID is `${testID}-value`. `onPressValue` lets the count open the portion picker. */
export function ServingsStepper({ servings, canDecrement, centred = false, testID, onDecrement, onIncrement, onPressValue }: {
  servings: string;
  centred?: boolean;
  canDecrement: boolean;
  testID?: string;
  onDecrement: () => void;
  onIncrement: () => void;
  onPressValue?: () => void;
}) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const value = <AnimatedNumber value={servings} style={styles.value} />;
  return <Stepper decreaseLabel={t('common.decreaseServings')} increaseLabel={t('common.increaseServings')}
    canDecrement={canDecrement} centred={centred} testID={testID} onDecrement={onDecrement} onIncrement={onIncrement}>
    {onPressValue
      ? <Pressable accessibilityRole="button" accessibilityLabel={`${t('portions.edit')}: ${servings}`} onPress={onPressValue}
        accessibilityLiveRegion="polite" testID={testID && `${testID}-value`} style={styles.slot}>{value}</Pressable>
      : <View accessible accessibilityLabel={servings} accessibilityLiveRegion="polite" testID={testID && `${testID}-value`}
        style={styles.slot}>{value}</View>}
  </Stepper>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  slot: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  value: { color: colors.textPrimary, fontSize: 17, fontWeight: '600', textAlign: 'center', textAlignVertical: 'center' },
});
