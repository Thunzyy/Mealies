import { splitStepMedia } from './stepMedia';

export type StepIngredientSource = {
  text: string;
  ingredientReferences?: readonly { referenceId?: string | null }[] | null;
};
export type StepIngredientLine = { food?: string | null; referenceId?: string | null };

const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Ingredients used by one step: Mealie's own step links when the recipe has
 * them, otherwise the foods the step names as whole words (plural allowed).
 */
export function stepIngredientIndexes(step: StepIngredientSource, lines: readonly StepIngredientLine[]): number[] {
  const references = new Set((step.ingredientReferences ?? []).map(link => link.referenceId).filter(id => id != null && id !== ''));
  if (references.size > 0) {
    const linked = lines.flatMap((line, index) => (line.referenceId != null && references.has(line.referenceId) ? [index] : []));
    if (linked.length > 0) return linked;
  }
  const text = fold(splitStepMedia(step.text).text);
  return lines.flatMap((line, index) => {
    const food = line.food?.trim();
    if (!food) return [];
    const name = fold(food).split(/\s+/).map(escape).join('\\s+');
    return new RegExp(`(^|[^\\p{L}\\p{N}])${name}(s|x|es)?(?![\\p{L}\\p{N}])`, 'u').test(text) ? [index] : [];
  });
}
