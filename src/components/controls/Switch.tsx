// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/switch.tsx,
// licensed under the GNU AGPL-3.0. Changes: theme colours through StyleSheet, the thumb slides on the
// app's spring (instant under Reduce Motion), and `SwitchTrack` draws it alone inside a row that owns the press.
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { lightImpact } from '../../lib/haptics';
import { useThemedStyles, type ThemeColors } from '../../theme';

const SPRING = { damping: 30, stiffness: 260, mass: 1, overshootClamping: true };
/** Norish: a 58 × 30 track, 2 pt inset, a 36 × 26 thumb. */
const TRAVEL = 58 - 2 * 2 - 36 - 2;

/** The kit's on/off look: a recessed sand track with a solid thumb, accent while on. */
export function SwitchTrack({ on, disabled = false }: { on: boolean; disabled?: boolean }) {
  const styles = useThemedStyles(createStyles);
  const reduceMotion = useReducedMotion();
  const x = useSharedValue(on ? TRAVEL : 0);
  useEffect(() => { x.set(reduceMotion ? (on ? TRAVEL : 0) : withSpring(on ? TRAVEL : 0, SPRING)); }, [on, reduceMotion, x]);
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  return <View style={[styles.track, on ? styles.on : styles.off, disabled && styles.disabled]}>
    <Animated.View style={[styles.thumb, thumb]} />
  </View>;
}

/** The kit's one on/off switch, pressable on its own; a light tap on each change. */
export function Switch({ isSelected, accessibilityLabel, disabled = false, testID, onSelectedChange }: {
  isSelected: boolean;
  accessibilityLabel: string;
  disabled?: boolean;
  testID?: string;
  onSelectedChange: (selected: boolean) => void;
}) {
  return <Pressable accessibilityLabel={accessibilityLabel} accessibilityRole="switch" accessibilityState={{ checked: isSelected, disabled }}
    disabled={disabled} testID={testID} hitSlop={7}
    onPress={() => { lightImpact(); onSelectedChange(!isSelected); }}>
    <SwitchTrack on={isSelected} disabled={disabled} />
  </Pressable>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  track: { width: 58, height: 30, borderRadius: 999, padding: 2, justifyContent: 'center' },
  on: { backgroundColor: colors.primary },
  off: { backgroundColor: colors.sand, borderWidth: 1, borderColor: colors.border },
  disabled: { opacity: 0.5 },
  thumb: { width: 36, height: 26, borderRadius: 999, backgroundColor: '#FFFFFF', boxShadow: '0 1px 2px rgba(0,0,0,0.18)' },
});
