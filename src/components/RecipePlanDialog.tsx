import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import Animated, { Keyframe, ReduceMotion } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { successHaptic } from '../lib/successHaptic';
import ActionButton from './ActionButton';
import AppIcon from './AppIcon';
import AppSheet from './AppSheet';
import PlanningDayCard from './PlanningDayCard';
import PlanningDayMeals from './PlanningDayMeals';
import { IconButton } from './controls/IconButton';
import { PressableScale } from './controls/PressableScale';
import { SheetNote } from './controls/SheetNote';
import { SectionLabel } from './controls/SectionLabel';
import { useAuth } from '../context/AuthContext';
import { AppAlert } from '../lib/appAlert';
import { formatCivilDate } from '../lib/civilDate';
import { api } from '../lib/mealieApi';
import { MAIN_MEAL_TYPES, type MealDestination } from '../lib/mealPlanPresentation';
import { isRecipeForMeal } from '../lib/mealRecipeEligibility';
import type { MealPlanEntry, RecipeSummary } from '../types';
import { corners, layout, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';

const successPop = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.65 }] },
  65: { opacity: 1, transform: [{ scale: 1.1 }] },
  100: { opacity: 1, transform: [{ scale: 1 }] },
}).duration(280).reduceMotion(ReduceMotion.System);

interface Props {
  visible: boolean;
  onClose: () => void;
  recipe: Pick<RecipeSummary, 'id' | 'name' | 'image' | 'recipeCategory'>;
}

function calendarDay(date = new Date()): Date {
  const result = new Date(date);
  // Calendar arithmetic at noon remains stable across daylight-saving changes.
  result.setHours(12, 0, 0, 0);
  return result;
}

function moveDays(date: Date, days: number): Date {
  const result = calendarDay(date);
  result.setDate(result.getDate() + days);
  return result;
}

function monday(date: Date): Date {
  return moveDays(date, -((date.getDay() + 6) % 7));
}

/** Picking a date or a meal only changes the draft. */
export default function RecipePlanDialog({ visible, onClose, recipe }: Props) {
  const { t, i18n } = useTranslation();
  const { serverUrl, token } = useAuth();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  // Categories suggest a default; an explicit manual destination stays unrestricted.
  const suggestedMeal = isRecipeForMeal(recipe, 'dinner', true) ? 'dinner'
    : MAIN_MEAL_TYPES.find(type => isRecipeForMeal(recipe, type, true)) ?? 'dinner';
  const [selectedDay, setSelectedDay] = useState(calendarDay);
  const weekStart = monday(selectedDay);
  const [mealType, setMealType] = useState<MealDestination | null>('dinner');
  const [replacement, setReplacement] = useState<MealPlanEntry | null>(null);
  const [week, setWeek] = useState<{ start: string; entries: MealPlanEntry[] | null } | null>(null);
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState<{ label: string; dismiss: () => void } | null>(null);
  const busy = saving || success !== null;
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const dismissedDuringWrite = useRef(false);
  const mounted = useRef(false);
  const generation = useRef(0);
  const completedGeneration = useRef<number | null>(null);
  const daysScroll = useRef<ScrollViewInstance>(null);
  const dayLayouts = useRef<Record<string, { x: number; width: number }>>({});
  const daysViewportWidth = useRef(0);
  const daysContentWidth = useRef(0);
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const formatters = useMemo(() => ({
    weekday: new Intl.DateTimeFormat(locale, { weekday: 'short' }),
    shortDate: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }),
    fullDate: new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  }), [locale]);
  const days = Array.from({ length: 7 }, (_, index) => moveDays(weekStart, index));
  const selectedDate = formatCivilDate(selectedDay);
  const selectedDateLabel = formatters.fullDate.format(selectedDay);
  const start = formatCivilDate(days[0]);
  const end = formatCivilDate(days[6]);
  const entries = week?.start === start ? week.entries?.filter(entry => entry.date === selectedDate) : undefined;
  const canSubmit = Boolean(entries && (replacement ? entries.some(entry => entry.id === replacement.id)
    : mealType && (mealType === 'snack' || !entries.some(entry => entry.entryType === mealType))));
  const revealSelectedDay = () => {
    const day = dayLayouts.current[selectedDate];
    const viewport = daysViewportWidth.current;
    if (!day || !viewport || !daysContentWidth.current) return;
    const maxOffset = Math.max(0, daysContentWidth.current - viewport);
    const offset = day.x + (day.width - viewport) / 2;
    daysScroll.current?.scrollTo({ x: Math.min(maxOffset, Math.max(0, offset)), animated: false });
  };

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; generation.current += 1; };
  }, []);

  useLayoutEffect(() => {
    generation.current += 1;
    completedGeneration.current = null;
    setReplacement(null);
    setWeek(null);
    if (!visible) {
      dayLayouts.current = {};
      daysViewportWidth.current = 0;
      daysContentWidth.current = 0;
      return;
    }
    setSuccess(null);
    dismissedDuringWrite.current = false;
    const today = calendarDay();
    setSelectedDay(today);
    setMealType(suggestedMeal);
    setError(null);
  }, [visible, recipe.id, suggestedMeal, serverUrl, token]);

  useEffect(() => {
    if (!visible || !success || completedGeneration.current !== generation.current) return;
    AccessibilityInfo.announceForAccessibility(success.label);
    const timer = setTimeout(success.dismiss, 650);
    return () => clearTimeout(timer);
  }, [visible, success]);

  useEffect(() => {
    if (!visible) return;
    let current = true;
    setWeek(null);
    api.getMealPlans(start, end, { serverUrl, token, isCurrent: () => current })
      .then(page => { if (current) setWeek({ start, entries: page.items }); })
      .catch(() => { if (current) setWeek({ start, entries: null }); });
    return () => { current = false; };
  }, [visible, recipe.id, suggestedMeal, serverUrl, token, start, end, reload]);

  useLayoutEffect(() => {
    if (visible) revealSelectedDay();
  }, [visible, selectedDate]);

  // Close waits while a write runs; a drag can still take the sheet away then, and it closes once the write settles.
  const close = () => {
    if (inFlight.current) { dismissedDuringWrite.current = true; return; }
    if (completedGeneration.current !== generation.current) onClose();
  };

  const shiftWeek = (direction: number) => {
    if (inFlight.current) return;
    dayLayouts.current = {};
    setSelectedDay(current => moveDays(monday(current), direction * 7));
    setReplacement(null);
    setMealType(current => current ?? suggestedMeal);
    setError(null);
  };

  const submit = async () => {
    const destination = replacement?.entryType ?? mealType;
    if (!visible || !recipe.id || !destination || !canSubmit || inFlight.current || completedGeneration.current === generation.current) return;
    inFlight.current = true;
    setSaving(true);
    setError(null);
    const requestGeneration = generation.current;
    const isCurrent = () => mounted.current && generation.current === requestGeneration;
    const scope = { serverUrl, token, isCurrent };
    try {
      if (replacement) await api.replaceMealPlanRecipe(replacement, recipe.id, scope);
      else await api.createMealPlan({ date: selectedDate, entryType: destination, recipeId: recipe.id }, scope);
      successHaptic();
      if (!isCurrent()) return;
      // Keep a successful generation locked until the next opening, even if a
      // second queued tap arrives before the parent's close render commits.
      completedGeneration.current = requestGeneration;
      setSuccess({
        label: t(replacement ? 'recipePlan.replacedTitle' : 'recipePlan.addedTitle'),
        dismiss: () => { if (isCurrent()) onClose(); },
      });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : t('recipePlan.saveError');
      if (isCurrent() && dismissedDuringWrite.current) {
        onClose();
        AppAlert.alert(t('common.error'), message);
      } else if (isCurrent()) {
        setError(message);
        setWeek(null);
        setReplacement(null);
        setReload(value => value + 1);
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const entryName = (entry: MealPlanEntry) => entry.recipe?.name || entry.title || entry.text || t('mealPlan.untitled');
  const today = calendarDay();
  const isToday = selectedDate === formatCivilDate(today);
  const dayTitle = isToday ? t('mealPlan.today') : selectedDate === formatCivilDate(moveDays(today, 1))
    ? t('mealPlan.tomorrow') : selectedDay.toLocaleDateString(locale, { weekday: 'long' });
  // The submit sits in the header: a short label there, the full action spoken.
  return <AppSheet visible={visible} title={recipe.name} onClose={close} busy={busy}
    actions={success ? <View accessible accessibilityRole="image" accessibilityLabel={success.label} style={styles.successSlot}>
      <Animated.View entering={successPop} style={styles.successHalo}>
        <View style={styles.successMark}><AppIcon name="calendar" size={20} strokeWidth={2.6} color={colors.textInverse} /></View>
      </Animated.View>
    </View> : undefined}
    /* The success mark takes the confirm's place once Mealie has the entry. */
    confirm={success ? undefined : { label: t(replacement ? 'recipePlan.replaceShort' : 'common.add'),
      accessibilityLabel: replacement ? t('recipePlan.replace', { name: entryName(replacement) }) : t('recipePlan.add'),
      loading: busy, disabled: !recipe.id || !canSubmit, onPress: submit }}>
    <View style={styles.section}>
      <SectionLabel>{t('recipePlan.date')}</SectionLabel>
      <View style={styles.weekNavigation}>
        <IconButton label={t('recipePlan.previousWeek')} icon="chevron-left" disabled={busy} onPress={() => shiftWeek(-1)} />
        <Text style={styles.weekRange} accessibilityLiveRegion="polite">
          {formatters.shortDate.format(days[0])}{' – '}{formatters.shortDate.format(days[6])}
        </Text>
        <IconButton label={t('recipePlan.nextWeek')} icon="chevron-right" disabled={busy} onPress={() => shiftWeek(1)} />
      </View>
      <ScrollView showsVerticalScrollIndicator={false} ref={daysScroll} horizontal showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.days}
        onLayout={({ nativeEvent }) => { daysViewportWidth.current = nativeEvent.layout.width; revealSelectedDay(); }}
        onContentSizeChange={width => { daysContentWidth.current = width; revealSelectedDay(); }}>
        {days.map(day => {
          const date = formatCivilDate(day);
          const selected = date === selectedDate;
          // As Norish's day strip: sand chips, the picked day filled in the accent with a heavier label.
          return <PressableScale key={date} accessibilityRole="radio"
            accessibilityLabel={formatters.fullDate.format(day)} accessibilityState={{ checked: selected, disabled: busy }}
            disabled={busy} style={[styles.day, selected && styles.selectedDay]}
            onLayout={({ nativeEvent }) => { dayLayouts.current[date] = nativeEvent.layout; if (selected) revealSelectedDay(); }}
            onPress={() => {
              if (!inFlight.current && !selected) {
                setSelectedDay(day);
                setReplacement(null);
                setMealType(current => current ?? suggestedMeal);
                setError(null);
              }
            }}>
            <Text style={[styles.weekday, selected && styles.selectedText]}>{formatters.weekday.format(day)}</Text>
            <View style={styles.dayNumberRow}>
              <Text style={[styles.dayNumber, selected && styles.selectedText]}>{day.getDate()}</Text>
            </View>
          </PressableScale>;
        })}
      </ScrollView>
    </View>
    <PlanningDayCard compact today={isToday} title={dayTitle} fullDate={selectedDateLabel}
      dateLabel={selectedDay.toLocaleDateString(locale, { day: 'numeric', month: 'short' })}>
      {entries ? <PlanningDayMeals entries={entries} compact fullDate={selectedDateLabel} serverUrl={serverUrl} token={token}
        picker={{ recipe, destination: mealType, replacementId: replacement?.id, busy }}
        onAdd={type => { if (!busy && !inFlight.current) { setReplacement(null); setMealType(type); setError(null); } }}
        onEntryPress={entry => { if (!busy && !inFlight.current) { setReplacement(entry); setMealType(null); setError(null); } }} /> : week?.start === start && week.entries === null ? <>
        <SheetNote alert tone="problem">{t('recipePlan.loadError')}</SheetNote>
        <ActionButton label={t('common.retry')} icon="refresh" onPress={() => setReload(value => value + 1)} />
      </> : <SheetNote live="polite">{t('recipePlan.loading')}</SheetNote>}
    </PlanningDayCard>
    {error && <SheetNote alert live="assertive" tone="problem">{error}</SheetNote>}
  </AppSheet>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  section: { gap: 8 },
  weekNavigation: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: layout.touchTarget, paddingHorizontal: 4 },
  weekRange: { flex: 1, textAlign: 'center', fontSize: typography.size.sm, color: colors.textSecondary },
  days: { flexGrow: 1, justifyContent: 'center', gap: 8, paddingVertical: 4 },
  day: { minWidth: 52, height: 64, alignItems: 'center', justifyContent: 'center', gap: 2,
    paddingHorizontal: 8, backgroundColor: colors.sand, borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  selectedDay: { backgroundColor: colors.primary, borderColor: colors.outline },
  weekday: { fontSize: typography.size.xs, fontWeight: typography.weight.medium, color: colors.textPrimary },
  dayNumberRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  dayNumber: { fontSize: 19, fontWeight: typography.weight.semibold, color: colors.textPrimary },
  selectedText: { color: colors.textInverse, fontWeight: typography.weight.bold },
  successSlot: { minWidth: layout.touchTarget, minHeight: layout.touchTarget, alignItems: 'center', justifyContent: 'center' },
  successHalo: { width: 40, height: 40, borderRadius: corners.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryLight },
  successMark: { width: 32, height: 32, borderRadius: corners.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
});
