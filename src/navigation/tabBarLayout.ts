export const TAB_BAR_HEIGHT = 60;

export function tabBarBottom(safeBottom: number, platform: string) {
  return Math.max(4, safeBottom - (platform === 'ios' ? 8 : 0));
}
