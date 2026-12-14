import type { CreateClassificationInput, RecipeTag } from '../types';
import { categoryLabel } from './categoryLabel';

export type ClassificationKind = 'tags' | 'categories';
export interface ClassificationResult { item: RecipeTag; choices: RecipeTag[] }
interface ClassificationSource {
  load: () => Promise<{ items: RecipeTag[] }>;
  create: (data: CreateClassificationInput) => Promise<RecipeTag>;
}
const normalize = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[\s\p{Pd}]+/gu, '');

function matchingClassification(items: RecipeTag[], name: string, kind: ClassificationKind, translate: (key: string) => string) {
  const label = (value: string) => normalize(kind === 'categories' ? categoryLabel(value, translate) : value);
  return items.find(item => label(item.name) === label(name));
}

/** Fresh reads also recover an earlier ambiguous creation without replaying its POST. */
export async function ensureRecipeClassification(name: string, kind: ClassificationKind, source: ClassificationSource,
  translate: (key: string) => string, isCurrent: () => boolean): Promise<ClassificationResult | null> {
  const trimmed = name.trim();
  if (!trimmed || !isCurrent()) return null;
  const { items } = await source.load();
  if (!isCurrent()) return null;
  const existing = matchingClassification(items, trimmed, kind, translate);
  if (existing) return { item: existing, choices: items };
  const item = await source.create({ name: trimmed });
  return isCurrent() ? { item, choices: [...items.filter(choice => choice.slug !== item.slug), item] } : null;
}

export function selectRecipeClassification(selected: RecipeTag[], item: RecipeTag, kind: ClassificationKind, translate: (key: string) => string): RecipeTag[] {
  if (selected.some(choice => choice.slug === item.slug)) {
    return selected.map(choice => choice.slug === item.slug ? item : choice);
  }
  if (kind === 'categories' && matchingClassification(selected, item.name, kind, translate)) return selected;
  return [...selected, item];
}
