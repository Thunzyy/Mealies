import type { Recipe, RecipeIngredient, RecipeInstruction, RecipeNote } from '../types';
import { formatIngredientPreview } from './ingredientFormatting';
import { serializeIngredientFields, type IngredientFields } from './ingredientEditing';
import { joinStepMedia, splitStepMedia, type StepImage } from './stepMedia';

export interface IngredientDraft {
  key: string;
  text: string;
  parsed?: RecipeIngredient;
  title?: string;
  original?: RecipeIngredient;
  asText?: boolean;
  fields?: IngredientFields;
}
/** `text` is the step without its photos; `images` keeps each photo's exact markup in order. */
export interface StepDraft { key: string; title: string; text: string; images?: StepImage[]; original?: RecipeInstruction }
export interface NoteDraft { key: string; title: string; text: string; original?: RecipeNote }

export function ingredientDraft(ingredient: RecipeIngredient, key: string): IngredientDraft {
  // Foods without a numeric amount (salt to taste, for example) are still
  // structured records. Keep their identities and any future server fields.
  const structured = !ingredient.disableAmount && Boolean(ingredient.quantity || ingredient.food || ingredient.unit);
  return {
    key,
    text: structured ? formatIngredientPreview(ingredient) : (ingredient.display ?? ingredient.originalText ?? ingredient.note ?? ''),
    parsed: structured ? ingredient : undefined,
    title: ingredient.title,
    original: ingredient,
  };
}

/** Focusing a field changes nothing; typing replaces only that ingredient's text. */
export function editIngredientText(row: IngredientDraft, text: string): IngredientDraft {
  if (text === row.text) return row;
  const original = row.original ? ingredientDraft(row.original, row.key) : undefined;
  if (original && text === original.text) {
    return { ...row, text, parsed: original.parsed, asText: undefined };
  }
  return { ...row, text, parsed: undefined, asText: true };
}

export function recipeContentDraft(recipe: Pick<Recipe, 'recipeIngredient' | 'recipeInstructions' | 'notes'>) {
  return {
    ingredients: recipe.recipeIngredient.map((ingredient, index) => ingredientDraft(ingredient, `i${index}`)),
    steps: recipe.recipeInstructions.map((step, index) => {
      const media = splitStepMedia(step.text);
      return { key: `s${index}`, title: step.title ?? '', text: media.text, images: media.images, original: step };
    }),
    notes: recipe.notes.map((note, index) => ({ key: `n${index}`, title: note.title, text: note.text, original: note })),
  };
}

/** A recipe with no ingredient or no step opens with an empty one to fill, as an existing recipe shows its rows.
 * Empty rows are never saved. */
export function withStarterRows<Draft extends ReturnType<typeof recipeContentDraft>>(draft: Draft, newKey: () => string): Draft {
  if (draft.ingredients.length && draft.steps.length) return draft;
  return {
    ...draft,
    ingredients: draft.ingredients.length ? draft.ingredients : [{ key: newKey(), text: '' }],
    steps: draft.steps.length ? draft.steps : [{ key: newKey(), title: '', text: '' }],
  };
}

/** Parser results can be reordered/deleted; match by original row index, never by text. */
export function applyParsedIngredients(
  previous: IngredientDraft[], parsed: RecipeIngredient[], sourceIndices: number[], newKey: () => string,
): IngredientDraft[] {
  const inputs = previous.filter(row => row.text.trim());
  const parsedRows = parsed.map((ingredient, index) => {
    const previousRow = inputs[sourceIndices[index]];
    const combined: RecipeIngredient = {
      ...previousRow?.original,
      ...ingredient,
      food: ingredient.food, unit: ingredient.unit, quantity: ingredient.quantity,
      display: ingredient.display, note: ingredient.note, disableAmount: ingredient.disableAmount,
      originalText: ingredient.originalText ?? previousRow?.text,
      referenceId: previousRow?.original?.referenceId ?? ingredient.referenceId,
      title: previousRow ? previousRow.title : ingredient.title,
    };
    return ingredientDraft(combined, previousRow?.key ?? newKey());
  });
  // Standalone section headings are not sent to the text parser. Retain them
  // before their next surviving original ingredient, including after reorder.
  // If the user removes that entire tail, retain the now-empty section at end.
  const prefixes = new Map<number, IngredientDraft[]>();
  const trailing: IngredientDraft[] = [];
  previous.forEach((row, originalIndex) => {
    if (row.text.trim() || (!row.original && !row.title?.trim())) return;
    const nextInputIndex = inputs.findIndex((input, inputIndex) =>
      previous.indexOf(input) > originalIndex && sourceIndices.includes(inputIndex));
    const destination = sourceIndices.indexOf(nextInputIndex);
    if (destination < 0) trailing.push(row);
    else prefixes.set(destination, [...(prefixes.get(destination) ?? []), row]);
  });
  return parsedRows.flatMap((row, index) => [...(prefixes.get(index) ?? []), row]).concat(trailing);
}

function editedTitle(value: string | undefined, original: string | undefined) {
  return value === original || (value === '' && original === undefined) ? original : value?.trim() || undefined;
}

/** Only replace editable fields; preserving an outer recipe spread is insufficient. */
/** An untouched step keeps its exact server text, photos wherever they were written. */
function stepText(row: StepDraft): string {
  const images = (row.images ?? []).map(image => image.raw);
  if (row.original) {
    const original = splitStepMedia(row.original.text);
    const sameImages = original.images.length === images.length && original.images.every((image, index) => image.raw === images[index]);
    if (sameImages && row.text === original.text) return row.original.text;
  }
  return joinStepMedia(row.text.trim(), images);
}

export function serializeRecipeContent(ingredients: IngredientDraft[], steps: StepDraft[], notes: NoteDraft[]) {
  return {
    recipeIngredient: ingredients
      .filter(row => row.original || row.parsed || row.text.trim() || row.title?.trim())
      .map(row => {
        const title = editedTitle(row.title, row.original?.title);
        if (row.fields) return { ...serializeIngredientFields(row.fields, row.parsed ?? row.original), title };
        if (row.parsed) return { ...row.original, ...row.parsed, title };
        if (row.original && !row.asText && row.text === ingredientDraft(row.original, row.key).text) {
          return { ...row.original, title };
        }
        // Text edits must clear the old parsed amount/food/unit,
        // while preserving referenceId and other fields used by recipe steps.
        return {
          ...row.original, title, note: row.text.trim(), originalText: row.text.trim(),
          display: undefined, quantity: 0, food: undefined, unit: undefined, disableAmount: true,
        };
      }),
    recipeInstructions: steps
      .filter(row => row.original || row.text.trim() || row.title.trim() || (row.images?.length ?? 0) > 0)
      .map(row => ({
        ...row.original,
        title: editedTitle(row.title, row.original?.title),
        text: stepText(row),
      })),
    notes: notes
      .filter(row => row.original || row.title.trim() || row.text.trim())
      .map(row => ({
        ...row.original,
        title: row.title === row.original?.title ? row.title : row.title.trim(),
        text: row.text === row.original?.text ? row.text : row.text.trim(),
      })),
  };
}

/** Reorder the actual draft objects, including their source IDs, headings and any unsaved edits. */
export function moveDraft<T extends { key: string }>(rows: T[], key: string, to: number): T[] {
  const from = rows.findIndex(row => row.key === key);
  if (from < 0 || from === to || to < 0 || to >= rows.length) return rows;
  const next = rows.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
