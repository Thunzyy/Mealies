import type { ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import ActionButton from './ActionButton';
import AppIcon from './AppIcon';
import { Checkmark } from './controls/Checkmark';
import MealLabel from './MealLabel';
import { PillButton } from './controls/PillButton';
import PlanningRecipeThumbnail from './PlanningRecipeThumbnail';
import { PlanningDayNutritionTotal, PlanningEntryNutrition, usePlanningNutritionText } from './PlanningNutrition';
import { planningNutrients, type PlanningNutritionState } from '../lib/planningNutrition';
import { isUnassignedMeal, MEAL_DESTINATIONS, type MealDestination } from '../lib/mealPlanPresentation';
import type { MealReminderType } from '../lib/notifications/preferences';
import type { NutritionGoals } from '../lib/nutritionGoals';
import { corners, groupedRow, layout, spacing, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';
import type { MealPlanEntry, RecipeSummary } from '../types';

interface Props {
  entries: MealPlanEntry[];
  compact: boolean;
  fullDate: string;
  serverUrl: string;
  token: string;
  onAdd: (type: MealDestination) => void;
  onEntryPress: (entry: MealPlanEntry) => void;
  entryActions?: (entry: MealPlanEntry) => ReactNode;
  picker?: { recipe: Pick<RecipeSummary, 'id' | 'name' | 'image'>; destination: MealDestination | null; replacementId?: number; busy: boolean };
  /** Hours chosen on this phone for the main meals, shown beside their label. */
  mealHours?: Partial<Record<MealDestination, string>>;
  /** Opens the meal hours editor on the meal whose shown hour was tapped, near the tapped point. */
  onEditHours?: (meal: MealReminderType) => void;
  /** Mealie's per-serving nutrition of each entry; given only in the expanded planning view. */
  nutrition?: (entry: MealPlanEntry) => PlanningNutritionState;
  /** Daily goals the day total is compared with. */
  goals?: NutritionGoals;
  /** Portions kept on this phone for an entry (the random week's double portions); one when absent. */
  portionsOf?: (entry: MealPlanEntry) => number;
}

export default function PlanningDayMeals({ entries, compact, fullDate, serverUrl, token, onAdd, onEntryPress, entryActions, picker, mealHours, onEditHours, nutrition, goals, portionsOf }: Props) {
  const { t } = useTranslation();
  const nutritionText = usePlanningNutritionText();
  const showNutrition = Boolean(nutrition && !compact && !picker);
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const types = MEAL_DESTINATIONS.filter(type => type !== 'snack' || entries.some(entry => entry.entryType === 'snack'));
  const unassigned = entries.filter(isUnassignedMeal);

  const renderPreview = (type: string, meal: string, onPress: () => void, replacedName?: string) => {
    if (!picker) return null;
    const { recipe, busy } = picker;
    const caption = replacedName ? t('recipePlan.insteadOf', { name: replacedName }) : undefined;
    const label = [meal, recipe.name, caption].filter(Boolean).join(' · ');
    return <TouchableOpacity accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ selected: true, disabled: busy }} disabled={busy} onPress={onPress} style={[styles.pickerRow, styles.preview]}>
      <PlanningRecipeThumbnail recipe={recipe} compact serverUrl={serverUrl} token={token} />
      <View style={styles.entryText}>
        <MealLabel type={type} label={meal} style={styles.mealType} iconColor={colors.textSecondary} iconSize={14} />
        <Text style={[styles.name, styles.compactName]}>{recipe.name}</Text>
        {caption && <Text style={styles.caption}>{caption}</Text>}
      </View>
      <Checkmark />
    </TouchableOpacity>;
  };

  const renderEntry = (entry: MealPlanEntry, last: boolean, mealLabel?: string) => {
    const name = entry.recipe?.name || entry.title || entry.text || t('mealPlan.untitled');
    const meal = t(`mealPlan.mealTypes.${entry.entryType}`);
    if (picker?.replacementId === entry.id) {
      return <View key={entry.id}>{renderPreview(entry.entryType, meal, () => onEntryPress(entry), name)}</View>;
    }
    const recipeId = entry.recipeId ?? entry.recipe?.id;
    const same = Boolean(picker && recipeId === picker.recipe.id);
    const interactive = picker ? Boolean(recipeId && !same) : Boolean(entry.recipe);
    const status = same ? t('recipePlan.alreadyPlanned') : undefined;
    const state = showNutrition ? nutrition?.(entry) : undefined;
    const nutrients = state?.status === 'ready' ? planningNutrients(state.nutrition) : [];
    const doubled = (portionsOf?.(entry) ?? 1) === 2;
    const named = doubled ? `${name} · ${t('mealPlan.doublePortion')}` : name;
    const label = picker ? [meal, named, status].filter(Boolean).join(' · ')
      : interactive ? t('mealPlan.openRecipe', { name: named }) : named;
    return <View key={entry.id} style={[styles.entry, compact && styles.compactEntry, last && styles.last]}>
      <TouchableOpacity accessibilityRole={interactive ? 'button' : 'text'} accessibilityLabel={label}
        accessibilityValue={nutrients.length ? { text: nutritionText.spoken(nutrients, doubled ? 2 : 1) } : undefined}
        accessibilityHint={picker && interactive ? t('recipePlan.replaceHint') : mealLabel}
        accessibilityState={{ selected: picker ? false : undefined, disabled: !interactive || picker?.busy }}
        disabled={!interactive || picker?.busy}
        style={[styles.link, compact && styles.compactLink, picker && styles.pickerRow]}
        onPress={() => { if (interactive && !picker?.busy) onEntryPress(entry); }}>
        <PlanningRecipeThumbnail recipe={entry.recipe} compact={compact} serverUrl={serverUrl} token={token} />
        <View style={styles.entryText}>
          {mealLabel && <MealLabel type={entry.entryType} label={mealLabel} style={styles.mealType} iconColor={colors.textSecondary} iconSize={14} />}
          <Text style={[styles.name, compact && styles.compactName]}>{name}{doubled ? <Text style={styles.portions}>{'  ×2'}</Text> : null}</Text>
          {status && <Text style={styles.caption}>{status}</Text>}
          {nutrients.length > 0 && <PlanningEntryNutrition values={nutrients} />}
        </View>
        {interactive && picker && <AppIcon name="pencil" size={16} />}
      </TouchableOpacity>
      {entryActions?.(entry)}
    </View>;
  };

  const newSnack = picker?.destination === 'snack';
  return <>
    <View>
      {types.map((type, index) => {
        const items = entries.filter(entry => entry.entryType === type);
        const meal = t(`mealPlan.mealTypes.${type}`);
        const label = type === 'snack' ? t('mealPlan.snacks') : meal;
        const hour = mealHours?.[type];
        const reminder: MealReminderType | undefined = type === 'breakfast' || type === 'lunch' || type === 'dinner' || type === 'snack' ? type : undefined;
        const hourLabel = hour ? `${label} · ${hour}` : label;
        const title = hour ? <View style={styles.title}>
          <MealLabel type={type} label={label} style={styles.mealType} iconColor={colors.textSecondary} iconSize={14} />
          {onEditHours && reminder ? <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('mealPlan.editMealHour', { meal, time: hour })}
            onPress={() => onEditHours(reminder)} style={styles.hourButton}>
            <AppIcon name="clock" size={14} color={colors.textSecondary} />
            <Text style={styles.hour}>{hour}</Text>
          </TouchableOpacity> : <Text style={styles.hour}>{hour}</Text>}
        </View> : <MealLabel type={type} label={label} style={styles.mealType} iconColor={colors.textSecondary} iconSize={14} />;
        const add = `${type === 'snack' ? t('mealPlan.addSnack') : t('mealPlan.addToMeal', { meal })} · ${fullDate}`;
        if (!items.length && picker?.destination === type) {
          return <View key={type} style={[styles.section, styles.compactSection, index === types.length - 1 && styles.last]}>
            {renderPreview(type, meal, () => onAdd(type))}
          </View>;
        }
        return <View key={type} style={[styles.section, compact && styles.compactSection, index === types.length - 1 && styles.last]}>
          {picker && !items.length ? <TouchableOpacity accessibilityRole="button" accessibilityLabel={meal}
            accessibilityState={{ selected: false, disabled: picker.busy }} disabled={picker.busy} onPress={() => onAdd(type)}
            style={[styles.header, styles.pickerRow]}>
            <MealLabel type={type} label={label} style={styles.mealType} iconColor={colors.textSecondary} iconSize={14} />
            <AppIcon name="plus" size={21} />
          </TouchableOpacity> : (!compact || !items.length) && <View style={styles.header}>
            {title}
            {(type === 'snack' || !items.length) && <ActionButton label={add} icon="plus" compact appearance="plain" onPress={() => onAdd(type)} />}
          </View>}
          {items.map((entry, i) => renderEntry(entry, i === items.length - 1, compact ? hourLabel : undefined))}
          {!compact && !items.length && !picker && <TouchableOpacity accessibilityRole="button" accessibilityLabel={add} style={styles.empty} onPress={() => onAdd(type)}>
            <Text style={styles.caption}>{t('mealPlan.tapToAdd')}</Text>
          </TouchableOpacity>}
        </View>;
      })}
    </View>
    {newSnack ? renderPreview('snack', t('mealPlan.mealTypes.snack'), () => onAdd('snack'))
      : <View style={styles.snackRow}>
        <PillButton label={t('mealPlan.addSnack')} icon="cookie" centred accessibilityLabel={picker ? t('mealPlan.addSnack') : `${t('mealPlan.addSnack')} · ${fullDate}`}
          disabled={picker?.busy} onPress={() => onAdd('snack')} />
      </View>}
    {unassigned.length > 0 && <View style={styles.unassigned}>
      <Text accessibilityRole="header" style={styles.mealType}>{t('mealPlan.unassignedTitle')}</Text>
      {!compact && <Text style={styles.caption}>{t('mealPlan.unassignedHint')}</Text>}
      {unassigned.map((entry, i) => renderEntry(entry, i === unassigned.length - 1, picker ? t(`mealPlan.mealTypes.${entry.entryType}`) : undefined))}
    </View>}
    {showNutrition && nutrition && <PlanningDayNutritionTotal states={entries.map(nutrition)} goals={goals} />}
  </>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  section: { ...groupedRow(colors), paddingVertical: 12, gap: spacing.xs },
  compactSection: { paddingVertical: spacing.xs, gap: 0 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  title: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  hourButton: { minHeight: layout.touchTarget, minWidth: layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: spacing.xs },
  hour: { fontSize: typography.size.sm, lineHeight: 19, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  // Norish's slot label: muted, 13 pt semibold, beside a 14 pt muted glyph.
  mealType: { flexShrink: 1, fontSize: 13, lineHeight: 18, fontWeight: typography.weight.semibold, color: colors.textSecondary },
  empty: { minHeight: layout.touchTarget, justifyContent: 'center', paddingHorizontal: spacing.sm },
  pickerRow: { minHeight: layout.touchTarget, paddingHorizontal: spacing.sm, gap: spacing.sm,
    borderWidth: 2, borderColor: 'transparent', borderRadius: corners.field },
  caption: { color: colors.textSecondary, fontSize: typography.size.sm, lineHeight: 19 },
  entry: { ...groupedRow(colors), flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
  compactEntry: { paddingVertical: 0 },
  last: { borderBottomWidth: 0 },
  link: { flex: 1, minWidth: 120, minHeight: layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  compactLink: { paddingVertical: spacing.xs },
  entryText: { flex: 1, gap: 2 },
  name: { fontSize: typography.size.md, lineHeight: 22, fontWeight: typography.weight.medium, color: colors.textPrimary },
  compactName: { fontSize: typography.size.sm, lineHeight: 19 },
  portions: { fontWeight: typography.weight.semibold, color: colors.accentText },
  preview: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm,
    borderColor: colors.outline, backgroundColor: colors.primaryLight },
  // Norish's body pill, centred under the meals.
  snackRow: { alignItems: 'center', paddingVertical: 12 },
  unassigned: { gap: spacing.sm, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
});
