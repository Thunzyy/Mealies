import type { RecipeNutrition } from '../types';
import type { Nutrient, Nutrients } from './nutrition';

/** Mealie's own per-serving fields, in display order, with the unit Mealie labels them in. */
export const mealieNutritionFields = [
  { key: 'calories', nutrient: 'calories', unit: 'kcal', label: 'nutrCalories', icon: 'flame' },
  { key: 'proteinContent', nutrient: 'protein', unit: 'g', label: 'nutrProtein', icon: 'drumstick' },
  { key: 'carbohydrateContent', nutrient: 'carbs', unit: 'g', label: 'nutrCarbs', icon: 'wheat' },
  { key: 'fatContent', nutrient: 'fat', unit: 'g', label: 'nutrFat', icon: 'droplet' },
  { key: 'fiberContent', nutrient: 'fiber', unit: 'g', label: 'nutrFiber', icon: 'leaf' },
  { key: 'sugarContent', nutrient: 'sugars', unit: 'g', label: 'nutrSugar', icon: 'candy' },
  { key: 'sodiumContent', nutrient: 'sodium', unit: 'mg', label: 'nutrSodium', icon: 'atom' },
] as const satisfies readonly { key: keyof RecipeNutrition; nutrient: Nutrient; unit: string; label: string; icon: string }[];

export type NutritionField = typeof mealieNutritionFields[number]['key'];
/** Editable text of each Mealie field shown in the form. */
export interface NutritionDraft {
  calories: string; proteinContent: string; carbohydrateContent: string; fatContent: string;
  fiberContent: string; sugarContent: string; sodiumContent: string;
}

const plainNumber = /^\d+(?:[.,]\d+)?$/;

export function nutritionDraft(nutrition?: RecipeNutrition): NutritionDraft {
  const text = (key: NutritionField) => nutrition?.[key]?.trim() ?? '';
  return {
    calories: text('calories'), proteinContent: text('proteinContent'), carbohydrateContent: text('carbohydrateContent'),
    fatContent: text('fatContent'), fiberContent: text('fiberContent'), sugarContent: text('sugarContent'), sodiumContent: text('sodiumContent'),
  };
}

/** Imported Mealie values may be free text ("330 kcal"); only a field the user edits must be a plain number. */
export function invalidNutritionFields(draft: NutritionDraft, original?: RecipeNutrition): NutritionField[] {
  return mealieNutritionFields.map(({ key }) => key).filter(key => {
    const value = draft[key].trim();
    return value !== '' && value !== (original?.[key]?.trim() ?? '') && !plainNumber.test(value);
  });
}

/** Keeps every other Mealie nutrition field; an emptied field is cleared, an untouched one is kept verbatim. */
export function nutritionPayload(original: RecipeNutrition | undefined, draft: NutritionDraft): RecipeNutrition {
  const next: RecipeNutrition = { ...original };
  for (const { key } of mealieNutritionFields) {
    const value = draft[key].trim();
    next[key] = value === '' ? undefined : value === (original?.[key]?.trim() ?? '') ? original?.[key] : value.replace(',', '.');
  }
  return next;
}

export interface DeclaredValue { key: NutritionField; label: string; unit: string; icon: typeof mealieNutritionFields[number]['icon']; value: string; numeric: boolean }

/** Values saved in Mealie for one serving; a bare number gets its unit, free text is shown as written. */
export function declaredNutrition(nutrition?: RecipeNutrition): DeclaredValue[] {
  return mealieNutritionFields.flatMap(({ key, unit, label, icon }) => {
    const value = nutrition?.[key]?.trim();
    return value ? [{ key, label, unit, icon, value, numeric: plainNumber.test(value) }] : [];
  });
}

/** Calories saved in Mealie for one serving, for the recipe header; free text stays in the nutrition card. */
export function headerCalories(nutrition?: RecipeNutrition): string | null {
  const value = nutrition?.calories?.trim();
  return value && plainNumber.test(value) ? value : null;
}

/** Turns the local per-serving estimate into editable text; unknown nutrients stay empty, never zero. */
export function estimateDraft(perServing: Nutrients, upperBounds: readonly Nutrient[]) {
  const draft: Partial<NutritionDraft> = {};
  for (const { key, nutrient } of mealieNutritionFields) {
    const value = perServing[nutrient];
    if (value === null || !Number.isFinite(value)) continue;
    const digits = nutrient === 'calories' || nutrient === 'sodium' ? 0 : 1;
    const factor = 10 ** digits;
    // A source threshold is an upper bound: round it up so the draft never understates it.
    const rounded = upperBounds.includes(nutrient) ? Math.ceil(value * factor) / factor : Math.round(value * factor) / factor;
    draft[key] = String(rounded);
  }
  return draft;
}

const KCAL_PER_GRAM = { proteinContent: 4, carbohydrateContent: 4, fatContent: 9 } as const;
export type MacroField = keyof typeof KCAL_PER_GRAM;
export const isMacroField = (key: NutritionField): key is MacroField => key in KCAL_PER_GRAM;

/** Share of the macros' energy each one brings (4 / 4 / 9 kcal per gram), for the recipe ring. Only plain numbers count. */
export function macroEnergySplit(values: readonly DeclaredValue[]): { key: MacroField; share: number }[] {
  const energy = values.flatMap(item => {
    if (!item.numeric || !isMacroField(item.key)) return [];
    const kcal = Number(item.value.replace(',', '.')) * KCAL_PER_GRAM[item.key];
    return kcal > 0 ? [{ key: item.key, kcal }] : [];
  });
  const total = energy.reduce((sum, part) => sum + part.kcal, 0);
  return total > 0 ? energy.map(({ key, kcal }) => ({ key, share: kcal / total })) : [];
}
