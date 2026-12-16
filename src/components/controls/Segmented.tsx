// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/segmented.tsx,
// segmented-scale.ts and lib/motion/spring.ts, licensed under the GNU AGPL-3.0. Changes: theme
// colours through StyleSheet instead of Tailwind classes, the app's reduced-motion hook,
// `disabled` segments (a meal already planned that day) and a spoken label beside a short one.
import { useEffect, useState, type ReactNode } from 'react';
import { PixelRatio, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { type ThemeColors, thumbSurface, useTheme, useThemedStyles } from '../../theme';

type Box = { x: number; y: number; width: number; height: number };

/** Critically damped: the thumb lands without overshooting. */
const SPRING = { damping: 30, stiffness: 260, mass: 1 };
/** A standard segment's side inset, which a label's room is measured against. */
const STANDARD_INSET = 8;
/** An 18 pt icon and its 6 pt gap before a label. */
const ICON_ROOM = 24;

/** The scale at which every label fits its segment, from each label's semibold width, its frame and its segment's. */
function sharedLabelScale<Value extends string>(segments: readonly { value: Value }[], natural: Partial<Record<Value, number>>,
  labels: Partial<Record<Value, { x: number; width: number }>>, boxes: Partial<Record<Value, { width: number }>>, pixel: number) {
  return Math.min(1, ...segments.map(({ value }) => {
    const full = natural[value];
    const label = labels[value];
    const frame = boxes[value];
    if (!full || !label || !frame) return 1;
    const lead = Math.max(0, 2 * label.x + label.width - frame.width);
    return (frame.width - 2 * STANDARD_INSET - lead - pixel) / full;
  }));
}

/** A tab list's roles: iOS gives `tablist` and `tab` no trait, and speaks a tab bar's buttons as tabs. */
const tabRoles = () => Platform.OS === 'ios' ? ({ list: 'tabbar', tab: 'button' } as const) : ({ list: 'tablist', tab: 'tab' } as const);

/**
 * The kit's segmented control: a sand track, the pick on a solid thumb that slides to a new pick.
 * 44 pt tall. `tabsLabel` makes it a tab list of that name; without it it is a radio group.
 */
export function Segmented<Value extends string>({ segments, value, tabsLabel, onChange }: {
  segments: readonly { value: Value; label: string; accessibilityLabel?: string; icon?: (color: string) => ReactNode; disabled?: boolean }[];
  value: Value | null;
  tabsLabel?: string;
  onChange: (value: Value) => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const roles = tabsLabel ? tabRoles() : ({ list: 'radiogroup', tab: 'radio' } as const);
  const reduceMotion = useReducedMotion();
  // Each segment's frame in the track, so the thumb can travel between them.
  const [boxes, setBoxes] = useState<Partial<Record<Value, Box>>>({});
  const box = value === null ? undefined : boxes[value];
  const left = useSharedValue(0);
  const width = useSharedValue(0);
  const placed = useSharedValue(false);
  // Until the thumb is placed, after the segments' first layout, the pick is filled in place.
  const [thumbShown, setThumbShown] = useState(false);
  const thumbStyle = useAnimatedStyle(() => ({ left: left.get(), width: width.get() }));
  // Every segment shares one label size: the largest at which every label fits in semibold.
  const [natural, setNatural] = useState<Partial<Record<Value, number>>>({});
  const [labels, setLabels] = useState<Partial<Record<Value, { x: number; width: number }>>>({});
  // Labels with an icon that would not fit beside it even at 80 % (long French meal names on a phone)
  // go under the icon instead of being cut; decided from the segments' own frames, which do not depend on it.
  const stacked = segments.some(segment => {
    const full = natural[segment.value];
    const frame = boxes[segment.value];
    return Boolean(segment.icon && full && frame && 0.8 * full + ICON_ROOM + 2 * STANDARD_INSET > frame.width);
  });
  const fit = stacked ? 1 : sharedLabelScale(segments, natural, labels, boxes, 1 / PixelRatio.get());
  const fontSize = stacked ? 13 : Math.floor(Math.max(fit, 0.8) * 15 * 2) / 2;

  useEffect(() => {
    if (!box) return;
    // The first pick lands in place; later ones slide there.
    const jump = !placed.get() || reduceMotion;
    left.set(jump ? box.x : withSpring(box.x, SPRING));
    width.set(jump ? box.width : withSpring(box.width, SPRING));
    placed.set(true);
    setThumbShown(true);
  }, [box, reduceMotion, left, width, placed]);

  return <View accessibilityLabel={tabsLabel} accessibilityRole={roles.list} style={[styles.track, stacked && styles.trackStacked]}>
    {box && thumbShown ? <Animated.View pointerEvents="none" style={[styles.thumb, { top: box.y, height: box.height }, thumbStyle]} /> : null}
    <View aria-hidden pointerEvents="none" style={styles.measure}>
      {segments.map(segment => <Text key={segment.value} numberOfLines={1} style={styles.measureText}
        onLayout={({ nativeEvent: { layout } }) => setNatural(all => ({ ...all, [segment.value]: layout.width }))}>{segment.label}</Text>)}
    </View>
    {segments.map(segment => {
      const selected = segment.value === value;
      const color = selected ? colors.textPrimary : colors.textSecondary;
      return <Pressable key={segment.value} accessibilityLabel={segment.accessibilityLabel ?? segment.label} accessibilityRole={roles.tab}
        accessibilityState={tabsLabel ? { selected, disabled: segment.disabled } : { checked: selected, disabled: segment.disabled }}
        disabled={segment.disabled} onPress={() => onChange(segment.value)}
        onLayout={({ nativeEvent: { layout } }) => setBoxes(all => ({ ...all, [segment.value]: layout }))}
        style={[styles.segment, stacked && styles.segmentStacked, selected && !thumbShown && styles.thumbInPlace, segment.disabled && styles.disabled]}>
        {segment.icon?.(color)}
        <Text numberOfLines={1} adjustsFontSizeToFit={stacked} minimumFontScale={0.75} style={[styles.label, stacked && styles.labelStacked, selected && styles.labelSelected, { color, fontSize }]}
          onLayout={({ nativeEvent: { layout } }) => setLabels(all => ({ ...all, [segment.value]: layout }))}>{segment.label}</Text>
      </Pressable>;
    })}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  track: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 44, borderRadius: 22, padding: 4,
    backgroundColor: colors.sand, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth },
  thumb: { position: 'absolute', borderRadius: 999, ...thumbSurface(colors) },
  thumbInPlace: thumbSurface(colors),
  measure: { position: 'absolute', width: 999, alignItems: 'flex-start', opacity: 0 },
  measureText: { fontWeight: '600', fontSize: 15 },
  segment: { flex: 1, height: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderRadius: 999, paddingHorizontal: STANDARD_INSET },
  disabled: { opacity: 0.4 },
  label: { flexShrink: 1, fontWeight: '500' },
  trackStacked: { height: 60, borderRadius: 26 },
  labelStacked: { alignSelf: 'stretch', textAlign: 'center' },
  segmentStacked: { flexDirection: 'column', gap: 2, paddingHorizontal: 4, borderRadius: 22 },
  labelSelected: { fontWeight: '600' },
});
