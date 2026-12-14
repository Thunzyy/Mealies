import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

interface RecipeRatingSnapshot { id: string; rating?: number; name?: string }
type AggregateRead = (slug: string) => Promise<RecipeRatingSnapshot>;

function harness(initialRating: number | null = 2, aggregateRead?: AggregateRead) {
  const reads: Array<{ recipeId: string; request: ReturnType<typeof deferred<{ rating: number | null }>> }> = [];
  const writes: Array<{ userId: string; slug: string; rating: number | null }> = [];
  const notices: string[][] = [];
  const write = deferred<void>();
  const aggregateReads: string[] = [];
  const state = {
    recipe: { id: 'qa-recipe', rating: 4.75 }, user: { id: 'qa-user' }, slug: 'qa-slug',
    rating: initialRating, ratingLoading: false, ratingSaving: false, ratingError: false,
    ratingWrite: { current: false }, ratingGeneration: { current: 0 },
  };
  const context = vm.createContext({
    ...state, Error,
    useCallback: <T>(callback: T) => callback,
    setRating: (value: number | null) => { context.rating = value; },
    setRatingLoading: (value: boolean) => { context.ratingLoading = value; },
    setRatingSaving: (value: boolean) => { context.ratingSaving = value; },
    setRatingError: (value: boolean) => { context.ratingError = value; },
    setRatingHttpStatus: (value: number | null) => { context.ratingHttpStatus = value; },
    setRecipe: (update: (previous: RecipeRatingSnapshot) => RecipeRatingSnapshot) => { context.recipe = update(context.recipe); },
    api: {
      getMyRating: (recipeId: string) => {
        const request = deferred<{ rating: number | null }>();
        reads.push({ recipeId, request });
        return request.promise;
      },
      setMyRating: (userId: string, slug: string, rating: number | null) => {
        writes.push({ userId, slug, rating });
        return write.promise;
      },
      getRecipe: async (slug: string) => {
        aggregateReads.push(slug);
        return aggregateRead ? aggregateRead(slug) : {id: 'qa-recipe', rating: 4.25, name: 'New server name'};
      },
      updateRecipe: () => assert.fail('A personal rating must never write the full recipe'),
    },
    Alert: { alert: (...args: string[]) => notices.push(args) },
    t: (key: string) => key,
  });
  const source = readFileSync('src/screens/RecipeDetailScreen.tsx', 'utf8');
  const readStart = source.indexOf('  const loadPersonalRating =');
  const readEnd = source.indexOf('\n  const load =', readStart);
  const writeStart = source.indexOf('  const handleRate =');
  const writeEnd = source.indexOf('\n  const loadShareTokens =', writeStart);
  assert.ok(readStart >= 0 && readEnd > readStart && writeStart >= 0 && writeEnd > writeStart);
  const code = `${source.slice(readStart, readEnd)}\n${source.slice(writeStart, writeEnd)}\nglobalThis.loadRating = loadPersonalRating; globalThis.rate = handleRate;`;
  vm.runInContext(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
  return {
    context, reads, writes, notices, write, aggregateReads,
    load: async (recipeId: string): Promise<void> => { context.requestedRecipeId = recipeId; await vm.runInContext('loadRating(requestedRecipeId)', context); },
    rate: async (star: number): Promise<void> => { context.clickedStar = star; await vm.runInContext('rate(clickedStar)', context); },
  };
}

test('personal rating loads independently and never presents the recipe average as the user vote', async () => {
  const h = harness();
  const pending = h.load('qa-recipe');
  assert.equal(h.context.rating, null);
  assert.equal(h.context.ratingLoading, true);
  await h.rate(5);
  assert.equal(h.writes.length, 0);
  h.reads[0].request.resolve({ rating: 1 });
  await pending;
  assert.equal(h.context.rating, 1);
  assert.equal(h.context.recipe.rating, 4.75);
  assert.equal(h.context.ratingLoading, false);
});

test('personal rating read failure is explicit, prevents writes and allows retry', async () => {
  const h = harness();
  const failed = h.load('qa-recipe');
  h.reads[0].request.reject(new Error('403: PRIVATE RESPONSE BODY'));
  await failed;
  assert.equal(h.context.ratingError, true);
  assert.equal(h.context.ratingHttpStatus, 403);
  await h.rate(5);
  assert.equal(h.writes.length, 0);
  const retry = h.load('qa-recipe');
  h.reads[1].request.resolve({ rating: null });
  await retry;
  assert.equal(h.context.ratingError, false);
  assert.equal(h.context.ratingHttpStatus, null);
  assert.equal(h.context.ratingLoading, false);
  assert.equal(h.context.rating, null);
});

test('stale personal rating reads cannot overwrite the latest recipe result', async () => {
  const h = harness();
  const first = h.load('old-recipe');
  const second = h.load('new-recipe');
  h.reads[1].request.resolve({ rating: 5 });
  await second;
  h.reads[0].request.resolve({ rating: 1 });
  await first;
  assert.equal(h.context.rating, 5);
});

test('a removed vote returned as zero is treated as no personal rating', async () => {
  const h = harness();
  const pending = h.load('qa-recipe');
  h.reads[0].request.resolve({ rating: 0 });
  await pending;
  assert.equal(h.context.rating, null);
});

test('a personal rating uses its dedicated endpoint and a synchronous guard prevents double writes', async () => {
  const h = harness();
  const pending = h.rate(4);
  await h.rate(5);
  assert.deepEqual(h.writes, [{ userId: 'qa-user', slug: 'qa-slug', rating: 4 }]);
  assert.equal(h.context.ratingSaving, true);
  h.write.resolve();
  await pending;
  assert.equal(h.context.ratingSaving, false);
  assert.equal(h.context.ratingWrite.current, false);
  assert.equal(h.context.recipe.rating, 4.25);
  assert.equal(h.context.recipe.name, undefined, 'Refreshing the average must not replace the loaded recipe or cooking state');
  assert.deepEqual(h.aggregateReads, ['qa-slug']);
});

test('rating write failure restores the previous personal vote and displays an app notice', async () => {
  const h = harness(3);
  const pending = h.rate(5);
  h.write.reject(new Error('Write failed'));
  await pending;
  assert.equal(h.context.rating, 3);
  assert.equal(h.context.ratingSaving, false);
  assert.equal(h.context.ratingWrite.current, false);
  assert.deepEqual(h.notices, [['recipeDetail.ratingSaveFailed', 'Write failed']]);
  assert.equal(h.aggregateReads.length, 0);
});

test('tapping the current personal rating sends null to remove the vote', async () => {
  const h = harness(3);
  const pending = h.rate(3);
  assert.deepEqual(h.writes, [{ userId: 'qa-user', slug: 'qa-slug', rating: null }]);
  h.write.resolve();
  await pending;
  assert.equal(h.context.rating, null);
});

test('a failed average refresh preserves the saved vote without reporting a false mutation failure', async () => {
  const h = harness(2, async () => { throw new Error('Read failed after vote'); });
  const pending = h.rate(4);
  h.write.resolve();
  await pending;
  assert.equal(h.context.rating, 4);
  assert.equal(h.context.recipe.rating, undefined, 'An outdated average must not remain visible');
  assert.equal(h.context.ratingSaving, false);
  assert.deepEqual(h.notices, []);
});

test('an average refresh resolving after unmount cannot write screen state', async () => {
  const aggregate = deferred<RecipeRatingSnapshot>();
  const h = harness(2, () => aggregate.promise);
  const pending = h.rate(4);
  h.write.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(h.aggregateReads, ['qa-slug']);
  h.context.ratingGeneration.current += 1;
  aggregate.resolve({id: 'qa-recipe', rating: 5});
  await pending;
  assert.equal(h.context.recipe.rating, 4.75);
  assert.equal(h.context.ratingSaving, true, 'No React state setter should run after the unmount invalidates this request');
});

test('an aggregate response cannot change the average of a different currently displayed recipe', async () => {
  const aggregate = deferred<RecipeRatingSnapshot>();
  const h = harness(2, () => aggregate.promise);
  const pending = h.rate(4);
  h.write.resolve();
  await new Promise(resolve => setImmediate(resolve));
  h.context.recipe = {id: 'other-recipe', rating: 1};
  aggregate.resolve({id: 'qa-recipe', rating: 5});
  await pending;
  assert.equal(h.context.recipe.id, 'other-recipe');
  assert.equal(h.context.recipe.rating, 1);
});
