import database from '../data/ciqual.json';
import type { RecipeIngredient } from '../types';
import { z } from 'zod';

export const nutrientKeys = ['calories', 'protein', 'carbs', 'fat', 'fiber', 'sugars', 'sodium'] as const;
export type Nutrient = typeof nutrientKeys[number];
export interface Nutrients {
  calories: number | null; protein: number | null; carbs: number | null; fat: number | null;
  fiber: number | null; sugars: number | null; sodium: number | null;
}
export interface NutritionFood { id: string; fr: string; en: string; nutrients: Nutrients; upperBounds: string[] }
export const nutritionFoods: readonly NutritionFood[] = database.foods;
export const foodsById = new Map(nutritionFoods.map(food => [food.id, food]));
const normalizeFood = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/œ/g, 'oe').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();

// Explicit culinary defaults, shown by full Ciqual name in the review dialog.
// Photo aliases are intentionally separate: visual similarity is not nutritional equivalence.
const aliases = {
  '36017': ['poulet', 'blanc de poulet', 'blancs de poulet', 'filet de poulet', 'filets de poulet', 'chicken', 'chicken breast'],
  '9340': ['quinoa', 'quinoa cru', 'raw quinoa'], '9341': ['quinoa cuit', 'cooked quinoa'],
  '20057': ['brocoli', 'brocolis', 'broccoli'], '20006': ['brocoli cuit', 'cooked broccoli'],
  '17270': ["huile d'olive", 'olive oil', "huile d'olive vierge extra"],
  '11000': ['ail', 'garlic'], '11015': ['poivre', 'poivre noir', 'black pepper'],
  '13009': ['citron', 'citrons', 'lemon'], '2007': ['jus de citron', 'lemon juice'],
  '9100': ['riz', 'riz blanc', 'riz cru', 'riz blanc cru', 'rice', 'white rice', 'raw rice'],
  '9104': ['riz cuit', 'riz blanc cuit', 'cooked rice'], '9102': ['riz complet', 'brown rice'],
  '9810': ['pâtes', 'pâtes sèches', 'pasta', 'dry pasta'], '9811': ['pâtes cuites', 'cooked pasta'],
  '20009': ['carotte', 'carottes', 'carrot'], '4008': ['pomme de terre', 'pommes de terre', 'potato'],
  '4101': ['patate douce', 'patates douces', 'sweet potato'], '20034': ['oignon', 'oignons', 'onion'],
  '20047': ['tomate', 'tomates', 'tomato'], '20169': ['tomates concassées', 'pulpe de tomate', 'crushed tomatoes'],
  '20019': ['concombre', 'cucumber'], '20020': ['courgette', 'courgettes', 'zucchini'],
  '20053': ['aubergine', 'aubergines', 'eggplant'], '20087': ['poivron rouge', 'red bell pepper'],
  '20056': ['champignon de Paris', 'champignons de Paris', 'button mushroom'],
  '20059': ['épinards', 'spinach'], '20031': ['laitue', 'lettuce'], '20016': ['chou-fleur', 'cauliflower'],
  '20061': ['haricots verts', 'green beans'], '20072': ['petits pois', 'peas'],
  '13004': ['avocat', 'avocats', 'avocado'], '13039': ['pomme', 'pommes', 'apple'],
  '13005': ['banane', 'bananes', 'banana'], '13034': ['orange', 'oranges'],
  '13014': ['fraise', 'fraises', 'strawberry'], '13067': ['citron vert', 'lime'],
  '22000': ['œuf', 'œufs', 'oeuf', 'oeufs', 'egg', 'eggs'],
  '19023': ['lait entier', 'whole milk'], '16400': ['beurre', 'beurre doux', 'butter'],
  '19410': ['crème fraîche', 'crème entière', 'cream'], '12066': ['feta', 'féta'],
  '12120': ['parmesan'], '19590': ['mozzarella'], '26036': ['saumon', 'filet de saumon', 'salmon'],
  '26039': ['thon au naturel', 'canned tuna in water'], '6254': ['boeuf haché', 'bœuf haché', 'ground beef'],
  '28201': ['filet de porc', 'pork tenderloin'], '10021': ['crevettes crues', 'raw shrimp'],
  '9436': ['farine', 'farine de blé', 'farine t55', 'wheat flour'], '31016': ['sucre', 'sugar'],
  '11017': ['sel', 'sel fin', 'salt'], '20585': ['lentilles', 'lentilles vertes', 'green lentils'],
  '20535': ['lentilles corail', 'red lentils'], '20516': ['pois chiches secs', 'dried chickpeas'],
  '20532': ['pois chiches en conserve', 'canned chickpeas'], '20507': ['pois chiches cuits', 'cooked chickpeas'],
  '20525': ['haricots rouges secs', 'dried kidney beans'], '20524': ['haricots rouges en conserve', 'canned kidney beans'],
  '9311': ["flocons d'avoine", 'rolled oats'], '7001': ['baguette', 'pain baguette'],
  '9681': ['semoule de couscous', 'couscous sec'], '11104': ['sauce soja', 'soy sauce'],
  '31008': ['miel', 'honey'], '11013': ['moutarde', 'mustard'], '11049': ['paprika'],
  '11042': ['cumin', 'cumin moulu'], '11025': ['cannelle', 'cinnamon'],
  '11014': ['persil', 'persil frais', 'parsley'], '11033': ['basilic', 'basilic frais', 'basil'],
} satisfies Record<string, string[]>;
const byName = new Map<string, string | null>();
for (const food of nutritionFoods) for (const label of [food.fr, food.en]) {
  const name = normalizeFood(label);
  byName.set(name, byName.has(name) && byName.get(name) !== food.id ? null : food.id);
}
for (const [id, names] of Object.entries(aliases)) {
  if (!foodsById.has(id)) throw new Error(`Unknown Ciqual food ${id}`);
  for (const name of names) byName.set(normalizeFood(name), id);
}
export function findNutritionFood(name: string): NutritionFood | undefined {
  const id = byName.get(normalizeFood(name));
  return id ? foodsById.get(id) : undefined;
}

type Unit = { dimension: 'mass' | 'volume' | 'piece' | 'clove'; factor: number };
const units = new Map<string, Unit>();
function addUnits(names: string[], dimension: Unit['dimension'], factor: number) {
  for (const name of names) units.set(normalizeFood(name), { dimension, factor });
}
addUnits(['g', 'gr', 'gramme', 'grammes', 'gram', 'grams'], 'mass', 1);
addUnits(['kg', 'kilogramme', 'kilogrammes', 'kilogram', 'kilograms'], 'mass', 1000);
addUnits(['mg'], 'mass', 0.001);
addUnits(['oz', 'ounce', 'ounces'], 'mass', 28.349523125);
addUnits(['lb', 'lbs', 'pound', 'pounds'], 'mass', 453.59237);
addUnits(['ml', 'millilitre', 'millilitres'], 'volume', 1);
addUnits(['cl', 'centilitre', 'centilitres'], 'volume', 10);
addUnits(['dl'], 'volume', 100);
addUnits(['l', 'litre', 'litres', 'liter', 'liters'], 'volume', 1000);
addUnits(['c. à café', 'c à café', 'cuillère à café', 'cuillères à café', 'cac'], 'volume', 5);
addUnits(['c. à soupe', 'c à soupe', 'cuillère à soupe', 'cuillères à soupe', 'cas'], 'volume', 15);
addUnits(['tsp', 'teaspoon', 'teaspoons'], 'volume', 4.92892159375);
addUnits(['tbsp', 'tablespoon', 'tablespoons'], 'volume', 14.78676478125);
addUnits(['cup', 'cups'], 'volume', 236.5882365);
addUnits(['fl oz', 'fluid ounce'], 'volume', 29.5735295625);
addUnits(['', 'pièce', 'pièces', 'piece', 'pieces', 'unité', 'unités'], 'piece', 1);
addUnits(['gousse', 'gousses', 'clove', 'cloves'], 'clove', 1);
// Editable kitchen estimates, NOT Ciqual measurements. Review shows the assumed grams.
const pieceGrams = new Map(Object.entries({ '22000': 50, '13009': 60, '20034': 100, '20009': 80, '20047': 120, '13005': 120, '13039': 150 }));
const densities = new Map(Object.entries({ '17270': 0.91, '19023': 1.03, '2007': 1.03, '31008': 1.42 }));

export interface NutritionOverride { foodId: string; grams: number }
export type NutritionOverrides = Record<string, NutritionOverride>;
const storedNutrition = z.object({ fingerprint: z.string(), overrides: z.record(z.string(), z.object({
  foodId: z.string().refine(id => foodsById.has(id)), grams: z.number().positive().max(1e7),
})) });
export function parseNutritionOverrides(raw: string, fingerprint: string, length: number): NutritionOverrides {
  const stored = storedNutrition.parse(JSON.parse(raw));
  if (stored.fingerprint !== fingerprint) return {};
  return Object.fromEntries(Object.entries(stored.overrides).filter(([index]) => /^\d+$/.test(index) && Number(index) < length));
}
export interface IngredientNutrition {
  index: number; label: string; food?: NutritionFood; grams?: number;
  reason?: 'food' | 'quantity' | 'unit'; estimatedWeight: boolean; manual: boolean;
}
export function ingredientFingerprint(ingredients: RecipeIngredient[]): string {
  return JSON.stringify(ingredients.map(i => [i.food?.name, i.quantity, i.unit?.name, i.unit?.abbreviation, i.note, i.originalText, i.display]));
}
export function parsePositiveAmount(text: string): number | undefined {
  const normalized = text.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return undefined;
  const value = Number(normalized);
  return Number.isFinite(value) && value > 0 && value <= 1e7 ? value : undefined;
}
function freeform(text: string): { quantity: number; unit: Unit; name: string } | undefined {
  const normalized = normalizeFood(text).replace(/[½¼¾]/g, c => ({ '½': ' 1/2', '¼': ' 1/4', '¾': ' 3/4' }[c]!)).trim();
  const match = normalized.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (!match) return undefined;
  const parts = match[1].split(/\s+/);
  let quantity = 0;
  for (const part of parts) {
    const [a, b] = part.split('/');
    quantity += b === undefined ? Number(a.replace(',', '.')) : Number(a) / Number(b);
  }
  if (!Number.isFinite(quantity) || quantity <= 0) return undefined;
  let name = match[2];
  for (const [key, unit] of [...units].filter(([k]) => k).sort((a, b) => b[0].length - a[0].length)) {
    if (name.startsWith(key) && /^(?:\s|d'|$)/.test(name.slice(key.length))) {
      name = name.slice(key.length).trim().replace(/^(?:de |d')/, '');
      return { quantity, unit, name };
    }
  }
  return { quantity, unit: units.get('')!, name };
}
export function resolveIngredient(ingredient: RecipeIngredient, index: number, override?: NutritionOverride): IngredientNutrition {
  const label = ingredient.food?.name || ingredient.display || ingredient.originalText || ingredient.note || '';
  const result: IngredientNutrition = { index, label, estimatedWeight: false, manual: false };
  if (override && foodsById.has(override.foodId) && Number.isFinite(override.grams) && override.grams > 0 && override.grams <= 1e7) {
    return { ...result, food: foodsById.get(override.foodId), grams: override.grams, manual: true };
  }
  let quantity = ingredient.quantity;
  let unit = units.get(normalizeFood(ingredient.unit?.abbreviation || ingredient.unit?.name || ''))
    ?? (ingredient.unit?.name ? units.get(normalizeFood(ingredient.unit.name)) : undefined);
  let name = ingredient.food?.name;
  if (quantity === undefined || quantity === 0) {
    const parsed = freeform(ingredient.display || ingredient.originalText || ingredient.note || '');
    if (parsed) { quantity = parsed.quantity; unit = parsed.unit; name = parsed.name; }
  }
  result.food = name ? findNutritionFood(name) : undefined;
  // Never discard a cooking state stored separately in the note.
  if (ingredient.food && /\b(cuit|cuite|cuits|cuites|cooked|sec|seche|dry|dried|conserve|canned)\b/.test(normalizeFood(ingredient.note || ''))) {
    result.food = findNutritionFood(`${ingredient.food.name} ${ingredient.note}`);
  }
  if (!result.food) return { ...result, reason: 'food' };
  if (!quantity || !Number.isFinite(quantity) || quantity < 0) return { ...result, reason: 'quantity' };
  if (!unit) return { ...result, reason: 'unit' };
  let grams: number | undefined;
  if (unit.dimension === 'mass') grams = quantity * unit.factor;
  else if (unit.dimension === 'volume' && densities.has(result.food.id)) grams = quantity * unit.factor * densities.get(result.food.id)!;
  else if (unit.dimension === 'piece' && pieceGrams.has(result.food.id)) grams = quantity * pieceGrams.get(result.food.id)!;
  else if (unit.dimension === 'clove' && result.food.id === '11000') grams = quantity * 3;
  if (!grams || !Number.isFinite(grams) || grams > 1e7) return { ...result, reason: 'unit' };
  return { ...result, grams, estimatedWeight: unit.dimension !== 'mass' };
}

export function calculateNutrition(ingredients: RecipeIngredient[], scale: number, servings: number, overrides: NutritionOverrides = {}) {
  const lines = ingredients.map((ingredient, index) => resolveIngredient(ingredient, index, overrides[index]));
  const resolved = lines.filter(line => line.food && line.grams !== undefined);
  const valid = Number.isFinite(scale) && scale > 0 && scale <= 1e7 && Number.isFinite(servings) && servings > 0 && servings <= 1e7;
  const perPerson: Nutrients = { calories: null, protein: null, carbs: null, fat: null, fiber: null, sugars: null, sodium: null };
  const upperBounds: Nutrient[] = [];
  // Culinary defaults exclude alcohol/polyol products. If source energy is absent,
  // use the EU 4/4/9/2 factors only on this reviewed set, and disclose the estimate.
  const energyKeys = ['protein', 'carbs', 'fat', 'fiber'] as const;
  const energyEstimated = resolved.some(line => line.food!.nutrients.calories === null && Object.hasOwn(aliases, line.food!.id)
    && energyKeys.every(key => line.food!.nutrients[key] !== null));
  const value = (food: NutritionFood, key: Nutrient) => {
    const n = food.nutrients;
    if (key !== 'calories' || n.calories !== null || !Object.hasOwn(aliases, food.id)) return n[key];
    if (n.protein === null || n.carbs === null || n.fat === null || n.fiber === null) return null;
    return 4 * n.protein + 4 * n.carbs + 9 * n.fat + 2 * n.fiber;
  };
  for (const key of nutrientKeys) {
    perPerson[key] = valid && resolved.length && resolved.every(line => value(line.food!, key) !== null)
      ? resolved.reduce((sum, line) => sum + value(line.food!, key)! * line.grams! / 100 * scale, 0) / servings : null;
    if (resolved.some(line => line.food!.upperBounds.includes(key))) upperBounds.push(key);
  }
  if (energyEstimated && resolved.some(line => line.food!.nutrients.calories === null && energyKeys.some(key => line.food!.upperBounds.includes(key)))) upperBounds.push('calories');
  return { lines, perPerson, upperBounds, energyEstimated, covered: resolved.length, total: lines.length, complete: resolved.length === lines.length && lines.length > 0 };
}

const searchableFoods = nutritionFoods.map(food => ({ food, text: normalizeFood(`${food.fr} ${food.en}`) }));
export function searchNutritionFoods(query: string): readonly NutritionFood[] {
  const terms = normalizeFood(query).split(' ').filter(Boolean);
  if (!terms.length) return [];
  const exact = findNutritionFood(query);
  const matches = searchableFoods.filter(entry => terms.every(term => entry.text.includes(term))).map(entry => entry.food);
  return [...(exact ? [exact] : []), ...matches.filter(food => food.id !== exact?.id)].slice(0, 30);
}
