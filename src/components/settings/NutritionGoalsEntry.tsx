import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useNutritionGoals } from '../../hooks/useNutritionGoals';
import { useTodayPlannedNutrition } from '../../hooks/useTodayPlannedNutrition';
import { useWeightLog } from '../../hooks/useWeightLog';
import { weightSummary } from '../../lib/weightLog';
import { suggestGoals, targetDate } from '../../lib/goalCalculator';
import { hasNutritionGoals } from '../../lib/nutritionGoals';
import { layout, spacing, typography, useTheme, useThemedStyles, type ThemeColors } from '../../theme';
import AppCard from '../AppCard';
import AppIcon from '../AppIcon';
import NutritionGoalsToday from '../NutritionGoalsToday';
import NutritionGoalsSettings from './NutritionGoalsSettings';
import WeightTrackingPage from './WeightTrackingPage';

/** Profile → Nutrition goals: today's goals at a glance, or an invitation to set them; opens the goals page. */
export default function NutritionGoalsEntry({ focused }: { focused: boolean }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { goals, loaded } = useNutritionGoals();
  const [open, setOpen] = useState(false);
  const [weightOpen, setWeightOpen] = useState(false);
  const { entries } = useWeightLog();
  const weighed = weightSummary(entries, goals.objective !== 'maintain' ? goals.targetWeightKg : undefined);
  const kg = (value: number) => `${new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(value)} kg`;
  const pace = weighed?.weeklyChange;
  const weightLine = weighed
    ? [t('weightLog.trendShort', { value: kg(weighed.trend) }),
      pace != null ? t('weightLog.perWeek', { value: `${pace > 0 ? '+' : pace < 0 ? '−' : '±'}${kg(Math.abs(pace))}` }) : '',
      weighed.progress != null ? t('weightLog.progressShort', { value: Math.round(weighed.progress * 100) }) : ''].filter(Boolean).join(' · ')
    : t('weightLog.firstHint');
  const set = hasNutritionGoals(goals);
  const today = useTodayPlannedNutrition(set, focused);
  const objective = t(`nutritionGoals.objectives.${goals.objective}`);
  // The arrival date counts from the day the goals were saved.
  const plan = suggestGoals({ objective: goals.objective, body: goals.body, targetWeightKg: goals.targetWeightKg, rate: goals.rate });
  const since = goals.savedOn ? new Date(`${goals.savedOn}T12:00:00`) : new Date();
  const weight = goals.body.weightKg != null ? {
    current: goals.body.weightKg, target: goals.objective === 'maintain' ? undefined : goals.targetWeightKg,
    weeks: plan?.weeks, arrival: plan?.weeks != null ? targetDate(plan.weeks, since) : undefined,
    startedOn: entries[0] ? new Date(`${entries[0].date}T12:00:00`) : since,
  } : undefined;
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.heading}>{t('nutritionGoals.title')}</Text>
    <Pressable accessibilityRole="button" disabled={!loaded} onPress={() => setOpen(true)}
      accessibilityLabel={set ? `${t('nutritionGoals.title')} · ${objective}` : t('nutritionGoals.setUp')}
      accessibilityHint={t(set ? 'nutritionGoals.editHint' : 'nutritionGoals.setUpHint')}
      style={({ pressed }) => pressed && styles.pressed}>
      <AppCard style={styles.card}>
        {set ? <>
          <View style={styles.row}>
            <Text style={styles.objective}>{objective}</Text>
            <View style={styles.edit}><Text style={styles.editText}>{t('nutritionGoals.edit')}</Text><AppIcon name="chevron-right" size={18} color={colors.accentIcon} /></View>
          </View>
          <NutritionGoalsToday targets={goals.targets} today={today} weight={weight} />
        </> : <View style={styles.row}>
          <View style={styles.badge}><AppIcon name="target" size={24} color={colors.accentIcon} /></View>
          <View style={styles.copy}>
            <Text style={styles.objective}>{t('nutritionGoals.setUp')}</Text>
            <Text style={styles.note}>{t('nutritionGoals.setUpHint')}</Text>
          </View>
          <AppIcon name="chevron-right" size={20} />
        </View>}
      </AppCard>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={`${t('weightLog.title')}, ${weightLine}`} accessibilityHint={t('weightLog.openHint')}
      onPress={() => setWeightOpen(true)} style={({ pressed }) => pressed && styles.pressed}>
      <AppCard style={styles.card}>
        <View style={styles.row}>
          <View style={styles.badge}><AppIcon name="scale" size={24} color={colors.accentIcon} /></View>
          <View style={styles.copy}>
            <Text style={styles.objective}>{t('weightLog.title')}</Text>
            <Text style={styles.note}>{weightLine}</Text>
          </View>
          <AppIcon name="chevron-right" size={20} />
        </View>
      </AppCard>
    </Pressable>
    {open && focused && <NutritionGoalsSettings onClose={() => setOpen(false)} />}
    {weightOpen && focused && <WeightTrackingPage onClose={() => setWeightOpen(false)} />}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  section: { gap: layout.cardGap },
  heading: { paddingHorizontal: spacing.sm, color: colors.textSecondary, fontSize: typography.size.sm, fontWeight: typography.weight.semibold },
  card: { gap: spacing.sm, backgroundColor: colors.sand, borderRadius: 22, boxShadow: 'none' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44 },
  objective: { flex: 1, color: colors.textPrimary, fontSize: typography.size.lg, fontWeight: typography.weight.semibold },
  edit: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  editText: { color: colors.accentText, fontSize: typography.size.sm, fontWeight: typography.weight.semibold },
  // The icon alone, without a tinted disc behind it.
  badge: { width: 32, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  note: { color: colors.textSecondary, fontSize: typography.size.sm, lineHeight: 20 },
  pressed: { opacity: 0.8 },
});
