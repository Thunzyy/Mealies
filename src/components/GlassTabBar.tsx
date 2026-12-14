import { useCallback, useEffect, useMemo } from 'react';
import { Platform, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Extrapolation, interpolate, interpolateColor, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import AppIcon, { type AppIconName } from './AppIcon';
import { TAB_BAR_HEIGHT } from '../navigation/tabBarLayout';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { TAB_BAR_PAD as PAD, tabAtX } from '../lib/glassTabs';
import { setTabBarMinimized, useTabBarMinimize, type TabBarMinimize } from '../navigation/tabBarMinimize';
import { cardSurface, type ThemeColors, useThemedStyles, useTheme, corners, typography } from '../theme';

/*
 * Floating tab bar after expo-glass-tabs by David Mokos (MIT, github.com/davidmokos/expo-glass-tabs):
 * one highlight slides between the tabs, a finger can scrub along the bar with a tick at each tab,
 * and the change of tab happens on release. Ported to React Navigation's tab bar and Lucide icons;
 * the bar uses the opaque theme surface on every platform.
 */

export interface GlassTab { key: string; label: string; icon: AppIconName }

/** Interruptible slide with a small settle; transform only, so it never moves the layout. */
const SLIDE_SPRING = { duration: 420, dampingRatio: 0.82 };

/** The light tick felt when the tab changes, on tap or while scrubbing across the bar. */
export function tabChangeHaptic() {
  const feedback = Platform.OS === 'android'
    ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Segment_Tick)
    : Haptics.selectionAsync();
  // Haptics are optional on unsupported devices; the tab change already happened.
  feedback.catch(() => undefined);
}

/** Minimized, Revolut-style: icons only, a lower bar pulled in from both sides. */
const MINIMIZED_HEIGHT = 44;
const MINIMIZED_INSET = 34;
const ICON_SIZE = 22;
const LABEL_LINE = 14;
/** The label's slot, room for the largest allowed text size; it closes to nothing when minimized. */
const LABEL_SLOT = 2 + Math.ceil(LABEL_LINE * 1.2);

export default function GlassTabBar({ tabs, selectedIndex, screenKey, onSelect }: {
  tabs: GlassTab[];
  selectedIndex: number;
  /** The screen shown; opening another one brings the labels back. */
  screenKey: string;
  /** A tab chosen by tap, scrub release or accessibility activation. */
  onSelect: (index: number) => void;
}) {
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();
  const slide = useSharedValue(selectedIndex);
  const dragging = useSharedValue(false);
  const lastTick = useSharedValue(-1);
  /** The bar's full width; minimized, it loses MINIMIZED_INSET on each side. */
  const fullWidth = useSharedValue(0);
  const minimize = useTabBarMinimize();
  const { progress } = minimize;
  const count = tabs.length;

  useEffect(() => { setTabBarMinimized(minimize, 0); }, [screenKey, minimize]);

  // Follows every change of tab, including Back and links; while a finger scrubs, the finger owns it.
  useEffect(() => {
    if (dragging.value) return;
    slide.value = reducedMotion ? selectedIndex : withSpring(selectedIndex, SLIDE_SPRING);
  }, [selectedIndex, reducedMotion, slide, dragging]);

  const select = useCallback((index: number) => onSelect(index), [onSelect]);
  const settle = useCallback((index: number) => {
    'worklet';
    slide.value = reducedMotion ? index : withSpring(index, SLIDE_SPRING);
  }, [reducedMotion, slide]);

  const gesture = useMemo(() => {
    // The highlight follows the finger 1:1 and ticks at each tab; the screen changes only on release.
    const pan = Gesture.Pan().activeOffsetX([-6, 6]).failOffsetY([-14, 14])
      .onStart(() => {
        dragging.value = true;
        // Scrubbing is a deliberate use of the bar: show the labels.
        setTabBarMinimized(minimize, 0);
        lastTick.value = Math.round(slide.value);
      })
      .onUpdate(event => {
        const index = tabAtX(event.x, barWidthAt(fullWidth.value, progress.value), count);
        slide.value = index;
        const rounded = Math.round(index);
        if (rounded !== lastTick.value) {
          lastTick.value = rounded;
          scheduleOnRN(tabChangeHaptic);
        }
      })
      .onFinalize(() => {
        // Also runs when the touch was a tap: act only for a real scrub.
        if (!dragging.value) return;
        const rounded = Math.round(slide.value);
        settle(rounded);
        dragging.value = false;
        scheduleOnRN(select, rounded);
      });
    // Real fingers drift a little: a tap tolerates 16 points; past 6 sideways the scrub takes over.
    const tap = Gesture.Tap().maxDistance(16).maxDuration(400)
      .onEnd((event, success) => {
        if (!success) return;
        setTabBarMinimized(minimize, 0);
        scheduleOnRN(select, Math.round(tabAtX(event.x, barWidthAt(fullWidth.value, progress.value), count)));
      });
    return Gesture.Race(pan, tap);
  }, [count, dragging, fullWidth, lastTick, minimize, progress, select, settle, slide]);

  const barStyle = useAnimatedStyle(() => ({
    height: interpolate(progress.value, [0, 1], [TAB_BAR_HEIGHT, MINIMIZED_HEIGHT], Extrapolation.CLAMP),
    marginHorizontal: interpolate(progress.value, [0, 1], [0, MINIMIZED_INSET], Extrapolation.CLAMP),
  }));
  const highlightStyle = useAnimatedStyle(() => {
    const itemWidth = (barWidthAt(fullWidth.value, progress.value) - PAD * 2) / Math.max(count, 1);
    return { width: itemWidth, transform: [{ translateX: PAD + itemWidth * slide.value }] };
  });

  // Measured on the static outer frame: the bar itself changes width while it shrinks.
  const onLayout = (event: LayoutChangeEvent) => { fullWidth.value = event.nativeEvent.layout.width; };

  return <View style={styles.frame} onLayout={onLayout} pointerEvents="box-none">
    <GestureDetector gesture={gesture}>
    <Animated.View style={[styles.bar, barStyle]}>
      <Animated.View pointerEvents="none" style={[styles.highlight, highlightStyle]} />
      {tabs.map((tab, index) => (
        <Pressable key={tab.key} accessibilityRole="tab" accessibilityLabel={tab.label}
          accessibilityState={{ selected: selectedIndex === index }}
          // The gesture above takes finger touches; this still answers VoiceOver, TalkBack and keyboards.
          onPress={() => select(index)} style={styles.tab}>
          <TabContent tab={tab} index={index} slide={slide} minimize={minimize} />
        </Pressable>
      ))}
    </Animated.View>
    </GestureDetector>
  </View>;
}

function barWidthAt(fullWidth: number, progress: number) {
  'worklet';
  return fullWidth - 2 * interpolate(progress, [0, 1], [0, MINIMIZED_INSET], Extrapolation.CLAMP);
}

/** Icon and label lit by the highlight's position: live while scrubbing, travelling on a tap. */
function TabContent({ tab, index, slide, minimize }: { tab: GlassTab; index: number; slide: SharedValue<number>; minimize: TabBarMinimize }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const activeIcon = useAnimatedStyle(() => ({ opacity: 1 - Math.min(Math.abs(slide.value - index), 1) }));
  const labelColor = useAnimatedStyle(() => ({
    color: interpolateColor(Math.min(Math.abs(slide.value - index), 1), [0, 1], [colors.accentText, colors.tabBarInactive]),
  }));
  // The label fades early and its slot closes, so the icon sits centred in the low bar at every frame.
  const labelSlot = useAnimatedStyle(() => ({
    height: interpolate(minimize.progress.value, [0, 1], [LABEL_SLOT, 0], Extrapolation.CLAMP),
    opacity: interpolate(minimize.progress.value, [0, 0.4], [1, 0], Extrapolation.CLAMP),
  }));
  return <>
    <View>
      <AppIcon name={tab.icon} size={ICON_SIZE} strokeWidth={2} color={colors.tabBarInactive} />
      <Animated.View style={[StyleSheet.absoluteFill, activeIcon]}>
        <AppIcon name={tab.icon} size={ICON_SIZE} strokeWidth={2.5} color={colors.accentIcon} />
      </Animated.View>
    </View>
    <Animated.View style={[styles.labelSlot, labelSlot]}>
      <Animated.Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.2}
        style={[styles.label, labelColor]}>{tab.label}</Animated.Text>
    </Animated.View>
  </>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  frame: { width: '100%', maxWidth: 600, alignSelf: 'center', justifyContent: 'flex-end', height: TAB_BAR_HEIGHT },
  bar: { ...cardSurface(colors), flexDirection: 'row', padding: PAD, borderRadius: corners.pill,
    backgroundColor: colors.tabBar, borderCurve: 'continuous' },
  highlight: { position: 'absolute', left: 0, top: PAD, bottom: PAD, borderRadius: corners.pill,
    backgroundColor: colors.primaryLight, borderCurve: 'continuous' },
  tab: { flex: 1, minWidth: 0, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center' },
  labelSlot: { alignSelf: 'stretch', overflow: 'hidden', justifyContent: 'flex-end' },
  label: { fontSize: typography.size.xs, lineHeight: LABEL_LINE, fontWeight: typography.weight.semibold, textAlign: 'center' },
});
