import assert from 'node:assert/strict';
import test from 'node:test';
import { cachedLibrary, pendingCookbookPage, rememberLibrary, warmCookbookPage } from '../src/lib/cookbookCache';
import { clearSessionCache, readSessionCache } from '../src/lib/sessionCache';
import { markRecipesChanged } from '../src/lib/recipeChanges';

const page = { items: [], total: 0, page: 1, per_page: 50, total_pages: 0 };
const book = { id: 'a', householdId: 'home', groupId: 'group', name: 'Dinner', slug: 'dinner', position: 0, public: false };

test('opening a book during or just after preloading reuses its first page', async () => {
  clearSessionCache();
  let reads = 0;
  const load = async () => { reads++; return page; };
  const warm = warmCookbookPage('a', load);
  const pending = pendingCookbookPage('a');
  assert.ok(pending);
  assert.equal(pendingCookbookPage('b'), undefined);
  await Promise.all([warm, warmCookbookPage('a', load)]);
  assert.equal(await pending, page);
  assert.equal(reads, 1);
  assert.equal((await pendingCookbookPage('a'))?.total, 0);
  markRecipesChanged();
  assert.equal(pendingCookbookPage('a'), undefined);
});

test('rule changes and sign-out discard even unfinished reads', async () => {
  clearSessionCache();
  rememberLibrary([book], 'home');
  const warm = warmCookbookPage('a', async () => page);
  rememberLibrary([{ ...book, queryFilterString: 'new' }], 'home');
  await warm;
  assert.equal(readSessionCache('cookbook-page:a'), undefined);
  const retry = warmCookbookPage('a', async () => page);
  clearSessionCache();
  await retry;
  assert.equal(cachedLibrary(), undefined);
  assert.equal(readSessionCache('cookbook-page:a'), undefined);
});
