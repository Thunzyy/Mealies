import AppIcon from './AppIcon';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { categoryLabel } from '../lib/categoryLabel';
import { type ThemeColors, useThemedStyles, useTheme, layout, corners, spacing, typography } from '../theme';
import { filterOptionName } from '../hooks/useRecipeFilterOptions';
import type { FilterOptionSets } from '../hooks/useRecipeFilterOptions';
import type { RecipeFilters } from '../hooks/useRecipes';
import { timeBucketLabel } from '../lib/timeEstimate';
import { NUTRITION_FILTERS, nutritionFilterCount } from '../lib/recipeNutritionFilter';

type FilterKey = Exclude<keyof RecipeFilters, 'matchAnyTag'>;
type ListFilterKey = 'tags' | 'categories' | 'tools' | 'foods';
// Categories already expose their selected state in the quick filter ribbon.
const KEYS: ListFilterKey[] = ['tags', 'tools', 'foods'];

interface Props {
  filters: RecipeFilters;
  options: FilterOptionSets;
  onRemove: (key: FilterKey, value: string) => void;
}

export default function ActiveFilterChips({ filters, options, onRemove }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const count = filters.tags.length + filters.tools.length + filters.foods.length
    + (filters.maxPrepMinutes ? 1 : 0) + (filters.maxCookMinutes ? 1 : 0) + (filters.maxTotalMinutes ? 1 : 0)
    + (filters.minRating ? 1 : 0) + nutritionFilterCount(filters);
  if (count === 0) return null;

  return (
    <View style={styles.bar}>
      <ScrollView showsVerticalScrollIndicator={false} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        {filters.maxTotalMinutes ? (
          <TouchableOpacity
            style={styles.chip}
            accessibilityRole="button" accessibilityHint={t("common.remove")}
            onPress={() => onRemove('maxTotalMinutes', '')}
          >
            <Text style={styles.chipText}>{t('time.totalLabel', { time: timeBucketLabel(filters.maxTotalMinutes) })}</Text>
            <AppIcon name="x" size={16} color={colors.textInverse} />
          </TouchableOpacity>
        ) : null}
        {filters.minRating ? (
          <TouchableOpacity
            style={styles.chip}
            accessibilityRole="button" accessibilityHint={t("common.remove")}
            accessibilityLabel={t('filterModal.minRatingStars', { count: filters.minRating })}
            onPress={() => onRemove('minRating', '')}
          >
            <AppIcon name="star" size={16} color={colors.textInverse} filled />
            <Text style={styles.chipText}>{t('filterModal.minRatingShort', { count: filters.minRating })}</Text>
            <AppIcon name="x" size={16} color={colors.textInverse} />
          </TouchableOpacity>
        ) : null}
        {filters.maxPrepMinutes ? (
          <TouchableOpacity
            style={styles.chip}
            accessibilityRole="button" accessibilityHint={t("common.remove")}
            onPress={() => onRemove('maxPrepMinutes', '')}
          >
            <Text style={styles.chipText}>{t('time.prepLabel', { time: timeBucketLabel(filters.maxPrepMinutes) })}</Text>
            <AppIcon name="x" size={16} color={colors.textInverse} />
          </TouchableOpacity>
        ) : null}
        {filters.maxCookMinutes ? (
          <TouchableOpacity
            style={styles.chip}
            accessibilityRole="button" accessibilityHint={t("common.remove")}
            onPress={() => onRemove('maxCookMinutes', '')}
          >
            <Text style={styles.chipText}>{t('time.cookLabel', { time: timeBucketLabel(filters.maxCookMinutes) })}</Text>
            <AppIcon name="x" size={16} color={colors.textInverse} />
          </TouchableOpacity>
        ) : null}
        {NUTRITION_FILTERS.map(filter => {
          const value = filters[filter.key];
          if (value == null) return null;
          return (
            <TouchableOpacity key={filter.key} style={styles.chip}
              accessibilityRole="button" accessibilityHint={t('common.remove')}
              onPress={() => onRemove(filter.key, '')}>
              <AppIcon name={filter.icon} size={16} color={colors.textInverse} />
              <Text style={styles.chipText}>{t(`nutritionFilter.${filter.label}`, { value })}</Text>
              <AppIcon name="x" size={16} color={colors.textInverse} />
            </TouchableOpacity>
          );
        })}
        {KEYS.flatMap(key =>
          filters[key].map(value => (
            <TouchableOpacity
              key={`${key}:${value}`}
              style={styles.chip}
              accessibilityRole="button" accessibilityHint={t("common.remove")}
              onPress={() => onRemove(key, value)}
            >
              <Text style={styles.chipText}>{key === 'categories' ? categoryLabel(filterOptionName(options, key, value), t) : filterOptionName(options, key, value)}</Text>
              <AppIcon name="x" size={16} color={colors.textInverse} />
            </TouchableOpacity>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  bar: { marginBottom: spacing.xs },
  scroll: { paddingHorizontal: layout.screenInset, gap: spacing.sm },
  chip: { minHeight: layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.primary, borderRadius: corners.pill, paddingHorizontal: spacing.md, paddingVertical: 12 },
  chipText: { fontSize: typography.size.sm, color: colors.textInverse, fontWeight: typography.weight.semibold },
});
