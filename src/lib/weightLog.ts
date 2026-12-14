import { z } from 'zod';
import { BODY_LIMITS } from './goalCalculator';

/**
 * Weigh-ins kept on this phone, per server and account, like the nutrition goals: Mealie has no
 * field for them and nothing is sent. One weigh-in per civil day; a new one that day replaces it.
 * Daily weight swings with water and food, so the app reads a smoothed trend, the way weight
 * trackers do (an exponential moving average losing 10 % of its weight per day).
 */
export interface WeighIn {
  /** Civil date, YYYY-MM-DD. */
  date: string;
  kg: number;
}

export interface TrendPoint extends WeighIn {
  trend: number;
}

const DAY_MS = 86_400_000;
/** Share of the gap the trend keeps closing each day. */
const SMOOTHING = 0.1;
const MAX_ENTRIES = 2000;

const entrySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kg: z.number().min(BODY_LIMITS.weightKg.min).max(BODY_LIMITS.weightKg.max),
});
const storedSchema = z.object({ entries: z.array(z.unknown()).catch([]) }).catch({ entries: [] });

/** Readable weigh-ins only, sorted by date, one per day; a damaged entry is dropped alone. */
export function readWeightLog(raw: string | null): WeighIn[] {
  if (!raw) return [];
  try {
    const { entries } = storedSchema.parse(JSON.parse(raw));
    const valid = entries.flatMap(entry => { const parsed = entrySchema.safeParse(entry); return parsed.success ? [parsed.data] : []; });
    return normalize(valid);
  } catch { return []; }
}

export function serializeWeightLog(entries: readonly WeighIn[]) {
  return JSON.stringify({ entries: normalize(entries) });
}

function normalize(entries: readonly WeighIn[]): WeighIn[] {
  const byDay = new Map<string, WeighIn>();
  for (const entry of entries) byDay.set(entry.date, { date: entry.date, kg: Math.round(entry.kg * 10) / 10 });
  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-MAX_ENTRIES);
}

/** Adds or replaces the weigh-in of that day. */
export function withWeighIn(entries: readonly WeighIn[], entry: WeighIn) {
  return normalize([...entries.filter(item => item.date !== entry.date), entry]);
}

export function withoutWeighIn(entries: readonly WeighIn[], date: string) {
  return entries.filter(item => item.date !== date);
}

export function weightLogKey(serverUrl: string, userId: string): string | null {
  if (!serverUrl.trim() || !userId.trim()) return null;
  try {
    const server = new URL(serverUrl.trim());
    if (!['http:', 'https:'].includes(server.protocol)) return null;
    const normalized = `${server.origin}${server.pathname.replace(/\/+$/, '')}`;
    return `mealie_go.weight_log.v1:${encodeURIComponent(normalized)}:${encodeURIComponent(userId.trim())}`;
  } catch {
    return null;
  }
}

const dayNumber = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / DAY_MS;

/** The smoothed trend after each weigh-in; gaps of several days close more of the distance. */
export function weightTrend(entries: readonly WeighIn[]): TrendPoint[] {
  const points: TrendPoint[] = [];
  for (const entry of entries) {
    const previous = points.at(-1);
    if (!previous) { points.push({ ...entry, trend: entry.kg }); continue; }
    const days = Math.max(1, dayNumber(entry.date) - dayNumber(previous.date));
    const keep = (1 - SMOOTHING) ** days;
    points.push({ ...entry, trend: previous.trend * keep + entry.kg * (1 - keep) });
  }
  return points;
}

export interface WeightSummary {
  latest: WeighIn;
  trend: number;
  start: WeighIn;
  /** Trend change per week over the last weeks; undefined with less than a week of weigh-ins. */
  weeklyChange?: number;
  /** Share of the way from the first weigh-in to the target, 0 to 1, when there is a target. */
  progress?: number;
  /** Weeks to the target at the current pace, when the trend is moving toward it. */
  weeksLeft?: number;
}

/** What the weigh-ins say: where the trend is, how fast it moves and how far the target is. */
export function weightSummary(entries: readonly WeighIn[], targetKg?: number): WeightSummary | null {
  const points = weightTrend(entries);
  const last = points.at(-1);
  if (!last) return null;
  const first = points[0];
  // The pace compares the trend with its value about two weeks earlier (at least one).
  const span = dayNumber(last.date) - dayNumber(first.date);
  let weeklyChange: number | undefined;
  if (span >= 7) {
    const from = [...points].reverse().find(point => dayNumber(last.date) - dayNumber(point.date) >= Math.min(14, span)) ?? first;
    const days = dayNumber(last.date) - dayNumber(from.date);
    weeklyChange = (last.trend - from.trend) / days * 7;
  }
  let progress: number | undefined;
  let weeksLeft: number | undefined;
  if (targetKg != null && targetKg !== first.kg) {
    progress = Math.min(1, Math.max(0, (first.kg - last.trend) / (first.kg - targetKg)));
    const remaining = targetKg - last.trend;
    if (weeklyChange != null && Math.abs(weeklyChange) >= 0.02 && Math.sign(weeklyChange) === Math.sign(remaining)) {
      weeksLeft = Math.ceil(remaining / weeklyChange);
    }
  }
  return { latest: { date: last.date, kg: last.kg }, trend: last.trend, start: { date: first.date, kg: first.kg }, weeklyChange, progress, weeksLeft };
}

/** Weigh-ins of the last `days` days, ending with the latest one. */
export function recentWeighIns<T extends WeighIn>(points: readonly T[], days?: number): T[] {
  const last = points.at(-1);
  if (!last || days == null) return [...points];
  return points.filter(point => dayNumber(last.date) - dayNumber(point.date) < days);
}
