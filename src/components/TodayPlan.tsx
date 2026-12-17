// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/features/recipes/components/
// today-section.tsx, today-slot-card.tsx and photo-chip.tsx, and lib/motion/press-scale.ts, licensed under the
// GNU AGPL-3.0. Changes: Mealie plan entries read through our API, Lucide meal glyphs through MealLabel, theme
// colours through StyleSheet, a long press offering Open, Cook, replacement and removal from the plan, time and kcal with their glyphs, and the add card
// opening Planning's add sheet or adding a random recipe directly with its dice.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Image, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useFocusEffectBesideSheets } from '../navigation/sheetFocus';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import AppIcon from './AppIcon';
import MealLabel from './MealLabel';
import { IconButton } from './controls/IconButton';
import { useAuth } from '../context/AuthContext';
import { useAuthenticatedImage } from '../hooks/useAuthenticatedImage';
import { useReducedMotion } from '../hooks/useReducedMotion';
import ActionButton from './ActionButton';
import { AppAlert } from '../lib/appAlert';
import { usePlanPortions } from '../hooks/usePlanPortions';
import { entryPortions } from '../lib/planPortions';
import AppSheet from './AppSheet';
import { Card, CardRow } from './controls/Card';
import { formatCivilDate } from '../lib/civilDate';
import { formatLocalDate } from '../lib/dateFormat';
import { drawMealRecipe } from '../lib/mealRecipeChoices';
import { mediumImpact } from '../lib/haptics';
import { successHaptic } from '../lib/successHaptic';
import { api, recipeImageUrl, type ShoppingRequestScope } from '../lib/mealieApi';
import { getMealPlanRevision } from '../lib/mealPlanChanges';
import { MEAL_DESTINATIONS } from '../lib/mealPlanPresentation';
import { usePlanningAdd, type MealReplacement } from '../hooks/usePlanningAdd';
import { usePlanningNutrition } from '../hooks/usePlanningNutrition';
import { headerCalories } from '../lib/recipeNutrition';
import { formatTimeText } from '../lib/timeEstimate';
import { compactDuration } from '../lib/compactDuration';
import { openingIndex, todaySlots, type TodaySlot } from '../lib/todayPlan';
import { type ThemeColors, layout, useTheme, useThemedStyles } from '../theme';
import type { CreateMealPlanEntry, MealPlanEntry } from '../types';

const TODAY_RECHECK_MS = 5 * 60 * 1000;
/** Every card is 172 by 244 pt with a 164 pt photo, so the row's cards line up. */
const CARD_WIDTH = 172;
const CARD_GAP = 12;
const STEP = CARD_WIDTH + CARD_GAP;
/** The scale a pressed card springs to, critically damped. */
const PRESSED = 0.96;
const SPRING = { damping: 30, stiffness: 260, mass: 1, overshootClamping: true };

interface Props {
  onOpen: (slug: string, name: string) => void;
  onCook: (slug: string, name: string) => void;
  /** A free note (no recipe): show the day in Planning. */
  onShowPlanning: () => void;
}

/** A card that springs smaller under the finger (not under Reduce Motion). */
function PressCard({ children, style, disabled, onPress, onLongPress, accessibilityLabel, accessibilityHint, accessibilityActions, onAccessibilityAction }: {
  children: ReactNode; style: object[]; disabled?: boolean; onPress: () => void; onLongPress?: () => void;
  accessibilityLabel: string; accessibilityHint?: string;
  accessibilityActions?: { name: string; label: string }[]; onAccessibilityAction?: (name: string) => void;
}) {
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const settle = (to: number) => { if (!reduceMotion) scale.set(withSpring(to, SPRING)); };
  return <Animated.View style={animated}>
    <Pressable disabled={disabled} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint}
      accessibilityActions={accessibilityActions} onAccessibilityAction={event => onAccessibilityAction?.(event.nativeEvent.actionName)}
      onPressIn={() => settle(PRESSED)} onPressOut={() => settle(1)} onPress={onPress} onLongPress={onLongPress} style={style}>
      {children}
    </Pressable>
  </Animated.View>;
}

/** A pill over the photo naming the slot with its glyph, or `+n` for the slot's other items. */
function PhotoChip({ children, end = false }: { children: ReactNode; end?: boolean }) {
  const styles = useThemedStyles(createStyles);
  return <View pointerEvents="none" style={[styles.chip, end ? styles.chipEnd : styles.chipStart]}>{children}</View>;
}

function SlotChip({ type }: { type: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return <PhotoChip><MealLabel type={type} label={t(`mealPlan.mealTypes.${type}`)} iconSize={14} iconColor={colors.textPrimary} style={styles.chipText} /></PhotoChip>;
}

type MealTarget = { name: string; entry: MealPlanEntry };

function PlannedCard({ slot, calories, onOpen, onCook, onShowPlanning, onMenu, drawing, onDraw }: {
  drawing: boolean; onDraw: (meal: string, entry: MealPlanEntry) => void;
  slot: TodaySlot; calories: string | null; onMenu: (target: MealTarget) => void;
} & Props) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { serverUrl, token } = useAuth();
  const [first] = slot.entries;
  const recipe = first?.recipe;
  const image = useAuthenticatedImage(recipe?.image && serverUrl ? recipeImageUrl(serverUrl, recipe.id, recipe.image, 'min') : undefined, token);
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [recipe?.id, recipe?.image]);
  if (!first) return null;
  const title = recipe?.name || first.title || first.text || t('mealPlan.untitled');
  const duration = recipe ? formatTimeText(recipe.totalTime) : '';
  const kcal = calories ? new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 0 }).format(Number(calories.replace(',', '.'))) : '';
  // Time and Mealie's kcal per serving, each with its glyph as on recipe cards and the recipe page; a note keeps its text.
  const facts = [
    ...duration ? [{ icon: 'clock' as const, value: compactDuration(duration), spoken: `${t('recipeHeader.duration')}: ${duration}` }] : [],
    ...kcal ? [{ icon: 'flame' as const, value: kcal, spoken: t('recipeHeader.caloriesSpoken', { value: kcal }) }] : [],
  ];
  const subtitle = recipe ? facts.map(fact => fact.spoken).join(', ') : first.title ? first.text : undefined;
  const overflow = slot.entries.length - 1;
  const meal = t(`mealPlan.mealTypes.${slot.type}`);
  const cook = () => { if (recipe) onCook(recipe.slug, recipe.name); };
  const open = () => { if (recipe) onOpen(recipe.slug, recipe.name); else onShowPlanning(); };
  const canReroll = (recipe || first.recipeId) && MEAL_DESTINATIONS.some(type => type === slot.type);
  return <View>
    <PressCard disabled={drawing} style={[styles.card, styles.planned]} onPress={open} onLongPress={recipe || first.id >= 0 ? () => { if (recipe) mediumImpact(); onMenu({ name: title, entry: first }); } : undefined}
      accessibilityLabel={[meal, title, subtitle, overflow > 0 ? `+${overflow}` : ''].filter(Boolean).join(', ')}
      accessibilityHint={recipe ? t('mealPlan.openRecipe', { name: recipe.name }) : undefined}
      accessibilityActions={recipe ? [{ name: 'cook', label: t('recipes.today.cook', { name: recipe.name }) }] : undefined}
      onAccessibilityAction={name => { if (name === 'cook') cook(); }}>
      {image && !failed ? <Image source={image} resizeMode="cover" style={styles.photo} onError={() => setFailed(true)} />
        : <View style={[styles.photo, styles.photoTile]}><AppIcon name={recipe ? 'utensils' : 'note'} size={30} color={colors.textSecondary} /></View>}
      <SlotChip type={slot.type} />
      {overflow > 0 ? <PhotoChip end><Text style={[styles.chipText, styles.chipCount]}>+{overflow}</Text></PhotoChip> : null}
      <View style={styles.copy}>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        {recipe ? facts.length > 0 && <View style={styles.facts}>
          {facts.map(fact => <View key={fact.icon} style={styles.fact}>
            <AppIcon name={fact.icon} size={14} color={colors.textSecondary} />
            <Text style={styles.subtitle} numberOfLines={1}>{fact.value}</Text>
          </View>)}
        </View> : subtitle ? <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
    </PressCard>
    {canReroll && <View style={styles.dice}>
      <IconButton icon="dice" busy={drawing || first.id < 0} label={t('recipes.today.reroll', { meal })}
        onPress={() => onDraw(slot.type, first)} />
    </View>}
  </View>;
}

/** An empty slot: the card chooses a recipe for it, only the dice adds a random recipe in one tap. */
function AddCard({ type, drawing, onPlan, onDraw }: { type: string; drawing: boolean; onPlan: (meal: string) => void; onDraw: (meal: string) => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const meal = t(`mealPlan.mealTypes.${type}`);
  return <View>
    <PressCard style={[styles.card, styles.add]} disabled={drawing} onPress={() => onPlan(type)} accessibilityLabel={t('mealPlan.addToMeal', { meal })}>
      <SlotChip type={type} />
      <AppIcon name="plus" size={26} color={colors.textSecondary} />
      <Text style={styles.addText}>{t('recipes.today.addRecipe')}</Text>
    </PressCard>
    <View style={styles.dice}><IconButton icon="dice" busy={drawing} label={t('recipes.today.random', { meal })} onPress={() => onDraw(type)} /></View>
  </View>;
}

/** Today's date, then a card per slot, opened on the next meal; a skeleton the size of the cards until the plan is known. */
export default function TodayPlan(props: Props) {
  const { t, i18n } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const [target, setTarget] = useState<MealTarget | null>(null);
  const { portions, setPortions } = usePlanPortions();
  const [removing, setRemoving] = useState(false);
  const deleting = useRef(false);
  const pending = useRef<(() => void) | null>(null);
  // Close the native sheet first. Pushing a recipe while the sheet still
  // owns focus can send Back to the wrong stack, especially on iOS.
  useFocusEffect(useCallback(() => {
    const run = pending.current;
    pending.current = null;
    run?.();
  }, []));
  const choose = (action: () => void) => {
    if (!target || pending.current || deleting.current) return;
    pending.current = action;
    setTarget(null);
  };
  const menuRecipe = target?.entry.recipe;
  const cancel = () => { if (!deleting.current) setTarget(null); };
  const [entries, setEntries] = useState<MealPlanEntry[]>();
  const [day, setDay] = useState(() => formatCivilDate(new Date()));
  const row = useRef<ScrollViewInstance>(null);
  const dragging = useRef(false);
  // Planning revision and day of the last successful read, and when it happened.
  const checked = useRef<{ key: string; at: number } | null>(null);
  const slots = todaySlots(entries ?? []);
  const removeFromPlan = async () => {
    if (!target || target.entry.id < 0 || deleting.current || pending.current) return;
    const { id, date } = target.entry;
    const today = formatCivilDate(new Date());
    if (date.slice(0, 10) !== today) {
      setTarget(null);
      setDay(today);
      void read();
      return;
    }
    deleting.current = true;
    setRemoving(true);
    try {
      await api.deleteMealPlan(id, target.entry);
      setEntries(list => list?.filter(entry => entry.id !== id));
      if (entryPortions(portions, id) !== 1) void setPortions([{ entryId: id, date, portions: 1 }]);
      setTarget(null);
    } catch {
      AppAlert.alert(t('common.error'), t('mealPlan.genericRemoveError'));
    } finally {
      deleting.current = false;
      setRemoving(false);
    }
  };
  const opensAt = () => openingIndex(slots, new Date().getHours()) * STEP;

  // A changed answer replaces the cards; a failed check leaves them in place rather than making them disappear.
  const read = useCallback((isCurrent: () => boolean = () => true) => {
    const today = formatCivilDate(new Date());
    const revision = getMealPlanRevision();
    const key = `${revision}:${today}`;
    const now = Date.now();
    return api.getTodayMeals()
      .then(next => {
        if (!isCurrent()) return;
        if (revision !== getMealPlanRevision()) {
          void read(isCurrent);
          return;
        }
        checked.current = { key, at: now };
        setEntries(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
      })
      .catch(() => { if (isCurrent()) setEntries(previous => previous ?? []); });
  }, []);

  useFocusEffectBesideSheets(useCallback(() => {
    // Returning to the tab reads again after a planning write in this app, on a new day, or once
    // a few minutes have passed (a change made on another device), not on every return.
    const today = formatCivilDate(new Date());
    setDay(today);
    const key = `${getMealPlanRevision()}:${today}`;
    if (checked.current?.key === key && Date.now() - checked.current.at < TODAY_RECHECK_MS) return;
    let cancelled = false;
    void read(() => !cancelled);
    return () => { cancelled = true; };
  }, [read]));

  // An empty card opens Planning's add sheet over Recipes. The chosen meal shows at once while
  // Mealie confirms it and disappears again if Mealie refuses it; nothing is written before the choice.
  const { serverUrl, token } = useAuth();
  const pendingId = useRef(0);
  const addEntry = useCallback(async (data: CreateMealPlanEntry, preview?: Pick<MealPlanEntry, 'recipe' | 'title'>, scope?: ShoppingRequestScope) => {
    const id = preview ? --pendingId.current : null;
    const withoutPending = (list?: MealPlanEntry[]) => (list ?? []).filter(entry => entry.id !== id);
    if (id !== null && data.date === formatCivilDate(new Date())) {
      setEntries(previous => [...previous ?? [], { id, groupId: '', householdId: '', userId: '', ...data, ...preview }]);
    }
    try {
      const saved = await api.createMealPlan(data, scope);
      const entry = !saved.recipe && preview?.recipe && saved.recipeId === preview.recipe.id
        ? { ...saved, recipe: preview.recipe } : saved;
      setEntries(previous => entry.date === formatCivilDate(new Date()) ? [...withoutPending(previous), entry] : withoutPending(previous));
    } catch (cause) {
      setEntries(withoutPending);
      throw cause;
    }
  }, []);
  const replaceEntry = async (entry: MealPlanEntry, change: MealReplacement, isOpen: () => boolean) => {
    const isCurrent = () => isOpen() && entry.date.slice(0, 10) === formatCivilDate(new Date());
    if (!isCurrent()) throw new Error(t('recipePlan.planChanged'));
    const scope = { serverUrl, token, isCurrent };
    const saved = 'recipe' in change
      ? await api.replaceMealPlanContent(entry, { recipeId: change.recipe.id }, scope)
      : await api.replaceMealPlanContent(entry, change, scope);
    if (!isOpen()) return;
    // Some servers omit the nested recipe from the PUT response.
    const updated = 'recipe' in change
      ? { ...saved, recipeId: change.recipe.id, recipe: saved.recipe?.id === change.recipe.id ? saved.recipe : change.recipe }
      : saved;
    setEntries(list => list?.map(item => item.id === entry.id ? updated : item));
  };
  const planningAdd = usePlanningAdd({ entries: entries ?? [], addEntry, replaceEntry, refresh: read });
  const draws = useRef(new Set<string>());
  const [drawing, setDrawing] = useState<string[]>([]);
  useEffect(() => {
    const active = draws.current;
    return () => active.clear();
  }, []);
  const plan = (meal: string) => {
    if (draws.current.has(meal)) return;
    const destination = MEAL_DESTINATIONS.find(type => type === meal);
    if (destination) planningAdd.openAdd(day, destination);
  };
  const draw = async (meal: string, current?: MealPlanEntry) => {
    const destination = MEAL_DESTINATIONS.find(type => type === meal);
    if (!destination || draws.current.has(meal)) return;
    const active = draws.current;
    active.add(meal);
    setDrawing([...active]);
    const isCurrent = () => active.has(meal) && day === formatCivilDate(new Date());
    try {
      const previousId = current?.recipeId ?? current?.recipe?.id;
      if (current && (!previousId || current.id < 0 || current.entryType !== destination || current.date.slice(0, 10) !== day)) return;
      const recipe = await drawMealRecipe(destination, isCurrent, previousId);
      if (!isCurrent()) return;
      if (!recipe) {
        const label = t(`mealPlan.mealTypes.${destination}`);
        AppAlert.alert(current ? t('recipes.today.noAlternative', { meal: label }) : t('mealPlan.noRecipesForMeal', { meal: label }));
        return;
      }
      if (current) await replaceEntry(current, { recipe }, isCurrent);
      else await addEntry({ date: day, entryType: destination, recipeId: recipe.id }, { recipe }, { serverUrl, token, isCurrent });
      successHaptic();
    } catch (cause) {
      if (!isCurrent()) return;
      void read();
      AppAlert.alert(t('common.error'), cause instanceof Error ? cause.message : t('mealPlan.genericRandomError'));
    } finally {
      if (active.delete(meal)) setDrawing([...active]);
    }
  };
  // Mealie's per-serving kcal of each planned recipe, read once per recipe (plan entries carry none).
  const nutrition = usePlanningNutrition(entries ?? [], true);
  const caloriesOf = (entry?: MealPlanEntry) => {
    const state = entry ? nutrition(entry) : undefined;
    return state?.status === 'ready' ? headerCalories(state.nutrition) : null;
  };

  // Back from the background or on a new day, the row opens again on the meal that comes next (not while scrolled by hand).
  const reopen = useRef(() => {});
  reopen.current = () => { if (!dragging.current) row.current?.scrollTo({ x: opensAt(), animated: false }); };
  useEffect(() => {
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener('change', next => {
      if (previous === 'background' && next === 'active') reopen.current();
      previous = next;
    });
    return () => subscription.remove();
  }, []);
  useEffect(() => { reopen.current(); }, [day]);

  return <View style={styles.section}>
    <View style={styles.heading}>
      <AppIcon name="calendar" size={22} color={colors.accentIcon} />
      <Text style={styles.headingTitle} accessibilityRole="header">{t('recipes.today.title')}</Text>
      <Text style={styles.headingDate}>{formatLocalDate(new Date(day + 'T12:00:00'), i18n.language, { weekday: 'long', month: 'short', day: 'numeric' })}</Text>
    </View>
    {entries === undefined
      ? <View style={styles.skeleton} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {[0, 1, 2].map(key => <View key={key} style={[styles.card, styles.add]} />)}
      </View>
      : <ScrollView ref={row} horizontal showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} decelerationRate="fast"
        contentContainerStyle={styles.row} contentOffset={{ x: opensAt(), y: 0 }}
        snapToOffsets={slots.map((_, index) => index * STEP)}
        onScrollBeginDrag={() => { dragging.current = true; }} onMomentumScrollEnd={() => { dragging.current = false; }}
        onScrollEndDrag={({ nativeEvent }) => { if (nativeEvent.velocity?.x === 0) dragging.current = false; }}>
        {slots.map(slot => slot.entries.length
          ? <PlannedCard key={slot.type} slot={slot} drawing={drawing.includes(slot.type)} onDraw={draw}
            calories={caloriesOf(slot.entries[0])} onMenu={setTarget} onOpen={props.onOpen} onCook={props.onCook} onShowPlanning={props.onShowPlanning} />
          : <AddCard key={slot.type} type={slot.type} drawing={drawing.includes(slot.type)} onPlan={plan} onDraw={draw} />)}
      </ScrollView>}
    {target && <AppSheet visible title={target.name} onClose={cancel} busy={removing}>
      <Card>
        {menuRecipe && <>
          <CardRow first icon="book" label={t('recipes.today.open')} chevron={false} disabled={removing}
            onPress={() => choose(() => props.onOpen(menuRecipe.slug, menuRecipe.name))} />
          <CardRow icon="chef" label={t('recipeHeader.cook')} chevron={false} disabled={removing}
            onPress={() => choose(() => props.onCook(menuRecipe.slug, menuRecipe.name))} />
        </>}
        {target.entry.id >= 0 && <CardRow first={!menuRecipe} icon="arrow-left-right" label={t('recipePlan.replaceShort')}
          chevron={false} disabled={removing} onPress={() => choose(() => planningAdd.openReplace(target.entry))} />}
        {target.entry.id >= 0 && <CardRow icon="calendar-minus" label={t('mealPlan.removeFromPlanTitle')}
          destructive chevron={false} disabled={removing} busy={removing} onPress={removeFromPlan} />}
      </Card>
      <ActionButton label={t('common.cancel')} disabled={removing} onPress={cancel} />
    </AppSheet>}
    {planningAdd.sheet}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  section: { paddingBottom: 16 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: layout.screenInset, paddingTop: 2 },
  headingTitle: { color: colors.textPrimary, fontSize: 24, lineHeight: 30, fontWeight: '600' },
  headingDate: { flexShrink: 1, color: colors.textSecondary, fontSize: 16, lineHeight: 19 },
  row: { gap: CARD_GAP, paddingHorizontal: layout.screenInset, paddingTop: 18 },
  skeleton: { flexDirection: 'row', gap: CARD_GAP, paddingHorizontal: layout.screenInset, paddingTop: 18, overflow: 'hidden' },
  // At least 244 pt; larger text makes every card of the row taller together instead of cutting the time and kcal.
  card: { width: CARD_WIDTH, minHeight: 244, flexGrow: 1, borderRadius: 22, overflow: 'hidden' },
  planned: { backgroundColor: colors.surface },
  add: { backgroundColor: colors.sand, alignItems: 'center', justifyContent: 'center', gap: 8 },
  addText: { color: colors.textPrimary, fontSize: 15, fontWeight: '500' },
  photo: { width: CARD_WIDTH, height: 164 },
  photoTile: { backgroundColor: colors.sand, alignItems: 'center', justifyContent: 'center' },
  chip: { position: 'absolute', top: 10, minHeight: 28, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: 999, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surface },
  chipStart: { left: 10, maxWidth: CARD_WIDTH - 62 },
  chipEnd: { top: 126, right: 10 },
  chipText: { color: colors.textPrimary, fontSize: 13, fontWeight: '500' },
  chipCount: { fontWeight: '600' },
  // The title under the photo, the time and kcal pinned to the card's bottom edge.
  copy: { flex: 1, justifyContent: 'space-between', gap: 2, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12 },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: '600' },
  subtitle: { flexShrink: 1, color: colors.textSecondary, fontSize: 14 },
  // Keep the pair on one line with room to wrap at accessibility text sizes.
  facts: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%' },
  dice: { position: 'absolute', top: 4, right: 4 },
});
