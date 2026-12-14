import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import { dayNutritionTotal, type NutrientTotal, type PlanningNutrient, type PlanningNutritionState } from '../lib/planningNutrition';
import { GOAL_RULES, goalStatus, hasNutritionGoals, type NutritionGoals } from '../lib/nutritionGoals';
import { spacing, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';
import AppIcon from './AppIcon';
import ProgressRing from './ProgressRing';

/** Formats Mealie's per-serving values; free text imported into Mealie is shown as written. */
export function usePlanningNutritionText() {
  const { t, i18n } = useTranslation();
  const amount = (value: number, unit: string) => `${new Intl.NumberFormat(i18n.language,
    { maximumFractionDigits: unit === 'kcal' ? 0 : 1 }).format(value)} ${unit}`;
  const shown = (item: PlanningNutrient) => item.amount == null ? item.text : amount(item.amount, item.unit);
  const label = (item: Pick<PlanningNutrient, 'label'>) => t(`recipeDetail.${item.label}`);
  return {
    amount,
    /** A meal planned as a double portion is spoken as such, never as "per serving". */
    spoken: (values: PlanningNutrient[], portions = 1) => t(portions === 2 ? 'mealPlan.nutritionEntryDouble' : 'mealPlan.nutritionEntry', {
      values: values.map(item => `${label(item)} ${shown(item)}`).join(', '),
    }),
    label,
  };
}

/** Each value with its nutrient's icon: flame, drumstick, wheat and droplet. */
export function PlanningEntryNutrition({ values }: { values: PlanningNutrient[] }) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const { amount } = usePlanningNutritionText();
  if (!values.length) return null;
  // The row's accessible label already reads these values, so the chips are hidden from screen readers.
  return <View style={styles.entry} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    {values.map(item => <View key={item.key} style={styles.chip}>
      <AppIcon name={item.icon} size={14} color={colors.accentIcon} />
      <Text style={styles.entryText}>{item.amount == null ? item.text : amount(item.amount, item.unit)}</Text>
    </View>)}
  </View>;
}

const GAUGE = 112;
const RING = 44;

/**
 * One serving of each planned dish. Without daily goals, one tile per nutrient. With goals, the
 * energy is a gauge of what remains (like the profile card) and each other value has a ring around
 * its icon; "sum / goal" stays written, so nothing relies on color, and the status is spoken only.
 * A partial sum is marked "≥" and is never drawn as reached.
 */
export function PlanningDayNutritionTotal({ states, goals, style }: { states: PlanningNutritionState[]; goals?: NutritionGoals; style?: StyleProp<ViewStyle> }) {
  const { t, i18n } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const { amount, label } = usePlanningNutritionText();
  const withGoals = goals && hasNutritionGoals(goals) ? goals : undefined;
  const total = dayNutritionTotal(states, { minEntries: withGoals ? 1 : 2 });
  if (!total) return null;
  const value = (item: NutrientTotal) => amount(item.amount, item.unit);
  const shown = (item: NutrientTotal) => item.complete ? value(item) : `≥ ${value(item)}`;
  const spoken = (item: NutrientTotal) => item.complete ? value(item) : t('mealPlan.nutritionAtLeast', { value: value(item) });
  const goalOf = (item: NutrientTotal) => {
    const target = withGoals?.targets[item.key];
    if (target == null || !withGoals) return undefined;
    const status = goalStatus(item, target, GOAL_RULES[withGoals.objective][item.key]);
    return { target, status, text: amount(target, item.unit),
      color: status === 'incomplete' ? colors.textDisabled : status === 'over' ? colors.warning : colors.primary };
  };
  const spokenLabel = (item: NutrientTotal) => {
    const goal = goalOf(item);
    return [`${t('mealPlan.nutritionDayTotal')} · ${label(item)} ${spoken(item)}`,
      goal ? t('mealPlan.goalSpoken', { goal: goal.text }) : '', goal ? t(`mealPlan.goalStatus.${goal.status}`) : ''].filter(Boolean).join(' · ');
  };

  if (!withGoals) return <View style={[styles.total, style]}>
    <View style={styles.grid}>
      {total.nutrients.map(item => <View key={item.key} style={styles.tile} accessible accessibilityLabel={spokenLabel(item)}>
        <AppIcon name={item.icon} size={20} color={colors.accentIcon} />
        <View style={styles.tileText}>
          <Text style={styles.value}>{shown(item)}</Text>
          <Text style={styles.caption}>{label(item)}</Text>
        </View>
      </View>)}
    </View>
  </View>;

  const energy = total.nutrients.find(item => item.key === 'calories');
  const energyGoal = energy ? goalOf(energy) : undefined;
  const rings = total.nutrients.filter(item => item !== energy || !energyGoal);
  const number = (value: number) => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 0 }).format(value);
  return <View style={[styles.total, styles.goals, style]}>
    {energy && energyGoal && (() => {
      const remaining = energyGoal.target - energy.amount;
      const over = remaining < 0;
      // With a partial sum the real remainder can only be smaller, and an excess only larger.
      const remainingText = `${energy.complete ? '' : over ? '≥ ' : '≤ '}${number(Math.abs(remaining))}`;
      return <View style={styles.energy} accessible accessibilityLabel={[spokenLabel(energy),
        t(over ? 'nutritionGoals.today.spokenOver' : 'nutritionGoals.today.spokenRemaining', { value: remainingText })].join(' · ')}>
        <ProgressRing size={GAUGE} stroke={9} span={0.75} ratio={energy.amount / energyGoal.target} color={energyGoal.color}>
          <Text style={styles.gaugeValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{remainingText}</Text>
          <Text style={styles.caption}>{t(over ? 'nutritionGoals.today.over' : 'nutritionGoals.today.remaining')}</Text>
        </ProgressRing>
        <Text style={styles.ringValue}>{energy.complete ? '' : '≥ '}{number(energy.amount)}<Text style={styles.goal}> / {energyGoal.text}</Text></Text>
      </View>;
    })()}
    <View style={styles.rings}>
      {rings.map(item => {
        const goal = goalOf(item);
        return <View key={item.key} style={styles.ringRow} accessible accessibilityLabel={spokenLabel(item)}>
          {goal ? <ProgressRing size={RING} stroke={4} ratio={item.amount / goal.target} color={goal.color}>
            <AppIcon name={item.icon} size={18} color={colors.accentIcon} />
          </ProgressRing> : <View style={styles.plainIcon}><AppIcon name={item.icon} size={18} color={colors.accentIcon} /></View>}
          <View style={styles.tileText}>
            <Text style={styles.ringValue}>{shown(item)}{goal ? <Text style={styles.goal}> / {goal.text}</Text> : null}</Text>
            <Text style={styles.caption}>{label(item)}</Text>
          </View>
        </View>;
      })}
    </View>
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  entry: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: 2 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  entryText: { flexShrink: 1, fontSize: typography.size.sm, lineHeight: 19, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  total: { gap: spacing.sm, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
  caption: { fontSize: typography.size.sm, lineHeight: 19, color: colors.textSecondary, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tile: { flexBasis: '47%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, paddingHorizontal: 12 },
  tileText: { flex: 1, minWidth: 0, gap: 2, alignItems: 'flex-start' },
  value: { fontSize: typography.size.lg, lineHeight: 24, fontWeight: typography.weight.bold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  goal: { fontSize: typography.size.sm, fontWeight: typography.weight.medium, color: colors.textSecondary },
  // With goals: the energy gauge on the left, one ringed icon per other value on the right; they stack when text is large.
  goals: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: spacing.md, rowGap: spacing.md },
  energy: { alignItems: 'center', gap: 4 },
  gaugeValue: { maxWidth: GAUGE - 30, fontSize: 24, lineHeight: 30, fontWeight: typography.weight.bold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  rings: { flexGrow: 1, flexBasis: 150, gap: spacing.sm },
  ringRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ringValue: { fontSize: typography.size.md, lineHeight: 22, fontWeight: typography.weight.bold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  plainIcon: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
});
