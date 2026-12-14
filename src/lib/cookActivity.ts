import { formatCountdown } from './countdown';
import { cookAlarmId, type CookTimerRecord } from './cookTimerRecord';

/** One mounted recipe screen's cooking state, as shown outside the app. */
export interface CookActivityEntry {
  instanceId: string;
  recipeId: string;
  recipeName: string;
  cookModeOpen: boolean;
  stepIndex: number;
  stepCount: number;
  stepTitle: string | null;
  /** `null` while the timer is idle. */
  timer: CookTimerRecord | null;
  /** Bumped when cooking mode opens or a timer starts or resumes. */
  touchedAt: number;
}

/** Already translated: the iOS extension and Android notification have no i18n. */
export interface CookActivityCopy {
  step: (current: number, total: number) => string;
  timerDone: string;
  paused: string;
  alarmTitle: string;
  alarmBody: (recipeName: string, label: string | null) => string;
  /** Spoken name of the button removing a finished timer from the Lock Screen and Dynamic Island. */
  dismiss: string;
}

/** JSON content sent to the Live Activity and the Android notification. */
export interface CookActivityProps {
  recipeName: string;
  stepLine: string;
  stepShort: string;
  /** 0..1, the share of steps reached. */
  progress: number;
  timer: 'none' | 'running' | 'paused' | 'finished';
  /** Epoch milliseconds, running timer only: the system renders the countdown. */
  timerStart: number | null;
  timerEnd: number | null;
  /** Frozen time while paused, `timerDone` once finished. */
  timerText: string | null;
  pausedText: string;
  dismissText: string;
}

/** Target of the Live Activity button that removes a finished timer (written as a literal in the widget). */
export const COOK_DISMISS_TARGET = 'cook-dismiss';

export function shouldShow(entry: CookActivityEntry): boolean {
  return entry.cookModeOpen || entry.timer !== null;
}

/** Something still in progress (cooking mode open, timer running or paused) wins over a finished
 * timer, so the activity falls back to an older running countdown; ties go to the latest touched. */
export function selectEntry(entries: CookActivityEntry[]): CookActivityEntry | null {
  const rank = (entry: CookActivityEntry) => (entry.cookModeOpen || (entry.timer && entry.timer.status !== 'finished') ? 1 : 0);
  let best: CookActivityEntry | null = null;
  for (const entry of entries) {
    if (!shouldShow(entry)) continue;
    if (!best || rank(entry) > rank(best) || (rank(entry) === rank(best) && entry.touchedAt > best.touchedAt)) best = entry;
  }
  return best;
}

export function activityProps(entry: CookActivityEntry, copy: CookActivityCopy, _now: number): CookActivityProps {
  const hasSteps = entry.stepCount > 0;
  const current = Math.min(entry.stepIndex + 1, entry.stepCount);
  const stepBase = hasSteps ? copy.step(current, entry.stepCount) : '';
  const timer = entry.timer;
  return {
    recipeName: entry.recipeName,
    stepLine: hasSteps && entry.stepTitle ? `${stepBase} · ${entry.stepTitle}` : stepBase,
    stepShort: hasSteps ? `${current}/${entry.stepCount}` : '',
    progress: hasSteps ? current / entry.stepCount : 0,
    timer: timer?.status ?? 'none',
    timerStart: timer?.status === 'running' && timer.deadline !== null ? timer.deadline - timer.durationMs : null,
    timerEnd: timer?.status === 'running' ? timer.deadline : null,
    timerText: !timer || timer.status === 'running' ? null
      : timer.status === 'paused' ? formatCountdown(timer.remainingMs / 1000) : copy.timerDone,
    pausedText: copy.paused,
    dismissText: copy.dismiss,
  };
}

export type AlarmPlan =
  | { kind: 'schedule'; id: string; at: number; title: string; body: string }
  | { kind: 'cancel'; id: string }
  | { kind: 'keep' };

const runningDeadline = (record: CookTimerRecord | null) => record?.status === 'running' ? record.deadline : null;

/** The alarm follows the running deadline: a new deadline replaces it (same id, never two),
 * pause, reset or abandon cancels it, and a finished timer leaves the fired alarm alone. */
export function planAlarm(previous: CookTimerRecord | null, next: CookTimerRecord | null, recipeId: string,
  copy: CookActivityCopy, now: number): AlarmPlan {
  const id = cookAlarmId(recipeId);
  const before = runningDeadline(previous);
  const after = runningDeadline(next);
  if (after !== null && next) {
    if (after === before || after <= now) return { kind: 'keep' };
    return { kind: 'schedule', id, at: after, title: copy.alarmTitle, body: copy.alarmBody(next.recipeName, next.label) };
  }
  if (before !== null && next?.status !== 'finished') return { kind: 'cancel', id };
  return { kind: 'keep' };
}
