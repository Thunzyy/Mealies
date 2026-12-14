import type { ShoppingListItem } from '../types';
import { isShoppingItemAssignable } from './shoppingCollaboration';

export interface ShoppingSelectionState {
  active: boolean;
  selectedIds: ReadonlySet<string>;
}

export type ShoppingSelectionAction =
  | { type: 'begin' }
  | { type: 'cancel' }
  | { type: 'selectAll'; items: ShoppingListItem[]; listId: string }
  | { type: 'toggle'; item: ShoppingListItem; listId: string }
  | { type: 'reconcile'; items: ShoppingListItem[]; listId: string }
  | { type: 'remaining'; ids: string[]; items: ShoppingListItem[]; listId: string };

export function emptyShoppingSelection(): ShoppingSelectionState {
  return { active: false, selectedIds: new Set<string>() };
}

/** Resolve IDs against the current list, never stale names or captured item snapshots. */
export function selectedShoppingItems(items: ShoppingListItem[], ids: ReadonlySet<string>, listId: string): ShoppingListItem[] {
  const seen = new Set<string>();
  return items.filter(item => {
    if (item.shoppingListId !== listId || !ids.has(item.id) || seen.has(item.id) || !isShoppingItemAssignable(item)) return false;
    seen.add(item.id);
    return true;
  });
}

export function shoppingSelectionReducer(state: ShoppingSelectionState, action: ShoppingSelectionAction): ShoppingSelectionState {
  if (action.type === 'begin') return { active: true, selectedIds: new Set<string>() };
  if (action.type === 'cancel') return emptyShoppingSelection();
  if (action.type === 'selectAll') return {
    active: true,
    selectedIds: new Set(action.items.filter(item => item.shoppingListId === action.listId && isShoppingItemAssignable(item)).map(item => item.id)),
  };
  if (!state.active) return state;
  if (action.type === 'toggle') {
    if (action.item.shoppingListId !== action.listId) return state;
    const selectedIds = new Set(state.selectedIds);
    if (selectedIds.has(action.item.id)) selectedIds.delete(action.item.id);
    else if (isShoppingItemAssignable(action.item)) selectedIds.add(action.item.id);
    else return state;
    return { active: true, selectedIds };
  }
  const expected = action.type === 'remaining' ? new Set(action.ids.filter(id => state.selectedIds.has(id))) : state.selectedIds;
  const selectedIds = new Set(selectedShoppingItems(action.items, expected, action.listId).map(item => item.id));
  if (selectedIds.size === state.selectedIds.size && [...selectedIds].every(id => state.selectedIds.has(id))) return state;
  return { active: true, selectedIds };
}
