import assert from 'node:assert/strict';
import test from 'node:test';
import { buildShoppingProducts, filterShoppingProducts } from '../src/lib/shoppingProducts';

test('inventory preserves server names and deduplicates repeated server foods', () => {
 const items = buildShoppingProducts('fr', [{id:'1',name:'Mon pain spécial'}, {id:'2',name:'Mon pain spécial'}, {id:'3',name:'  '}]);
 assert.equal(items.filter(item=>item.category==='mealie').length,1);
 assert.equal(items.find(item=>item.id==='mealie:1')?.name,'Mon pain spécial');
});
test('search combines accent-insensitive aliases and category filters', () => {
 const items=buildShoppingProducts('fr');
 assert.ok(filterShoppingProducts(items,'epinard','produce').some(item=>item.id==='food:spinach'));
 assert.equal(filterShoppingProducts(items,'epinard','tools').length,0);
 assert.ok(filterShoppingProducts(items,'cutting board','tools').some(item=>item.id==='tool:board'));
 assert.ok(filterShoppingProducts(items,'lessive','household').length);
});
test('English labels do not accidentally use French legacy aliases', () => {
 const items=buildShoppingProducts('en');
 assert.equal(items.find(item=>item.id==='food:chicken')?.name,'Chicken');
 assert.equal(items.find(item=>item.id==='tool:board')?.name,'Cutting board');
 assert.equal(items.find(item=>item.id==='food:carrot')?.name,'Carrot');
});
