export type CountdownStatus = 'idle' | 'running' | 'paused' | 'finished';

export interface CountdownState {
  status: CountdownStatus;
  durationMs: number;
  remainingMs: number;
  deadline: number | null;
  /** Increases only when a running countdown first reaches zero. */
  completionId: number;
}

export interface CookTimerSnapshot {
  status: CountdownStatus;
  remainingSeconds: number;
}

export const MAX_TIMER_SECONDS = 24 * 60 * 60;

function durationMilliseconds(seconds: number): number {
  if (!Number.isInteger(seconds) || seconds <= 0 || seconds > MAX_TIMER_SECONDS) throw new RangeError('Invalid countdown duration');
  return seconds * 1000;
}

function validNow(now: number): void {
  if (!Number.isFinite(now) || now < 0) throw new RangeError('Invalid countdown timestamp');
}

export function createCountdown(seconds = 300): CountdownState {
  const durationMs = durationMilliseconds(seconds);
  return { status: 'idle', durationMs, remainingMs: durationMs, deadline: null, completionId: 0 };
}

/** Inputs are a duration, not a wall-clock time. Blank fields mean zero. */
export function parseTimerDuration(minutes: string, seconds: string): number | null {
  const minuteText = minutes.trim();
  const secondText = seconds.trim();
  if (!/^\d{0,4}$/.test(minuteText) || !/^\d{0,2}$/.test(secondText)) return null;
  const minuteValue = Number(minuteText);
  const secondValue = Number(secondText);
  const total = minuteValue * 60 + secondValue;
  return secondValue < 60 && total > 0 && total <= MAX_TIMER_SECONDS ? total : null;
}

export function syncCountdown(state: CountdownState, now: number): CountdownState {
  validNow(now);
  if (state.status !== 'running' || state.deadline === null) return state;
  const remainingMs = Math.max(0, Math.min(state.durationMs, state.deadline - now));
  if (remainingMs === 0) return { ...state, status: 'finished', remainingMs: 0, deadline: null, completionId: state.completionId + 1 };
  return remainingMs === state.remainingMs ? state : { ...state, remainingMs };
}

export function startCountdown(state: CountdownState, seconds: number, now: number): CountdownState {
  const durationMs = durationMilliseconds(seconds);
  validNow(now);
  if (state.status === 'running' || state.status === 'paused') return state;
  return { ...state, status: 'running', durationMs, remainingMs: durationMs, deadline: now + durationMs };
}

export function pauseCountdown(state: CountdownState, now: number): CountdownState {
  const current = syncCountdown(state, now);
  return current.status === 'running' ? { ...current, status: 'paused', deadline: null } : current;
}

export function resumeCountdown(state: CountdownState, now: number): CountdownState {
  validNow(now);
  return state.status === 'paused' ? { ...state, status: 'running', deadline: now + state.remainingMs } : state;
}

export function resetCountdown(state: CountdownState): CountdownState {
  return { ...state, status: 'idle', remainingMs: state.durationMs, deadline: null };
}

/** Milliseconds until the displayed second of a countdown ending at `deadline` changes. */
export function msUntilNextSecond(deadline: number, now: number): number {
  const remaining = deadline - now;
  if (remaining <= 0) return 0;
  // The shown value is ceil(remaining / 1000): it changes when remaining crosses a whole second.
  return (remaining % 1000 || 1000) + 4;
}

export function countdownSeconds(state: CountdownState): number {
  return Math.ceil(state.remainingMs / 1000);
}

export function formatCountdown(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.ceil(seconds)) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;
  const pair = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${pair(hours)}:${pair(minutes)}:${pair(remainder)}` : `${pair(minutes)}:${pair(remainder)}`;
}
