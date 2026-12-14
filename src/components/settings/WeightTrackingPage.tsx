import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useNutritionGoals } from '../../hooks/useNutritionGoals';
import { useWeightLog } from '../../hooks/useWeightLog';
import { AppAlert } from '../../lib/appAlert';
import { formatCivilDate } from '../../lib/civilDate';
import { BODY_LIMITS, targetDate } from '../../lib/goalCalculator';
import { addCalendarDays } from '../../lib/mealPlanCalendar';
import { goalsWithWeight, parseGoalInput } from '../../lib/nutritionGoals';
import { recentWeighIns, weightSummary, weightTrend, withWeighIn, withoutWeighIn } from '../../lib/weightLog';
import { corners, layout, spacing, typography, useTheme, useThemedStyles, type ThemeColors } from '../../theme';
import ActionButton from '../ActionButton';
import AppCard from '../AppCard';
import AppIcon from '../AppIcon';
import FormDialog from '../FormDialog';
import FormField from '../FormField';
import WeightChart from '../WeightChart';

const RANGES = [30, 90, undefined] as const;
const HISTORY_STEP = 20;
const BACKDATE_DAYS = 60;

/**
 * Profile → Weight: weigh-ins on this phone, their smoothed trend, the real weekly pace and the way
 * to the target weight. A weigh-in of today updates the goals' weight, and their computed daily values.
 */
export default function WeightTrackingPage({ onClose, onBack }: { onClose: () => void; onBack?: () => void }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { entries, update } = useWeightLog();
  const { goals, loaded: goalsLoaded, save: saveGoals } = useNutritionGoals();
  const today = formatCivilDate(new Date());
  const [draft, setDraft] = useState('');
  const [date, setDate] = useState(today);
  const [saving, setSaving] = useState(false);
  const [range, setRange] = useState<typeof RANGES[number]>(90);
  const [shown, setShown] = useState(HISTORY_STEP);
  const [historyOpen, setHistoryOpen] = useState(false);
  const target = goals.objective !== 'maintain' ? goals.targetWeightKg : undefined;
  const summary = weightSummary(entries, target);
  const points = weightTrend(entries);
  const visible = recentWeighIns(points, range);
  const parsed = parseGoalInput(draft);
  const valid = parsed.value != null && parsed.value >= BODY_LIMITS.weightKg.min && parsed.value <= BODY_LIMITS.weightKg.max;
  const kg = (value: number, digits = 1) => `${new Intl.NumberFormat(i18n.language, { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value)} kg`;
  const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : '±'}${kg(Math.abs(value))}`;
  const civil = (value: string) => new Date(`${value}T12:00:00`);
  const dayLabel = (value: string, long = false) => value === today ? t('weightLog.today')
    : civil(value).toLocaleDateString(i18n.language, long ? { weekday: 'long', day: 'numeric', month: 'long' } : { day: 'numeric', month: 'short' });
  const earliest = formatCivilDate(addCalendarDays(new Date(), -BACKDATE_DAYS));
  const shiftDate = (days: number) => {
    const next = formatCivilDate(addCalendarDays(civil(date), days));
    if (next <= today && next >= earliest) setDate(next);
  };

  const add = async () => {
    if (!valid || saving) return;
    setSaving(true);
    const entry = { date, kg: parsed.value! };
    const stored = await update(previous => withWeighIn(previous, entry));
    if (stored) {
      // The goals follow the trend only for the newest weigh-in, never for a back-dated one.
      const next = withWeighIn(entries, entry);
      const trend = weightSummary(next)?.trend;
      if (goalsLoaded && trend != null && next.at(-1)?.date === entry.date) await saveGoals(goalsWithWeight(goals, trend));
      setDraft(''); setDate(today);
    } else AppAlert.alert(t('common.error'), t('settings.preferencesSaveError'));
    setSaving(false);
  };
  const remove = (value: string) => AppAlert.alert(t('weightLog.removeTitle'), t('weightLog.removePrompt', { date: dayLabel(value, true) }), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('weightLog.remove'), style: 'destructive', onPress: () => {
      void update(previous => withoutWeighIn(previous, value)).then(ok => { if (!ok) AppAlert.alert(t('common.error'), t('settings.preferencesSaveError')); });
    } },
  ]);

  const pace = summary?.weeklyChange;
  const arrival = summary?.weeksLeft != null ? targetDate(summary.weeksLeft) : undefined;
  const history = [...points].reverse();
  return <FormDialog visible page title={t('weightLog.title')} busy={saving} onClose={onClose} onBack={onBack}>
    {/* The chart comes first: the trend, its pace and the way to the target sit with it. */}
    {summary && <AppCard style={styles.card}>
      <View style={styles.heroTop} accessible accessibilityLabel={[
        t('weightLog.trendSpoken', { value: kg(summary.trend) }),
        t('weightLog.lastSpoken', { value: kg(summary.latest.kg), date: dayLabel(summary.latest.date, true) }),
        pace != null ? t('weightLog.paceSpoken', { value: signed(pace) }) : '',
      ].filter(Boolean).join('. ')}>
        <View style={styles.flex}>
          <Text style={styles.heroValue}>{kg(summary.trend)}</Text>
          <Text style={styles.note}>{t('weightLog.trend')}</Text>
        </View>
        {pace != null && <View style={styles.pace}>
          <AppIcon name={pace > 0.02 ? 'trending-up' : pace < -0.02 ? 'trending-down' : 'repeat'} size={18} color={colors.accentIcon} />
          <Text style={styles.paceText}>{t('weightLog.perWeek', { value: signed(pace) })}</Text>
        </View>}
      </View>
      <View style={styles.rangeRow}>
        {RANGES.map(value => <Pressable key={String(value)} accessibilityRole="radio" accessibilityState={{ checked: range === value }}
          accessibilityLabel={value ? t('weightLog.lastDays', { count: value }) : t('weightLog.all')} onPress={() => setRange(value)}
          style={[styles.range, range === value && styles.rangeSelected]}>
          <Text style={[styles.rangeText, range === value && styles.rangeTextSelected]}>{value ? t('weightLog.days', { count: value }) : t('weightLog.all')}</Text>
        </Pressable>)}
      </View>
      <WeightChart points={visible} targetKg={target} formatKg={value => kg(value, 1)} formatDate={value => dayLabel(value)}
        accessibilityLabel={t('weightLog.chartSpoken', { count: visible.length, from: kg(visible[0].kg), to: kg(visible.at(-1)!.trend) })} />
      <View style={styles.legend} importantForAccessibility="no-hide-descendants">
        <View style={[styles.legendLine, { backgroundColor: colors.primary }]} /><Text style={styles.note}>{t('weightLog.trend')}</Text>
        <View style={[styles.legendDot, { backgroundColor: colors.textDisabled }]} /><Text style={styles.note}>{t('weightLog.weighIns')}</Text>
        {target != null && <><View style={[styles.legendLine, styles.legendDashed]} /><Text style={styles.note}>{t('weightLog.target')}</Text></>}
      </View>
      {summary.progress != null && target != null && <View style={styles.progress}>
        <View style={styles.progressRow}>
          <Text style={styles.label}>{kg(summary.start.kg)} → {kg(target)}</Text>
          <Text style={styles.label}>{Math.round(summary.progress * 100)} %</Text>
        </View>
        <View style={styles.track} importantForAccessibility="no-hide-descendants">
          <View style={[styles.fill, { width: `${summary.progress * 100}%` }]} />
        </View>
        {arrival && summary.weeksLeft != null && <Text style={styles.note}>{t('weightLog.arrival', { count: summary.weeksLeft,
          date: arrival.toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }) })}</Text>}
      </View>}
    </AppCard>}

    <AppCard style={styles.card}>
      <Text accessibilityRole="header" style={styles.heading}>{t('weightLog.add')}</Text>
      <FormField label={t('weightLog.weight')} value={draft} onChangeText={setDraft} keyboardType="decimal-pad"
        isInvalid={draft.trim() !== '' && !valid} isDisabled={saving} placeholder={summary ? String(summary.latest.kg).replace('.', ',') : '75'} />
      <View style={styles.dateRow}>
        <ActionButton compact appearance="plain" icon="chevron-left" label={t('weightLog.previousDay')} disabled={saving || date <= earliest} onPress={() => shiftDate(-1)} />
        <Text style={styles.dateText} accessibilityLiveRegion="polite">{dayLabel(date, true)}</Text>
        <ActionButton compact appearance="plain" icon="chevron-right" label={t('weightLog.nextDay')} disabled={saving || date >= today} onPress={() => shiftDate(1)} />
      </View>
      <ActionButton primary label={t('weightLog.save')} loading={saving} disabled={!valid} onPress={() => { void add(); }} />
    </AppCard>

    {history.length > 0 && <AppCard variant="grouped">
      {/* Folded by default: the chart already shows the weigh-ins. */}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: historyOpen }} accessibilityLabel={`${t('weightLog.history')}, ${history.length}`}
        onPress={() => setHistoryOpen(open => !open)} style={({ pressed }) => [styles.historyHeader, pressed && styles.pressed]}>
        <Text accessibilityRole="header" style={[styles.heading, styles.flex]}>{t('weightLog.history')}</Text>
        <Text style={styles.note}>{history.length}</Text>
        <AppIcon name={historyOpen ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textSecondary} />
      </Pressable>
      {historyOpen && history.slice(0, shown).map((point, index) => {
        const previous = history[index + 1];
        const delta = previous ? point.kg - previous.kg : undefined;
        return <View key={point.date} style={styles.historyRow}>
          <View style={styles.flex} accessible accessibilityLabel={[dayLabel(point.date, true), kg(point.kg), delta != null ? signed(delta) : ''].filter(Boolean).join(', ')}>
            <Text style={styles.historyDate}>{dayLabel(point.date, true)}</Text>
            {delta != null && <Text style={styles.note}>{signed(delta)}</Text>}
          </View>
          <Text style={styles.historyValue}>{kg(point.kg)}</Text>
          <ActionButton compact appearance="plain" tone="danger" icon="trash" label={t('weightLog.removeOne', { date: dayLabel(point.date, true) })}
            disabled={saving} onPress={() => remove(point.date)} />
        </View>;
      })}
      {historyOpen && history.length > shown && <ActionButton appearance="row" label={t('weightLog.more')} onPress={() => setShown(count => count + HISTORY_STEP)} />}
    </AppCard>}
  </FormDialog>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  heroValue: { fontSize: 34, lineHeight: 40, fontWeight: typography.weight.bold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  pace: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: corners.pill, backgroundColor: colors.primaryLight },
  paceText: { fontSize: typography.size.sm, fontWeight: typography.weight.semibold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  progress: { gap: 6, marginTop: spacing.xs },
  progressRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: colors.primary },
  card: { gap: spacing.sm },
  heading: { color: colors.textPrimary, fontSize: typography.size.lg, fontWeight: typography.weight.semibold },
  historyHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: layout.touchTarget + 8, paddingHorizontal: layout.cardPadding },
  pressed: { opacity: 0.7 },
  label: { color: colors.textPrimary, fontSize: typography.size.sm, fontWeight: typography.weight.semibold, fontVariant: ['tabular-nums'] },
  note: { color: colors.textSecondary, fontSize: typography.size.sm, lineHeight: 20 },
  dateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  dateText: { flex: 1, textAlign: 'center', color: colors.textPrimary, fontSize: typography.size.md, fontWeight: typography.weight.medium },
  rangeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  range: { minHeight: 48, minWidth: 48, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', borderRadius: corners.pill, borderWidth: 1, borderColor: colors.border },
  rangeSelected: { borderColor: colors.outline, borderWidth: 2, backgroundColor: colors.primaryLight },
  rangeText: { fontSize: typography.size.sm, color: colors.textSecondary },
  rangeTextSelected: { color: colors.accentText, fontWeight: typography.weight.semibold },
  legend: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  legendLine: { width: 18, height: 3, borderRadius: 2, marginLeft: 6 },
  legendDashed: { backgroundColor: colors.textSecondary, opacity: 0.6 },
  legendDot: { width: 8, height: 8, borderRadius: 4, marginLeft: 6 },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 52, paddingLeft: layout.cardPadding, paddingRight: spacing.xs,
    borderTopWidth: 1, borderTopColor: colors.border },
  historyDate: { color: colors.textPrimary, fontSize: typography.size.md },
  historyValue: { color: colors.textPrimary, fontSize: typography.size.md, fontWeight: typography.weight.semibold, fontVariant: ['tabular-nums'] },
});
