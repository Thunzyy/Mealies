import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { declaredNutrition, macroEnergySplit, estimateDraft, invalidNutritionFields, nutritionDraft, nutritionPayload } from '../src/lib/recipeNutrition';
import type { RecipeNutrition } from '../src/types';

const imported: RecipeNutrition & { saturatedFatContent?: string } = { calories: '330 kcal', proteinContent: '12', saturatedFatContent: '2 g' };

test('saved Mealie values are shown per serving: bare numbers get their unit, imported text stays as written', () => {
  assert.deepEqual(declaredNutrition(imported).map(item => [item.key, item.value, item.numeric, item.unit]), [
    ['calories', '330 kcal', false, 'kcal'], ['proteinContent', '12', true, 'g'],
  ]);
  assert.deepEqual(declaredNutrition(undefined), []);
  assert.deepEqual(declaredNutrition({ calories: '  ' }), []);
});

test('editing keeps untouched imported text, validates changed fields and preserves other Mealie fields', () => {
  const draft = nutritionDraft(imported);
  assert.equal(draft.calories, '330 kcal');
  assert.deepEqual(invalidNutritionFields(draft, imported), [], 'an unchanged imported value is not rejected');
  assert.deepEqual(invalidNutritionFields({ ...draft, fatContent: 'beaucoup', fiberContent: '4,5' }, imported), ['fatContent']);
  const payload = nutritionPayload(imported, { ...draft, proteinContent: '', fiberContent: '4,5', sodiumContent: '320' });
  assert.equal(payload.calories, '330 kcal');
  assert.equal(payload.proteinContent, undefined, 'an emptied field is cleared');
  assert.equal(payload.fiberContent, '4.5');
  assert.equal(payload.sodiumContent, '320');
  // SAFETY: the payload spreads the original object, so its extra Mealie fields are still present at runtime.
  assert.equal((payload as typeof imported).saturatedFatContent, '2 g', 'fields the form does not show are kept');
});

test('the estimate pre-fills only known nutrients, rounding thresholds up and never inventing zeros', () => {
  const draft = estimateDraft({ calories: 534.46, protein: 45.83, carbs: 44.04, fat: 16.12, fiber: null, sugars: 3.96, sodium: 120.4 }, ['protein']);
  assert.deepEqual(draft, { calories: '534', proteinContent: '45.9', carbohydrateContent: '44', fatContent: '16.1', sugarContent: '4', sodiumContent: '120' });
  assert.equal('fiberContent' in draft, false);
});

test('the recipe ring splits energy by macro (4 / 4 / 9 kcal per gram), only from plain numbers', () => {
  const split = macroEnergySplit(declaredNutrition({ proteinContent: '5', carbohydrateContent: '21', fatContent: '0' }));
  assert.deepEqual(split.map(part => part.key), ['proteinContent', 'carbohydrateContent']);
  assert.ok(Math.abs(split[0].share - 20 / 104) < 1e-9);
  assert.ok(Math.abs(split[1].share - 84 / 104) < 1e-9);
  assert.equal(macroEnergySplit(declaredNutrition({ fatContent: '10', proteinContent: '10' }))[1].key, 'fatContent');
  assert.ok(Math.abs(macroEnergySplit(declaredNutrition({ fatContent: '10', proteinContent: '10' }))[1].share - 90 / 130) < 1e-9);
  // Free text is shown as written but never drawn; no macro means no split.
  assert.deepEqual(macroEnergySplit(declaredNutrition({ calories: '300', fatContent: 'some' })), []);
});

test('recipe nutrition is a calorie ring beside the macro rows, with the page portions as − / +', () => {
  const view = readFileSync('src/components/RecipeDeclaredNutrition.tsx', 'utf8');
  assert.match(view, /macroEnergySplit\(values\)/);
  assert.match(view, /Number\(text\.replace\(',', '\.'\)\) \* servings/, 'Numbers follow the portions; free text is shown as written');
  assert.match(view, /icon="minus" label=\{t\('common\.decreaseServings'\)\} disabled=\{servings <= 1\}/);
  assert.match(view, /icon="plus" label=\{t\('common\.increaseServings'\)\}/);
  const screen = readFileSync('src/screens/RecipeDetailScreen.tsx', 'utf8');
  assert.match(screen, /<RecipeDeclaredNutrition nutrition=\{recipe\.nutrition\} servings=\{servings\}/, 'One portion count for the whole page');
});

test('recipe header: two cells per row, the meal glyph inside its chip, no divider under the last history row', () => {
  const header = readFileSync('src/components/RecipeHeaderSummary.tsx', 'utf8');
  assert.match(header, /stacked \? \[\[portions\], \[lastMadeCell\]\] : \[\[portions, lastMadeCell\]\]/);
  const screen = readFileSync('src/screens/RecipeDetailScreen.tsx', 'utf8');
  const chip = screen.slice(screen.indexOf('  category: {'), screen.indexOf('  categoryText:'));
  assert.match(chip, /backgroundColor: colors\.primaryLight/, 'The chip background holds the glyph and the name');
  const footer = readFileSync('src/components/RecipeFooter.tsx', 'utf8');
  assert.match(footer, /lastEvent: \{ borderBottomWidth: 0 \}/);
  assert.match(footer, /const last = index === events\.length - 1 && !addedShown/);
});

test('preparation steps show the bare number, with no disc behind it', () => {
  const screen = readFileSync('src/screens/RecipeDetailScreen.tsx', 'utf8');
  const style = screen.slice(screen.indexOf('  stepNumber:'), screen.indexOf('  stepNumberText:'));
  assert.doesNotMatch(style, /backgroundColor|borderRadius/);
  assert.match(style, /minWidth: 48, minHeight: 48/);
});
