/** Wait after the first tab shows before preloading the others, so launch stays as fast as before. */
export const PRELOAD_DELAY = 1500;
/** Space between two preloaded tabs, so each mounts and starts its reads on its own. */
export const PRELOAD_STEP = 400;

/** The tabs still to preload, in the bar's order, without the one already shown. */
export function tabsToPreload(routes: readonly { key: string; name: string }[], shownKey: string): string[] {
  return routes.filter(route => route.key !== shownKey).map(route => route.name);
}
