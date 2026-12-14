import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, type ViewInstance } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { recipeLift, type CardFrame } from '../lib/recipeLift';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import AppModal from './AppModal';
import AppIcon, { type AppIconName } from './AppIcon';
import { corners, layout, useTheme } from '../theme';

export interface LibraryOption {
  label: string;
  icon: AppIconName;
  selected?: boolean;
  filled?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  run: () => void;
}

function LiftedRecipe({ frame, lift, children }: {
  frame: CardFrame; lift: ReturnType<typeof recipeLift>; children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    progress.set(reduced ? 1 : withSpring(1, { damping: 23, stiffness: 320, mass: 0.65, overshootClamping: true }));
  }, [progress, reduced]);
  const motion = useAnimatedStyle(() => {
    const p = progress.get();
    return { transform: [
      { translateX: lift.dx * p }, { translateY: lift.dy * p },
      { scale: 0.96 + (lift.scale - 0.96) * p },
    ] };
  });
  return <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[styles.preview, { left: frame.x, top: frame.y, width: frame.width, height: frame.height }, motion]}>
    {children}
  </Animated.View>;
}

export default function LibraryMenu({ anchor, title, options, onClose, preview }: {
  anchor: ViewInstance | null;
  title: string;
  options: LibraryOption[];
  onClose: () => void;
  preview?: ReactNode;
}) {
  const { colors } = useTheme();
  const window = useSafeAreaFrame();
  const { fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [frame, setFrame] = useState<CardFrame>();
  const pending = useRef<(() => void) | null>(null);
  const finish = () => {
    const run = pending.current;
    pending.current = null;
    run?.();
  };
  useEffect(() => {
    if (!anchor) {
      setFrame(undefined);
      if (Platform.OS !== 'ios') finish();
      return;
    }
    let current = true;
    // The modal covers the status bar. Measure in root coordinates and undo
    // the card's temporary press scale around its centre.
    anchor.measure((_, __, w, h, pageX, pageY) => {
      if (!current) return;
      const width = anchor.offsetWidth || w;
      const height = anchor.offsetHeight || h;
      setFrame({ x: pageX + (w - width) / 2, y: pageY + (h - height) / 2, width, height });
    });
    return () => { current = false; };
  }, [anchor, window.width, window.height]);

  const { x, y, width, height } = frame ?? { x: 0, y: 0, width: 0, height: 0 };
  const top = insets.top + 10;
  const bottom = window.height - insets.bottom - 10;
  const menuWidth = Math.min(252, window.width - insets.left - insets.right - 24);
  const left = Math.max(insets.left + 12, Math.min(x + width - menuWidth, window.width - insets.right - 12 - menuWidth));
  const desired = Math.min(bottom - top, options.length * layout.touchTarget * Math.max(1, fontScale) + 22);
  const lift = frame && preview ? recipeLift(frame, {
    left: insets.left + 7, right: window.width - insets.right - 7, top, bottom,
  }, desired) : undefined;
  const below = bottom - (lift?.bottom ?? y + height) - 8;
  const above = (lift?.top ?? y) - top - 8;
  const up = lift?.up ?? (below < desired && above > below);
  const position = up ? { bottom: window.height - top - Math.max(desired, above) } : { top: bottom - Math.max(desired, below) };
  return <AppModal visible={!!anchor && !!frame} transparent statusBarTranslucent onRequestClose={onClose} onDismiss={finish}>
    <Pressable accessible={false} style={[StyleSheet.absoluteFill, lift && styles.dim]} onPress={onClose} />
    {frame && lift && <LiftedRecipe frame={frame} lift={lift}>{preview}</LiftedRecipe>}
    <ScrollView showsVerticalScrollIndicator={false} accessibilityViewIsModal accessibilityLabel={title} onAccessibilityEscape={onClose}
      style={[styles.menu, position, { left, width: menuWidth, maxHeight: Math.min(bottom - top, Math.max(desired, up ? above : below)),
        backgroundColor: colors.thumb, borderColor: colors.borderLight,
        boxShadow: [{ offsetX: 0, offsetY: 8, blurRadius: 24, color: colors.shadow }] }]}
      contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
      {options.map(option => {
        const color = option.destructive ? colors.error : option.selected ? colors.accentText : colors.textPrimary;
        return <TouchableOpacity key={option.icon} accessibilityRole="button"
          accessibilityState={{ selected: option.selected, disabled: option.disabled }}
          disabled={option.disabled} style={[styles.row, option.disabled && styles.disabled]}
          onPress={() => {
            if (pending.current) return;
            pending.current = option.run;
            onClose();
          }}>
          <AppIcon name={option.icon} color={option.selected && !option.destructive ? colors.accentIcon : color} size={22} filled={option.filled} />
          <Text style={[styles.label, { color, fontWeight: option.selected ? '700' : '400' }]}>{option.label}</Text>
        </TouchableOpacity>;
      })}
    </ScrollView>
  </AppModal>;
}

const styles = StyleSheet.create({
  dim: { backgroundColor: 'rgba(0,0,0,0.46)' },
  preview: { position: 'absolute', borderRadius: corners.card,
    boxShadow: [{ offsetX: 0, offsetY: 8, blurRadius: 22, color: 'rgba(0,0,0,0.24)' }] },
  menu: { position: 'absolute', borderRadius: corners.modal, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  list: { paddingVertical: 10 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: layout.touchTarget, gap: 14, paddingHorizontal: 24, paddingVertical: 7 },
  label: { flex: 1, fontSize: 17, lineHeight: 22 },
  disabled: { opacity: 0.45 },
});
