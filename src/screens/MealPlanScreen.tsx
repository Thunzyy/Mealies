import DelayedSpinner from '../components/DelayedSpinner';
import { mealSlotOccupied } from '../lib/mealPlanSlots';
import PlanningDayMeals from '../components/PlanningDayMeals';
import { useAuth } from '../context/AuthContext';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View, type ScrollViewInstance } from 'react-native';
import { AppAlert as Alert } from '../lib/appAlert';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { useFocusEffectBesideSheets } from '../navigation/sheetFocus';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useTabBarScroll } from '../navigation/tabBarMinimize';
import ActionButton from '../components/ActionButton';
import PlanningDayCard from '../components/PlanningDayCard';
import ScreenHeading from '../components/ScreenHeading';
import RandomWeekDialog from '../components/RandomWeekDialog';
import MealHoursDialog from '../components/MealHoursDialog';
import { useMealHours } from '../hooks/useMealHours';
import { mealHoursFor, weekdayOfDate } from '../lib/notifications/mealHours';
import type { MealReminderType, Weekday } from '../lib/notifications/preferences';
import { formatCivilDate } from '../lib/civilDate';
import { formatLocalDate } from '../lib/dateFormat';
import { useMealPlan } from '../hooks/useMealPlan';
import { useMealPlanView, type MealPlanView } from '../hooks/useMealPlanView';
import { useNutritionGoals } from '../hooks/useNutritionGoals';
import { usePlanningNutrition } from '../hooks/usePlanningNutrition';
import { usePlanPortions } from '../hooks/usePlanPortions';
import { usePlanningAdd } from '../hooks/usePlanningAdd';
import { entryPortions, portionedState } from '../lib/planPortions';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { addCalendarDays, calendarDay, mondayOfCalendarWeek, weekCalendarDays } from '../lib/mealPlanCalendar';
import { type ThemeColors, useThemedStyles, useTheme, corners, layout, spacing, typography } from '../theme';
import type { MealPlanEntry } from '../types';
import { MEAL_DESTINATIONS, isUnassignedMeal, type MealDestination } from '../lib/mealPlanPresentation';
import type { MainTabParams } from '../navigation/RootNavigator';

const isoDate = formatCivilDate;
/** Shown while Mealie confirms an addition; it has no server id yet. */
const isPendingEntry = (entry: MealPlanEntry) => entry.id < 0;
interface DayHandlers {
  openAdd: (date: string, type: MealDestination) => void;
  openDayMenu: (date: string, label: string) => void;
  entryActions: (entry: MealPlanEntry) => React.ReactNode;
  openRecipe: (entry: MealPlanEntry) => void;
}

export default function MealPlanScreen() {
  const { colors } = useTheme();
  const { serverUrl, token } = useAuth();
  const styles = useThemedStyles(createStyles);
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const onTabBarScroll = useTabBarScroll();
  const reducedMotion = useReducedMotion();
  const navigation = useNavigation<NavigationProp<MainTabParams>>();
  const [weekStart, setWeekStart] = useState(() => mondayOfCalendarWeek(new Date()));
  const [selectedDate, setSelectedDate] = useState(() => isoDate(new Date()));
  const { view, ready: viewReady, saving: viewSaving, setView } = useMealPlanView();
  const compact = view === 'compact';
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const today = calendarDay(new Date());
  const todayDate = isoDate(today);
  const tomorrowDate = isoDate(addCalendarDays(today, 1));
  const days = weekCalendarDays(weekStart);
  const weekKey = isoDate(weekStart);
  const selectedDay = new Date(selectedDate + 'T12:00:00');
  const weekLabel = `${formatLocalDate(days[0], locale, { day: 'numeric', month: 'short' })} · ${formatLocalDate(days[6], locale, { day: 'numeric', month: 'short' })}`;
  const mealTypeLabels = new Map(MEAL_DESTINATIONS.map(type => [type, t(`mealPlan.mealTypes.${type}`)]));
  const { entries, loading, hasLoaded, error, refresh, refreshIfChanged, addEntry, removeEntry, moveEntry } = useMealPlan(weekStart);
  useFocusEffectBesideSheets(useCallback(() => { void refreshIfChanged(); }, [refreshIfChanged]));
  const list = useRef<ScrollViewInstance>(null);
  const dayOffsets = useRef(new Map<string, number>());
  const manualScroll = useRef(false);
  const contentHeight = useRef(0);
  // `released` once the user scrolls by hand: the chosen day is no longer kept in place.
  const scrollRequest = useRef<{ date: string; pending: boolean; animated: boolean; released?: boolean }>({ date: selectedDate, pending: true, animated: false });
  const viewChangeInFlight = useRef(false);
  const activeDate = useRef(selectedDate);
  useEffect(() => { activeDate.current = selectedDate; }, [selectedDate]);
  const servingNutrition = usePlanningNutrition(entries, !compact);
  // A meal the random week planned as a double portion shows and sums twice Mealie's per-serving values.
  const { portions, setPortions } = usePlanPortions();
  const portionsOf = useCallback((entry: MealPlanEntry) => entryPortions(portions, entry.id), [portions]);
  const nutrition = useCallback((entry: MealPlanEntry) => portionedState(servingNutrition(entry), portionsOf(entry)), [servingNutrition, portionsOf]);
  const { goals } = useNutritionGoals();
  const dayElements = useRef(new Map<string, { deps: readonly unknown[]; element: React.ReactElement }>());

  const fulfillScroll = () => {
    const request = scrollRequest.current;
    const offset = dayOffsets.current.get(request.date);
    if (request.pending && offset !== undefined && contentHeight.current > offset) {
      list.current?.scrollTo({ y: Math.max(0, offset - 8), animated: request.animated });
      request.pending = false;
    }
  };
  // Content loaded after the first scroll (Mealie nutrition in the detailed view) makes the days
  // above taller: keep the chosen day where it was until the user scrolls by hand.
  const keepDayInPlace = (date: string, previous: number | undefined, offset: number) => {
    const request = scrollRequest.current;
    if (request.pending || request.released || request.date !== date || previous === undefined || previous === offset) return;
    list.current?.scrollTo({ y: Math.max(0, offset - 8), animated: false });
  };
  useEffect(() => {
    if (loading && !hasLoaded) {
      dayOffsets.current.clear();
      contentHeight.current = 0;
      scrollRequest.current = { date: selectedDate, pending: true, animated: false };
    }
  }, [loading, hasLoaded, selectedDate]);

  const focusDay = (date: string, animated = !reducedMotion) => {
    manualScroll.current = false;
    setSelectedDate(date);
    const offset = dayOffsets.current.get(date);
    scrollRequest.current = { date, pending: offset === undefined, animated };
    if (offset !== undefined) list.current?.scrollTo({ y: Math.max(0, offset - 8), animated });
  };
  const shiftWeek = (direction: number) => {
    const next = addCalendarDays(selectedDay, direction * 7);
    const date = isoDate(next);
    dayOffsets.current.clear();
    contentHeight.current = 0;
    scrollRequest.current = { date, pending: true, animated: false };
    const monday = mondayOfCalendarWeek(next);
    setWeekStart(monday);
    setSelectedDate(date);
    const sunday = addCalendarDays(monday, 6);
    AccessibilityInfo.announceForAccessibility(`${formatLocalDate(monday, locale, { day: 'numeric', month: 'long' })} – ${formatLocalDate(sunday, locale, { day: 'numeric', month: 'long' })}`);
  };
  // Swiping the day strip pages between weeks, like the week row in Calendar. The strip follows
  // the finger, leaves in the swipe direction and the new week enters from the opposite edge.
  const stripWidth = useRef(0);
  const stripOffset = useSharedValue(0);
  const stripStyle = useAnimatedStyle(() => ({ transform: [{ translateX: stripOffset.value }] }));
  const enteringFrom = useRef(0);
  const enterWeek = (direction: number) => {
    enteringFrom.current = direction;
    shiftWeek(direction);
  };
  useLayoutEffect(() => {
    const direction = enteringFrom.current;
    if (!direction) return;
    enteringFrom.current = 0;
    stripOffset.value = direction * stripWidth.current;
    stripOffset.value = withTiming(0, { duration: 220 });
  }, [weekKey, stripOffset]);
  const weekSwipe = Gesture.Pan().runOnJS(true).activeOffsetX([-14, 14]).failOffsetY([-12, 12])
    .onUpdate(event => { if (!reducedMotion) stripOffset.value = event.translationX; })
    .onEnd(event => {
      const travel = event.translationX + event.velocityX * 0.15;
      const direction = travel < -stripWidth.current / 4 ? 1 : travel > stripWidth.current / 4 ? -1 : 0;
      if (!direction) { stripOffset.value = withTiming(0, { duration: 180 }); return; }
      if (reducedMotion) { stripOffset.value = 0; shiftWeek(direction); return; }
      stripOffset.value = withTiming(-direction * stripWidth.current, { duration: 140 }, finished => {
        if (finished) scheduleOnRN(enterWeek, direction);
      });
    });
  const [refreshing, setRefreshing] = useState(false);
  const refreshPlan = () => {
    scrollRequest.current = { date: selectedDate, pending: true, animated: false };
    setRefreshing(true);
    void refresh().finally(() => setRefreshing(false));
  };
  const chooseView = async (next: MealPlanView) => {
    if (next === view || !viewReady || viewSaving || viewChangeInFlight.current || !mounted.current) return;
    viewChangeInFlight.current = true;
    dayOffsets.current.clear();
    contentHeight.current = 0;
    scrollRequest.current = { date: activeDate.current, pending: true, animated: false };
    try {
      await setView(next);
    } catch (cause) {
      if (mounted.current) {
        dayOffsets.current.clear();
        contentHeight.current = 0;
        scrollRequest.current = { date: activeDate.current, pending: true, animated: false };
        Alert.alert(t('common.error'), cause instanceof Error ? cause.message : t('mealPlan.viewSaveError'));
      }
    } finally {
      viewChangeInFlight.current = false;
    }
  };

  const [randomWeek, setRandomWeek] = useState<string | null>(null);
  const { hours: mealHours, saving: savingHours, changeHour, resetDay } = useMealHours();
  // A tapped hour edits that meal of that weekday, a tapped day all its meals; the header every day.
  const [showHours, setShowHours] = useState<{ day?: Weekday; meal?: MealReminderType } | null>(null);
  const [movingId, setMovingId] = useState<number | null>(null);
  const moveInFlight = useRef(false);
  const deleteInFlight = useRef(false);
  const deletedIds = useRef(new Set<number>());
  const [removingId, setRemovingId] = useState<number | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const currentEntries = useRef(entries);
  currentEntries.current = entries;

  const planningAdd = usePlanningAdd({ entries, addEntry, refresh });
  const openAdd = (date: string, mealType: MealDestination) => {
    if (planningAdd.openAdd(date, mealType)) setSelectedDate(date);
  };

  const handleAssign = (entry: MealPlanEntry) => {
    if (moveInFlight.current) return;
    Alert.alert(t('mealPlan.assignTitle'), entry.recipe?.name ?? entry.title, [
      ...MEAL_DESTINATIONS.map(type => ({
        text: mealTypeLabels.get(type) ?? type,
        disabled: mealSlotOccupied(entries, entry.date, type, entry.id),
        onPress: async () => {
          if (!mounted.current || moveInFlight.current || mealSlotOccupied(currentEntries.current, entry.date, type, entry.id)) return;
          moveInFlight.current = true;
          setMovingId(entry.id);
          focusDay(entry.date, false);
          try { await moveEntry(entry, type); }
          catch (cause) { if (mounted.current) Alert.alert(t('common.error'), cause instanceof Error ? cause.message : t('mealPlan.moveError')); }
          finally { moveInFlight.current = false; if (mounted.current) setMovingId(null); }
        },
      })),
      { text: t('common.cancel'), style: 'cancel' },
    ], { presentation: 'menu' });
  };

  const handleDelete = (entry: MealPlanEntry) => {
    if (!mounted.current || isPendingEntry(entry) || deleteInFlight.current || deletedIds.current.has(entry.id)) return;
    Alert.alert(
      t('mealPlan.removeFromPlanTitle'),
      t('mealPlan.removeFromPlanMsg', { name: entry.recipe?.name ?? entry.title }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('mealPlan.remove'), style: 'destructive', onPress: async () => {
          if (!mounted.current || deleteInFlight.current || deletedIds.current.has(entry.id)) return;
          deleteInFlight.current = true;
          deletedIds.current.add(entry.id);
          setRemovingId(entry.id);
          try {
            await removeEntry(entry.id);
            if (portionsOf(entry) !== 1) void setPortions([{ entryId: entry.id, date: entry.date, portions: 1 }]);
          }
          catch (cause) {
            deletedIds.current.delete(entry.id);
            if (mounted.current) Alert.alert(t('common.error'), cause instanceof Error ? cause.message : t('mealPlan.genericRemoveError'));
          } finally {
            deleteInFlight.current = false;
            if (mounted.current) setRemovingId(null);
          }
        } },
      ]
    );
  };

  const openDayMenu = (date: string, label: string) => Alert.alert(label, t('mealPlan.dayMenuHint'), [
    ...MEAL_DESTINATIONS.map(type => ({ text: type === 'snack' ? t('mealPlan.addSnack') : t('mealPlan.addToMeal', { meal: mealTypeLabels.get(type) }),
      icon: 'plus' as const, disabled: mealSlotOccupied(entries, date, type), onPress: () => openAdd(date, type) })),
    { text: t('common.cancel'), style: 'cancel' },
  ], { presentation: 'menu' });

  const entryActions = (entry: MealPlanEntry) => <>
    {isUnassignedMeal(entry) && <ActionButton label={t('mealPlan.assign')} icon="calendar" compact
      disabled={movingId !== null} loading={movingId === entry.id} onPress={() => handleAssign(entry)} />}
    <ActionButton label={t('mealPlan.removeEntry', { name: entry.recipe?.name ?? entry.title ?? t('mealPlan.untitled') })}
      icon="x" compact appearance="plain" loading={removingId === entry.id || isPendingEntry(entry)}
      disabled={movingId !== null || removingId !== null || isPendingEntry(entry)} onPress={() => handleDelete(entry)} />
  </>;

  // Each day's card is rebuilt only when what it shows changed: adding a meal re-renders that day,
  // not the whole week (a full planning render took 400–500 ms in a development build).
  // Handlers reach the latest screen state through `dayHandlers`, so a kept card never acts on stale data.
  const currentDayHandlers: DayHandlers = {
    openAdd, openDayMenu, entryActions,
    openRecipe: entry => {
      if (entry.recipe) navigation.navigate('Recipes', {
        screen: 'RecipeDetail', params: { slug: entry.recipe.slug, name: entry.recipe.name, returnTo: 'MealPlan' },
      });
    },
  };
  const dayHandlers = useRef(currentDayHandlers);
  dayHandlers.current = currentDayHandlers;
  const renderDay = (day: Date) => {
    const date = isoDate(day);
    const dayEntries = entries.filter(entry => entry.date === date);
    const dayNutrition = compact ? undefined : servingNutrition;
    const deps = [compact, compact ? undefined : goals, todayDate, tomorrowDate, locale, t, serverUrl, token, mealHours, movingId, removingId, dayEntries.length,
      ...dayEntries, ...dayEntries.map(portionsOf), ...(dayNutrition ? dayEntries.flatMap(entry => {
        const state = dayNutrition(entry);
        return [state.status, state.status === 'ready' ? state.nutrition : undefined];
      }) : [])];
    const kept = dayElements.current.get(date);
    if (kept && kept.deps.length === deps.length && kept.deps.every((value, index) => Object.is(value, deps[index]))) return kept.element;
    const title = date === todayDate ? t('mealPlan.today') : date === tomorrowDate ? t('mealPlan.tomorrow') : formatLocalDate(day, locale, { weekday: 'long' });
    const fullDate = formatLocalDate(day, locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const element = <PlanningDayCard key={date} compact={compact} today={date === todayDate} title={title}
      dateLabel={formatLocalDate(day, locale, { day: 'numeric', month: 'short' })} fullDate={fullDate}
      actions={<ActionButton label={t('mealPlan.dayActions', { date: fullDate })} icon="more" compact appearance="plain" onPress={() => dayHandlers.current.openDayMenu(date, fullDate)} />}
      onTitlePress={() => setShowHours({ day: weekdayOfDate(date) })} titleActionLabel={t('mealPlan.editDayHours', { day: fullDate })}
      onLayout={event => {
        const y = event.nativeEvent.layout.y;
        const previous = dayOffsets.current.get(date);
        dayOffsets.current.set(date, y);
        fulfillScroll();
        keepDayInPlace(date, previous, y);
      }}>
      <PlanningDayMeals entries={dayEntries} compact={compact} fullDate={fullDate} serverUrl={serverUrl} token={token}
        mealHours={mealHoursFor(mealHours, weekdayOfDate(date))} onEditHours={meal => setShowHours({ day: weekdayOfDate(date), meal })}
        onAdd={type => dayHandlers.current.openAdd(date, type)} entryActions={entry => dayHandlers.current.entryActions(entry)}
        nutrition={compact ? undefined : nutrition} goals={compact ? undefined : goals} portionsOf={portionsOf} onEntryPress={entry => dayHandlers.current.openRecipe(entry)} />
    </PlanningDayCard>;
    if (dayElements.current.size > 14) {
      const shown = new Set(days.map(isoDate));
      for (const key of dayElements.current.keys()) if (!shown.has(key)) dayElements.current.delete(key);
    }
    dayElements.current.set(date, { deps, element });
    return element;
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + 12, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <ScreenHeading title={t('navigation.mealPlan')} variant="compact" actions={<>
        <ActionButton compact label={t('mealPlan.mealHours')} icon="clock" onPress={() => setShowHours({})} />
        <ActionButton compact label={t('mealPlan.weekRandomTitle')} icon="shuffle" disabled={loading || Boolean(error)}
          onPress={() => setRandomWeek(weekKey)} />
        <ActionButton label={t(compact ? 'mealPlan.switchToExpanded' : 'mealPlan.switchToCompact')} icon={compact ? 'list' : 'list-collapse'} compact
          disabled={!viewReady || viewSaving} onPress={() => { void chooseView(compact ? 'expanded' : 'compact'); }} />
      </>} />
      <View style={styles.weekNavigation}>
        <ActionButton label={t('mealPlan.previousWeek')} icon="chevron-left" compact appearance="plain" onPress={() => shiftWeek(-1)} />
        <Text accessibilityLiveRegion="polite" style={styles.weekLabel}>{weekLabel}</Text>
        <ActionButton label={t('mealPlan.followingWeek')} icon="chevron-right" compact appearance="plain" onPress={() => shiftWeek(1)} />
      </View>
      <GestureDetector gesture={weekSwipe}>
      <Animated.View style={[styles.dayStrip, stripStyle]} onLayout={event => { stripWidth.current = event.nativeEvent.layout.width; }}>
        {days.map(day => {
          const date = isoDate(day);
          const selected = selectedDate === date;
          const isToday = date === todayDate;
          return <TouchableOpacity key={date} accessibilityRole="tab" accessibilityState={{ selected }}
            accessibilityLabel={formatLocalDate(day, locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            style={[styles.dayButton, compact && styles.compactDayButton, isToday && styles.todayButton, selected && styles.dayButtonActive]}
            onPress={() => focusDay(date)}>
            <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.weekday, selected && styles.activeText]}>{formatLocalDate(day, locale, { weekday: 'short' })}</Text>
            <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.dayNumber, compact && styles.compactDayNumber, selected && styles.activeText]}>{day.getDate()}</Text>
          </TouchableOpacity>;
        })}
      </Animated.View>
      </GestureDetector>

      {loading && !hasLoaded ? <View style={styles.centered}><DelayedSpinner color={colors.primary} /></View>
        : error && !hasLoaded ? <View style={styles.centered}>
          <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
          <ActionButton label={t('common.retry')} icon="refresh" onPress={refreshPlan} />
        </View> : <>
          {error && <View style={styles.refreshError}>
            <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
            <ActionButton label={t('common.retry')} icon="refresh" onPress={refreshPlan} />
          </View>}
          <ScrollView key={weekKey} ref={list} style={styles.agenda} contentContainerStyle={[styles.planList, { paddingBottom: tabBarHeight + spacing.xl }]}
          keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} scrollEventThrottle={16}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshPlan} tintColor={colors.primary} colors={[colors.primary]} />}
          onContentSizeChange={(_width, height) => { contentHeight.current = height; fulfillScroll(); }}
          onScrollBeginDrag={() => { manualScroll.current = true; scrollRequest.current.released = true; }}
          onMomentumScrollEnd={() => { manualScroll.current = false; }}
          onScroll={event => {
            onTabBarScroll(event);
            if (!manualScroll.current) return;
            const top = event.nativeEvent.contentOffset.y + 12;
            let visibleDate = selectedDate;
            for (const day of days) {
              const date = isoDate(day);
              const offset = dayOffsets.current.get(date);
              if (offset !== undefined && offset <= top) visibleDate = date;
            }
            if (visibleDate !== selectedDate) setSelectedDate(visibleDate);
          }}>
          {days.map(renderDay)}
        </ScrollView></>}

      {showHours && <MealHoursDialog hours={mealHours} initialDay={showHours.day} meal={showHours.meal} saving={savingHours} onChange={changeHour}
        onResetDay={resetDay} onClose={() => setShowHours(null)} />}
      {randomWeek && <RandomWeekDialog weekStart={randomWeek} entries={entries} onClose={() => setRandomWeek(null)} onSaved={() => { void refresh(); }} />}
      {planningAdd.sheet}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  weekNavigation: { paddingHorizontal: layout.screenInset, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  weekLabel: { flex: 1, textAlign: 'center', color: colors.textSecondary, fontSize: typography.size.sm, lineHeight: 19 },
  // Same side margin as the cards below, so the first and last day never touch the screen edges.
  dayStrip: { flexDirection: 'row', paddingHorizontal: layout.screenInset, paddingTop: spacing.sm, paddingBottom: spacing.md, gap: 2,
    width: '100%', maxWidth: 560, alignSelf: 'center' },
  dayButton: { flex: 1, minWidth: 0, minHeight: 72, paddingVertical: 6, gap: 2, alignItems: 'center', justifyContent: 'center', borderRadius: corners.pill,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  compactDayButton: { minHeight: 56 },
  todayButton: { borderColor: colors.outline },
  dayButtonActive: { backgroundColor: colors.primaryLight, borderColor: colors.outline, borderWidth: 2 },
  weekday: { alignSelf: 'stretch', textAlign: 'center', fontSize: typography.size.sm, lineHeight: 19, color: colors.textSecondary },
  dayNumber: { fontSize: typography.size.xxl, lineHeight: 30, fontWeight: typography.weight.bold, color: colors.textPrimary },
  compactDayNumber: { fontSize: typography.size.xl, lineHeight: 26 },
  activeText: { color: colors.accentText, fontWeight: typography.weight.bold },
  centered: { flex: 1, padding: layout.sectionGap, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  errorText: { color: colors.error, fontSize: typography.size.md, lineHeight: 22 },
  refreshError: { gap: spacing.sm, paddingHorizontal: layout.screenInset, paddingBottom: spacing.sm },
  agenda: { flex: 1 },
  planList: { paddingHorizontal: layout.screenInset, paddingTop: spacing.xs, gap: layout.cardGap },
});
