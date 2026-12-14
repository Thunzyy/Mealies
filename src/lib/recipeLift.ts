export type CardFrame = { x: number; y: number; width: number; height: number };

/** Leave room for the menu and stop the enlarged card just inside the safe area. */
export function recipeLift(card: CardFrame, bounds: { left: number; right: number; top: number; bottom: number }, menuHeight: number) {
  const { x, y, width, height } = card;
  const { left, right, top, bottom } = bounds;
  const scale = Math.max(1, Math.min(1.13, (right - left) / width));
  const w = width * scale;
  const h = height * scale;
  const up = bottom - (y + height) < menuHeight + 8 && y - top > bottom - (y + height);
  const free = Math.max(0, bottom - top - h - 8);
  const reserved = Math.min(free, menuHeight) + 8;
  const minY = up ? top + reserved : top;
  const maxY = up ? bottom - h : bottom - h - reserved;
  const targetX = Math.max(left, Math.min(x - (w - width) / 2, right - w));
  const targetY = Math.max(minY, Math.min(y - (h - height) / 2, maxY));
  return {
    scale, up, top: targetY, bottom: targetY + h,
    dx: targetX + (w - width) / 2 - x,
    dy: targetY + (h - height) / 2 - y,
  };
}
