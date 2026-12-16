import DelayedSpinner from '../components/DelayedSpinner';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import ActionButton from '../components/ActionButton';
import AppIcon from '../components/AppIcon';
import AppSheet from '../components/AppSheet';
import PlanningRecipeChoice from '../components/PlanningRecipeChoice';
import PlanningRepeat from '../components/PlanningRepeat';
import SearchField from '../components/SearchField';
import { Card, CardRow } from '../components/controls/Card';
import { Segmented } from '../components/controls/Segmented';
import { AppAlert as Alert } from '../lib/appAlert';
import { mealIcon } from '../lib/categoryLabel';
import { formatCivilDate } from '../lib/civilDate';
import { formatLocalDate } from '../lib/dateFormat';
import { defaultRepeat, repeatDates, type RepeatPlan } from '../lib/mealPlanRepeat';
import { MEAL_DESTINATIONS, type MealDestination } from '../lib/mealPlanPresentation';
import { MealSlotOccupiedError, mealSlotOccupied } from '../lib/mealPlanSlots';
import { loadMealRecipes, drawMealRecipe } from '../lib/mealRecipeChoices';
import { isRecipeForMeal } from '../lib/mealRecipeEligibility';
import { successHaptic } from '../lib/successHaptic';
import { type ThemeColors, layout, spacing, typography, useTheme, useThemedStyles } from '../theme';
import type { CreateMealPlanEntry, MealPlanEntry, RecipeSummary } from '../types';

export type MealReplacement = { recipe: RecipeSummary } | { title: string };

interface Options {
  /** The plan as known on screen: occupied main meals stay out of reach. */
  entries: MealPlanEntry[];
  /** Writes one entry; with a preview the screen shows it at once as pending. */
  addEntry: (data: CreateMealPlanEntry, preview?: Pick<MealPlanEntry, 'recipe' | 'title'>) => Promise<void>;
  replaceEntry?: (entry: MealPlanEntry, change: MealReplacement, isOpen: () => boolean) => Promise<void>;
  /** Reads the plan again after another device took the meal meanwhile. */
  refresh: () => void | Promise<void>;
}

/**
 * The add-a-meal sheet of Planning, for any screen holding a plan: `openAdd(date, meal)` opens it on
 * that day and meal and `sheet` is the element to render. Nothing is written before an explicit choice.
 */
export function usePlanningAdd({ entries, addEntry, replaceEntry, refresh }: Options) {
  const { colors } = useTheme();
  const addStyles = useThemedStyles(createAddStyles);
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const mealTypeLabels = new Map(MEAL_DESTINATIONS.map(type => [type, t(`mealPlan.mealTypes.${type}`)]));
  const [showAdd, setShowAdd] = useState(false);
  const [addDate, setAddDate] = useState(() => formatCivilDate(new Date()));
  const [addMealType, setAddMealType] = useState<MealDestination | undefined>('dinner');
  const [replacement, setReplacement] = useState<MealPlanEntry | null>(null);
  const originalId = replacement?.recipeId ?? replacement?.recipe?.id;
  const [repeat, setRepeat] = useState<RepeatPlan>(() => defaultRepeat(formatCivilDate(new Date())));
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [repeatProgress, setRepeatProgress] = useState<string | null>(null);
  const [recipeSearch, setRecipeSearch] = useState('');
  const [matches, setMatches] = useState<RecipeSummary[]>([]);
  const searchResults = originalId ? matches.filter(recipe => recipe.id !== originalId) : matches;
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [randomRecipe, setRandomRecipe] = useState<RecipeSummary | null>(null);
  const [drawing, setDrawing] = useState(false);
  const randomGeneration = useRef(0);
  const randomInFlight = useRef(false);
  const addInFlight = useRef(false);
  const addCompleted = useRef(false);
  const mounted = useRef(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchGeneration = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      randomGeneration.current += 1;
      searchGeneration.current += 1;
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, []);
  const closeAdd = () => {
    if (addInFlight.current) return;
    randomGeneration.current += 1;
    randomInFlight.current = false;
    setDrawing(false);
    searchGeneration.current += 1;
    if (searchTimer.current) clearTimeout(searchTimer.current);
    setShowAdd(false);
  };

  const handleRecipeSearch = useCallback((term: string, meal: MealDestination | undefined) => {
    setRecipeSearch(term);
    const generation = ++searchGeneration.current;
    if (searchTimer.current) clearTimeout(searchTimer.current);
    setSearchError(null);
    setMatches([]);
    setSearchLoading(true);
    searchTimer.current = setTimeout(async () => {
      setSearchLoading(true);
      try {
        const recipes = await loadMealRecipes(meal, term, () => mounted.current && generation === searchGeneration.current);
        if (mounted.current && generation === searchGeneration.current) setMatches(recipes.filter(recipe => !meal || isRecipeForMeal(recipe, meal, true)));
      } catch (error) {
        if (generation === searchGeneration.current) {
          setSearchError(error instanceof Error ? error.message : t('common.searchUnavailable'));
        }
      } finally {
        if (generation === searchGeneration.current) setSearchLoading(false);
      }
    }, term.trim() ? 400 : 0);
  }, [t]);

  const currentEntries = useRef(entries);
  currentEntries.current = entries;

  const openPicker = (date: string, mealType: MealDestination | undefined, target: MealPlanEntry | null) => {
    if (addInFlight.current || !mounted.current) return false;
    setReplacement(target);
    addCompleted.current = false;
    setAddDate(date);
    setAddMealType(mealType);
    setRepeat(defaultRepeat(date));
    setRepeatOpen(false);
    randomGeneration.current += 1;
    randomInFlight.current = false;
    setDrawing(false);
    setRandomRecipe(null);
    handleRecipeSearch('', mealType);
    setShowAdd(true);
    return true;
  };

  const openAdd = (date: string, meal: MealDestination) =>
    !mealSlotOccupied(currentEntries.current, date, meal) && openPicker(date, meal, null);
  const openReplace = (entry: MealPlanEntry) => {
    if (!replaceEntry || entry.id < 0) return false;
    // Legacy courses have no tab; keep their type and allow the full library.
    return openPicker(entry.date, MEAL_DESTINATIONS.find(type => type === entry.entryType), entry);
  };

  // A single explicit addition closes the chooser at once and shows the meal as pending while
  // Mealie confirms it. A refusal removes it again and offers an explicit retry of the same write.
  const addOptimistically = (data: CreateMealPlanEntry, preview: Pick<MealPlanEntry, 'recipe' | 'title'>) => {
    addEntry(data, preview).then(successHaptic, (cause: unknown) => {
      if (!mounted.current) return;
      const message = cause instanceof Error ? cause.message : t('mealPlan.genericAddError');
      if (cause instanceof MealSlotOccupiedError) {
        // Another device planned this meal meanwhile: show what Mealie now has.
        void refresh();
        Alert.alert(t('common.error'), message);
        return;
      }
      Alert.alert(t('common.error'), message, [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('common.retry'), onPress: () => {
          if (mounted.current && !mealSlotOccupied(currentEntries.current, data.date, data.entryType)) addOptimistically(data, preview);
        } },
      ]);
    });
  };

  // One explicit entry per repeated day. Main meals already planned are kept and skipped;
  // snacks may repeat. A network failure stops the series and reports what was written.
  const submitEntries = async (entry: { recipeId?: string; title?: string }, preview: Pick<MealPlanEntry, 'recipe' | 'title'>) => {
    if (!addMealType || replacement) return;
    const dates = repeatDates(addDate, repeat);
    if (!dates.length) { Alert.alert(t('mealPlan.repeat'), t('mealPlan.repeatNoDay')); return; }
    const series = dates.length > 1;
    if (!series) {
      addCompleted.current = true;
      setShowAdd(false);
      addOptimistically({ date: dates[0], entryType: addMealType, ...entry }, preview);
      return;
    }
    addInFlight.current = true;
    setAdding(true);
    let added = 0;
    let kept = 0;
    let failure: string | null = null;
    try {
      for (const [index, date] of dates.entries()) {
        if (!mounted.current) return;
        if (series) setRepeatProgress(t('mealPlan.repeatProgress', { done: index + 1, total: dates.length }));
        if (series && mealSlotOccupied(currentEntries.current, date, addMealType)) { kept++; continue; }
        try {
          await addEntry({ date, entryType: addMealType, ...entry });
          added++;
        } catch (e) {
          if (series && e instanceof MealSlotOccupiedError) { kept++; continue; }
          const message = e instanceof Error ? e.message : t('mealPlan.genericAddError');
          failure = series ? t('mealPlan.repeatStopped', { date: formatLocalDate(new Date(date + 'T12:00:00'), locale, { day: 'numeric', month: 'long' }), error: message }) : message;
          break;
        }
      }
      if (!mounted.current) return;
      const report = [added ? t('mealPlan.repeatAdded', { count: added }) : null,
        kept ? t('mealPlan.repeatKept', { count: kept }) : null, failure].filter(Boolean).join('\n');
      if (!added) {
        Alert.alert(failure ? t('common.error') : t('mealPlan.repeat'), failure ? report : t('mealPlan.repeatAllPlanned'));
        return;
      }
      addCompleted.current = true;
      setShowAdd(false);
      successHaptic();
      if (kept || failure) Alert.alert(t('mealPlan.repeatPartialTitle'), report);
    } finally {
      addInFlight.current = false;
      if (mounted.current) { setAdding(false); setRepeatProgress(null); }
    }
  };

  const submitReplacement = async (change: MealReplacement) => {
    if (!replacement || !replaceEntry || addInFlight.current || addCompleted.current || !mounted.current) return;
    addInFlight.current = true;
    setAdding(true);
    Keyboard.dismiss();
    randomGeneration.current += 1;
    randomInFlight.current = false;
    setDrawing(false);
    try {
      await replaceEntry(replacement, change, () => mounted.current);
      if (!mounted.current) return;
      addCompleted.current = true;
      setShowAdd(false);
      successHaptic();
    } catch (cause) {
      if (!mounted.current) return;
      void refresh();
      Alert.alert(t('common.error'), cause instanceof Error ? cause.message : t('recipePlan.saveError'));
    } finally {
      addInFlight.current = false;
      if (mounted.current) setAdding(false);
    }
  };

  const handleAddRecipe = async (recipe: RecipeSummary) => {
    if (addInFlight.current || addCompleted.current || !mounted.current) return;
    if (addMealType && !isRecipeForMeal(recipe, addMealType, true)) {
      Alert.alert(t('common.error'), t('mealPlan.invalidMealRecipe')); return;
    }
    if (!replacement) {
      await submitEntries({ recipeId: recipe.id }, { recipe });
      return;
    }
    if (recipe.id !== originalId) await submitReplacement({ recipe });
  };

  const handleRandom = async () => {
    const meal = addMealType;
    if (addInFlight.current || addCompleted.current || !mounted.current || randomInFlight.current) return;
    randomInFlight.current = true;
    const generation = ++randomGeneration.current;
    setDrawing(true);
    setRandomRecipe(null);
    try {
      const recipe = await drawMealRecipe(meal, () => mounted.current && generation === randomGeneration.current, originalId);
      if (!mounted.current || generation !== randomGeneration.current) return;
      if (!recipe || (meal && !isRecipeForMeal(recipe, meal))) {
        Alert.alert(replacement || !meal ? t('mealPlan.noRecipesFound') : t('mealPlan.noRecipesForMeal', { meal: mealTypeLabels.get(meal) })); return;
      }
      setRandomRecipe(recipe);
    } catch (e) {
      if (mounted.current && generation === randomGeneration.current) Alert.alert(t('common.error'), e instanceof Error ? e.message : t('mealPlan.genericRandomError'));
    } finally {
      if (mounted.current && generation === randomGeneration.current) {
        randomInFlight.current = false;
        setDrawing(false);
      }
    }
  };

  // A dish without a Mealie recipe (for example "knacki steak") is a plan entry with only a title.
  const freeTitle = recipeSearch.trim().slice(0, 120);
  const replacingNote = Boolean(replacement && !originalId);
  const noteLabel = t(replacingNote ? 'mealPlan.replaceWithNote' : 'mealPlan.addFreeMeal', { name: freeTitle });
  const offerFreeMeal = Boolean(freeTitle) && (replacingNote
    ? freeTitle !== (replacement?.title || replacement?.text)?.trim()
    : !replacement && !searchLoading && !searchError
      && !searchResults.some(recipe => recipe.name.trim().toLocaleLowerCase() === freeTitle.toLocaleLowerCase()));
  const addHint = replacement ? t('recipePlan.replaceShort') : t('mealPlan.addToMeal', { meal: addMealType && mealTypeLabels.get(addMealType) });
  const placeholder = t(originalId ? 'mealPlan.searchPlaceholder' : 'mealPlan.searchOrNote');
  const handleAddFreeMeal = async () => {
    if (addInFlight.current || addCompleted.current || !mounted.current || !freeTitle) return;
    if (replacement) {
      if (replacingNote && offerFreeMeal) await submitReplacement({ title: freeTitle });
      return;
    }
    await submitEntries({ title: freeTitle }, { title: freeTitle });
  };

  // Another meal of the same day: what is shown and drawn follows it; nothing is written.
  const chooseMeal = (meal: MealDestination) => {
    if (replacement || meal === addMealType || addInFlight.current) return;
    randomGeneration.current += 1;
    randomInFlight.current = false;
    setDrawing(false);
    setRandomRecipe(null);
    setAddMealType(meal);
    handleRecipeSearch(recipeSearch, meal);
  };

  const drawRandom = () => {
    if (randomInFlight.current || addInFlight.current) return;
    void handleRandom();
  };

  const sheet = <AppSheet visible={showAdd} expand busy={adding} onClose={closeAdd}
    title={replacement ? t('recipePlan.replaceShort') : t('mealPlan.addToDay', { date: formatLocalDate(new Date(addDate + 'T12:00:00'), locale, { weekday: 'short', month: 'short', day: 'numeric' }) })}
    subtitle={replacement?.recipe?.name || replacement?.title || replacement?.text}
    top={<>
      {addMealType && <Segmented tabsLabel={t('recipePlan.meal')} value={addMealType} onChange={chooseMeal}
        segments={MEAL_DESTINATIONS.map(type => {
          const icon = mealIcon(type);
          return { value: type, label: mealTypeLabels.get(type) ?? type, disabled: adding || (replacement ? type !== addMealType : mealSlotOccupied(entries, addDate, type)),
            icon: icon ? (color: string) => <AppIcon name={icon} size={18} color={color} /> : undefined };
        })} />}
      <SearchField accessibilityLabel={placeholder} value={recipeSearch}
        onChangeText={text => handleRecipeSearch(text, addMealType)} onClear={() => handleRecipeSearch('', addMealType)}
        placeholder={placeholder} isDisabled={adding} editable={!adding} />
    </>}>
    {!replacement && <PlanningRepeat start={addDate} value={repeat} open={repeatOpen} disabled={adding}
      onToggle={() => { Keyboard.dismiss(); setRepeatOpen(open => !open); }} onChange={setRepeat} />}
    {repeatProgress && <Text accessibilityLiveRegion="polite" style={addStyles.progress}>{repeatProgress}</Text>}
    <Card>
      {offerFreeMeal ? <CardRow first icon="note" label={noteLabel} labelLines={2} chevron={false}
        accessibilityLabel={noteLabel} accessibilityHint={t('mealPlan.freeMealHint')}
        disabled={adding} busy={adding} onPress={handleAddFreeMeal} /> : null}
      <CardRow first={!offerFreeMeal} icon="dice" label={t(randomRecipe ? 'mealPlan.randomAgain' : 'mealPlan.randomDraw')} chevron={false}
        accessibilityLabel={t(randomRecipe ? 'mealPlan.randomAgain' : 'mealPlan.randomDraw')}
        disabled={adding || drawing} busy={drawing} onPress={drawRandom}>
        {drawing && <ActivityIndicator color={colors.primary} />}
      </CardRow>
      {randomRecipe && <PlanningRecipeChoice replacing={Boolean(replacement)} recipe={randomRecipe} accessibilityLabel={replacement ? randomRecipe.name : t('mealPlan.randomConfirm')}
        accessibilityHint={replacement ? addHint : randomRecipe.name} disabled={adding || drawing} onPress={() => handleAddRecipe(randomRecipe)} />}
      {searchResults.filter(item => item.id !== randomRecipe?.id).map(item => <PlanningRecipeChoice replacing={Boolean(replacement)} key={item.id} recipe={item} accessibilityLabel={item.name} accessibilityHint={addHint}
        search={recipeSearch} disabled={adding} onPress={() => handleAddRecipe(item)} />)}
    </Card>
    {searchLoading ? <DelayedSpinner color={colors.primary} style={addStyles.loading} />
      : searchError ? <View style={addStyles.fields}>
        <Text accessibilityRole="alert" style={addStyles.errorText}>{searchError}</Text>
        <ActionButton label={t('common.retry')} icon="refresh" onPress={() => handleRecipeSearch(recipeSearch, addMealType)} />
      </View> : !searchResults.length && !(replacingNote && offerFreeMeal) ? <Text style={addStyles.emptyText}>{replacement || !addMealType || recipeSearch.trim() ? t('mealPlan.noRecipesFound')
        : t('mealPlan.noRecipesForMeal', { meal: mealTypeLabels.get(addMealType) })}</Text> : null}
  </AppSheet>;

  return { openAdd, openReplace, sheet };
}

const createAddStyles = (colors: ThemeColors) => StyleSheet.create({
  fields: { gap: layout.cardGap },
  progress: { color: colors.textSecondary, fontSize: typography.size.sm, lineHeight: 19 },
  loading: { marginVertical: layout.sectionGap },
  errorText: { color: colors.error, fontSize: typography.size.md, lineHeight: 22 },
  emptyText: { color: colors.textSecondary, textAlign: 'center', fontSize: typography.size.md, lineHeight: 22, marginVertical: spacing.md },
});
