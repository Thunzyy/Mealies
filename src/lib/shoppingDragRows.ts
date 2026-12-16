import type { DragRow, Drop } from '../components/controls/dragList/resolveDrop';
import type { ShoppingListItem } from '../types';
import type { ShoppingModeGroup } from './shoppingMode';

type ShoppingSectionLabel = NonNullable<ShoppingModeGroup['sections'][number]['label']>;

/** A heading of the shopping-mode drag list: a person's group (or Unclaimed, the cart...), or a category card's title. */
export type ShoppingDragHeading =
  | { type: 'group'; group: ShoppingModeGroup; first: boolean }
  | { type: 'label'; group: ShoppingModeGroup; label: ShoppingSectionLabel };

/** An article as a slice of its category card: `top` and `bottom` round the card's ends; `labelled` cards open with their title. */
export interface ShoppingDragItem {
  item: ShoppingListItem;
  group: ShoppingModeGroup;
  top: boolean;
  bottom: boolean;
  labelled: boolean;
}

export type ShoppingDragRow = DragRow<ShoppingDragHeading, ShoppingDragItem>;

/** The groups as one flat list: each group's heading, then each category card's title and articles.
 * An article keeps its key whichever group it sits in, so a reassigned row moves instead of being redrawn. */
export function shoppingDragRows(groups: readonly ShoppingModeGroup[]): ShoppingDragRow[] {
  return groups.flatMap((group, index) => [
    { kind: 'heading' as const, key: `group:${group.key}`, value: { type: 'group' as const, group, first: index === 0 } },
    ...group.sections.flatMap(section => {
      const labelled = section.label !== null;
      const title: ShoppingDragRow[] = section.label
        ? [{ kind: 'heading', key: `label:${group.key}:${section.label.id}`, value: { type: 'label', group, label: section.label } }]
        : [];
      return [...title, ...section.items.map((item, at): ShoppingDragRow => ({
        kind: 'item', key: `item:${item.id}`,
        value: { item, group, top: at === 0, bottom: at === section.items.length - 1, labelled },
      }))];
    }),
  ]);
}

/** The group a drop landed in: the heading above it, a category title through its group; none above every group. */
export function droppedOnGroup(drop: Drop<ShoppingDragHeading, ShoppingDragItem>): ShoppingModeGroup | null {
  return drop.heading?.group ?? null;
}
