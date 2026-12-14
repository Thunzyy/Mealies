export type CookView = 'scroll' | 'classic';

/** Read the edge at touch-down. Scrolling through a long step never turns the page. */
export function cookSwipe(view: CookView, dx: number, dy: number, startY: number, maxY: number, index: number, count: number) {
  'worklet';
  const vertical = view === 'scroll';
  const distance = vertical ? dy : dx;
  const cross = vertical ? dx : dy;
  if (Math.abs(distance) < Math.abs(cross) * 1.25) return 0;
  if (distance < 0 && index < count - 1 && (!vertical || startY >= maxY - 1)) return -distance;
  if (distance > 0 && index > 0 && (!vertical || startY <= 1)) return -distance;
  return 0;
}

export function cookTurn(travel: number) {
  'worklet';
  return Math.abs(travel) < 36 ? 0 : Math.sign(travel);
}
