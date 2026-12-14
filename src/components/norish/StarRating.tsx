// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/star-rating.tsx
// and lib/motion/pop-on-change.ts / settle-to.ts, licensed under the GNU AGPL-3.0. Changes: Lucide's star
// through AppIcon, theme colours, `disabled`, stars that snap under Reduce Motion, and a tap always sets its star (Mealie keeps a rating once
// given, so the picked star does not clear it).
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';
import AppIcon from '../AppIcon';
import { liveTap, starMotion, type StarMotion, type StarTap } from '../../lib/starMotion';
import { layout, useTheme } from '../../theme';

const STAR_SIZE = 30;
const SPRING = { damping: 30, stiffness: 260, mass: 1 };
/** The kick that swells a star to about 14 %, which the spring then settles. */
const POP_VELOCITY = 6;

/** One star: the filled glyph over the outline. A tap's change fades it in and a fill swells it, after its delay. */
function Star({ filled, motion }: { filled: boolean; motion: StarMotion | null }) {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const fill = useSharedValue(filled ? 1 : 0);
  const scale = useSharedValue(1);
  const seen = useRef(filled);
  useEffect(() => {
    if (seen.current === filled) return;
    seen.current = filled;
    if (!motion || reduceMotion) { fill.set(filled ? 1 : 0); return; }
    fill.set(withDelay(motion.delay, withSpring(filled ? 1 : 0, { ...SPRING, overshootClamping: true })));
    if (motion.pop) scale.set(withDelay(motion.delay, withSpring(1, { ...SPRING, velocity: POP_VELOCITY })));
  }, [filled, motion, reduceMotion, fill, scale]);
  const filledStyle = useAnimatedStyle(() => ({ opacity: fill.get() }));
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return <Animated.View style={pop}>
    <AppIcon name="star" size={STAR_SIZE} color={colors.textSecondary} />
    <Animated.View style={[StyleSheet.absoluteFill, filledStyle]}>
      <AppIcon name="star" size={STAR_SIZE} filled color={colors.accentIcon} />
    </Animated.View>
  </Animated.View>;
}

/** Five stars picking `value`, filling left to right on a tap. `labelFor(n)` is what a screen reader says for star n. */
export function StarRating({ value, disabled = false, labelFor, onChange }: {
  value: number;
  disabled?: boolean;
  labelFor: (star: number) => string;
  onChange: (next: number) => void;
}) {
  const shown = Math.round(value);
  const [tap, setTap] = useState<StarTap | null>(null);
  const live = liveTap(tap, shown);
  if (live !== tap) setTap(live);
  return <View accessibilityRole="radiogroup" style={[styles.row, disabled && styles.disabled]}>
    {[1, 2, 3, 4, 5].map(star => <Pressable key={star} accessibilityRole="radio" accessibilityLabel={labelFor(star)}
      accessibilityState={{ checked: value === star, disabled }} disabled={disabled} style={styles.target}
      onPress={() => { setTap({ from: shown, to: star, reached: false }); onChange(star); }}>
      <Star filled={star <= shown} motion={live?.reached ? starMotion(star, live.from, live.to) : null} />
    </Pressable>)}
  </View>;
}


const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 2 },
  // Norish's 8 pt gap, with each star's touch target at the app's 44 pt.
  target: { minWidth: layout.touchTarget, minHeight: layout.touchTarget, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.5 },
});
