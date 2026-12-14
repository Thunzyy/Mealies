import { z } from 'zod';
import { PLANNING_KEYS, type NutrientTotal, type PlanningNutrientKey } from './planningNutrition';
import { ACTIVITY_LEVELS, BODY_LIMITS, RATES, SEXES, suggestGoals, type BodyProfile, type WeightRate } from './goalCalculator';
import { formatCivilDate } from './civilDate';

/**
 * Personal daily goals compared with Mealie's per-serving values (#21). The objective decides how
 * each value is judged. The numbers are suggested from the user's body profile (goalCalculator) or
 * typed by the user; recipe nutrition itself is never estimated here.
 * Stored on this device only, per server and account: Mealie has no field for them.
 */
export const GOAL_OBJECTIVES = ['maintain', 'loss', 'cut', 'gain'] as const;
export type GoalObjective = typeof GOAL_OBJECTIVES[number];
export type GoalRule = 'target' | 'max' | 'min';
export type GoalTargets = Partial<Record<PlanningNutrientKey, number>>;

export interface NutritionGoals {
  objective: GoalObjective;
  targets: GoalTargets;
  /** Whether the random week starts with balancing on. */
  balanceRandom: boolean;
  /** Whether balancing may plan a meal as a double portion; off unless chosen. */
  doublePortions: boolean;
  /** What the suggestion is computed from; every field is optional and stays on this phone. */
  body: BodyProfile;
  targetWeightKg?: number;
  rate: WeightRate;
  /** Computed from the body profile, or values typed by the user. */
  mode: 'computed' | 'custom';
  /** Civil date the goals were last saved, for the estimated arrival date. */
  savedOn?: string;
}

export const DEFAULT_NUTRITION_GOALS: NutritionGoals = { objective: 'maintain', targets: {}, balanceRandom: true, doublePortions: false, body: {}, rate: 0.5, mode: 'computed' };

/** Maintain aims at every value; weight loss caps energy and protects protein; a cut caps everything but protein; gain floors energy and protein. */
export const GOAL_RULES = {
  maintain: { calories: 'target', proteinContent: 'target', carbohydrateContent: 'target', fatContent: 'target' },
  loss: { calories: 'max', proteinContent: 'min', carbohydrateContent: 'target', fatContent: 'target' },
  cut: { calories: 'max', proteinContent: 'min', carbohydrateContent: 'max', fatContent: 'max' },
  // Muscle gain needs enough energy and protein: both are minimums.
  gain: { calories: 'min', proteinContent: 'min', carbohydrateContent: 'target', fatContent: 'target' },
} satisfies Record<GoalObjective, Record<PlanningNutrientKey, GoalRule>>;

/** A target passes within ±10 %; a maximum up to +5 %; a minimum from −5 %. */
const TARGET_TOLERANCE = 0.1;
const LIMIT_TOLERANCE = 0.05;

const targetValue = z.number().positive().finite().max(100000).optional().catch(undefined);
const storedSchema = z.object({
  objective: z.enum(GOAL_OBJECTIVES).catch(DEFAULT_NUTRITION_GOALS.objective),
  targets: z.object({
    calories: targetValue, proteinContent: targetValue, carbohydrateContent: targetValue, fatContent: targetValue,
  }).catch({}),
  balanceRandom: z.boolean().catch(DEFAULT_NUTRITION_GOALS.balanceRandom),
  doublePortions: z.boolean().catch(DEFAULT_NUTRITION_GOALS.doublePortions),
  body: z.object({
    sex: z.enum(SEXES).optional().catch(undefined),
    birthYear: z.number().int().min(BODY_LIMITS.birthYear.min).max(BODY_LIMITS.birthYear.max).optional().catch(undefined),
    heightCm: z.number().min(BODY_LIMITS.heightCm.min).max(BODY_LIMITS.heightCm.max).optional().catch(undefined),
    weightKg: z.number().min(BODY_LIMITS.weightKg.min).max(BODY_LIMITS.weightKg.max).optional().catch(undefined),
    activity: z.enum(ACTIVITY_LEVELS).optional().catch(undefined),
  }).catch({}),
  targetWeightKg: z.number().min(BODY_LIMITS.weightKg.min).max(BODY_LIMITS.weightKg.max).optional().catch(undefined),
  rate: z.union(RATES.map(rate => z.literal(rate))).catch(DEFAULT_NUTRITION_GOALS.rate),
  // Goals saved before the body profile existed were typed by hand.
  mode: z.enum(['computed', 'custom']).catch('custom'),
  savedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
}).catch(DEFAULT_NUTRITION_GOALS);

/** A damaged value falls back on its own; the others are kept. Empty targets are dropped. */
export function readNutritionGoals(raw: string | null): NutritionGoals {
  if (!raw) return DEFAULT_NUTRITION_GOALS;
  try {
    const parsed = storedSchema.parse(JSON.parse(raw));
    return { ...parsed, targets: cleanTargets(parsed.targets), body: cleanBody(parsed.body) };
  } catch { return DEFAULT_NUTRITION_GOALS; }
}

function cleanBody(body: BodyProfile) {
  const result: BodyProfile = {};
  if (body.sex) result.sex = body.sex;
  if (body.birthYear != null) result.birthYear = body.birthYear;
  if (body.heightCm != null) result.heightCm = body.heightCm;
  if (body.weightKg != null) result.weightKg = body.weightKg;
  if (body.activity) result.activity = body.activity;
  return result;
}

function cleanTargets(targets: GoalTargets) {
  const result: GoalTargets = {};
  for (const key of PLANNING_KEYS) {
    const value = targets[key];
    if (value != null) result[key] = value;
  }
  return result;
}

export function hasNutritionGoals(goals: NutritionGoals): boolean {
  return PLANNING_KEYS.some(key => goals.targets[key] != null);
}

/** A device storage key per server (origin and path, without trailing slash) and account, like the shopping default. */
export function accountStorageKey(prefix: string, serverUrl: string, userId: string): string | null {
  if (!serverUrl.trim() || !userId.trim()) return null;
  try {
    const server = new URL(serverUrl.trim());
    if (!['http:', 'https:'].includes(server.protocol)) return null;
    const normalized = `${server.origin}${server.pathname.replace(/\/+$/, '')}`;
    return `${prefix}:${encodeURIComponent(normalized)}:${encodeURIComponent(userId.trim())}`;
  } catch {
    return null;
  }
}

export const nutritionGoalsKey = (serverUrl: string, userId: string) => accountStorageKey('mealie_go.nutrition_goals.v1', serverUrl, userId);

export interface GoalInput {
  valid: boolean;
  /** Absent for an empty field: no goal for that nutrient. */
  value?: number;
}

/** "1 800", "1800,5" or "" (no goal); anything else is invalid. */
export function parseGoalInput(text: string): GoalInput {
  const trimmed = text.trim().replace(/\s/g, '');
  if (!trimmed) return { valid: true };
  if (!/^\d+(?:[.,]\d+)?$/.test(trimmed)) return { valid: false };
  const value = Number(trimmed.replace(',', '.'));
  return value > 0 && value <= 100000 ? { valid: true, value } : { valid: false };
}

export type GoalStatus = 'met' | 'under' | 'over' | 'incomplete';

/**
 * How a day's sum compares with one goal. A partial sum is only a lower bound: it can prove a
 * maximum exceeded or a minimum reached, but never that a target is met or a cap respected.
 */
export function goalStatus(total: Pick<NutrientTotal, 'amount' | 'complete'>, target: number, rule: GoalRule): GoalStatus {
  const { amount, complete } = total;
  const upper = rule === 'target' ? target * (1 + TARGET_TOLERANCE) : rule === 'max' ? target * (1 + LIMIT_TOLERANCE) : Infinity;
  const lower = rule === 'target' ? target * (1 - TARGET_TOLERANCE) : rule === 'min' ? target * (1 - LIMIT_TOLERANCE) : -Infinity;
  if (amount > upper) return 'over';
  if (rule === 'min' && amount >= lower) return 'met';
  if (!complete) return 'incomplete';
  return amount < lower ? 'under' : 'met';
}

/**
 * Distance of a day from the goals, 0 when every goal is met exactly; used to rank random days.
 * Unknown amounts are skipped. Missing a cap or a minimum weighs more than overshooting the safe side.
 */
export function dayGoalPenalty(amounts: Partial<Record<PlanningNutrientKey, number>>, goals: NutritionGoals): number {
  let penalty = 0;
  for (const key of PLANNING_KEYS) {
    const target = goals.targets[key];
    const amount = amounts[key];
    if (target == null || amount == null) continue;
    const gap = (amount - target) / target;
    const rule = GOAL_RULES[goals.objective][key];
    if (rule === 'target') penalty += Math.abs(gap);
    else if (rule === 'max') penalty += gap > 0 ? gap * 2 : -gap * 0.25;
    else penalty += gap < 0 ? -gap * 2 : gap * 0.1;
  }
  return penalty;
}

/**
 * The goals after a new weight trend: the profile takes the weight and, when the values are
 * computed, the daily goals follow it (the arrival date then counts from today). Values typed by
 * the user are never changed.
 */
export function goalsWithWeight(goals: NutritionGoals, weightKg: number, today = new Date()): NutritionGoals {
  const rounded = Math.round(weightKg * 10) / 10;
  const body = { ...goals.body, weightKg: rounded };
  if (goals.mode !== 'computed' || !hasNutritionGoals(goals)) return { ...goals, body };
  const plan = suggestGoals({ objective: goals.objective, body, targetWeightKg: goals.targetWeightKg, rate: goals.rate }, today);
  if (!plan) return { ...goals, body };
  return {
    ...goals, body, savedOn: formatCivilDate(today),
    targets: { calories: plan.calories, proteinContent: plan.proteinContent, carbohydrateContent: plan.carbohydrateContent, fatContent: plan.fatContent },
  };
}
