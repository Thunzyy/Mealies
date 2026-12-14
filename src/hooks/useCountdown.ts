import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  countdownSeconds, createCountdown, msUntilNextSecond, pauseCountdown, resetCountdown, resumeCountdown,
  startCountdown, syncCountdown, type CountdownState,
} from '../lib/countdown';

/** Keep this hook in the mounted recipe wrapper, not in the visible modal body.
 * A deadline preserves elapsed time while JS is suspended; no background task
 * or notification permission is claimed or required.
 * `shown` is false while no countdown is on screen (another tab or screen in front): nothing
 * ticks then, and the countdown catches up from its deadline as soon as it is shown again. */
export function useCountdown(shown = true) {
  const [state, setState] = useState(() => createCountdown());
  const [active, setActive] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
  const notifiedCompletion = useRef(0);

  const tick = useCallback(() => setState(current => {
    const next = syncCountdown(current, Date.now());
    return next.status === current.status && countdownSeconds(next) === countdownSeconds(current) ? current : next;
  }), []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', next => {
      setActive(next === 'active');
      if (next === 'active') tick();
    });
    return () => subscription.remove();
  }, [tick]);

  // One wake-up per displayed second, aligned on the deadline, instead of polling.
  const deadline = state.deadline;
  useEffect(() => {
    if (state.status !== 'running' || deadline === null || !active || !shown) return;
    tick();
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => { timer = setTimeout(() => { tick(); schedule(); }, msUntilNextSecond(deadline, Date.now())); };
    schedule();
    return () => clearTimeout(timer);
  }, [active, shown, state.status, deadline, tick]);

  useEffect(() => {
    if (!active || state.status !== 'finished' || state.completionId <= notifiedCompletion.current) return;
    notifiedCompletion.current = state.completionId;
    // Haptics are optional hardware feedback. The persistent finished state is
    // still shown on devices that cannot vibrate, including the emulator.
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, [active, state.completionId, state.status]);

  const start = useCallback((seconds: number) => setState(current => startCountdown(current, seconds, Date.now())), []);
  const pause = useCallback(() => setState(current => pauseCountdown(current, Date.now())), []);
  const resume = useCallback(() => setState(current => resumeCountdown(current, Date.now())), []);
  const reset = useCallback(() => setState(resetCountdown), []);
  /** Adopt a timer restored after the OS ended the app. Keeping the current completion
   * counter means a restored finished timer never vibrates again. */
  const restore = useCallback((next: CountdownState) => setState(current => ({ ...next, completionId: current.completionId })), []);

  return { state, remainingSeconds: countdownSeconds(state), start, pause, resume, reset, restore };
}
