import DelayedSpinner from './DelayedSpinner';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Keyboard, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import AppSheet from './AppSheet';
import { ToggleChip } from './norish/ToggleChip';
import { Card } from './norish/Card';
import ActionButton from './ActionButton';
import AppCard from './AppCard';
import SearchField from './SearchField';
import WeekRecipeRow from './WeekRecipeRow';
import RandomPlanDatePicker from './RandomPlanDatePicker';
import { useAuth } from '../context/AuthContext';
import { useNutritionGoals } from '../hooks/useNutritionGoals';
import { usePlanPortions } from '../hooks/usePlanPortions';
import { entryPortions, scaledNutrition, type EntryPortions } from '../lib/planPortions';
import { hasNutritionGoals } from '../lib/nutritionGoals';
import type { PlanningNutritionState } from '../lib/planningNutrition';
import { PlanningDayNutritionTotal } from './PlanningNutrition';
import { recipeNutritionIndex } from '../lib/recipeNutritionIndex';
import { api } from '../lib/mealieApi';
import { addCalendarDays } from '../lib/mealPlanCalendar';
import { formatCivilDate } from '../lib/civilDate';
import { randomPlanDates, randomWeekPlan, saveRandomWeek, weekMealSlots, weekMealKey, weekProposalKey, type WeekMealSlot, type WeekProposal, type WeekSnackSlot } from '../lib/randomWeekPlan';
import { isRecipeForMeal } from '../lib/mealRecipeEligibility';
import { MAIN_MEAL_TYPES, MEAL_DESTINATIONS, isUnassignedMeal } from '../lib/mealPlanPresentation';
import { typography, useThemedStyles, useTheme, type ThemeColors } from '../theme';
import type { MealPlanEntry, RecipeSummary } from '../types';
import MealLabel from './MealLabel';

interface Props { weekStart: string; entries: MealPlanEntry[]; onClose: () => void; onSaved: () => void }

/** Mounted only while open, so drafts and asynchronous reads belong to this dialog. */
export default function RandomWeekDialog({ weekStart, entries, onClose, onSaved }: Props) {
  const { t, i18n } = useTranslation();
  // The dialog portal is hosted above AuthProvider; pass image credentials
  // from this screen's context instead of reading the default context there.
  const { serverUrl, token } = useAuth();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const weekEnd = formatCivilDate(addCalendarDays(new Date(`${weekStart}T12:00:00`), 6));
  const [end, setEnd] = useState(weekEnd);
  const [rangePreset, setRangePreset] = useState<'week' | 3 | 7 | 'custom'>('week');
  const [choosingEnd, setChoosingEnd] = useState(false);
  const [loadedEnd, setLoadedEnd] = useState(weekEnd);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [rangeRetry, setRangeRetry] = useState(0);
  const rangePending = end > weekEnd && loadedEnd !== end;
  const [proposals, setProposals] = useState<WeekProposal[]>([]);
  const [planned, setPlanned] = useState(entries);
  const [snacks, setSnacks] = useState<WeekSnackSlot[]>([]);
  const nextSnack = useRef(0);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [saved, setSaved] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [empty, setEmpty] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [scope, setScope] = useState<'week' | 'custom'>('week');
  const [excluded, setExcluded] = useState<string[]>([]);
  const [library, setLibrary] = useState<RecipeSummary[]>([]);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [addingSlot, setAddingSlot] = useState<WeekMealSlot | null>(null);
  const [loadingChoices, setLoadingChoices] = useState(false);
  const [choiceError, setChoiceError] = useState<string | null>(null);
  const choiceRequest = useRef(0);
  const [search, setSearch] = useState('');
  const [visibleRecipes, setVisibleRecipes] = useState(30);
  const [removed, setRemoved] = useState(false);
  const [unavailable, setUnavailable] = useState<WeekProposal['entryType'][]>([]);
  const [today, setToday] = useState(() => formatCivilDate(new Date()));
  // Balancing toward the daily goals: offered only when goals exist, on by default as chosen in Settings.
  const { goals } = useNutritionGoals();
  const goalsSet = hasNutritionGoals(goals);
  const [balanceChoice, setBalanceChoice] = useState<boolean | null>(null);
  const balancing = goalsSet && (balanceChoice ?? goals.balanceRandom);
  // While balancing, the draw may plan a meal as a double portion, kept on this phone once saved.
  const [doubleChoice, setDoubleChoice] = useState<boolean | null>(null);
  const doubling = balancing && (doubleChoice ?? goals.doublePortions);
  const { portions: storedPortions, setPortions } = usePlanPortions();
  const [nutritionRead, setNutritionRead] = useState<{ done: number; total: number } | null>(null);
  const start = weekStart > today ? weekStart : today;
  const currentProposals = proposals.filter(item => item.date >= start && item.date <= end);
  const editing: (WeekMealSlot & { recipe?: RecipeSummary }) | undefined = currentProposals.find(item => weekProposalKey(item) === editingKey)
    ?? (addingSlot && addingSlot.date >= start && addingSlot.date <= end ? addingSlot : undefined);
  const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
  const matches = editing ? library.filter(recipe => recipe.id !== editing.recipe?.id
    && isRecipeForMeal(recipe, editing.entryType, true) && normalize(recipe.name).includes(normalize(search.trim()))) : [];
  const days = randomPlanDates(weekStart, new Date(`${today}T12:00:00`), end);
  const slots = weekMealSlots(weekStart, new Date(`${today}T12:00:00`), snacks, end);
  const occupied = new Set(planned.map(item => weekMealKey(item.date, item.entryType)));
  const snackDates = days.filter(date => date >= today && !occupied.has(weekMealKey(date, 'snack'))
    && !snacks.some(slot => slot.date === date));
  const freeSlots = slots.filter(slot => slot.entryType === 'snack' || !occupied.has(weekMealKey(slot.date, slot.entryType)));
  const selectedCount = freeSlots.filter(slot => scope === 'week' || !excluded.includes(weekProposalKey(slot))).length;
  const active = useRef(true);
  const inFlight = useRef(false);
  const committed = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; generation.current++; };
  }, []);
  useEffect(() => {
    let cancelled = false;
    setRangeError(null);
    if (end <= weekEnd) {
      setPlanned(entries); setLoadedEnd(weekEnd);
      return;
    }
    setLoadedEnd(weekEnd);
    void api.getMealPlans(start, end).then(plan => {
      if (cancelled || !active.current) return;
      setPlanned(plan.items); setLoadedEnd(end);
    }).catch((cause: unknown) => {
      if (!cancelled && active.current) setRangeError(cause instanceof Error ? cause.message : t('mealPlan.genericRandomError'));
    });
    return () => { cancelled = true; };
  }, [entries, start, end, weekEnd, rangeRetry, t]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const updateDay = () => {
      clearTimeout(timer);
      const now = new Date();
      setToday(formatCivilDate(now));
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(updateDay, midnight.getTime() - now.getTime() + 1);
    };
    updateDay();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') updateDay(); });
    return () => { clearTimeout(timer); subscription.remove(); };
  }, []);

  const draw = async () => {
    if (inFlight.current || committed.current || rangePending || !selectedCount) return;
    const drawDay = new Date();
    setToday(formatCivilDate(drawDay));
    if (!weekMealSlots(weekStart, drawDay, snacks, end).some(slot => scope === 'week' || !excluded.includes(weekProposalKey(slot)))) return;
    inFlight.current = true;
    const current = ++generation.current;
    setLoading(true); setError(null); setEmpty(false); setProposals(previous => previous.filter(item => item.manual)); setRemoved(false); setUnavailable([]);
    try {
      const plan = await api.getMealPlans(start, end);
      if (!active.current || current !== generation.current) return;
      setPlanned(plan.items);
      const recipes: RecipeSummary[] = [];
      let page = 1;
      while (active.current && current === generation.current) {
        const result = await api.getRecipes({ page, perPage: 100 });
        recipes.push(...result.items);
        if (page >= result.total_pages) break;
        page++;
      }
      if (!active.current || current !== generation.current) return;
      if (!recipes.length && !currentProposals.some(item => item.manual)) { setEmpty(true); return; }
      const previewDay = new Date();
      const previewSlots = weekMealSlots(weekStart, previewDay, snacks, end);
      setToday(formatCivilDate(previewDay));
      setLibrary([...new Map(recipes.map(recipe => [recipe.id, recipe])).values()]);
      const occupied = new Set(plan.items.map(item => weekMealKey(item.date, item.entryType)));
      const chosen = new Set(currentProposals.filter(item => item.manual).map(weekProposalKey));
      setUnavailable(MEAL_DESTINATIONS.filter(type => !recipes.some(recipe => isRecipeForMeal(recipe, type))
        && previewSlots.some(slot => slot.entryType === type && (type === 'snack' || !occupied.has(weekMealKey(slot.date, type)))
          && !chosen.has(weekProposalKey(slot)) && (scope === 'week' || !excluded.includes(weekProposalKey(slot))))));
      let balance: Parameters<typeof randomWeekPlan>[9];
      if (balancing) {
        // Each recipe is read once per version (shared cache); one that cannot be read is simply not drawn.
        const toRead = [...new Map([...recipes, ...plan.items.flatMap(item => item.recipe ? [item.recipe] : []),
          ...currentProposals.map(item => item.recipe)].map(recipe => [recipe.id, recipe])).values()]
          .filter(recipe => recipeNutritionIndex.peek(recipe) === undefined);
        let done = 0;
        setNutritionRead({ done, total: toRead.length });
        await Promise.allSettled(toRead.map(recipe => recipeNutritionIndex.read(recipe).finally(() => {
          done++;
          if (active.current && current === generation.current) setNutritionRead({ done, total: toRead.length });
        })));
        if (!active.current || current !== generation.current) return;
        balance = { goals, nutritionOf: recipe => recipeNutritionIndex.peek(recipe), doublePortions: doubling,
          portionsOf: entry => entryPortions(storedPortions, entry.id) };
      }
      setProposals(randomWeekPlan(weekStart, plan.items, recipes, Math.random, scope === 'custom' ? excluded : [], previewDay, snacks, proposals, end, balance));
      setDrawn(true);
    } catch (cause) {
      if (active.current) setError(cause instanceof Error ? cause.message : t('mealPlan.genericRandomError'));
    } finally {
      inFlight.current = false;
      if (active.current) { setLoading(false); setNutritionRead(null); }
    }
  };

  // The dishes shown each day (planned and proposed) are read once per version, so their totals can be drawn.
  const shownRecipes = drawn && goalsSet ? [...new Map([...planned.flatMap(item => item.recipe ? [item.recipe] : []),
    ...currentProposals.map(item => item.recipe)].map(recipe => [`${recipe.id}@${recipe.updatedAt ?? ''}`, recipe])).values()] : [];
  const [, setNutritionReady] = useState(0);
  const nutritionTried = useRef(new Set<string>());
  const unreadKey = shownRecipes.filter(recipe => recipeNutritionIndex.peek(recipe) === undefined
    && !nutritionTried.current.has(`${recipe.id}@${recipe.updatedAt ?? ''}`)).map(recipe => recipe.id).join(',');
  useEffect(() => {
    if (!unreadKey) return;
    const toRead = shownRecipes.filter(recipe => recipeNutritionIndex.peek(recipe) === undefined);
    Promise.allSettled(toRead.map(recipe => recipeNutritionIndex.read(recipe).finally(() => {
      nutritionTried.current.add(`${recipe.id}@${recipe.updatedAt ?? ''}`);
    }))).then(() => { if (active.current) setNutritionReady(count => count + 1); });
    // shownRecipes follows unreadKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unreadKey]);

  // The day's planned and proposed dishes against the goals, drawn like the planning day; "≥" when one is unknown.
  const dayStates = (date: string): PlanningNutritionState[] => {
    const dishes = [...planned.filter(item => item.date === date).flatMap(item => item.recipe ? [{ recipe: item.recipe, portions: entryPortions(storedPortions, item.id) }] : []),
      ...currentProposals.filter(item => item.date === date).map(item => ({ recipe: item.recipe, portions: item.portions ?? 1 }))];
    return dishes.map(({ recipe, portions }) => {
      const nutrition = recipeNutritionIndex.peek(recipe);
      if (nutrition === undefined) return nutritionTried.current.has(`${recipe.id}@${recipe.updatedAt ?? ''}`) ? { status: 'failed' } : { status: 'pending' };
      return { status: 'ready', nutrition: scaledNutrition(nutrition ?? undefined, portions) };
    });
  };

  const resetPreview = () => {
    generation.current++;
    setProposals(previous => previous.filter(item => item.manual)); setDrawn(false); setError(null); setEmpty(false); setUnavailable([]);
  };
  const chooseScope = (next: 'week' | 'custom') => {
    if (inFlight.current || committed.current) return;
    resetPreview(); setScope(next);
  };
  const chooseEnd = (date: string, preset: 'week' | 3 | 7 | 'custom' = 'custom') => {
    if (inFlight.current || committed.current || date < start || date < formatCivilDate(new Date())) return;
    resetPreview(); setEnd(date); setRangePreset(preset); setChoosingEnd(false);
  };
  const toggleMeal = (key: string) => {
    if (inFlight.current || committed.current) return;
    resetPreview();
    setExcluded(previous => previous.includes(key) ? previous.filter(item => item !== key) : [...previous, key]);
  };

  const fillSnacks = () => {
    if (inFlight.current || committed.current || rangePending) return;
    const additions = snackDates.map((date): WeekSnackSlot => ({ date, entryType: 'snack', snackId: String(++nextSnack.current) }));
    setSnacks(previous => [...previous, ...additions]);
  };
  const addSnack = (date: string) => {
    if (inFlight.current || committed.current || rangePending || date < formatCivilDate(new Date()) || !days.includes(date)) return;
    const snack: WeekSnackSlot = { date, entryType: 'snack', snackId: String(++nextSnack.current) };
    setSnacks(previous => [...previous, snack]);
  };
  const removeSnack = (key: string) => {
    if (inFlight.current || committed.current) return;
    setSnacks(previous => previous.filter(item => weekProposalKey(item) !== key));
  };

  const loadChoices = async () => {
    const request = ++choiceRequest.current;
    setLoadingChoices(true); setChoiceError(null);
    try {
      const recipes: RecipeSummary[] = [];
      for (let page = 1; ; page++) {
        const result = await api.getRecipes({ page, perPage: 100 });
        if (!active.current || request !== choiceRequest.current) return;
        recipes.push(...result.items);
        if (page >= result.total_pages) break;
      }
      setLibrary([...new Map(recipes.map(recipe => [recipe.id, recipe])).values()]);
    } catch (cause) {
      if (active.current && request === choiceRequest.current) setChoiceError(cause instanceof Error ? cause.message : t('mealPlan.genericRandomError'));
    } finally {
      if (active.current && request === choiceRequest.current) setLoadingChoices(false);
    }
  };
  const startAdd = (slot: WeekMealSlot) => {
    if (inFlight.current || committed.current || rangePending || slot.date < formatCivilDate(new Date()) || !days.includes(slot.date)
      || (slot.entryType !== 'snack' && occupied.has(weekMealKey(slot.date, slot.entryType)))) return;
    setAddingSlot(slot); setEditingKey(weekProposalKey(slot)); setSearch(''); setVisibleRecipes(30); setChoiceError(null);
    if (!library.length) void loadChoices();
  };
  const cancelEdit = () => {
    choiceRequest.current++; setLoadingChoices(false); setChoiceError(null); setAddingSlot(null);
    Keyboard.dismiss(); setEditingKey(null); setSearch(''); setVisibleRecipes(30);
  };
  const startEdit = (key: string) => {
    if (inFlight.current || committed.current) return;
    setAddingSlot(null); setEditingKey(key); setSearch(''); setVisibleRecipes(30);
  };
  // ×1 / ×2 on one proposal: an explicit choice, kept by later draws like a replaced recipe.
  const togglePortions = (key: string) => {
    if (inFlight.current || committed.current || !active.current) return;
    setProposals(previous => previous.map(item => {
      if (weekProposalKey(item) !== key) return item;
      const { portions, ...rest } = item;
      return portions === 2 ? { ...rest, manual: true } : { ...rest, manual: true, portions: 2 };
    }));
  };
  const editMeal = (key: string, recipe: RecipeSummary | null) => {
    if (inFlight.current || committed.current || !active.current) return;
    const slot = proposals.find(item => weekProposalKey(item) === key) ?? addingSlot;
    if (!slot || slot.date < formatCivilDate(new Date()) || (recipe && !isRecipeForMeal(recipe, slot.entryType, true))) return;
    if (recipe && slot.entryType !== 'snack' && occupied.has(weekMealKey(slot.date, slot.entryType))) return;
    setProposals(previous => {
      if (!recipe) return previous.filter(item => weekProposalKey(item) !== key);
      // A replaced recipe keeps the slot's portions.
      const choice = { ...slot, recipe, manual: true };
      return previous.some(item => weekProposalKey(item) === key)
        ? previous.map(item => weekProposalKey(item) === key ? choice : item) : [...previous, choice];
    });
    if (recipe) setExcluded(previous => previous.filter(item => item !== key));
    if (!recipe) setRemoved(true);
    cancelEdit();
  };

  const confirm = async () => {
    if (inFlight.current || committed.current || rangePending || editing || !proposals.length) return;
    const firstDate = formatCivilDate(new Date());
    const remaining = proposals.filter(item => item.date >= firstDate && item.date >= weekStart && item.date <= end);
    setToday(firstDate);
    if (!remaining.length) { setProposals([]); return; }
    if (remaining.some(item => !isRecipeForMeal(item.recipe, item.entryType, true))) {
      setError(t('mealPlan.invalidMealRecipe')); return;
    }
    inFlight.current = true;
    setSaving(true); setError(null);
    const doubled: { entryId: number; date: string; portions: EntryPortions }[] = [];
    try {
      // Recheck occupancy immediately before writing; keep other users' additions.
      const latest = await api.getMealPlans(firstDate > weekStart ? firstDate : weekStart, end);
      if (!active.current) return;
      committed.current = true;
      setSubmitted(true);
      await saveRandomWeek(remaining, latest.items, data => api.createMealPlan(data), (proposal, entry) => {
        if (proposal.portions === 2 && entry) doubled.push({ entryId: entry.id, date: entry.date, portions: 2 });
        if (active.current) setSaved(count => count + 1);
      }, () => active.current);
      await setPortions(doubled);
      if (active.current) { onSaved(); onClose(); }
    } catch (cause) {
      if (active.current) {
        setError(committed.current ? t('mealPlan.weekPartialError') : cause instanceof Error ? cause.message : t('mealPlan.genericAddError'));
        await setPortions(doubled);
        onSaved();
      }
    } finally {
      inFlight.current = false;
      if (active.current) setSaving(false);
    }
  };
  const dateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(i18n.resolvedLanguage ?? i18n.language,
    { weekday: 'long', day: 'numeric', month: 'short' });
  const dayLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(i18n.resolvedLanguage ?? i18n.language,
    { weekday: 'long' });
  const rangeDateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(i18n.resolvedLanguage ?? i18n.language,
    { day: 'numeric', month: 'short', year: 'numeric' });
  const renderPlanned = (entry: MealPlanEntry) => {
    const caption = `${t(`mealPlan.mealTypes.${entry.entryType}`)} · ${t('mealPlan.weekPlanned')}`;
    return <View key={`planned-${entry.id}`} style={styles.meal}>
      {entry.recipe ? <WeekRecipeRow compact recipe={entry.recipe} serverUrl={serverUrl} token={token} captionMeal={entry.entryType} caption={caption} />
        : <View style={styles.note}>
          <Text style={styles.status}>{caption}</Text>
          <Text style={styles.mealLabel}>{entry.title || entry.text || t('mealPlan.untitled')}</Text>
          {entry.title && entry.text ? <Text style={styles.copy}>{entry.text}</Text> : null}
        </View>}
    </View>;
  };
  const renderProposal = (item: WeekProposal) => {
    const key = weekProposalKey(item);
    const context = `${dateLabel(item.date)} · ${t(`mealPlan.mealTypes.${item.entryType}`)} · ${item.recipe.name}`;
    return <View key={key} style={styles.meal}>
      <WeekRecipeRow compact recipe={item.recipe} serverUrl={serverUrl} token={token} captionMeal={item.entryType} caption={t(`mealPlan.mealTypes.${item.entryType}`)}>
        {(doubling || item.portions === 2) && <ActionButton compact label="×2" selected={item.portions === 2}
          leading={<Text style={[styles.portions, item.portions === 2 && styles.portionsOn]}>×2</Text>}
          accessibilityLabel={t('mealPlan.doublePortionFor', { context })} disabled={loading || saving || submitted}
          onPress={() => togglePortions(key)} />}
        <ActionButton compact appearance="plain" icon="pencil" label={t('mealPlan.weekReplaceMeal', { context })}
          disabled={loading || saving || submitted} onPress={() => startEdit(key)} />
        <ActionButton compact appearance="plain" icon="trash" label={t('mealPlan.weekRemoveMeal', { context })}
          disabled={loading || saving || submitted} onPress={() => editMeal(key, null)} />
      </WeekRecipeRow>
    </View>;
  };
  if (choosingEnd) return <AppSheet visible expand title={t('mealPlan.rangeChooseEnd')} onClose={onClose} onBack={() => setChoosingEnd(false)}>
    <RandomPlanDatePicker value={end} minDate={start} onChange={chooseEnd} onClose={() => setChoosingEnd(false)} />
  </AppSheet>;
  if (editing) return <AppSheet visible expand title={t(editing.recipe ? 'mealPlan.weekReplaceTitle' : 'mealPlan.modeRecipe')} onClose={onClose} onBack={cancelEdit}>
    <Text style={styles.heading}>{dayLabel(editing.date)} · {t(`mealPlan.mealTypes.${editing.entryType}`)}</Text>
    <SearchField accessibilityLabel={t('mealPlan.searchPlaceholder')} placeholder={t('mealPlan.searchPlaceholder')}
      value={search} onChangeText={value => { setSearch(value); setVisibleRecipes(30); }} onClear={() => { setSearch(''); setVisibleRecipes(30); }} />
    {matches.slice(0, visibleRecipes).map(recipe => <TouchableOpacity key={recipe.id} activeOpacity={0.75}
      accessibilityRole="button" accessibilityLabel={t('mealPlan.weekChooseNamed', { name: recipe.name })}
      onPress={() => editMeal(editingKey!, recipe)}>
      <AppCard variant="inset">
        <WeekRecipeRow recipe={recipe} serverUrl={serverUrl} token={token} />
      </AppCard>
    </TouchableOpacity>)}
    {loadingChoices && <DelayedSpinner color={colors.primary} />}
    {choiceError && <Text accessibilityRole="alert" style={styles.error}>{choiceError}</Text>}
    {choiceError && <ActionButton label={t('common.retry')} onPress={() => { void loadChoices(); }} />}
    {!loadingChoices && !choiceError && !matches.length && <Text style={styles.copy}>{t('mealPlan.noRecipesFoundAlert')}</Text>}
    {matches.length > visibleRecipes && <ActionButton label={t('mealPlan.weekMoreRecipes')}
      onPress={() => setVisibleRecipes(count => count + 30)} />}
  </AppSheet>;
  const blocked = rangePending || loading || saving || submitted;
  const add = { label: t('mealPlan.weekRandomConfirm', { count: currentProposals.length }),
    onPress: confirm, loading: saving, disabled: blocked || !currentProposals.length };
  return <AppSheet visible expand title={t('mealPlan.weekRandomTitle')} busy={saving} onClose={onClose}
    confirm={drawn ? add : { label: t('mealPlan.weekRandomDraw'), onPress: draw, loading, disabled: blocked || !selectedCount }}>
    {!drawn && currentProposals.length > 0 && <ActionButton {...add} />}
    {!drawn && <Card><View style={styles.rangeCard}>
      <Text style={styles.mealLabel}>{t('mealPlan.rangeTitle')}</Text>
      <View style={styles.choices}>
        <ToggleChip label={t('mealPlan.rangeWeekEnd')} active={rangePreset === 'week' && end === weekEnd}
          disabled={loading || saving || submitted || weekEnd < start} onPress={() => chooseEnd(weekEnd, 'week')} />
        {([3, 7] as const).map(count => {
          const date = formatCivilDate(addCalendarDays(new Date(`${start}T12:00:00`), count - 1));
          const selected = rangePreset === count && end === date;
          return <ToggleChip key={count} label={t('mealPlan.rangeDays', { count })} active={selected}
            disabled={loading || saving || submitted} onPress={() => chooseEnd(date, count)} />;
        })}
      </View>
      <ActionButton icon="calendar" label={t('mealPlan.rangeUntil', { date: rangeDateLabel(end) })}
        accessibilityLabel={t('mealPlan.rangeChooseEnd')} disabled={loading || saving || submitted} onPress={() => setChoosingEnd(true)} />
    </View></Card>}
    {!drawn && goalsSet && <ActionButton label={t('mealPlan.balanceGoals')} icon="flame" selected={balancing}
      accessibilityHint={t('mealPlan.balanceGoalsHint')} disabled={loading || saving || submitted}
      onPress={() => setBalanceChoice(!balancing)} />}
    {!drawn && balancing && <ActionButton label={t('mealPlan.doublePortions')} selected={doubling}
      accessibilityHint={t('mealPlan.doublePortionsHint')} disabled={loading || saving || submitted}
      onPress={() => setDoubleChoice(!doubling)} />}
    {!drawn && <View style={styles.choices}>
      <ToggleChip label={t('mealPlan.weekScopeAll')} active={scope === 'week'}
        disabled={loading || saving || submitted} onPress={() => chooseScope('week')} />
      <ToggleChip label={t('mealPlan.weekScopeCustom')} active={scope === 'custom'}
        disabled={loading || saving || submitted} onPress={() => chooseScope('custom')} />
    </View>}
    {!drawn && <ActionButton label={t('mealPlan.fillSnacks')} icon="cookie"
      disabled={blocked || rangePending || !snackDates.length} onPress={fillSnacks} />}
    <View style={styles.toolbar}>
      {!rangePending && <Text accessibilityLiveRegion="polite" style={styles.count}>{t('mealPlan.weekScopeCount', { count: drawn ? currentProposals.length : selectedCount })}</Text>}
      {drawn && <View style={styles.toolbarActions}>
        <ActionButton compact label={t('mealPlan.weekScopeEdit')} icon="settings" disabled={loading || saving || submitted}
          onPress={resetPreview} />
        <ActionButton compact label={t('mealPlan.randomAgain')} icon="shuffle"
          disabled={rangePending || loading || saving || submitted || !selectedCount} loading={loading} onPress={draw} />
      </View>}
    </View>
    {rangePending && !rangeError && <DelayedSpinner color={colors.primary} accessibilityLabel={t('mealPlan.rangeLoading')} />}
    {rangeError && <Text accessibilityRole="alert" style={styles.error}>{rangeError}</Text>}
    {rangeError && <ActionButton label={t('common.retry')} onPress={() => setRangeRetry(count => count + 1)} />}
    {!days.length && <Text style={styles.copy}>{t('mealPlan.rangePast')}</Text>}
    {!rangePending && !selectedCount && slots.length > 0 && <Text style={styles.copy}>{t(freeSlots.length ? 'mealPlan.weekScopeNone' : 'mealPlan.weekRandomFull')}</Text>}
    {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {submitted && <Text accessibilityLiveRegion="polite" style={styles.copy}>{t('mealPlan.weekRandomSaved', { count: saved })}</Text>}
    {loading && <ActivityIndicator color={colors.primary} />}
    {loading && nutritionRead && nutritionRead.total > 0 && <Text accessibilityLiveRegion="polite" style={styles.copy}>
      {t('mealPlan.balanceReading', { done: nutritionRead.done, total: nutritionRead.total })}</Text>}
    {empty && <Text style={styles.copy}>{t('mealPlan.noRecipesFoundAlert')}</Text>}
    {unavailable.length > 0 && <Text accessibilityRole="alert" style={styles.copy}>{t('mealPlan.missingMealCategories', {
      meals: unavailable.map(type => t(`mealPlan.mealTypes.${type}`)).join(', '),
    })}</Text>}
    {drawn && !loading && !empty && !error && !unavailable.length && !currentProposals.length && <Text style={styles.copy}>{t(removed ? 'mealPlan.weekPreviewEmpty' : 'mealPlan.weekRandomFull')}</Text>}
    {!rangePending && days.map(date => {
      const existing = planned.filter(item => item.date === date);
      const draft = currentProposals.filter(item => item.date === date);
      const pendingSnacks = snacks.filter(item => item.date === date && !draft.some(proposal => weekProposalKey(proposal) === weekProposalKey(item)));
      const upcoming = date >= today;
      return <Card key={date}><View style={styles.day}>
        <Text accessibilityRole="header" style={styles.heading}>{dateLabel(date)}</Text>
        {drawn && goalsSet && <PlanningDayNutritionTotal states={dayStates(date)} goals={goals} style={styles.dayTotal} />}
        {MAIN_MEAL_TYPES.map(type => {
          const meals = existing.filter(item => item.entryType === type);
          const proposal = draft.find(item => item.entryType === type);
          const key = weekMealKey(date, type);
          const selected = scope === 'week' || !excluded.includes(key);
          if (meals.length) return meals.map(renderPlanned);
          if (proposal) return renderProposal(proposal);
          if (!upcoming) return null;
          return <View key={key} style={styles.pendingRow}>
            {scope === 'custom' && !drawn ? <ActionButton label={t(`mealPlan.mealTypes.${type}`)}
              accessibilityLabel={`${t(`mealPlan.mealTypes.${type}`)} · ${dateLabel(date)}`}
              selected={selected} appearance="plain"
              disabled={loading || saving || submitted} onPress={() => toggleMeal(key)} />
              : <MealLabel type={type} label={t(`mealPlan.mealTypes.${type}`)} style={styles.mealLabel} />}
            <ActionButton compact icon="plus" appearance="plain"
              label={t('mealPlan.addToMeal', { meal: `${t(`mealPlan.mealTypes.${type}`)} · ${dateLabel(date)}` })}
              disabled={loading || saving || submitted} onPress={() => startAdd({ date, entryType: type })} />
          </View>;
        })}
        {existing.filter(item => item.entryType === 'snack' || isUnassignedMeal(item)).map(renderPlanned)}
        {draft.filter(item => item.entryType === 'snack').map(renderProposal)}
        {upcoming && pendingSnacks.map(item => <View key={weekProposalKey(item)} style={styles.pendingRow}>
          <View style={styles.pendingContent}>
            <Text style={styles.mealLabel}>{t('mealPlan.mealTypes.snack')}</Text>
          </View>
          <ActionButton compact icon="plus" appearance="plain"
            label={t('mealPlan.addToMeal', { meal: `${t('mealPlan.mealTypes.snack')} · ${dateLabel(date)}` })}
            disabled={loading || saving || submitted} onPress={() => startAdd(item)} />
          <ActionButton compact appearance="plain" icon="x"
            label={t('mealPlan.weekRemoveMeal', { context: `${dateLabel(date)} · ${t('mealPlan.mealTypes.snack')}` })}
            disabled={loading || saving || submitted} onPress={() => removeSnack(weekProposalKey(item))} />
        </View>)}
        {!upcoming && !existing.length && !draft.length && <Text style={styles.emptyDay}>{t('mealPlan.weekEmptyDay')}</Text>}
        {upcoming && <ActionButton label={t('mealPlan.addSnack')} appearance="plain"
          accessibilityLabel={`${t('mealPlan.addSnack')} · ${dateLabel(date)}`}
          disabled={loading || saving || submitted} onPress={() => addSnack(date)} />}
      </View></Card>;
    })}
  </AppSheet>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  rangeCard: { padding: 16, gap: 12 },
  day: { padding: 16, gap: 6 },
  portions: { fontSize: typography.size.md, fontWeight: typography.weight.semibold, color: colors.textSecondary },
  portionsOn: { color: colors.accentText },
  heading: { fontSize: typography.size.lg, fontWeight: typography.weight.semibold, color: colors.textPrimary },
  copy: { fontSize: typography.size.md, color: colors.textSecondary },
  count: { fontSize: typography.size.md, fontWeight: typography.weight.semibold, color: colors.textSecondary },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  toolbarActions: { flexDirection: 'row', gap: 8 },
  meal: { paddingTop: 12, marginTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
  note: { gap: 4 },
  pendingRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingTop: 8 },
  pendingContent: { flex: 1, gap: 4 },
  mealLabel: { fontSize: typography.size.md, fontWeight: typography.weight.medium, color: colors.textPrimary, flexShrink: 1 },
  status: { fontSize: typography.size.sm, color: colors.textSecondary, flexShrink: 1 },
  // Under the date heading: the line goes below the totals instead of above them.
  dayTotal: { paddingTop: 0, paddingBottom: 12, borderTopWidth: 0, borderBottomWidth: 1, borderBottomColor: colors.border },
  emptyDay: { fontSize: typography.size.sm, color: colors.textSecondary, paddingTop: 12 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 8 },
  error: { fontSize: typography.size.md, color: colors.error },
});
