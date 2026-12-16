// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/stepper.tsx,
// licensed under the GNU AGPL-3.0. Changes: Lucide icons through AppIcon, theme colours through
// StyleSheet, 40 pt knobs whose touch area grows to 48 pt, expo-haptics for the light tap, and
// `StepperInput`, a value that still takes typing, and `centred` for a stepper centred in its cell.
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import AppIcon from '../AppIcon';
import { type ThemeColors, thumbSurface, useTheme, useThemedStyles } from '../../theme';

function Step({ icon, label, disabled, testID, onPress }: {
  icon: 'plus' | 'minus'; label: string; disabled: boolean; testID?: string; onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return <Pressable accessibilityLabel={label} accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
    hitSlop={4} testID={testID} style={[styles.knob, disabled && styles.disabled]}
    onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); onPress(); }}>
    <AppIcon name={icon} size={18} color={colors.textPrimary} />
  </Pressable>;
}

/** The kit's stepper: solid knobs on a sand track around `children`, the value; `wide` fills the
 * row, `centred` sits in its middle. `testID` prefixes the knobs' `-decrease` and `-increase`; a knob that cannot move is disabled. */
export function Stepper({ children, decreaseLabel, increaseLabel, canDecrement = true, canIncrement = true, wide = false,
  centred = false, testID, onDecrement, onIncrement }: {
  children: ReactNode;
  decreaseLabel: string;
  increaseLabel: string;
  canDecrement?: boolean;
  canIncrement?: boolean;
  wide?: boolean;
  centred?: boolean;
  testID?: string;
  onDecrement: () => void;
  onIncrement: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  return <View style={[styles.track, wide ? styles.wide : centred ? styles.centred : styles.hug]}>
    <Step icon="minus" label={decreaseLabel} disabled={!canDecrement} testID={testID && `${testID}-decrease`} onPress={onDecrement} />
    {children}
    <Step icon="plus" label={increaseLabel} disabled={!canIncrement} testID={testID && `${testID}-increase`} onPress={onIncrement} />
  </View>;
}

/** The value between a stepper's knobs as a bare field, for a count the user may also type. */
export function StepperInput({ invalid = false, editable = true, style, ...props }: ComponentProps<typeof TextInput> & { invalid?: boolean }) {
  const { theme, colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return <TextInput keyboardAppearance={theme} placeholderTextColor={colors.textDisabled} selectTextOnFocus {...props} editable={editable}
    style={[styles.input, invalid && styles.invalid, !editable && styles.disabled, style]} />;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  input: { flex: 1, minWidth: 48, minHeight: 40, paddingVertical: 0, paddingHorizontal: 8, textAlign: 'center',
    fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  invalid: { color: colors.error, textDecorationLine: 'underline' },
  track: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4, borderRadius: 999,
    backgroundColor: colors.sand, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth },
  hug: { alignSelf: 'flex-start' },
  centred: { alignSelf: 'center' },
  wide: { alignSelf: 'stretch', justifyContent: 'space-between' },
  knob: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', ...thumbSurface(colors) },
  disabled: { opacity: 0.4 },
});
