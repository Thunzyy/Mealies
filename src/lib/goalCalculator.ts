/**
 * Suggested daily goals from a body profile, the way common nutrition apps start: Mifflin-St Jeor
 * resting energy times an activity factor, a deficit from a weekly rate expressed in percent of body
 * weight, then protein per kilogram, a share of fat and the rest as carbohydrates. These are starting
 * estimates the user can override; they never touch recipe nutrition, which stays Mealie's own (#21).
 */
export const SEXES = ['female', 'male'] as const;
export type Sex = typeof SEXES[number];
export const ACTIVITY_LEVELS = ['sedentary', 'light', 'moderate', 'active', 'veryActive'] as const;
export type ActivityLevel = typeof ACTIVITY_LEVELS[number];
/** Weekly loss in percent of body weight; 0.5 % is the usual recommendation, 1 % the upper bound. */
export const LOSS_RATES = [0.25, 0.5, 0.75, 1] as const;
/** Weekly gain in percent of body weight; slower than loss, since only part of a surplus becomes muscle. */
export const GAIN_RATES = [0.1, 0.25, 0.5] as const;
export const RATES = [...new Set([...LOSS_RATES, ...GAIN_RATES])];
export type LossRate = typeof LOSS_RATES[number];
export type GainRate = typeof GAIN_RATES[number];
export type WeightRate = LossRate | GainRate;
export type CalculatorObjective = 'maintain' | 'loss' | 'cut' | 'gain';
export type WeightDirection = 'down' | 'up' | 'none';

/** Losing for weight loss and a cut, gaining for muscle gain. */
export function weightDirection(objective: CalculatorObjective): WeightDirection {
  return objective === 'gain' ? 'up' : objective === 'maintain' ? 'none' : 'down';
}

/** The paces offered for an objective, and the default one. */
export function ratesFor(objective: CalculatorObjective): readonly WeightRate[] {
  return objective === 'gain' ? GAIN_RATES : LOSS_RATES;
}
export function defaultRate(objective: CalculatorObjective): WeightRate {
  return objective === 'gain' ? 0.25 : 0.5;
}

export const ACTIVITY_FACTORS = {
  sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, veryActive: 1.9,
} satisfies Record<ActivityLevel, number>;

/** Protein per kilogram of body weight and fat share of energy for each objective. */
const MACRO_PLAN = {
  maintain: { proteinPerKg: 1.6, fatShare: 0.3 },
  loss: { proteinPerKg: 1.8, fatShare: 0.3 },
  cut: { proteinPerKg: 2.2, fatShare: 0.25 },
  gain: { proteinPerKg: 1.8, fatShare: 0.25 },
} satisfies Record<CalculatorObjective, { proteinPerKg: number; fatShare: number }>;

/** About 7 700 kcal per kilogram of body weight lost. */
const KCAL_PER_KG = 7700;
/** Daily energy is never suggested below these floors, nor below resting energy. */
const ENERGY_FLOOR = { female: 1200, male: 1500 } satisfies Record<Sex, number>;

export interface BodyProfile {
  sex?: Sex;
  birthYear?: number;
  heightCm?: number;
  weightKg?: number;
  activity?: ActivityLevel;
}

export interface GoalPlanInput {
  objective: CalculatorObjective;
  body: BodyProfile;
  targetWeightKg?: number;
  rate?: WeightRate;
}

export interface GoalPlan {
  calories: number;
  proteinContent: number;
  carbohydrateContent: number;
  fatContent: number;
  /** Resting and total daily energy before any deficit. */
  bmr: number;
  tdee: number;
  /** Planned weekly change in kilograms: negative when losing, positive when gaining, 0 when maintaining. */
  weeklyKg: number;
  /** Weeks to reach the target weight at that rate, when it lies in the objective's direction. */
  weeks?: number;
  /** The suggestion was raised to the safety floor; the real pace will be slower. */
  floored: boolean;
}

export const BODY_LIMITS = {
  birthYear: { min: 1900, max: 2014 }, heightCm: { min: 120, max: 230 }, weightKg: { min: 30, max: 300 },
} as const;

function ageIn(birthYear: number, today = new Date()) {
  return today.getFullYear() - birthYear;
}

/** Everything the calculation needs, inside plausible bounds. */
export function completeBody(body: BodyProfile, today = new Date()): body is Required<BodyProfile> {
  const { sex, birthYear, heightCm, weightKg, activity } = body;
  return sex != null && activity != null && birthYear != null && heightCm != null && weightKg != null
    && birthYear >= BODY_LIMITS.birthYear.min && ageIn(birthYear, today) >= 12 && ageIn(birthYear, today) <= 110
    && heightCm >= BODY_LIMITS.heightCm.min && heightCm <= BODY_LIMITS.heightCm.max
    && weightKg >= BODY_LIMITS.weightKg.min && weightKg <= BODY_LIMITS.weightKg.max;
}

/** Mifflin-St Jeor resting energy in kcal per day. */
export function restingEnergy(body: Required<BodyProfile>, today = new Date()) {
  const base = 10 * body.weightKg + 6.25 * body.heightCm - 5 * ageIn(body.birthYear, today);
  return base + (body.sex === 'male' ? 5 : -161);
}

/** Weeks to go from `from` to `to`, changing by `rate` % of the current weight each week. */
export function weeksToTarget(from: number, to: number, rate: WeightRate) {
  if (to === from) return 0;
  return Math.log(to / from) / Math.log(to < from ? 1 - rate / 100 : 1 + rate / 100);
}

const round = (value: number, step: number) => Math.round(value / step) * step;

/** The suggested daily goals, or null while the body profile is incomplete. */
export function suggestGoals({ objective, body, targetWeightKg, rate = defaultRate(objective) }: GoalPlanInput, today = new Date()): GoalPlan | null {
  if (!completeBody(body, today)) return null;
  const bmr = restingEnergy(body, today);
  const tdee = bmr * ACTIVITY_FACTORS[body.activity];
  const direction = weightDirection(objective);
  // A pace saved for the other direction falls back to this objective's default.
  const pace = ratesFor(objective).some(value => value === rate) ? rate : defaultRate(objective);
  const weeklyKg = direction === 'none' ? 0 : (direction === 'up' ? 1 : -1) * body.weightKg * pace / 100;
  const losing = direction === 'down';
  const wanted = tdee + weeklyKg * KCAL_PER_KG / 7;
  const floor = Math.max(ENERGY_FLOOR[body.sex], bmr);
  const floored = losing && wanted < floor;
  const calories = round(floored ? floor : wanted, 10);
  const plan = MACRO_PLAN[objective];
  const proteinContent = round(body.weightKg * plan.proteinPerKg, 5);
  const fatContent = round(calories * plan.fatShare / 9, 5);
  const carbohydrateContent = Math.max(0, round((calories - proteinContent * 4 - fatContent * 9) / 4, 5));
  const towardTarget = targetWeightKg != null
    && (direction === 'down' ? targetWeightKg < body.weightKg : direction === 'up' && targetWeightKg > body.weightKg);
  const weeks = towardTarget ? Math.ceil(weeksToTarget(body.weightKg, targetWeightKg, pace)) : undefined;
  return { calories, proteinContent, carbohydrateContent, fatContent, bmr: Math.round(bmr), tdee: Math.round(tdee), weeklyKg, weeks, floored };
}

/** Civil date reached after `weeks` weeks, at local noon to stay clear of daylight-saving shifts. */
export function targetDate(weeks: number, today = new Date()) {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  date.setDate(date.getDate() + Math.round(weeks * 7));
  return date;
}
