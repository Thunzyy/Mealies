import test from 'node:test';
import assert from 'node:assert/strict';
import { subscribeMealPlanChanges, withMealPlanChange } from '../src/lib/mealPlanChanges';

test('listeners run after a confirmed write only', async () => {
  let calls = 0;
  const unsubscribe = subscribeMealPlanChanges(() => { calls += 1; });
  await withMealPlanChange(Promise.resolve('ok'));
  assert.equal(calls, 1);
  await assert.rejects(withMealPlanChange(Promise.reject(new Error('boom'))));
  assert.equal(calls, 1);
  unsubscribe();
  await withMealPlanChange(Promise.resolve('ok'));
  assert.equal(calls, 1);
});
