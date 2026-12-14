import type { RecipeFilters } from '../hooks/useRecipes';
import type { RecipeCategory } from '../types';
import { categoryLabel, categoryMealIcon } from './categoryLabel';

/** One visible shortcut per localized label, retaining every server slug. */
export function recipeCategoryGroups(categories: RecipeCategory[], translate: (key: string) => string) {
  const groups = new Map<string, { label: string; slugs: string[]; icon?: ReturnType<typeof categoryMealIcon> }>();
  for (const category of categories) {
    const label = categoryLabel(category.name, translate);
    const key = label.trim().normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase().replace(/[\s\p{Pd}]+/gu, ' ');
    let group = groups.get(key);
    if (!group) {
      group = { label, slugs: [] };
      // A recognized meal shows its glyph; other categories have none.
      const icon = categoryMealIcon(category.name);
      if (icon) group.icon = icon;
    }
    if (!group.slugs.includes(category.slug)) group.slugs.push(category.slug);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Quick type selection replaces only category slugs; advanced filters stay intact. */
export function selectRecipeCategory(filters: RecipeFilters, slug?: string | string[]): RecipeFilters {
  return { ...filters, categories: Array.isArray(slug) ? [...new Set(slug)] : slug ? [slug] : [] };
}
