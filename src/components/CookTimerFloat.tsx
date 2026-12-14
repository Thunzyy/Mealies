import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useTranslation } from 'react-i18next';
import Svg, { Circle } from 'react-native-svg';
import AppIcon from './AppIcon';
import { formatCountdown } from '../lib/countdown';
import { corners, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';

/** Where the floating timer rests: against one side, at a height, open or reduced to its ring. */
export type TimerFloatPlace = { side: 'left' | 'right'; top: number | null; minimized: boolean };
export const initialTimerFloatPlace: TimerFloatPlace = { side: 'right', top: null, minimized: false };

interface Props {
  /** Area the timer may move in: the step content, never over the tabs or the step buttons. */
  bounds: { width: number; height: number };
  place: TimerFloatPlace;
  onPlace: (place: TimerFloatPlace) => void;
  status: 'running' | 'paused' | 'finished';
  remainingSeconds: number;
  /** Share of the duration still to run, 0 to 1. */
  progress: number;
  label: string;
  onOpen: () => void;
  onDismiss: () => void;
}

const MARGIN = 16;
const SPRING = { damping: 24, stiffness: 260, reduceMotion: ReduceMotion.System };

export default function CookTimerFloat({ bounds, place, onPlace, status, remainingSeconds, progress, label, onOpen, onDismiss }: Props) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const measured = size.width > 0 && bounds.width > 0;
  const maxLeft = Math.max(MARGIN, bounds.width - size.width - MARGIN);
  const maxTop = Math.max(MARGIN, bounds.height - size.height - MARGIN);
  const left = place.side === 'left' ? MARGIN : maxLeft;
  const top = Math.min(maxTop, Math.max(MARGIN, place.top ?? bounds.height * 0.62));

  const x = useSharedValue(left);
  const y = useSharedValue(top);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const placed = useRef(false);
  useEffect(() => {
    if (!measured) return;
    if (placed.current) { x.value = withSpring(left, SPRING); y.value = withSpring(top, SPRING); return; }
    placed.current = true;
    x.value = left;
    y.value = top;
  }, [measured, left, top, x, y]);

  const finished = status === 'finished';
  const pan = Gesture.Pan().minDistance(8)
    .onStart(() => { startX.value = x.value; startY.value = y.value; })
    .onUpdate(event => {
      x.value = Math.min(maxLeft, Math.max(MARGIN, startX.value + event.translationX));
      y.value = Math.min(maxTop, Math.max(MARGIN, startY.value + event.translationY));
    })
    .onEnd(() => {
      const side = x.value + size.width / 2 < bounds.width / 2 ? 'left' : 'right';
      x.value = withSpring(side === 'left' ? MARGIN : maxLeft, SPRING);
      scheduleOnRN(onPlace, { side, top: y.value, minimized: place.minimized });
    });
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }] }));

  const spoken = finished ? t('cookMode.timerFinished')
    : status === 'paused' ? `${t('cookMode.timerPaused')}, ${t('cookMode.timeRemaining', { time: formatCountdown(remainingSeconds) })}`
      : t('cookMode.timeRemaining', { time: formatCountdown(remainingSeconds) });

  return <GestureDetector gesture={pan}>
    <Animated.View style={[styles.float, { maxWidth: Math.max(0, bounds.width - MARGIN * 2) }, !measured && styles.hidden, moved]}
      onLayout={event => {
        const { width, height } = event.nativeEvent.layout;
        if (width !== size.width || height !== size.height) setSize({ width, height });
      }}>
      {place.minimized ? <TouchableOpacity style={[styles.bubble, finished && styles.finished]} onPress={() => onPlace({ ...place, minimized: false })}
        accessibilityRole="button" accessibilityLabel={spoken} accessibilityHint={t('cookMode.expandTimer')}
        accessibilityLiveRegion={finished ? 'polite' : 'none'}>
        <TimerRing size={48} progress={progress} status={status} />
      </TouchableOpacity> : <View style={[styles.pill, finished && styles.finished]}>
        <TouchableOpacity style={styles.pillMain} onPress={onOpen} accessibilityRole="button" accessibilityLabel={spoken}
          accessibilityHint={t('cookMode.openTimer')} accessibilityLiveRegion={finished ? 'polite' : 'none'}>
          <TimerRing size={44} progress={progress} status={status} />
          <View style={styles.pillText}>
            <Text style={[styles.digits, finished && styles.digitsFinished]} numberOfLines={1}>
              {finished ? t('cookMode.timerFinished') : formatCountdown(remainingSeconds)}
            </Text>
            <Text style={styles.label} numberOfLines={1}>{status === 'paused' ? t('cookMode.timerPaused') : label}</Text>
          </View>
        </TouchableOpacity>
        {finished ? <TouchableOpacity style={styles.action} onPress={onDismiss} accessibilityRole="button" accessibilityLabel={t('cookMode.dismissTimer')}>
          <AppIcon name="x" size={20} color={colors.accentIcon} />
        </TouchableOpacity> : <TouchableOpacity style={styles.action} onPress={() => onPlace({ ...place, minimized: true })}
          accessibilityRole="button" accessibilityLabel={t('cookMode.minimizeTimer')}>
          <AppIcon name="minimize" size={20} color={colors.textSecondary} />
        </TouchableOpacity>}
      </View>}
    </Animated.View>
  </GestureDetector>;
}

/** Ring of the time left around a clock; an alarm clock once the time is up. */
export function TimerRing({ size, progress, status }: { size: number; progress: number; status: 'running' | 'paused' | 'finished' }) {
  const { colors } = useTheme();
  const stroke = size >= 52 ? 5 : 4;
  const radius = (size - stroke) / 2;
  const length = 2 * Math.PI * radius;
  const finished = status === 'finished';
  const tone = status === 'paused' ? colors.textSecondary : colors.primary;
  return <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessible={false}>
    <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
      <Circle cx={size / 2} cy={size / 2} r={radius} stroke={colors.border} strokeWidth={stroke} fill="none" />
      <Circle cx={size / 2} cy={size / 2} r={radius} stroke={tone} strokeWidth={stroke} fill="none"
        strokeDasharray={`${length} ${length}`} strokeDashoffset={length * (1 - Math.max(0, Math.min(1, finished ? 1 : progress)))} strokeLinecap="round" />
    </Svg>
    <AppIcon name={finished ? 'alarm' : 'clock'} size={Math.round(size * 0.4)} color={status === 'paused' ? colors.textSecondary : colors.accentIcon} />
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  float: { position: 'absolute', top: 0, left: 0 },
  hidden: { opacity: 0 },
  bubble: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, boxShadow: [{ offsetX: 0, offsetY: 6, blurRadius: 18, color: colors.shadow }] },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 6, paddingRight: 4, minHeight: 60, borderRadius: corners.pill,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, boxShadow: [{ offsetX: 0, offsetY: 6, blurRadius: 18, color: colors.shadow }] },
  finished: { backgroundColor: colors.primaryLight, borderColor: colors.outline },
  pillMain: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingRight: 4 },
  pillText: { flexShrink: 1 },
  digits: { fontSize: typography.size.xl, fontWeight: typography.weight.bold, fontVariant: ['tabular-nums'], color: colors.textPrimary },
  digitsFinished: { color: colors.accentText, fontSize: typography.size.lg },
  label: { maxWidth: 160, fontSize: typography.size.sm, color: colors.textSecondary },
  action: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
