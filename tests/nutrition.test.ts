import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateNutrition, findNutritionFood, foodsById, ingredientFingerprint, nutritionFoods,
  parseNutritionOverrides, parsePositiveAmount, resolveIngredient, searchNutritionFoods } from '../src/lib/nutrition';
import type { RecipeIngredient } from '../src/types';
import { readFileSync } from 'node:fs';
import { createInstance } from 'i18next';
import fr from '../src/i18n/locales/fr.json';
import en from '../src/i18n/locales/en.json';

const ingredient = (name: string, quantity: number, unit = 'g'): RecipeIngredient => ({ food: { name }, quantity, unit: { name: unit } });
const near = (actual: number | null | undefined, expected: number) => assert.ok(actual != null && Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);

test('Ciqual provenance inputs retain missing values, zero and source thresholds distinctly', () => {
  assert.equal(nutritionFoods.length, 3185);
  assert.equal(new Set(nutritionFoods.map(f => f.id)).size, 3185);
  assert.equal(foodsById.get('11017')?.nutrients.calories, 0);
  assert.equal(foodsById.get('9340')?.nutrients.sugars, null);
  assert.equal(foodsById.get('36017')?.nutrients.protein, 23.4);
  assert.ok(foodsById.get('17270')?.upperBounds.includes('protein'));
});
test('matches explicit French/English aliases without confusing raw, cooked or composite foods', () => {
  assert.equal(findNutritionFood(' ŒUFS ')?.id, '22000');
  assert.equal(findNutritionFood('Riz cru')?.id, '9100');
  assert.equal(findNutritionFood('riz cuit')?.id, '9104');
  assert.equal(findNutritionFood('chicken breast')?.id, '36017');
  assert.equal(findNutritionFood('chicken curry'), undefined);
  assert.equal(findNutritionFood('riz aux légumes'), undefined);
  assert.equal(findNutritionFood('pois chiches'), undefined); // dry vs cooked not guessed
});
test('mass conversions preserve kg, mg and imperial precision', () => {
  near(resolveIngredient(ingredient('riz', 0.15, 'kg'), 0).grams, 150);
  near(resolveIngredient(ingredient('sel', 500, 'mg'), 0).grams, 0.5);
  near(resolveIngredient(ingredient('riz', 1, 'oz'), 0).grams, 28.349523125);
  near(resolveIngredient(ingredient('riz', 1, 'lb'), 0).grams, 453.59237);
});
test('volume uses a food-specific density; dry-volume and unknown container sizes remain unresolved', () => {
  const oil = resolveIngredient(ingredient("huile d'olive", 15, 'ml'), 0);
  near(oil.grams, 13.65); assert.equal(oil.estimatedWeight, true);
  near(resolveIngredient(ingredient("huile d'olive", 1, 'cuillère à soupe'), 0).grams, 13.65);
  assert.equal(resolveIngredient(ingredient('riz', 1, 'cup'), 0).reason, 'unit');
  assert.equal(resolveIngredient(ingredient('pois chiches en conserve', 1, 'boîte'), 0).reason, 'unit');
});
test('piece estimates are identified; unknown pieces and garlic heads are not treated as cloves', () => {
  near(resolveIngredient(ingredient('œufs', 2, ''), 0).grams, 100);
  near(resolveIngredient(ingredient('ail', 2, 'gousses'), 0).grams, 6);
  assert.equal(resolveIngredient(ingredient('ail', 2, ''), 0).reason, 'unit');
  assert.equal(resolveIngredient(ingredient('poulet', 2, ''), 0).reason, 'unit');
});
test('freeform supports decimal comma, fractions and units, never ranges or quantity-free seasoning', () => {
  near(resolveIngredient({ note: '0,5 kg de riz', quantity: 0 }, 0).grams, 500);
  near(resolveIngredient({ note: '1/2 kg de riz' }, 0).grams, 500);
  near(resolveIngredient({ note: '1 1/2 kg de riz' }, 0).grams, 1500);
  near(resolveIngredient({ note: '½ kg de riz' }, 0).grams, 500);
  near(resolveIngredient({ note: "2 gousses d’ail" }, 0).grams, 6);
  assert.equal(resolveIngredient({ note: '1-2 g de sel' }, 0).grams, undefined);
  assert.equal(resolveIngredient({ note: 'sel et poivre' }, 0).grams, undefined);
  assert.equal(resolveIngredient({ note: '1/0 kg de riz' }, 0).grams, undefined);
});
test('separate cooking notes cannot silently use raw nutrient values', () => {
  assert.equal(resolveIngredient({ ...ingredient('riz', 100), note: 'cuit' }, 0).food?.id, '9104');
  assert.equal(resolveIngredient({ ...ingredient('riz', 100), note: 'cuit avec sauce' }, 0).reason, 'food');
});
test('per-person arithmetic uses original unrounded quantities then scales and divides', () => {
  const items = [ingredient('poulet', 200), ingredient('quinoa', 100)];
  const result = calculateNutrition(items, 1, 2);
  near(result.perPerson.calories, (220 + 358) / 2);
  near(result.perPerson.protein, (46.8 + 13.2) / 2);
  assert.deepEqual(calculateNutrition(items, 2, 4).perPerson, result.perPerson);
  near(calculateNutrition(items, 1, 4).perPerson.calories, 144.5);
  assert.equal(result.perPerson.sugars, null);
});
test('missing source energy is an explicitly flagged macro estimate for reviewed simple foods only', () => {
  const result = calculateNutrition([ingredient('brocoli', 100)], 1, 1);
  near(result.perPerson.calories, 3.95 * 4 + 1.7 * 4 + 0.48 * 9 + 2.9 * 2);
  assert.equal(result.energyEstimated, true);
});
test('unknown ingredients are counted and never presented as a complete estimate or zero', () => {
  const result = calculateNutrition([ingredient('poulet', 200), ingredient('sauce secrète', 100)], 1, 2);
  assert.equal(result.complete, false); assert.equal(result.covered, 1); assert.equal(result.total, 2);
  near(result.perPerson.calories, 110);
  assert.equal(calculateNutrition([ingredient('inconnu', 100)], 1, 2).perPerson.calories, null);
  assert.equal(calculateNutrition([], 1, 1).complete, false);
});
test('manual grams are for the base recipe and scale exactly once', () => {
  const items = [ingredient('pois chiches', 1, 'boîte')];
  const overrides = { 0: { foodId: '20532', grams: 240 } };
  const result = calculateNutrition(items, 1, 2, overrides);
  assert.equal(result.complete, true); assert.equal(result.lines[0].manual, true);
  assert.deepEqual(calculateNutrition(items, 2, 4, overrides).perPerson, result.perPerson);
});
test('invalid scales, portions, amounts and overrides cannot produce false nutrition', () => {
  for (const value of [0, -1, NaN, Infinity]) {
    assert.equal(calculateNutrition([ingredient('riz', 100)], 1, value).perPerson.calories, null);
    assert.equal(calculateNutrition([ingredient('riz', 100)], value, 1).perPerson.calories, null);
    assert.equal(resolveIngredient(ingredient('riz', value), 0).grams, undefined);
  }
  assert.equal(parsePositiveAmount('1,5'), 1.5);
  for (const text of ['2g', '-1', '0', 'Infinity', '1e3', '', '10000001']) assert.equal(parsePositiveAmount(text), undefined);
});
test('persistent overrides are validated and invalidated by any ingredient change', () => {
  const items = [ingredient('riz', 100)]; const fingerprint = ingredientFingerprint(items);
  const raw = JSON.stringify({ fingerprint, overrides: { 0: { foodId: '9100', grams: 120 } } });
  assert.equal(parseNutritionOverrides(raw, fingerprint, 1)[0].grams, 120);
  assert.deepEqual(parseNutritionOverrides(raw, ingredientFingerprint([ingredient('riz', 200)]), 1), {});
  assert.deepEqual(parseNutritionOverrides(raw, fingerprint, 0), {});
  for (const bad of ['null', '{}', '{', JSON.stringify({ fingerprint, overrides: { 0: { foodId: 'bad', grams: 1 } } })]) {
    assert.throws(() => parseNutritionOverrides(bad, fingerprint, 1));
  }
});
test('food search is accent-insensitive, bounded and preserves preparation distinctions', () => {
  assert.equal(searchNutritionFoods('riz cru')[0].id, '9100');
  assert.ok(searchNutritionFoods('epinard').some(food => food.id === '20059'));
  assert.ok(searchNutritionFoods('chicken').length <= 30);
  assert.equal(searchNutritionFoods('zzzzzzzz').length, 0);
  assert.equal(searchNutritionFoods('').length, 0);
});
test('source thresholds are retained through aggregation rather than rounded down to zero', () => {
  const result = calculateNutrition([ingredient("huile d'olive", 100)], 1, 2);
  near(result.perPerson.protein, 0.25); assert.ok(result.upperBounds.includes('protein'));
  near(result.perPerson.sodium, 2.5); assert.ok(result.upperBounds.includes('sodium'));
});

test('nutrition controls have real French and English translations, including save and loading', async () => {
  const component = readFileSync(new URL('../src/components/RecipeNutrition.tsx', import.meta.url), 'utf8');
  const keys = [...component.matchAll(/t\('(nutrition\.[^']+|common\.[^']+)'/g)].map(match => match[1]);
  assert.deepEqual(Object.keys(fr.nutrition).sort(), Object.keys(en.nutrition).sort());
  for (const language of ['fr', 'en']) {
    const translator = createInstance();
    await translator.init({ lng: language, resources: { fr: { translation: fr }, en: { translation: en } } });
    for (const key of keys) assert.ok(translator.exists(key), `${language}: ${key}`);
  }
});
