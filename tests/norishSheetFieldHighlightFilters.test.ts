import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { highlightSegments, searchTerms, searchWords } from '../src/lib/highlightSegments';

const marked = (text: string, search: string) => highlightSegments(text, search).filter(s => s.highlighted).map(s => s.text);

test('a search term is highlighted where it starts a word, ignoring case and accents', () => {
  assert.deepEqual(marked('Velouté de potimarron', 'pot'), ['pot']);
  assert.deepEqual(marked('Crème brûlée', 'creme brulee'), ['Crème', 'brûlée']);
  assert.deepEqual(marked('Salade niçoise', 'NICOISE'), ['niçoise']);
  // Inside a word is no hit: "lait" does not light up "gâteau au lait" from "ait".
  assert.deepEqual(marked('Gâteau au lait', 'ait'), []);
  assert.deepEqual(highlightSegments('Pain', 'xyz'), [{ text: 'Pain', highlighted: false }]);
});

test('punctuated terms also mark their words, and query characters are dropped', () => {
  assert.deepEqual(searchTerms('  "chicken,rice"  (pie) '), ['chicken,rice', 'pie']);
  assert.deepEqual(searchWords('chicken,rice'), ['chicken', 'rice']);
  assert.deepEqual(marked('Chicken and rice', 'chicken,rice'), ['Chicken', 'rice']);
  assert.deepEqual(searchTerms('- & !'), []);
});

test('the segments always rebuild the original text', () => {
  for (const [text, search] of [['Tarte aux pommes (1)', 'pom'], ['ÉPINARDS frais', 'epi fr'], ['a', 'a']] as const) {
    assert.equal(highlightSegments(text, search).map(s => s.text).join(''), text);
  }
});

test('Norish sheet field, highlighted text and filters button are credited and used', () => {
  for (const file of ['src/components/norish/sheetField.ts', 'src/components/norish/HighlightedText.tsx',
    'src/components/norish/FiltersButton.tsx', 'src/lib/highlightSegments.ts']) {
    assert.match(readFileSync(file, 'utf8'), /^\/\/ Adapted from Norish \(https:\/\/github\.com\/norish-recipes\/norish\)[\s\S]*GNU AGPL-3\.0/, file);
  }
  const formField = readFileSync('src/components/FormField.tsx', 'utf8');
  assert.match(formField, /inSheet \? \(props\.multiline \? sheet\.textArea : sheet\.field\) : focused && styles\.focused/);
  assert.match(readFileSync('src/components/ShoppingAddSheet.tsx', 'utf8'), /label=\{<HighlightedText text=\{item\.name\} search=\{typed\.name\} \/>\}/);
  assert.match(readFileSync('src/components/PlanningRecipeChoice.tsx', 'utf8'), /label=\{<HighlightedText text=\{recipe\.name\} search=\{search\} \/>\}/);
  assert.match(readFileSync('src/hooks/usePlanningAdd.tsx', 'utf8'), /search=\{recipeSearch\}/);
  const recipes = readFileSync('src/screens/RecipesScreen.tsx', 'utf8');
  assert.match(recipes, /<FiltersButton count=\{activeFilterCount\} onPress=\{openFilter\}/);
  assert.doesNotMatch(recipes, /filterBadge/);
  // The sheet's write is its header confirm, as on the other sheets: no body button left.
  const add = readFileSync('src/screens/AddRecipeScreen.tsx', 'utf8');
  assert.match(add, /confirm=\{mode === 'url' \? \{ label: t\('addRecipe\.import'\)/);
  assert.doesNotMatch(add, /<ActionButton/);
});
