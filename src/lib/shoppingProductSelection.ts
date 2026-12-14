export interface ProductSelection { id: string; name: string; quantity?: number }

export function toggleProductSelection(selection: readonly ProductSelection[], product: { id: string; name: string }): ProductSelection[] {
  return selection.some(item => item.id === product.id)
    ? selection.filter(item => item.id !== product.id)
    : [...selection, { ...product }];
}

export function setProductQuantity(selection: readonly ProductSelection[], id: string, quantity?: number): ProductSelection[] {
  if (quantity !== undefined && (!Number.isFinite(quantity) || quantity <= 0)) throw new Error('Invalid shopping quantity');
  return selection.map(item => item.id === id ? { ...item, quantity } : item);
}

export function changeProductQuantity(selection: readonly ProductSelection[], product: { id: string; name: string }, delta: number): ProductSelection[] {
  const current = selection.find(item => item.id === product.id);
  const quantity = Math.max(0, Math.min(999, (current?.quantity ?? 0) + delta));
  if (!quantity) return selection.filter(item => item.id !== product.id);
  if (!current) return [...selection, { ...product, quantity }];
  return selection.map(item => item.id === product.id ? { ...item, quantity } : item);
}

/** Stop on the first failed/uncertain write. Never silently replay a POST. */
export async function submitProductSelection(selection: readonly ProductSelection[], add: (name: string, quantity?: number) => Promise<void>, isCurrent: () => boolean) {
  const completed: string[] = [];
  for (const item of selection) {
    if (!isCurrent()) return { completed, uncertain: undefined, stopped: true };
    try {
      await add(item.name, item.quantity);
      completed.push(item.id);
    } catch {
      return { completed, uncertain: item, stopped: true };
    }
  }
  return { completed, uncertain: undefined, stopped: false };
}
