import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { warmSessionCache, type WarmedPage } from '../src/lib/settings/warmSessionCache';
import { clearSessionCache, readSessionCache, sessionCacheKey, writeSessionCache } from '../src/lib/sessionCache';

const read = (path: string) => readFileSync(path, 'utf8');
const scope = (current = () => true) => ({ serverUrl: 'https://mealie.example', token: 't', isCurrent: current });

test('the preloaded Settings tab reads its pages ahead, one by one, and keeps what is already known', async () => {
  clearSessionCache();
  const s = scope();
  writeSessionCache(sessionCacheKey(s, 'members'), ['edited here']);
  const calls: string[] = [];
  let open = 0; let most = 0;
  const step = (name: string, value: WarmedPage) => ({ name, load: async () => {
    calls.push(name); open += 1; most = Math.max(most, open);
    await Promise.resolve(); open -= 1; return value;
  } });
  await warmSessionCache(s, [step('members', ['server']), step('mealRules', ['rule']),
    { name: 'tags', load: async () => { calls.push('tags'); throw new Error('offline'); } }, step('tools', ['whisk'])]);
  assert.deepEqual(calls, ['mealRules', 'tags', 'tools'], 'A page already in memory is not read again');
  assert.equal(most, 1, 'One request at a time, so launch stays light');
  assert.deepEqual(readSessionCache(sessionCacheKey(s, 'members')), ['edited here']);
  assert.deepEqual(readSessionCache(sessionCacheKey(s, 'mealRules')), ['rule']);
  assert.equal(readSessionCache(sessionCacheKey(s, 'tags')), undefined, 'A failed read leaves the page to read it itself');
  assert.deepEqual(readSessionCache(sessionCacheKey(s, 'tools')), ['whisk']);
});

test('warming stops after sign-out and never overwrites a page opened meanwhile', async () => {
  clearSessionCache();
  let signedIn = true;
  const s = scope(() => signedIn);
  const calls: string[] = [];
  await warmSessionCache(s, [
    { name: 'members', load: async () => { calls.push('members'); writeSessionCache(sessionCacheKey(s, 'members'), ['page']); return ['warm']; } },
    { name: 'tools', load: async () => { calls.push('tools'); signedIn = false; return ['late']; } },
    { name: 'foods', load: async () => { calls.push('foods'); return []; } },
  ]);
  assert.deepEqual(calls, ['members', 'tools']);
  assert.deepEqual(readSessionCache(sessionCacheKey(s, 'members')), ['page']);
  assert.equal(readSessionCache(sessionCacheKey(s, 'tools')), undefined);
});

test('settings pages keep their last answer, wait before showing a spinner, and the tab loads while preloaded', () => {
  const preferences = read('src/components/settings/HouseholdPreferences.tsx');
  assert.match(preferences, /useHouseholdResource\(scope, read, name, enabled\)/);
  assert.match(preferences, /usePreferences\(props, 'householdPreferences', loadHouseholdPreferences/);
  assert.match(preferences, /usePreferences\(props, 'groupPreferences', loadGroupPreferences/);
  assert.match(read('src/components/settings/HouseholdMealRules.tsx'), /useHouseholdResource\(scope, load, 'mealRules'\)/);
  for (const file of ['HouseholdControls', 'DataCatalog', 'DeliverySettings']) {
    const source = read(`src/components/settings/${file}.tsx`);
    assert.match(source, /<DelayedSpinner \/>/, file);
    assert.doesNotMatch(source, /: <ActivityIndicator \/>|\? <ActivityIndicator \/>/, file);
  }
  const delivery = read('src/components/settings/DeliverySettings.tsx');
  assert.match(delivery, /sessionCacheKey\(scope, `delivery:\$\{initial\}`\)/);
  const profile = read('src/components/MealieProfileSection.tsx');
  assert.match(profile, /warmSessionCache\(background, settingsWarmSteps\(user, background\)\)/);
  assert.match(profile, /useAuthenticatedImage\(avatar, token\)/);
  assert.doesNotMatch(profile, /if \(!focused\) return;/, 'Counters load during the preload too');
  assert.match(read('src/components/settings/NutritionGoalsEntry.tsx'), /useTodayPlannedNutrition\(set, focused\)/);
  const steps = read('src/lib/settings/settingsWarmSteps.ts');
  for (const name of ['members', 'householdPreferences', 'mealRules', 'groupPreferences', 'catalog:categories', 'catalog:tags', 'tools', 'foods', 'delivery:webhooks']) {
    assert.ok(steps.includes(`'${name}'`) || steps.includes(name), name);
  }
});
