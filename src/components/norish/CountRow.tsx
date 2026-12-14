// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/count-row.tsx,
// licensed under the GNU AGPL-3.0. Changes: Lucide icons through AppIcon, theme colours through
// StyleSheet, the hairline drawn by the row (`first`) instead of a card slice, names that wrap rather
// than cut, and no tree folding, long-press menu, lock mark or skeleton (nothing here needs them).
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import AppIcon from '../AppIcon';
import { SliceHairline } from './Card';
import { Pill } from './Pill';
import { type ThemeColors, useTheme, useThemedStyles } from '../../theme';

/** Spoken as one: the parts a screen reader would otherwise read one by one, empty ones left out. */
const spokenLabel = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(', ');

/** A card's row for a named entry: picture, name, tag, count, a chevron where it opens, then a
 * `trailing` control beside its press. The hairline above all but the `first` starts at the name. */
export function CountRow({ name, count, countLabel, tag, leading, trailing, first = false, testID, onPress }: {
  name: string;
  count?: string;
  /** What the count counts, for a screen reader, which hears the number alone otherwise. */
  countLabel?: string;
  /** A warning tag after the name, such as a flag. */
  tag?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  first?: boolean;
  testID?: string;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const content = <>
    {leading}
    <View style={styles.name}>
      <Text style={styles.nameText}>{name}</Text>
      {tag ? <Pill size="tag" tone="warning">{tag}</Pill> : null}
    </View>
    {count ? <Text accessibilityLabel={countLabel} style={styles.count}>{count}</Text> : null}
    {onPress ? <AppIcon name="chevron-right" size={16} color={colors.textSecondary} /> : null}
  </>;
  return <View style={styles.line}>
    <SliceHairline first={first} tall={Boolean(leading)} />
    {onPress
      ? <Pressable accessibilityRole="button" accessibilityLabel={spokenLabel(name, tag, countLabel ?? count)} testID={testID}
        onPress={onPress} style={({ pressed }) => [styles.row, trailing ? styles.beforeTrailing : null, pressed && styles.pressed]}>{content}</Pressable>
      : <View style={[styles.row, trailing ? styles.beforeTrailing : null]} testID={testID}>{content}</View>}
    {/* Beside the row's button: inside it, the control would share its press and its label. */}
    {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center' },
  row: { flex: 1, minWidth: 0, minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 5 },
  beforeTrailing: { paddingRight: 8 },
  pressed: { backgroundColor: colors.border },
  name: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  nameText: { flexShrink: 1, color: colors.textPrimary, fontSize: 16 },
  count: { color: colors.textSecondary, fontSize: 16 },
  trailing: { paddingRight: 12 },
});
