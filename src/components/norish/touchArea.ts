// Norish's control heights, and the slop that lets a finger reach them as a 44 pt target. Kept free
// of React Native so the arithmetic is checked in tests.

/** The smallest touch area a control may have (Apple's 44 pt). */
export const MIN_TOUCH = 44;
/** Norish's pill-button.tsx: a 34 pt capsule, its accent tone 36 pt. */
export const PILL_HEIGHT = 34;
export const ACCENT_PILL_HEIGHT = 36;
/** Norish's toggle-chip.tsx: a 36 pt chip. */
export const CHIP_HEIGHT = 36;
/** The gap between chips in a ChipRow, both across and between wrapped lines. */
export const CHIP_GAP = 8;

/** The vertical slop that grows a control `height` tall to `target`; the sides get none, so
 * neighbours in a row never share a touch. */
export function verticalHitSlop(height: number, target = MIN_TOUCH) {
  const extra = Math.max(0, Math.ceil((target - height) / 2));
  return { top: extra, bottom: extra, left: 0, right: 0 };
}
