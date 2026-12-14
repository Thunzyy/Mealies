import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import AppIcon from './AppIcon';
import { spacing, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';

interface Props {
  name: string;
  description?: string;
  isPublic?: boolean;
  detail?: boolean;
  count?: number;
}

export default function CookbookIdentity({ name, description, isPublic, detail, count }: Props) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return <View style={styles.copy}>
    <View style={styles.heading}>
      <Text accessibilityRole={detail ? 'header' : undefined} style={[styles.title, detail && styles.detailTitle]}>{name}</Text>
      {count !== undefined && <Text style={styles.count}>{t('recipes.count', { count })}</Text>}
    </View>
    {description ? <Text numberOfLines={detail ? undefined : 2} style={styles.description}>{description}</Text> : null}
    {isPublic !== undefined && <View style={styles.visibility}>
      <AppIcon name={isPublic ? 'globe' : 'users'} size={15} color={colors.accentIcon} />
      <Text style={styles.visibilityText}>{t(isPublic ? 'cookbooks.publicBook' : 'cookbooks.householdBook')}</Text>
    </View>}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  count: { fontSize: typography.size.sm, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  copy: { gap: spacing.xs },
  visibility: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs },
  visibilityText: { flexShrink: 1, fontSize: typography.size.sm, fontWeight: typography.weight.semibold, color: colors.accentText },
  title: { flexShrink: 1, fontSize: typography.size.md, lineHeight: 20, fontWeight: typography.weight.bold, color: colors.textPrimary },
  detailTitle: { fontSize: typography.size.xxl, lineHeight: 30 },
  description: { fontSize: typography.size.md, lineHeight: 21, color: colors.textSecondary },
});
