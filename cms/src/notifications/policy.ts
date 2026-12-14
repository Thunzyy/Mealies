import type { NotificationSettings } from './settings';

export type NotificationState = {
  lastSentAt: string | null;
  lastDailyDate: string | null;
  consecutiveFailures: number;
  lastAttemptAt: string | null;
  /** Set by triggers when a request may have changed since the last run. */
  dirty: boolean;
};

export type Decision = { send: false } | { send: true; reason: 'immediate' | 'grouped' | 'daily'; localDate: string };

const BACKOFF_FAILURES = 3;
const BACKOFF_MS = 15 * 60_000;

export type LocalClock = { date: string; time: string };

export function localClock(now: Date, timeZone: string): LocalClock {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes): string => parts.find(part => part.type === type)?.value ?? '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}

function elapsedMs(since: string | null, now: Date): number {
  if (since === null) return Number.POSITIVE_INFINITY;
  const time = Date.parse(since);
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : now.getTime() - time;
}

function inBackoff(state: NotificationState, now: Date): boolean {
  return state.consecutiveFailures >= BACKOFF_FAILURES && elapsedMs(state.lastAttemptAt, now) < BACKOFF_MS;
}

/** Cheap pre-check from the state row alone: false means `decide` could not send, so the runner skips every other query. */
export function needsWork(settings: NotificationSettings, state: NotificationState, now: Date): boolean {
  if (inBackoff(state, now)) return false;
  if (settings.rhythm === 'daily') {
    const clock = localClock(now, settings.timeZone);
    return clock.time >= settings.dailyTime && clock.date !== state.lastDailyDate;
  }
  if (!state.dirty) return false;
  return settings.rhythm === 'immediate' || elapsedMs(state.lastSentAt, now) >= settings.intervalMinutes * 60_000;
}

export function decide(input: { settings: NotificationSettings; state: NotificationState; now: Date; pendingTotal: number; newCount: number }): Decision {
  const { settings, state, now, pendingTotal, newCount } = input;
  const clock = localClock(now, settings.timeZone);
  if (pendingTotal < 1) return { send: false };
  if (inBackoff(state, now)) return { send: false };
  if (settings.rhythm === 'immediate') {
    return newCount >= 1 ? { send: true, reason: 'immediate', localDate: clock.date } : { send: false };
  }
  if (settings.rhythm === 'grouped') {
    const due = elapsedMs(state.lastSentAt, now) >= settings.intervalMinutes * 60_000;
    return newCount >= 1 && due ? { send: true, reason: 'grouped', localDate: clock.date } : { send: false };
  }
  const due = clock.time >= settings.dailyTime && clock.date !== state.lastDailyDate;
  return due ? { send: true, reason: 'daily', localDate: clock.date } : { send: false };
}
