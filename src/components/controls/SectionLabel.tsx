// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/section-label.tsx
// and list-heading.tsx, licensed under the GNU AGPL-3.0. Changes: theme colours through StyleSheet,
// a header role, an optional Lucide glyph before the label, and no hint button on the heading.
import { StyleSheet, Text, View } from 'react-native';
import AppIcon, { type AppIconName } from '../AppIcon';
import { type ThemeColors, useTheme, useThemedStyles } from '../../theme';

/** The kit's label over a group of controls or a card. */
export function SectionLabel({ children, icon }: { children: string; icon?: AppIconName }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const text = <Text accessibilityRole="header" style={styles.label}>{children}</Text>;
  return icon ? <View style={styles.withIcon}><AppIcon name={icon} size={15} color={colors.textSecondary} />{text}</View> : text;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  label: { color: colors.textSecondary, fontSize: 13, fontWeight: '600', paddingHorizontal: 8 },
  withIcon: { flexDirection: 'row', alignItems: 'center', paddingLeft: 8 },
});
