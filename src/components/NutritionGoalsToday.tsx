import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import type { TodayPlannedNutrition } from '../hooks/useTodayPlannedNutrition';
import type { GoalTargets } from '../lib/nutritionGoals';
import type { PlanningNutrientKey } from '../lib/planningNutrition';
import { spacing, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';
import AppIcon from './AppIcon';
import ProgressRing from './ProgressRing';

const RING = 128;
const STROKE = 10;
// The gauge opens at the bottom: three quarters of a circle.
const SPAN = 0.75;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MACRO_RING = 52;
// The same icons as the planning rings: wheat, drumstick and droplet.
const MACROS: { key: Exclude<PlanningNutrientKey, 'calories'>; label: string; icon: 'wheat' | 'drumstick' | 'droplet' }[] = [
  { key: 'carbohydrateContent', label: 'recipeDetail.nutrCarbs', icon: 'wheat' },
  { key: 'proteinContent', label: 'recipeDetail.nutrProtein', icon: 'drumstick' },
  { key: 'fatContent', label: 'recipeDetail.nutrFat', icon: 'droplet' },
];

interface Props {
  targets: GoalTargets;
  today: TodayPlannedNutrition;
  /** `weeks` is what remains from the current weight; `startedOn` is the first weigh-in of the path. */
  weight?: { current: number; target?: number; weeks?: number; arrival?: Date; startedOn?: Date };
}

/**
 * Profile → Nutrition goals: what today's planning brings against the daily goals. A dish without
 * values is never read as zero: a partial sum shows "≥" and the remainder "≤".
 */
export default function NutritionGoalsToday({ targets, today, weight }: Props) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const number = (value: number, digits = 0) => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: digits }).format(value);
  const ready = today.status === 'ready';
  // Nothing planned today is a real zero; planned dishes without any value are unknown.
  const planned = (key: PlanningNutrientKey) => {
    if (!ready) return undefined;
    const total = today.total?.nutrients.find(item => item.key === key);
    if (total) return { amount: total.amount, complete: total.complete };
    return today.entries === 0 ? { amount: 0, complete: true } : undefined;
  };
  const energy = planned('calories');
  const goal = targets.calories;
  const remaining = energy && goal != null ? goal - energy.amount : undefined;
  const over = remaining != null && remaining < 0;
  const ratio = energy && goal ? Math.min(1, energy.amount / goal) : 0;
  const dash = (value: string | undefined) => value ?? '–';
  const plannedText = energy ? `${energy.complete ? '' : '≥ '}${number(energy.amount)}` : undefined;
  // With a partial sum the real remainder can only be smaller, and an excess only larger.
  const remainingText = remaining != null ? `${energy?.complete ? '' : over ? '≥ ' : '≤ '}${number(Math.abs(remaining))}` : undefined;

  const radius = (RING - STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  const arc = circumference * SPAN;
  const macros = MACROS.filter(item => targets[item.key] != null);
  const path = weight?.target != null && weight.target !== weight.current
    ? t('nutritionGoals.summary.path', { from: number(weight.current, 1), to: number(weight.target, 1) }) : undefined;
  // Weeks already walked since the first weigh-in plus the weeks still needed from today's weight.
  const elapsed = weight?.weeks != null && weight.startedOn
    ? Math.max(0, Math.floor((Date.now() - weight.startedOn.getTime()) / WEEK_MS)) : 0;
  const totalWeeks = path && weight?.weeks != null && weight.weeks > 0 ? elapsed + weight.weeks : undefined;
  const week = totalWeeks != null ? Math.min(elapsed + 1, totalWeeks) : undefined;
  const arrivalDate = totalWeeks != null && weight?.arrival
    ? weight.arrival.toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }) : undefined;
  const weekText = totalWeeks != null ? t('nutritionGoals.today.week', { week, count: totalWeeks }) : undefined;
  const spoken = [
    goal != null ? t('nutritionGoals.today.spoken', { planned: dash(plannedText), goal: number(goal) }) : '',
    remaining != null ? t(over ? 'nutritionGoals.today.spokenOver' : 'nutritionGoals.today.spokenRemaining', { value: dash(remainingText) }) : '',
    ...macros.map(item => t('nutritionGoals.today.spokenMacro', { label: t(item.label), planned: dash(planned(item.key) ? number(planned(item.key)!.amount) : undefined), goal: number(targets[item.key]!) })),
    path, weekText, arrivalDate,
  ].filter(Boolean).join('. ');

  return <View style={styles.box} accessible accessibilityLabel={spoken}>
    {goal != null && <View style={styles.energy}>
      <View style={styles.side}>
        <Text style={styles.sideValue}>{dash(plannedText)}</Text>
        <Text style={styles.caption}>{t('nutritionGoals.today.planned')}</Text>
      </View>
      <View style={styles.ring}>
        <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
          <Circle cx={RING / 2} cy={RING / 2} r={radius} stroke={colors.border} strokeWidth={STROKE} fill="none"
            strokeLinecap="round" strokeDasharray={`${arc} ${circumference}`} transform={`rotate(135 ${RING / 2} ${RING / 2})`} />
          {ratio > 0 && <Circle cx={RING / 2} cy={RING / 2} r={radius} stroke={colors.primary} strokeWidth={STROKE} fill="none"
            strokeLinecap="round" strokeDasharray={`${arc * ratio} ${circumference}`} transform={`rotate(135 ${RING / 2} ${RING / 2})`} />}
        </Svg>
        <AppIcon name="flame" size={20} color={colors.accentIcon} />
        <Text style={styles.ringValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{dash(remainingText)}</Text>
        <Text style={styles.caption}>{t(over ? 'nutritionGoals.today.over' : 'nutritionGoals.today.remaining')}</Text>
      </View>
      <View style={styles.side}>
        <Text style={styles.sideValue}>{number(goal)}</Text>
        <Text style={styles.caption}>{t('nutritionGoals.today.goal')}</Text>
      </View>
    </View>}
    {macros.length > 0 && <View style={styles.macros}>
      {macros.map(item => {
        const value = planned(item.key);
        const target = targets[item.key]!;
        // A partial sum is drawn grey, never as progress toward the goal.
        return <View key={item.key} style={styles.macro}>
          <ProgressRing size={MACRO_RING} stroke={5} ratio={(value?.amount ?? 0) / target}
            color={value && !value.complete ? colors.textDisabled : colors.primary}>
            <AppIcon name={item.icon} size={20} color={colors.accentIcon} />
          </ProgressRing>
          <Text style={styles.macroLabel} numberOfLines={1}>{t(item.label)}</Text>
          <Text style={styles.macroValue} numberOfLines={1}>
            {value ? `${value.complete ? '' : '≥ '}${number(value.amount)}` : '–'} / {number(target)} g
          </Text>
        </View>;
      })}
    </View>}
    {path && <View style={styles.path}>
      <View style={styles.pathRow}>
        <AppIcon name={weight?.target != null && weight.target > weight.current ? 'trending-up' : 'trending-down'} size={18} color={colors.accentIcon} />
        <Text style={styles.pathText}>{path}</Text>
      </View>
      {totalWeeks != null && <>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.min(1, elapsed / totalWeeks) * 100}%` }]} />
        </View>
        <View style={styles.weekRow}>
          <Text style={styles.caption}>{weekText}</Text>
          {arrivalDate && <Text style={styles.caption}>{arrivalDate}</Text>}
        </View>
      </>}
    </View>}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  box: { gap: spacing.md },
  energy: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  side: { flex: 1, minWidth: 0, alignItems: 'center', gap: 2 },
  sideValue: { fontSize: typography.size.lg, fontWeight: typography.weight.bold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  ring: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  // Stays inside the gauge: a long value shrinks instead of crossing the arc.
  ringValue: { maxWidth: RING - STROKE * 2 - 8, fontSize: 30, lineHeight: 36, fontWeight: typography.weight.bold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  caption: { fontSize: typography.size.sm, color: colors.textSecondary, textAlign: 'center' },
  macros: { flexDirection: 'row', gap: spacing.md },
  macro: { flex: 1, minWidth: 0, alignItems: 'center', gap: 6 },
  macroLabel: { fontSize: typography.size.sm, color: colors.textSecondary },
  track: { alignSelf: 'stretch', height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3, backgroundColor: colors.primary },
  macroValue: { fontSize: typography.size.sm, fontWeight: typography.weight.semibold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  path: { gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  pathRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  pathText: { flex: 1, minWidth: 0, fontSize: typography.size.md, fontWeight: typography.weight.semibold, color: colors.textPrimary },
  // The weeks of the path: where the user stands on the left, the expected arrival on the right.
  weekRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm },
});
