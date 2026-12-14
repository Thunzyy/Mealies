import { z } from 'zod';
import { MAX_TIMER_SECONDS, type CountdownState } from './countdown';

/** Local copy of a cooking timer, so it survives the OS ending the app process.
 * Scoped to server, account and recipe; nothing here is ever sent to Mealie. */
export const COOK_TIMER_PREFIX = 'mealie_go.cook_timer.v1:';
/** A finished timer stays restorable (shown as finished) for one hour. */
export const FINISHED_RETENTION_MS = 3_600_000;
/** A paused timer nobody came back to is forgotten after a day. */
export const PAUSED_RETENTION_MS = 24 * 3_600_000;

export interface CookTimerRecord {
  v: 1;
  recipeId: string;
  recipeName: string;
  label: string | null;
  status: 'running' | 'paused' | 'finished';
  deadline: number | null;
  remainingMs: number;
  durationMs: number;
  stepIndex: number;
  stepCount: number;
  stepTitle: string | null;
  finishedAt: number | null;
  touchedAt: number;
}

export type CookTimerMeta = Omit<CookTimerRecord, 'v' | 'status' | 'deadline' | 'remainingMs' | 'durationMs' | 'finishedAt'>;

export function cookTimerScope(serverUrl: string, userId: string): string | null {
  if (!serverUrl.trim() || !userId.trim()) return null;
  try {
    const server = new URL(serverUrl.trim());
    if (!['http:', 'https:'].includes(server.protocol)) return null;
    const normalized = `${server.origin}${server.pathname.replace(/\/+$/, '')}`;
    return `${encodeURIComponent(normalized)}:${encodeURIComponent(userId.trim())}`;
  } catch {
    return null;
  }
}

export function cookTimerKey(scope: string, recipeId: string): string {
  return `${COOK_TIMER_PREFIX}${scope}:${encodeURIComponent(recipeId)}`;
}

export function cookAlarmId(recipeId: string): string {
  return `cook-timer-alarm-${recipeId}`;
}

export function recordFromCountdown(state: CountdownState, meta: CookTimerMeta, now: number): CookTimerRecord | null {
  if (state.status === 'idle') return null;
  return {
    v: 1, ...meta, status: state.status,
    deadline: state.status === 'running' ? state.deadline : null,
    remainingMs: state.status === 'finished' ? 0 : state.remainingMs,
    durationMs: state.durationMs,
    finishedAt: state.status === 'finished' ? now : null,
  };
}

const time = z.number().finite().nonnegative();
const text = z.string().nullable();
const baseRecord = {
  v: z.literal(1),
  recipeId: z.string().min(1),
  recipeName: z.string(),
  label: text,
  remainingMs: time,
  durationMs: time.positive().max(MAX_TIMER_SECONDS * 1000),
  stepIndex: z.number().int().nonnegative(),
  stepCount: z.number().int().nonnegative(),
  stepTitle: text,
  touchedAt: time,
};
const recordSchema = z.discriminatedUnion('status', [
  z.object({ ...baseRecord, status: z.literal('running'), deadline: time, finishedAt: z.null() }),
  z.object({ ...baseRecord, status: z.literal('paused'), deadline: z.null(), finishedAt: z.null() }),
  z.object({ ...baseRecord, status: z.literal('finished'), deadline: z.null(), finishedAt: time }),
]).refine(record => record.remainingMs <= record.durationMs);

export function readCookTimerRecord(raw: string | null, now: number): CookTimerRecord | null {
  if (!raw) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  const result = recordSchema.safeParse(parsed);
  if (!result.success) return null;
  const record = result.data;
  return isExpired(record, now) ? null : record;
}

/** Past this point a stored timer is never shown again: no ghost activity from an old session. */
export function isExpired(record: CookTimerRecord, now: number): boolean {
  if (record.status === 'paused') return record.touchedAt + PAUSED_RETENTION_MS < now;
  const end = record.status === 'running' ? record.deadline : record.finishedAt;
  return end !== null && end + FINISHED_RETENTION_MS < now;
}

/** A restored timer never counts as a fresh completion: the alarm already rang. */
export function restoreCountdown(record: CookTimerRecord, now: number): CountdownState {
  const base = { durationMs: record.durationMs, completionId: 0 };
  if (record.status === 'paused') return { ...base, status: 'paused', remainingMs: record.remainingMs, deadline: null };
  if (record.status === 'running' && record.deadline !== null && record.deadline > now) {
    return { ...base, status: 'running', remainingMs: Math.min(record.durationMs, record.deadline - now), deadline: record.deadline };
  }
  return { ...base, status: 'finished', remainingMs: 0, deadline: null };
}
