export type ToastTone = 'success' | 'error';
export type Toast = { id: number; message: string; tone: ToastTone };

/** At most this many toasts stay on screen; the oldest leaves first. */
export const MAX_TOASTS = 3;
/** Success messages leave on their own; errors stay a little longer to be read. */
export const TOAST_DURATION_MS = { success: 4000, error: 7000 } satisfies Record<ToastTone, number>;

export function pushToast(queue: readonly Toast[], toast: Toast): Toast[] {
  // The same message twice in a row replaces the first instead of stacking.
  const rest = queue.filter(item => item.message !== toast.message);
  return [...rest, toast].slice(-MAX_TOASTS);
}

export function dropToast(queue: readonly Toast[], id: number): Toast[] {
  return queue.filter(item => item.id !== id);
}
