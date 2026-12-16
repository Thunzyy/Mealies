import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitLeadingQuantity } from '../src/lib/shoppingPresentation';

const screen = readFileSync('src/screens/ShoppingListDetailScreen.tsx', 'utf8');
const sheet = readFileSync('src/components/ShoppingAddSheet.tsx', 'utf8');

test('adding articles is the shared fitted sheet, which stays open for the next article', () => {
  assert.match(screen, /<ShoppingAddSheet busy=\{adding \|\| mutationBusy\} onAdd=\{addArticle\} onClose=\{closeAddItem\} \/>/);
  assert.doesNotMatch(screen, /t\('shopping\.addItemTitle'\)\} fullScreen/);
  assert.match(sheet, /<AppSheet visible expand title=\{t\('shopping\.addItemTitle'\)\}/);
  const addArticle = screen.slice(screen.indexOf('const addArticle = async'), screen.indexOf('const openAddItem'));
  assert.doesNotMatch(addArticle, /setAddItemScope\(null\)/, 'An addition does not close the sheet');
});

test('usual articles, the foods most used by recipes with their count, then every article on scroll', () => {
  assert.match(sheet, /section\(t\('shopping\.usual'\), usual\)/);
  assert.match(sheet, /section\(t\('shopping\.fromYourRecipes'\), fromRecipes\)/);
  assert.match(sheet, /t\('shopping\.inRecipes', \{ count: item\.count \}\)/);
  assert.match(sheet, /recipeFoodIndex\.load\(sessionCacheKey\(/);
  assert.match(sheet, /onEndReached=\{\(\) => setLimit\(/);
  assert.doesNotMatch(sheet, /showMore|Show more/);
});

test('an added row shows its added state and cannot add the same article twice in one opening', () => {
  assert.match(sheet, /<IconCircle icon="basket" filled=\{done\}>/, 'an added article fills its basket, no check glyph');
  assert.match(sheet, /selected=\{done \|\| picked\} busy=\{loading\} disabled=\{busy && !done\}/);
  assert.match(sheet, /if \(!name\.trim\(\) \|\| busy \|\| pendingRef\.current \|\| added\.has\(key\)\) return;/);
});

test('a leading number typed before an article is its quantity', () => {
  assert.deepEqual(splitLeadingQuantity('2 lait'), { name: 'lait', quantity: 2 });
  assert.deepEqual(splitLeadingQuantity(' 1,5 farine '), { name: 'farine', quantity: 1.5 });
  assert.deepEqual(splitLeadingQuantity('lait'), { name: 'lait' });
  assert.deepEqual(splitLeadingQuantity('7up'), { name: '7up' });
  assert.deepEqual(splitLeadingQuantity('0 oeufs'), { name: '0 oeufs' }, 'zero is not a quantity');
  assert.deepEqual(splitLeadingQuantity(''), { name: '' });
});

test('choosing a suggestion or closing the keyboard never submits the draft', () => {
  assert.match(sheet, /onSubmitEditing=\{Keyboard.dismiss\}/);
  assert.match(sheet, /onPress: addTyped/);
  const rows = sheet.slice(sheet.indexOf('const renderRow'));
  assert.doesNotMatch(rows, /onAdd\(|addTyped\(/);
  assert.match(rows, /changeField\(typed.quantity/);
});

test('cart and progress are exclusive to the active trip', () => {
  assert.match(screen, /shoppingMode && total > 0 && <View style=\{styles.progress/);
  assert.match(screen, /shopping\.assignAction/);
  assert.doesNotMatch(screen, /<AppIcon name="cart"|checked-divider|checked-card/);
  assert.match(screen, /shoppingMode && !selectionRow && !item.checked/);
});
