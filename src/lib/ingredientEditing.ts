import type { RecipeIngredient, RecipeUnit } from '../types';

export interface IngredientFields { quantity: string; unit: string; name: string; note: string; unitRecord?: RecipeUnit }
interface Row { text: string; parsed?: RecipeIngredient; original?: RecipeIngredient; fields?: IngredientFields }
const units = [
  { label: 'g', aliases: ['g', 'gramme', 'grammes', 'gram', 'grams'], dimension: 'mass', factor: 1 },
  { label: 'kg', aliases: ['kg', 'kilogramme', 'kilogrammes', 'kilogram', 'kilograms'], dimension: 'mass', factor: 1000 },
  { label: 'mg', aliases: ['mg', 'milligramme', 'milligrammes', 'milligram', 'milligrams'], dimension: 'mass', factor: 0.001 },
  { label: 'mL', aliases: ['ml', 'millilitre', 'millilitres', 'milliliter', 'milliliters'], dimension: 'volume', factor: 1 },
  { label: 'cL', aliases: ['cl', 'centilitre', 'centilitres', 'centiliter', 'centiliters'], dimension: 'volume', factor: 10 },
  { label: 'dL', aliases: ['dl', 'decilitre', 'decilitres', 'deciliter', 'deciliters'], dimension: 'volume', factor: 100 },
  { label: 'L', aliases: ['l', 'litre', 'litres', 'liter', 'liters'], dimension: 'volume', factor: 1000 },
];
const normalized = (value: string) => value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const definition = (value: string) => units.find(unit => unit.aliases.includes(normalized(value)));
export const commonIngredientUnits = units.map(unit => unit.label);
const ingredientUnitLabel = (value: string) => definition(value)?.label ?? value;
export const ingredientRecordUnitLabel = (unit: RecipeUnit) => definition(unit.abbreviation || '')?.label ?? definition(unit.name)?.label ?? (unit.abbreviation || unit.name);

/** Strict, locale-friendly numbers; an unfinished or ambiguous amount is never truncated. */
export function parseIngredientQuantity(value: string): number | null {
  const text = value.trim().replace(',', '.').replace(/[¼½¾⅓⅔⅛⅜⅝⅞]/g, match =>
    ({ '¼': ' 1/4', '½': ' 1/2', '¾': ' 3/4', '⅓': ' 1/3', '⅔': ' 2/3', '⅛': ' 1/8', '⅜': ' 3/8', '⅝': ' 5/8', '⅞': ' 7/8' })[match]!).trim();
  if (!text) return 0;
  let result: number;
  const fraction = /^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/.exec(text);
  if (fraction) {
    if (Number(fraction[3]) === 0) return null;
    result = Number(fraction[1] ?? 0) + Number(fraction[2]) / Number(fraction[3]);
  } else {
    if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
    result = Number(text);
  }
  return Number.isFinite(result) && result >= 0 ? result : null;
}

function splitText(text: string): IngredientFields {
  const fallback = { quantity: '', unit: '', name: text, note: '' };
  // Leave ranges and other ambiguous prefixes intact rather than guessing.
  const match = /^\s*((?:\d+\s+)?\d+\s*\/\s*\d+|(?:\d+\s*)?[¼½¾⅓⅔⅛⅜⅝⅞]|\d+(?:[.,]\d+)?)\s*(.*)$/u.exec(text);
  if (!match || !match[2] || (/^[\d.,/–—-]/u.test(match[2]) || /^(?:à|to)\s+\d/iu.test(match[2])) || parseIngredientQuantity(match[1]) === null) return fallback;
  const tail = match[2];
  const unitMatch = /^([^\s]+)\s+(.+)$/u.exec(tail);
  if (unitMatch && definition(unitMatch[1])) return { quantity: match[1].trim(), unit: ingredientUnitLabel(unitMatch[1]), name: unitMatch[2], note: '' };
  return { quantity: match[1].trim(), unit: '', name: tail, note: '' };
}

function fieldsFromIngredient(ingredient: RecipeIngredient): IngredientFields {
  if (!ingredient.disableAmount && (ingredient.food || ingredient.unit || ingredient.quantity)) return {
    quantity: ingredient.quantity ? String(ingredient.quantity) : '',
    unit: ingredient.unit ? ingredientRecordUnitLabel(ingredient.unit) : '',
    unitRecord: ingredient.unit,
    name: ingredient.food?.name ?? ingredient.note ?? '',
    note: ingredient.food ? ingredient.note ?? '' : '',
  };
  return splitText(ingredient.display ?? ingredient.originalText ?? ingredient.note ?? '');
}

export function ingredientFields(row: Row): IngredientFields {
  return row.fields ?? (row.parsed ? fieldsFromIngredient(row.parsed) : splitText(row.text));
}

function ingredientFieldsText(fields: IngredientFields): string {
  return [fields.quantity.trim(), fields.unit.trim(), fields.name.trim(), fields.note ? `(${fields.note.trim()})` : ''].filter(Boolean).join(' ');
}

export function editIngredientFields<T extends Row>(row: T, patch: Partial<IngredientFields>): T {
  const fields = { ...ingredientFields(row), ...patch };
  return { ...row, fields, text: ingredientFieldsText(fields) };
}

export function changeIngredientUnit(fields: IngredientFields, unit: string, unitRecord?: RecipeUnit): Partial<IngredientFields> {
  const from = definition(fields.unit), to = definition(unit);
  const quantity = parseIngredientQuantity(fields.quantity);
  return { unit, unitRecord, quantity: fields.quantity.trim() && quantity !== null && from && to && from.dimension === to.dimension
    ? String(Number((quantity * from.factor / to.factor).toPrecision(12))) : fields.quantity };
}

export function serializeIngredientFields(fields: IngredientFields, original?: RecipeIngredient): RecipeIngredient {
  const initial = original ? fieldsFromIngredient(original) : undefined;
  const same = initial && (['quantity', 'unit', 'name', 'note'] as const).every(key => initial[key] === fields[key]);
  if (same) return { ...original };
  const quantity = parseIngredientQuantity(fields.quantity);
  if (quantity === null) throw new Error('Invalid ingredient quantity');
  const text = ingredientFieldsText(fields);
  const unit = fields.unitRecord?.id && ingredientRecordUnitLabel(fields.unitRecord) === fields.unit ? fields.unitRecord
    : original?.unit && ingredientRecordUnitLabel(original.unit) === fields.unit ? original.unit : undefined;
  // Keep unknown units/free text lossless, without inventing food/unit IDs or writing global catalogues.
  if ((fields.unit && !unit?.id) || (!original?.food && !unit)) return {
    ...original, note: text, originalText: text, display: undefined,
    quantity: 0, food: undefined, unit: undefined, disableAmount: true,
  };
  const food = original?.food?.name === fields.name ? original.food : undefined;
  return { ...original, quantity, unit, food,
    note: food ? fields.note : [fields.name.trim(), fields.note.trim()].filter(Boolean).join(' '),
    display: undefined, originalText: undefined, disableAmount: false };
}
