import type { ShoppingLabel, ShoppingListItem } from '../types';

type QuantityResult = { valid: true; quantity?: number } | { valid: false };

/** Accept a decimal comma or point without silently truncating invalid input. */
export function parseShoppingQuantity(input: string): QuantityResult {
  const text = input.trim();
  if (!text) return { valid: true };
  if (!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(text)) return { valid: false };
  const quantity = Number(text.replace(',', '.'));
  return Number.isFinite(quantity) && quantity > 0 ? { valid: true, quantity } : { valid: false };
}

/** An article typed in the add sheet's field, and the quantity written before it. */
export interface TypedArticle { name: string; quantity?: number }

/** « 2 lait » typed in one field: a leading number is the quantity, the rest the article. */
export function splitLeadingQuantity(input: string): TypedArticle {
  const text = input.trim();
  const match = /^(\d+(?:[.,]\d+)?)\s+(\S.*)$/.exec(text);
  if (!match) return { name: text };
  const quantity = parseShoppingQuantity(match[1]);
  return quantity.valid && quantity.quantity ? { name: match[2].trim(), quantity: quantity.quantity } : { name: text };
}

/** The quantity field's − / +: one more or one less, written with the same decimal mark as the user typed.
 * Going down to nothing clears the field (no quantity) rather than writing zero; unreadable text restarts at one on +. */
export function stepShoppingQuantity(input: string, delta: 1 | -1): string {
  const parsed = parseShoppingQuantity(input);
  if (!parsed.valid) return delta > 0 ? '1' : input;
  const next = Math.round(((parsed.quantity ?? 0) + delta) * 1000) / 1000;
  if (next <= 0) return '';
  const text = String(next);
  return input.includes(',') ? text.replace('.', ',') : text;
}

interface ShoppingSection {
  label: Pick<ShoppingLabel, 'id' | 'name' | 'color'> | null;
  items: ShoppingListItem[];
}

/** Keep every item visible, even if its label was deleted or omitted by the server. */
export function groupShoppingItems(items: ShoppingListItem[], labels: ShoppingLabel[]): ShoppingSection[] {
  const sections = new Map<string, ShoppingSection>(labels.map(label => [label.id, { label, items: [] }]));
  const unassigned: ShoppingListItem[] = [];
  for (const item of items) {
    const labelId = item.labelId ?? item.label?.id;
    if (!labelId) { unassigned.push(item); continue; }
    let section = sections.get(labelId);
    if (!section && item.label?.id === labelId) {
      section = { label: item.label, items: [] };
      sections.set(labelId, section);
    }
    if (section) section.items.push(item);
    else unassigned.push(item);
  }
  const result = [...sections.values()].filter(section => section.items.length > 0);
  if (unassigned.length) result.push({ label: null, items: unassigned });
  return result;
}
