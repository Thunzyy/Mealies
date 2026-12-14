import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions, type ViewInstance } from 'react-native';
import Modal from './AppModal';
import AppIcon from './AppIcon';
import { type ThemeColors, useThemedStyles, useTheme, layout, typography } from '../theme';

const BUBBLE_WIDTH = 260;
const GAP = 6;

/** A small question mark beside a field's label; tapping it shows the help in a bubble below it. */
export default function HelpPopover({ label, text }: { label: string; text: string }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const window = useWindowDimensions();
  const anchor = useRef<ViewInstance>(null);
  const [frame, setFrame] = useState<{ x: number; y: number; height: number } | null>(null);

  const open = () => anchor.current?.measureInWindow((x, y, width, height) => setFrame({ x: x + width / 2, y, height }));
  const left = frame ? Math.min(Math.max(layout.screenInset, frame.x - 24), window.width - layout.screenInset - BUBBLE_WIDTH) : 0;

  return <>
    {/* The 28 pt glyph sits beside the label; the hit area reaches the 44 pt minimum without pushing the field down. */}
    <Pressable ref={anchor} collapsable={false} onPress={open} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ expanded: frame !== null }} hitSlop={8} style={styles.trigger}>
      <AppIcon name="help" size={18} color={colors.textSecondary} />
    </Pressable>
    <Modal visible={frame !== null} transparent onRequestClose={() => setFrame(null)}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => setFrame(null)} accessibilityLabel={label} />
      {frame && <View accessibilityViewIsModal style={[styles.bubble, { top: frame.y + frame.height + GAP, left, width: BUBBLE_WIDTH }]}>
        <Text style={styles.text}>{text}</Text>
      </View>}
    </Modal>
  </>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  trigger: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  bubble: {
    position: 'absolute', paddingHorizontal: 14, paddingVertical: 12,
    backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border,
    boxShadow: [{ offsetX: 0, offsetY: 8, blurRadius: 24, color: colors.shadow }],
  },
  text: { fontSize: typography.size.sm, lineHeight: 20, color: colors.textPrimary },
});
