/** Geometry of the floating tab bar (src/components/GlassTabBar.tsx), kept free of native modules. */

/** Inner padding between the capsule wall and the tabs. */
export const TAB_BAR_PAD = 3;

/** The tab under a finger at `x`, as a fraction while it moves between two tabs. */
export function tabAtX(x: number, barWidth: number, count: number): number {
  'worklet';
  const itemWidth = (barWidth - TAB_BAR_PAD * 2) / Math.max(count, 1);
  const raw = (x - TAB_BAR_PAD) / itemWidth - 0.5;
  return Math.min(Math.max(raw, 0), count - 1);
}


/** Below this offset the bar always shows in full. */
export const MINIMIZE_TOP = 24;
/** Ignore jitter smaller than this between two scroll events. */
const MINIMIZE_STEP = 3;

/**
 * Revolut-style minimize: scrolling down shrinks the tab bar to its icons, scrolling up (or near the top)
 * brings the labels back. The offset is clamped to the scrollable range so the rubber band at either end
 * never flips the direction for one frame. Returns the clamped offset and the target, or null to keep it.
 */
export interface MinimizeStep { y: number; target: 0 | 1 | null }

export function minimizeAfterScroll(previousY: number, offsetY: number, maxY: number): MinimizeStep {
  const y = Math.min(Math.max(offsetY, 0), Math.max(maxY, 0));
  const dy = y - previousY;
  if (y < MINIMIZE_TOP) return { y, target: 0 };
  if (dy > MINIMIZE_STEP) return { y, target: 1 };
  if (dy < -MINIMIZE_STEP) return { y, target: 0 };
  return { y, target: null };
}
