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
  assert.match(sheet, /selected=\{done\} busy=\{loading\} disabled=\{busy && !done\}/);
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

test('Assign sits beside Exit shopping mode; In cart has its icon', () => {
  const row = screen.slice(screen.indexOf('<View style={styles.listChoice}>'), screen.indexOf('{error && list &&'));
  assert.match(row, /shopping\.assignAction/);
  assert.match(screen, /group\.kind === 'cart' \? <AppIcon name="cart"/);
});
