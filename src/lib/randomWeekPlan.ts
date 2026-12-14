import type { CreateMealPlanEntry, MealPlanEntry, RecipeNutrition, RecipeSummary } from '../types';
import { dayGoalPenalty, type NutritionGoals } from './nutritionGoals';
import { PLANNING_KEYS, planningNutrientAmount, type PlanningNutrientKey } from './planningNutrition';
import { addCalendarDays, weekCalendarDays } from './mealPlanCalendar';
import { formatCivilDate } from './civilDate';
import { MAIN_MEAL_TYPES, MEAL_DESTINATIONS, type MealDestination } from './mealPlanPresentation';
import { isRecipeForMeal } from './mealRecipeEligibility';

export interface WeekMealSlot {
  date: string;
  entryType: MealDestination;
  snackId?: string;
}
export interface WeekSnackSlot extends WeekMealSlot {
  entryType: 'snack';
  snackId: string;
}
export interface WeekProposal extends WeekMealSlot {
  recipe: RecipeSummary;
  /** Explicit user choices survive subsequent random draws. */
  manual?: boolean;
  /** A double portion chosen by the draw or by hand; absent means one serving. */
  portions?: 2;
}

/** Inclusive civil dates: the chosen week starts no earlier than today. */
export function randomPlanDates(start: string, today = new Date(), end?: string): string[] {
  const week = weekCalendarDays(new Date(`${start}T12:00:00`));
  const first = [formatCivilDate(week[0]), formatCivilDate(today)].sort().at(-1)!;
  const last = end ?? formatCivilDate(week[6]);
  const dates: string[] = [];
  for (let day = new Date(`${first}T12:00:00`); formatCivilDate(day) <= last; day = addCalendarDays(day, 1)) {
    dates.push(formatCivilDate(day));
  }
  return dates;
}

export function weekMealSlots(start: string, today = new Date(), snacks: readonly WeekSnackSlot[] = [], end?: string): WeekMealSlot[] {
  const uniqueSnacks = [...new Map(snacks.map(slot => [weekProposalKey(slot), slot])).values()];
  return randomPlanDates(start, today, end).flatMap(date => [
      ...MAIN_MEAL_TYPES.map(entryType => ({ date, entryType })),
      ...uniqueSnacks.filter(slot => slot.date === date),
  ]);
}

export const weekMealKey = (date: string, entryType: string) => `${date}:${entryType}`;
export const weekProposalKey = (slot: WeekMealSlot) => slot.entryType === 'snack' && slot.snackId
  ? `${weekMealKey(slot.date, slot.entryType)}:${slot.snackId}` : weekMealKey(slot.date, slot.entryType);

/** Edit only the chosen draft slot; null removes it without touching Mealie. */
export function editWeekProposal(proposals: WeekProposal[], key: string, recipe: RecipeSummary | null): WeekProposal[] {
  return proposals.flatMap(proposal => weekProposalKey(proposal) !== key ? [proposal]
    : recipe ? [isRecipeForMeal(recipe, proposal.entryType, true) ? { ...proposal, recipe } : proposal] : []);
}

/** Balancing toward daily goals: the draw keeps, for each day, the best of several random combinations. */
export interface WeekBalance {
  goals: NutritionGoals;
  /** Mealie's per-serving values already read: undefined when unknown, null when the recipe has none. */
  nutritionOf: (recipe: Pick<RecipeSummary, 'id' | 'slug' | 'updatedAt'>) => RecipeNutrition | null | undefined;
  /** Random combinations tried per day; the closest to the goals is kept. */
  attempts?: number;
  /** Each drawn meal may become a double portion when that brings the day closer to the goals. */
  doublePortions?: boolean;
  /** Portions already kept on this phone for a planned entry; one when absent. */
  portionsOf?: (entry: MealPlanEntry) => number;
}

type Amounts = Partial<Record<PlanningNutrientKey, number>>;

/** Numbers this recipe declares for the nutrients that have a goal. */
function goalAmounts(nutrition: RecipeNutrition | null | undefined, goals: NutritionGoals) {
  const result: Amounts = {};
  for (const key of PLANNING_KEYS) {
    if (goals.targets[key] == null) continue;
    const text = nutrition?.[key]?.trim();
    const amount = text ? planningNutrientAmount(key, text) : null;
    if (amount != null) result[key] = amount;
  }
  return result;
}

const addAmounts = (total: Amounts, more: Amounts) => {
  const result = { ...total };
  for (const key of PLANNING_KEYS) if (more[key] != null) result[key] = (result[key] ?? 0) + more[key]!;
  return result;
};

const timesAmounts = (amounts: Amounts, portions: number) => {
  const result: Amounts = {};
  for (const key of PLANNING_KEYS) if (amounts[key] != null) result[key] = amounts[key]! * portions;
  return result;
};

/** Each meal ×1 or ×2: the lowest penalty wins, and with equal penalties the fewest doubled meals. */
function bestPortions(base: Amounts, meals: readonly Amounts[], goals: NutritionGoals) {
  let best = { penalty: Infinity, doubled: 0, mask: 0 };
  for (let mask = 0; mask < 1 << meals.length; mask++) {
    const total = meals.reduce((sum, amounts, index) => addAmounts(sum, timesAmounts(amounts, mask & (1 << index) ? 2 : 1)), base);
    const penalty = dayGoalPenalty(total, goals);
    let doubled = 0;
    for (let bits = mask; bits; bits &= bits - 1) doubled++;
    if (penalty < best.penalty - 1e-9 || (Math.abs(penalty - best.penalty) <= 1e-9 && doubled < best.doubled)) best = { penalty, doubled, mask };
  }
  return best;
}

/** At most this many meals of one day are weighed for doubling (2^n combinations). */
const MAX_DOUBLED_MEALS = 8;

/** Existing notes and recipes both occupy a meal. Never infer legacy assignments. */
export function randomWeekPlan(start: string, existing: MealPlanEntry[], recipes: RecipeSummary[], random = Math.random,
  excludedSlots: readonly string[] = [], today = new Date(), snacks: readonly WeekSnackSlot[] = [], choices: readonly WeekProposal[] = [], end?: string,
  balance?: WeekBalance): WeekProposal[] {
  const pool = [...new Map(recipes.map(recipe => [recipe.id, recipe])).values()];
  const occupied = new Set(existing.map(entry => `${entry.date}:${entry.entryType}`));
  const excluded = new Set(excludedSlots);
  const slots = weekMealSlots(start, today, snacks, end)
    .filter(slot => (slot.entryType === 'snack' || !occupied.has(weekMealKey(slot.date, slot.entryType))) && !excluded.has(weekProposalKey(slot)));
  const available = new Set(slots.map(weekProposalKey));
  const kept = [...new Map(choices.filter(item => item.manual && available.has(weekProposalKey(item))
    && isRecipeForMeal(item.recipe, item.entryType, true)).map(item => [weekProposalKey(item), item])).values()];
  const chosen = new Set(kept.map(weekProposalKey));
  const goalKeys = balance ? PLANNING_KEYS.filter(key => balance.goals.targets[key] != null) : [];
  // Balancing draws only recipes declaring every goal value; a meal without any keeps its usual pool.
  const balanced = (recipe: RecipeSummary) => {
    const amounts = goalAmounts(balance!.nutritionOf(recipe), balance!.goals);
    return goalKeys.every(key => amounts[key] != null);
  };
  const pools = new Map(MEAL_DESTINATIONS.map(type => {
    const eligible = pool.filter(recipe => isRecipeForMeal(recipe, type));
    const known = goalKeys.length ? eligible.filter(balanced) : eligible;
    return [type, known.length ? known : eligible];
  }));
  const open = slots.filter(slot => pools.get(slot.entryType)!.length && !chosen.has(weekProposalKey(slot)));
  const draw = (entryType: WeekProposal['entryType'], bags: Map<WeekProposal['entryType'], RecipeSummary[]>, used: Set<string>) => {
    let bag = bags.get(entryType) ?? [];
    if (!bag.length) {
      bag = [...pools.get(entryType)!];
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
    }
    const unused = bag.findIndex(recipe => !used.has(recipe.id));
    const [recipe] = bag.splice(unused < 0 ? bag.length - 1 : unused, 1);
    bags.set(entryType, bag); used.add(recipe.id);
    return recipe;
  };
  let bags = new Map<WeekProposal['entryType'], RecipeSummary[]>();
  let used = new Set(kept.map(item => item.recipe.id));
  if (!balance || !goalKeys.length) return [...kept, ...open.map(slot => ({ ...slot, recipe: draw(slot.entryType, bags, used) }))];

  const goals = balance.goals;
  const attempts = Math.max(1, balance.attempts ?? 24);
  const proposals: WeekProposal[] = [...kept];
  for (const date of new Set(open.map(slot => slot.date))) {
    const daySlots = open.filter(slot => slot.date === date);
    // What the day already holds, planned in Mealie or chosen by hand, counts toward its total.
    const base = [...existing.filter(entry => entry.date === date && entry.recipe)
      .map(entry => timesAmounts(goalAmounts(balance.nutritionOf(entry.recipe!), goals), balance.portionsOf?.(entry) ?? 1)),
      ...kept.filter(item => item.date === date).map(item => timesAmounts(goalAmounts(balance.nutritionOf(item.recipe), goals), item.portions ?? 1))]
      .reduce(addAmounts, {});
    const doubling = balance.doublePortions === true && daySlots.length <= MAX_DOUBLED_MEALS;
    let best: { penalty: number; picks: WeekProposal[]; bags: typeof bags; used: Set<string> } | undefined;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const trialBags = new Map([...bags].map(([type, bag]) => [type, [...bag]]));
      const trialUsed = new Set(used);
      const drawn: WeekProposal[] = daySlots.map(slot => ({ ...slot, recipe: draw(slot.entryType, trialBags, trialUsed) }));
      const meals = drawn.map(pick => goalAmounts(balance.nutritionOf(pick.recipe), goals));
      const portions = doubling ? bestPortions(base, meals, goals) : undefined;
      const picks = portions ? drawn.map((pick, index): WeekProposal => portions.mask & (1 << index) ? { ...pick, portions: 2 } : pick) : drawn;
      const penalty = portions ? portions.penalty : dayGoalPenalty(meals.reduce(addAmounts, base), goals);
      if (!best || penalty < best.penalty) best = { penalty, picks, bags: trialBags, used: trialUsed };
    }
    proposals.push(...best!.picks);
    bags = best!.bags; used = best!.used;
  }
  return proposals;
}

/** Sequential explicit writes. Stop at first ambiguous failure; never retry it. */
export async function saveRandomWeek(proposals: WeekProposal[], existing: MealPlanEntry[],
  create: (data: CreateMealPlanEntry) => Promise<MealPlanEntry | void>, onSaved: (proposal: WeekProposal, entry?: MealPlanEntry) => void,
  isActive: () => boolean = () => true, today: () => Date = () => new Date()) {
  if (proposals.some(proposal => !isRecipeForMeal(proposal.recipe, proposal.entryType, true))) {
    throw new Error('A recipe category does not match its planned meal.');
  }
  const occupied = new Set(existing.map(entry => `${entry.date}:${entry.entryType}`));
  const written = new Set<string>();
  for (const proposal of proposals) {
    if (!isActive()) return;
    // A draft can cross midnight while open or while earlier writes are pending.
    if (proposal.date < formatCivilDate(today())) continue;
    const key = weekProposalKey(proposal);
    if (written.has(key) || (proposal.entryType !== 'snack' && occupied.has(weekMealKey(proposal.date, proposal.entryType)))) continue;
    const entry = await create({ date: proposal.date, entryType: proposal.entryType, recipeId: proposal.recipe.id });
    written.add(key);
    if (proposal.entryType !== 'snack') occupied.add(weekMealKey(proposal.date, proposal.entryType));
    onSaved(proposal, entry ?? undefined);
  }
}
