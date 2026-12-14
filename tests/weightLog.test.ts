import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readWeightLog, recentWeighIns, serializeWeightLog, weightLogKey, weightSummary, weightTrend, withWeighIn, withoutWeighIn } from '../src/lib/weightLog';
import { DEFAULT_NUTRITION_GOALS, goalsWithWeight, type NutritionGoals } from '../src/lib/nutritionGoals';

const read = (path: string) => readFileSync(path, 'utf8');
const days = (start: string, kgs: number[]) => kgs.map((kg, index) => {
  const date = new Date(`${start}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + index);
  return { date: date.toISOString().slice(0, 10), kg };
});

test('stored weigh-ins keep the readable ones, one per day, sorted', () => {
  assert.deepEqual(readWeightLog(null), []);
  assert.deepEqual(readWeightLog('oops'), []);
  const raw = JSON.stringify({ entries: [{ date: '2026-12-03', kg: 80.04 }, { date: '2026-12-01', kg: 81 }, { date: 'x', kg: 80 }, { date: '2026-12-02', kg: 5 }] });
  assert.deepEqual(readWeightLog(raw), [{ date: '2026-12-01', kg: 81 }, { date: '2026-12-03', kg: 80 }]);
  assert.deepEqual(readWeightLog(serializeWeightLog(readWeightLog(raw))), readWeightLog(raw));
});

test('a weigh-in on a day already logged replaces it, and one can be removed', () => {
  const log = withWeighIn(withWeighIn([], { date: '2026-12-02', kg: 80 }), { date: '2026-12-01', kg: 81 });
  assert.deepEqual(withWeighIn(log, { date: '2026-12-02', kg: 79.6 }), [{ date: '2026-12-01', kg: 81 }, { date: '2026-12-02', kg: 79.6 }]);
  assert.deepEqual(withoutWeighIn(log, '2026-12-01'), [{ date: '2026-12-02', kg: 80 }]);
});

test('weigh-ins are kept per server and account', () => {
  assert.equal(weightLogKey('https://Mealie.example/', 'u1'), weightLogKey('https://mealie.example', 'u1'));
  assert.notEqual(weightLogKey('https://mealie.example', 'u1'), weightLogKey('https://mealie.example', 'u2'));
  assert.equal(weightLogKey('', 'u1'), null);
});

test('the trend smooths daily swings and closes more of a gap after several days', () => {
  const [first, second] = weightTrend([{ date: '2026-12-01', kg: 80 }, { date: '2026-12-02', kg: 81 }]);
  assert.equal(first.trend, 80);
  assert.ok(Math.abs(second.trend - 80.1) < 1e-9);
  const later = weightTrend([{ date: '2026-12-01', kg: 80 }, { date: '2026-12-11', kg: 81 }])[1];
  assert.ok(later.trend > 80.6 && later.trend < 80.7);
});

test('the summary gives the weekly pace, the progress and the weeks left toward the target', () => {
  // Losing 0.1 kg a day for four weeks.
  const log = days('2026-11-01', Array.from({ length: 28 }, (_, index) => 80 - index * 0.1));
  const summary = weightSummary(log, 74)!;
  assert.equal(summary.start.kg, 80);
  assert.ok(summary.weeklyChange! < -0.5 && summary.weeklyChange! > -0.8);
  assert.ok(summary.progress! > 0.3 && summary.progress! < 0.5);
  assert.ok(summary.weeksLeft! > 3 && summary.weeksLeft! < 10);
  // Moving away from the target gives no arrival.
  assert.equal(weightSummary(log, 85)!.weeksLeft, undefined);
  // Less than a week of weigh-ins: no pace yet.
  assert.equal(weightSummary(log.slice(0, 5), 74)!.weeklyChange, undefined);
  assert.equal(weightSummary([]), null);
  assert.equal(recentWeighIns(weightTrend(log), 7).length, 7);
  assert.equal(recentWeighIns(weightTrend(log)).length, 28);
});

test('a new trend updates the goals weight, and the computed daily values with it', () => {
  const computed: NutritionGoals = { ...DEFAULT_NUTRITION_GOALS, objective: 'loss', mode: 'computed', targetWeightKg: 74, rate: 0.5,
    body: { sex: 'male', birthYear: 1996, heightCm: 180, weightKg: 80, activity: 'moderate' }, targets: { calories: 2320 } };
  const today = new Date('2026-12-05T12:00:00');
  const next = goalsWithWeight(computed, 78.04, today);
  assert.equal(next.body.weightKg, 78);
  assert.ok(next.targets.calories! < 2320, 'a lighter body needs less energy');
  assert.equal(next.savedOn, '2026-12-05');
  // Values typed by the user are never changed.
  const custom = goalsWithWeight({ ...computed, mode: 'custom', targets: { calories: 2000 } }, 78, today);
  assert.deepEqual(custom.targets, { calories: 2000 });
  assert.equal(custom.body.weightKg, 78);
});

test('weight tracking lives beside the goals in the profile, confirms deletions and follows only the newest weigh-in', () => {
  const entry = read('src/components/settings/NutritionGoalsEntry.tsx');
  assert.match(entry, /\{weightOpen && focused && <WeightTrackingPage onClose=\{\(\) => setWeightOpen\(false\)\} \/>\}/);
  const page = read('src/components/settings/WeightTrackingPage.tsx');
  assert.match(page, /next\.at\(-1\)\?\.date === entry\.date\) await saveGoals\(goalsWithWeight\(goals, trend\)\)/);
  assert.match(page, /style: 'destructive', onPress: \(\) => \{\s*void update\(previous => withoutWeighIn\(previous, value\)\)/);
  assert.match(page, /range: \{ minHeight: 48, minWidth: 48/);
  assert.doesNotMatch(read('src/hooks/useWeightLog.ts'), /mealieApi|api\./, 'weigh-ins never leave the phone');
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const locale = JSON.parse(read(`src/i18n/locales/${lang}.json`)).weightLog;
    for (const key of ['title', 'add', 'save', 'trend', 'perWeek', 'arrival_other', 'history', 'removeTitle', 'removePrompt', 'firstHint']) {
      assert.ok(locale[key], `${lang}.weightLog.${key}`);
    }
  }
});
