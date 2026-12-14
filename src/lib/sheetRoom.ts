/** Space between Android's floating sheet card and the screen's sides and bottom. */
export const SHEET_CARD_MARGIN = 8;

/** Under the status bar, a sheet keeps this much of the screen above it. */
const TOP_GAP = 16;

/** The most height a sheet's content can take: down to the keyboard's top, or the screen's bottom. */
export function sheetRoom(windowHeight: number, topInset: number, keyboardTop: number | null): number {
  return (keyboardTop ?? windowHeight) - topInset - TOP_GAP;
}
