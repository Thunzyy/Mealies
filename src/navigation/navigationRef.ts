import { CommonActions, createNavigationContainerRef } from '@react-navigation/native';

/** `expand`: a list sheet, opened part way and dragged up to the top. */
export type SheetRouteParams = { id: string; expand?: boolean };

/** Lets a component open its sheet above every tab and stack, wherever it is mounted. */
export const navigationRef = createNavigationContainerRef<{ Sheet: SheetRouteParams; Cook: SheetRouteParams }>();

/** The route showing each open sheet, and the sheets closed before their route appeared. */
const sheetRoutes = new Map<string, string>();
const closedEarly = new Set<string>();
/** The screen under each open sheet: it keeps acting as focused while its own sheet covers it. */
const sheetOwners = new Map<string, string | undefined>();

// The full-screen guide also belongs to the underlying recipe, so its focus
// and timer survive while a native Sheet is pushed above the guide.
export function openCookRoute(id: string): void {
  closedEarly.delete(id);
  if (!navigationRef.isReady()) return;
  sheetOwners.set(id, navigationRef.getCurrentRoute()?.key);
  navigationRef.navigate('Cook', { id });
}

export function openSheetRoute(params: SheetRouteParams): void {
  closedEarly.delete(params.id);
  if (!navigationRef.isReady()) return;
  sheetOwners.set(params.id, navigationRef.getCurrentRoute()?.key);
  navigationRef.navigate('Sheet', params);
}

/** A sheet this screen opened is on screen (or on its way): the blur it causes is not a departure. */
export function sheetOpenOver(routeKey: string): boolean {
  for (const owner of sheetOwners.values()) if (owner === routeKey) return true;
  return false;
}

/** The sheet's route is on screen; false when its owner already closed it, so it leaves at once. */
export function sheetRouteShown(id: string, routeKey: string): boolean {
  if (closedEarly.delete(id)) return false;
  sheetRoutes.set(id, routeKey);
  return true;
}

export function sheetRouteGone(id: string): void {
  sheetRoutes.delete(id);
  sheetOwners.delete(id);
}

/** Closes that sheet if it is still on screen; one the user already dragged away is gone. */
export function closeSheetRoute(id: string): void {
  const routeKey = sheetRoutes.get(id);
  sheetOwners.delete(id);
  if (!routeKey) { closedEarly.add(id); return; }
  sheetRoutes.delete(id);
  if (navigationRef.isReady()) navigationRef.dispatch({ ...CommonActions.goBack(), source: routeKey });
}
