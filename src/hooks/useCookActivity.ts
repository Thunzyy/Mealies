import { useEffect, useRef, useState } from 'react';
import type { CountdownState } from '../lib/countdown';
import { cookActivity, cookAlarmCopy } from '../lib/cookActivityRuntime';
import { prepareCookAlarm } from '../lib/cookAlarm';
import { recordFromCountdown, restoreCountdown } from '../lib/cookTimerRecord';

let nextInstance = 0;

interface Input {
  recipeId: string;
  recipeName: string;
  visible: boolean;
  stepIndex: number;
  steps: { title?: string; text: string }[];
  timer: CountdownState;
  timerLabel: string | null;
  restore: (state: CountdownState) => void;
  /** Clears a finished timer when it is dismissed from the Lock Screen or Dynamic Island. */
  reset: () => void;
  setTimerLabel: (label: string | null) => void;
  /** Set to true by the confirmed "leave recipe" path: the timer and its alarm are dropped. */
  abandonRef?: { current: boolean };
}

/** Mirrors one recipe screen's cooking mode outside the app (Dynamic Island, Live Update)
 * and keeps the timer's alarm and local copy in step. Nothing is written to Mealie. */
export function useCookActivity(input: Input): void {
  const instanceId = useRef(`cook-${++nextInstance}`).current;
  const [ready, setReady] = useState(false);
  const touchedAt = useRef(0);
  const wasVisible = useRef(false);
  const lastStatus = useRef(input.timer.status);
  const latest = useRef(input);
  latest.current = input;

  // Adopt a timer that survived the app being closed before reporting anything.
  useEffect(() => {
    let alive = true;
    void cookActivity.stored(input.recipeId).then(record => {
      if (!alive) return;
      const current = latest.current;
      if (record && current.timer.status === 'idle') {
        current.restore(restoreCountdown(record, Date.now()));
        current.setTimerLabel(record.label);
        touchedAt.current = record.touchedAt;
      }
      setReady(true);
    }, () => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, [input.recipeId]);

  useEffect(() => cookActivity.onDismiss(instanceId, () => latest.current.reset()), [instanceId]);

  const { visible, stepIndex, recipeName, recipeId, timerLabel } = input;
  const { status, deadline, durationMs } = input.timer;
  // While running, the deadline is the truth: the per-second remaining time is not a change.
  const pausedRemaining = status === 'running' ? 0 : input.timer.remainingMs;
  const stepCount = input.steps.length;
  const step = input.steps[stepIndex];
  // A section title when the recipe has one, otherwise the start of the step text.
  const stepText = step?.text.replace(/\s+/g, ' ').trim() ?? '';
  const stepTitle = step?.title?.trim() || (stepText.length > 60 ? `${stepText.slice(0, 59).trimEnd()}…` : stepText) || null;
  useEffect(() => {
    if (!ready) return;
    const now = Date.now();
    const opened = visible && !wasVisible.current;
    const started = status === 'running' && lastStatus.current !== 'running';
    wasVisible.current = visible;
    if (started && (lastStatus.current === 'idle' || lastStatus.current === 'finished')) void prepareCookAlarm(cookAlarmCopy());
    lastStatus.current = status;
    if (opened || started || touchedAt.current === 0) touchedAt.current = now;
    const meta = { recipeId, recipeName, label: timerLabel, stepIndex, stepCount, stepTitle, touchedAt: touchedAt.current };
    void cookActivity.upsert({
      instanceId, recipeId, recipeName, cookModeOpen: visible, stepIndex, stepCount, stepTitle,
      timer: recordFromCountdown(latest.current.timer, meta, now), touchedAt: touchedAt.current,
    }).catch(() => undefined);
  }, [ready, instanceId, visible, status, deadline, pausedRemaining, durationMs, stepIndex, stepCount, stepTitle, recipeName, recipeId, timerLabel]);

  useEffect(() => () => {
    const { timer: last, abandonRef } = latest.current;
    const unattended = last.status === 'idle' || last.status === 'finished';
    void cookActivity.remove(instanceId, unattended || abandonRef?.current === true).catch(() => undefined);
  }, [instanceId]);
}
