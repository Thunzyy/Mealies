import { useEffect, useState, type RefObject } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions, type ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Modal from './AppModal';
import AppIcon, { type AppIconName } from './AppIcon';
import { Checkmark } from './controls/Checkmark';
import { type ThemeColors, useThemedStyles, useTheme, layout, corners, typography } from '../theme';

export interface DropdownOption<K extends string> { key: K; label: string; icon?: AppIconName }

interface Props<K extends string> {
  visible: boolean;
  /** The control that opened the menu; the menu floats next to it without resizing its container. */
  anchor: RefObject<ViewInstance | null>;
  title: string;
  options: DropdownOption<K>[];
  /** Single choice: the selected key. */
  selected?: K;
  /** Multiple choice: checkboxes, and the menu stays open after each toggle. */
  multiple?: { isSelected: (key: K) => boolean };
  /** Match the trigger's width instead of a compact right-aligned popover. */
  matchAnchorWidth?: boolean;
  disabled?: boolean;
  onSelect: (key: K) => void;
  onClose: () => void;
}

const WIDTH = 220;
const GAP = 6;
const MAX_HEIGHT = 320;

/** Popover next to its trigger. Tapping outside or Back closes it. */
export default function DropdownMenu<K extends string>({ visible, anchor, title, options, selected, multiple, matchAnchorWidth, disabled, onSelect, onClose }: Props<K>) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [frame, setFrame] = useState<{ x: number; y: number; width: number; height: number }>();

  useEffect(() => {
    if (!visible) { setFrame(undefined); return; }
    anchor.current?.measureInWindow((x, y, width, height) => setFrame({ x, y, width, height }));
  }, [visible, anchor]);

  let placement = {};
  if (frame) {
    const below = window.height - insets.bottom - (frame.y + frame.height) - GAP;
    const above = frame.y - insets.top - GAP;
    // Open upward when the space below cannot hold the menu but the space above is larger.
    const up = below < Math.min(MAX_HEIGHT, options.length * (layout.touchTarget + 2) + 12) && above > below;
    const maxHeight = Math.min(MAX_HEIGHT, Math.max(up ? above : below, 120));
    const horizontal = matchAnchorWidth
      ? { left: frame.x, width: frame.width }
      : { right: Math.max(layout.screenInset / 2, window.width - (frame.x + frame.width)), width: WIDTH };
    placement = { ...horizontal, maxHeight, ...(up ? { bottom: window.height - frame.y + GAP } : { top: frame.y + frame.height + GAP }) };
  }

  return (
    <Modal visible={visible && Boolean(frame)} transparent onRequestClose={onClose}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
      {frame && <View accessibilityViewIsModal accessibilityLabel={title} style={[styles.menu, placement]}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
          {options.map(option => {
            const active = multiple ? multiple.isSelected(option.key) : option.key === selected;
            return (
              <TouchableOpacity key={option.key} disabled={disabled}
                accessibilityRole={multiple ? 'checkbox' : 'radio'} accessibilityState={{ checked: active, disabled }}
                style={[styles.row, active && styles.rowActive]}
                onPress={() => {
                  if (multiple) { onSelect(option.key); return; }
                  onClose();
                  if (!active) onSelect(option.key);
                }}>
                {option.icon ? <AppIcon name={option.icon} size={20} color={active ? colors.accentIcon : colors.textSecondary} /> : null}
                <Text style={[styles.label, active && styles.labelActive]}>{option.label}</Text>
                {/* Selection is shown by the pick mark and the bold label, not by the tint alone. */}
                {active ? <Checkmark /> : null}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>}
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  menu: {
    position: 'absolute', overflow: 'hidden',
    backgroundColor: colors.surface, borderRadius: corners.field, borderWidth: 1, borderColor: colors.border,
    boxShadow: [{ offsetX: 0, offsetY: 8, blurRadius: 24, color: colors.shadow }],
  },
  list: { padding: 6, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: layout.touchTarget, paddingHorizontal: 12, borderRadius: 12 },
  rowActive: { backgroundColor: colors.primaryLight },
  label: { flex: 1, fontSize: typography.size.md, color: colors.textPrimary },
  labelActive: { color: colors.accentText, fontWeight: typography.weight.semibold },
});
