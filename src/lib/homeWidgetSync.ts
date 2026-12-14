import type { MealPlanEntry, RecipeNutrition } from '../types';
import { formatCivilDate } from './civilDate';
import { homeWidgetTimeline, signedOutWidgetProps, type HomeWidgetCopy, type HomeWidgetEntry, type MealHours } from './homeWidgets';
import { planningRecipeRefs, type NutritionResult } from './planningNutrition';
import type { PlanPortions } from './planPortions';

export interface HomeWidgetPorts {
  now: () => Date;
  readPlan: (start: string, end: string) => Promise<MealPlanEntry[]>;
  readHours: () => Promise<(date: string) => MealHours>;
  /** The signed-in account's daily kcal goal, or null. */
  readKcalGoal: () => Promise<number | null>;
  /** Meals planned as double portions on this phone; an unreadable record counts as none. */
  readPortions?: () => Promise<PlanPortions>;
  fetchRecipe: (slug: string) => Promise<{ id: string; nutrition?: RecipeNutrition }>;
  publish: (timeline: readonly HomeWidgetEntry[]) => Promise<void>;
  copy: () => HomeWidgetCopy;
}

const CONCURRENCY = 4;
/** Recipe versions kept between syncs; an edit on the server changes the key. */
const CACHE_LIMIT = 200;

/**
 * Serialized like the meal reminders: a request during a run triggers exactly one more run, and
 * `stop` (sign-out) invalidates running work before showing the signed-out state. A failed plan
 * read publishes nothing, so the widgets keep their previous timeline.
 */
export function createHomeWidgetSync(ports: HomeWidgetPorts) {
  const nutrition = new Map<string, NutritionResult>();
  let generation = 0;
  let running: Promise<void> | null = null;
  let queued = false;
  // Counts sync requests so a sign-out can tell whether a new session asked for one meanwhile.
  let requests = 0;

  async function loadNutrition(entries: readonly MealPlanEntry[], started: number) {
    const missing = planningRecipeRefs(entries).filter(ref => !nutrition.has(ref.key));
    for (let index = 0; index < missing.length && started === generation; index += CONCURRENCY) {
      await Promise.all(missing.slice(index, index + CONCURRENCY).map(async ref => {
        try {
          const recipe = await ports.fetchRecipe(ref.slug);
          // A slug that now names another recipe is not this entry's recipe.
          if (recipe.id === ref.id) nutrition.set(ref.key, recipe.nutrition ?? null);
        } catch { /* unknown this time: counted as missing, retried on the next sync */ }
      }));
    }
    while (nutrition.size > CACHE_LIMIT) nutrition.delete(nutrition.keys().next().value!);
  }

  async function run() {
    const started = generation;
    const now = ports.now();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12);
    let entries: MealPlanEntry[];
    let hours: (date: string) => MealHours;
    let kcalGoal: number | null;
    let portions: PlanPortions;
    try {
      [entries, hours, kcalGoal, portions] = await Promise.all([
        ports.readPlan(formatCivilDate(now), formatCivilDate(tomorrow)), ports.readHours(), ports.readKcalGoal(),
        ports.readPortions?.().catch(() => ({})) ?? Promise.resolve({}),
      ]);
    } catch {
      return;
    }
    if (started !== generation) return;
    await loadNutrition(entries, started);
    if (started !== generation) return;
    await ports.publish(homeWidgetTimeline({ now, entries, hours, nutrition, kcalGoal, portions, copy: ports.copy() }));
  }

  function sync(): Promise<void> {
    requests += 1;
    if (running) {
      queued = true;
      return running;
    }
    running = (async () => {
      try {
        await run();
      } catch { /* the widgets keep their previous timeline */ } finally {
        running = null;
        if (queued) {
          queued = false;
          void sync();
        }
      }
    })();
    return running;
  }

  async function stop(): Promise<void> {
    generation += 1;
    queued = false;
    nutrition.clear();
    const mark = requests;
    await running?.catch(() => undefined);
    // A sync requested since belongs to a new session: its timeline must survive.
    if (requests !== mark) return;
    await ports.publish([{ date: ports.now(), props: signedOutWidgetProps(ports.copy()) }]).catch(() => undefined);
  }

  return { sync, stop };
}
