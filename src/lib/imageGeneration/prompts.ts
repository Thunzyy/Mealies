import { splitStepMedia } from '../stepMedia';

export interface RecipeForPicture { name: string; description: string; ingredients: readonly string[] }

const clip = (text: string, max: number) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
};
const sentence = (text: string) => (text && !/[.!?…]$/.test(text) ? `${text}.` : text);

/** Ingredient names once each, blanks dropped, at most 30. */
function ingredientList(names: readonly string[]) {
  const unique = [...new Set(names.map(name => clip(name, 60)).filter(Boolean))].slice(0, 30);
  return unique.length ? `\nIngredients: ${unique.join(', ')}` : '';
}

/** One realistic photograph of the plated dish, as a recipe page would show it. */
export function dishPrompt(recipe: RecipeForPicture): string {
  const description = clip(recipe.description, 400);
  return 'A realistic photograph of a finished dish for a recipe page: one plated serving seen from a three-quarter angle, '
    + 'on a plain neutral surface in soft natural daylight, with true-to-life colours and textures, the food filling most '
    + 'of the frame with a little space around it, served the way this recipe would be served. '
    + 'No people, hands, text, logos, watermarks or packaging.\n\n'
    + `The dish: ${sentence(clip(recipe.name, 120))}${description ? ` ${sentence(description)}` : ''}${ingredientList(recipe.ingredients)}`;
}

/** One realistic photograph of the moment a step describes, in the same style as the dish. */
export function stepPrompt(recipe: RecipeForPicture, stepText: string): string {
  const step = clip(splitStepMedia(stepText).text, 600);
  return `A realistic photograph of one moment while cooking ${clip(recipe.name, 120)}, the step described below, `
    + 'seen from a three-quarter angle above the work surface in soft natural daylight, with true-to-life colours and '
    + 'textures, showing the food, the cookware and what the step does to them. Hands may appear when the step needs them; '
    + 'no faces, text, logos, watermarks or packaging.\n\n'
    + `The step: ${sentence(step)}`;
}
