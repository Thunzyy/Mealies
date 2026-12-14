import type { RecipeCategory } from '../types';
import { recipeCategoryGroups } from './recipeCategoryFilter';

type CategoryGroup = ReturnType<typeof recipeCategoryGroups>[number];
const normalizedLabel = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[\s\p{Pd}]+/gu, '');

/** A grouped editor choice preserves existing server identities until a user toggles it. */
export function toggleRecipeCategoryGroup(selected: RecipeCategory[], choices: RecipeCategory[], group: CategoryGroup): RecipeCategory[] {
  if (selected.some(category => group.slugs.includes(category.slug))) {
    return selected.filter(category => !group.slugs.includes(category.slug));
  }
  const matching = choices.filter(category => group.slugs.includes(category.slug));
  const category = matching.find(item => normalizedLabel(item.name) === normalizedLabel(group.label)) ?? matching[0];
  // Selecting a meal adds one real category, never every translated alias.
  return category ? [...selected, category] : selected;
}
