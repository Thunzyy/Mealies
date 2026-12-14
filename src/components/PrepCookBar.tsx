import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import AppIcon from './AppIcon';
import { type ThemeColors, corners, spacing, typography, useTheme, useThemedStyles } from '../theme';

interface Props {
  /** Mealie's own text, shown as written ("20 min", "1 h 15"). */
  prep?: string;
  cook?: string;
  /** Minutes read from that text; null when it cannot be read, which hides the bar, never the text. */
  prepMinutes: number | null;
  cookMinutes: number | null;
}

/** Preparation and cooking side by side: one bar whose two parts follow their share of the time. */
export default function PrepCookBar({ prep, cook, prepMinutes, cookMinutes }: Props) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  if (!prep && !cook) return null;
  const parts = [
    { key: 'prep', text: prep, minutes: prepMinutes, label: t('recipeDetail.prepShort'), icon: 'clock', color: colors.warning },
    { key: 'cook', text: cook, minutes: cookMinutes, label: t('recipeDetail.cookShort'), icon: 'pot', color: colors.success },
  ] as const;
  const shown = parts.filter(part => part.text);
  // The bar is drawn only when every shown time could be read; a share of unreadable text would be invented.
  const measured = shown.every(part => part.minutes !== null && part.minutes > 0);
  return <View style={styles.box} accessible accessibilityLabel={shown.map(part => `${part.label} ${part.text}`).join(', ')}>
    {measured && <View style={styles.bar}>
      {shown.map(part => <View key={part.key} style={[styles.segment, { flexGrow: part.minutes ?? 1, backgroundColor: part.color }]} />)}
    </View>}
    <View style={styles.labels}>
      {shown.map(part => <View key={part.key} style={styles.label}>
        <AppIcon name={part.icon} size={16} color={part.color} />
        <Text style={styles.name}>{part.label}</Text>
        <Text style={styles.value}>{part.text}</Text>
      </View>)}
    </View>
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  box: { gap: spacing.sm },
  bar: { flexDirection: 'row', gap: 4, height: 6 },
  segment: { flexBasis: 0, minWidth: 6, borderRadius: corners.pill },
  labels: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: spacing.md, rowGap: spacing.xs },
  label: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { fontSize: typography.size.sm, color: colors.textSecondary },
  value: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.textPrimary },
});
