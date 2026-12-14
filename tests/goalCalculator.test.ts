import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { completeBody, defaultRate, ratesFor, restingEnergy, suggestGoals, targetDate, weeksToTarget, weightDirection, type BodyProfile } from '../src/lib/goalCalculator';

const read = (path: string) => readFileSync(path, 'utf8');
const today = new Date('2026-12-05T12:00:00');
const man: Required<BodyProfile> = { sex: 'male', birthYear: 1996, heightCm: 180, weightKg: 80, activity: 'moderate' };

test('resting energy follows Mifflin-St Jeor', () => {
  // 10×80 + 6.25×180 − 5×30 + 5
  assert.equal(restingEnergy(man, today), 1780);
  assert.equal(restingEnergy({ ...man, sex: 'female' }, today), 1614);
});

test('the profile must be complete and plausible before anything is suggested', () => {
  assert.equal(completeBody(man, today), true);
  assert.equal(completeBody({ ...man, activity: undefined }, today), false);
  assert.equal(completeBody({ ...man, heightCm: 90 }, today), false);
  assert.equal(completeBody({ ...man, birthYear: 2020 }, today), false);
  assert.equal(suggestGoals({ objective: 'loss', body: { sex: 'male' } }, today), null);
});

test('maintaining eats the daily expenditure, split into protein, fat and carbohydrates', () => {
  const plan = suggestGoals({ objective: 'maintain', body: man }, today)!;
  assert.equal(plan.tdee, Math.round(1780 * 1.55));
  assert.equal(plan.calories, 2760);
  assert.equal(plan.proteinContent, 130);
  assert.equal(plan.fatContent, 90);
  assert.equal(plan.weeklyKg, 0);
  assert.equal(plan.weeks, undefined);
  // Energy from the three macronutrients stays within rounding of the target.
  assert.ok(Math.abs(plan.proteinContent * 4 + plan.carbohydrateContent * 4 + plan.fatContent * 9 - plan.calories) < 40);
});

test('losing weight takes the weekly rate in percent of body weight, with an arrival estimate', () => {
  const plan = suggestGoals({ objective: 'loss', body: man, targetWeightKg: 74, rate: 0.5 }, today)!;
  assert.equal(plan.weeklyKg, -0.4);
  // 0.4 kg a week ≈ 440 kcal a day below expenditure.
  assert.equal(plan.calories, Math.round((1780 * 1.55 - 440) / 10) * 10);
  assert.equal(plan.weeks, Math.ceil(weeksToTarget(80, 74, 0.5)));
  assert.ok(plan.weeks! > 14 && plan.weeks! < 17);
  const faster = suggestGoals({ objective: 'loss', body: man, targetWeightKg: 74, rate: 1 }, today)!;
  assert.ok(faster.weeks! < plan.weeks! && faster.calories < plan.calories);
  // A cut keeps more protein and less fat than weight loss.
  const cut = suggestGoals({ objective: 'cut', body: man, targetWeightKg: 74, rate: 0.5 }, today)!;
  assert.ok(cut.proteinContent > plan.proteinContent && cut.fatContent < plan.fatContent);
  assert.equal(suggestGoals({ objective: 'loss', body: man, targetWeightKg: 85 }, today)!.weeks, undefined);
});

test('the suggestion never goes below the safety floor or resting energy', () => {
  const small: BodyProfile = { sex: 'female', birthYear: 1960, heightCm: 150, weightKg: 48, activity: 'sedentary' };
  const plan = suggestGoals({ objective: 'cut', body: small, targetWeightKg: 45, rate: 1 }, today)!;
  assert.equal(plan.floored, true);
  assert.ok(plan.calories >= 1200 && plan.calories >= plan.bmr - 5);
});

test('arrival dates are civil days from the start', () => {
  assert.equal(targetDate(2, today).toISOString().slice(0, 10), '2026-12-19');
});

test('the goals page guides a first setup and lives between the account and household settings', () => {
  const page = read('src/components/settings/NutritionGoalsSettings.tsx');
  assert.match(page, /const steps: Step\[\] = \['objective', 'body', 'activity', \.\.\.\(changing \? \['target' as const\] : \[\]\), 'result'\]/);
  assert.match(page, /setGuided\(!hasNutritionGoals\(goals\)\)/);
  assert.match(page, /accessibilityRole="radio" accessibilityState=\{\{ checked: selected/);
  const profile = read('src/components/MealieProfileSection.tsx');
  assert.match(profile, /<SettingsAvatar[\s\S]*<NutritionGoalsEntry[\s\S]*settings\.household/);
  assert.doesNotMatch(read('src/screens/SettingsScreen.tsx'), /NutritionGoalsSettings/);
});

test('muscle gain adds a surplus from a slower weekly pace and aims above the current weight', () => {
  const maintain = suggestGoals({ objective: 'maintain', body: man }, today)!;
  const gain = suggestGoals({ objective: 'gain', body: man, targetWeightKg: 84, rate: 0.25 }, today)!;
  assert.equal(gain.weeklyKg, 0.2);
  // 0.2 kg a week ≈ 220 kcal a day above expenditure.
  assert.equal(gain.calories, Math.round((1780 * 1.55 + 220) / 10) * 10);
  assert.ok(gain.calories > maintain.calories);
  assert.equal(gain.floored, false);
  assert.equal(gain.weeks, Math.ceil(weeksToTarget(80, 84, 0.25)));
  assert.ok(gain.weeks! > 18 && gain.weeks! < 22);
  // A target below the current weight gives no arrival estimate when gaining.
  assert.equal(suggestGoals({ objective: 'gain', body: man, targetWeightKg: 75 }, today)!.weeks, undefined);
  // A loss pace saved earlier falls back to the gain default instead of an aggressive surplus.
  assert.equal(suggestGoals({ objective: 'gain', body: man, rate: 1 }, today)!.weeklyKg, 0.2);
  assert.deepEqual(ratesFor('gain'), [0.1, 0.25, 0.5]);
  assert.equal(defaultRate('gain'), 0.25);
  assert.equal(weightDirection('gain'), 'up');
  assert.equal(weightDirection('cut'), 'down');
});

test('the goals page offers muscle gain with its own paces and a target above the current weight', () => {
  const page = read('src/components/settings/NutritionGoalsSettings.tsx');
  assert.match(page, /gain: 'dumbbell'/);
  assert.match(page, /gaining \? target\.value > weightKg\.value : target\.value < weightKg\.value/);
  assert.match(page, /if \(weightDirection\(key\) !== direction \|\| !ratesFor\(key\)\.some\(value => value === rate\)\) setRate\(defaultRate\(key\)\)/);
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const goals = JSON.parse(read(`src/i18n/locales/${lang}.json`)).nutritionGoals;
    for (const value of ['10', '25', '50']) assert.ok(goals.gainRates[value], `${lang}.gainRates.${value}`);
    assert.ok(goals.objectives.gain && goals.gainFastWarning && goals.targetBelowForGain, lang);
  }
});

test('the guided setup swipes between filled-in steps, without ticks, disclaimers or narration', () => {
  const page = read('src/components/settings/NutritionGoalsSettings.tsx');
  // Only reachable steps are in the pager, so a left swipe never skips an unfinished one.
  assert.match(page, /steps\.slice\(0, reachable \+ 1\)\.map/);
  assert.match(page, /const page = Math\.round\(event\.nativeEvent\.contentOffset\.x \/ pageWidth\)/);
  // A Continue tap on a page laid out just after the tap still lands there, without a second tap.
  assert.match(page, /if \(pendingPage\.current != null && page !== pendingPage\.current\) return;/);
  assert.match(page, /onContentSizeChange=\{width => \{[\s\S]*?scrollPager\(pendingPage\.current\)/);
  assert.match(page, /onScrollBeginDrag=\{\(\) => \{ pendingPage\.current = null; Keyboard\.dismiss\(\); \}\}/);
  // Typing the target weight never invalidates the earlier "You" step, which would drop the page being typed in.
  assert.match(page, /body: sex != null && year\.value != null && heightCm\.value != null && weightKg\.value != null && profileValid,/);
  assert.match(page, /target: target\.value != null && targetBelow,/);
  assert.match(page, /else if \(width < \(step \+ 1\) \* pageWidth - 1\) \{[\s\S]*?setStep\(shownStep\);\s*scrollPager\(shownStep\);/);
  // The page's own right-swipe-back only on the first step; later steps swipe back inside the pager.
  assert.match(page, /swipeBack=\{shownStep === 0\}/);
  assert.match(read('src/components/FormDialog.tsx'), /\{\.\.\.\(page && swipeBack \? swipe\.panHandlers : \{\}\)\}/);
  assert.doesNotMatch(page, /name="check"|icon=\{[^}]*'check'|icon="check"/);
  // Continue is a plain text button (lean UI rule).
  assert.doesNotMatch(page, /'chevron-right'/);
  assert.doesNotMatch(read('src/components/settings/WeightTrackingPage.tsx'), /icon="scale"|label=\{t\('weightLog\.more'\)\} icon/);
  // Only the activity levels keep a short description (sessions per week).
  assert.doesNotMatch(page, /objectiveHints|howComputed|disclaimer|balanceHint|bodyHint|'nutritionGoals\.intro'/);
  assert.match(page, /t\(`nutritionGoals\.activityHints\.\$\{key\}`\)/);
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const locale = JSON.parse(read(`src/i18n/locales/${lang}.json`));
    for (const key of ['disclaimer', 'intro', 'howComputed', 'objectiveHints', 'bodyHint', 'balanceHint']) {
      assert.equal(locale.nutritionGoals[key], undefined, `${lang}.nutritionGoals.${key}`);
    }
    assert.equal(locale.weightLog.privacy, undefined, `${lang}.weightLog.privacy`);
  }
});

test('editing the goals shows the same card as the profile, and the old tinted summary is gone', () => {
  const page = read('src/components/settings/NutritionGoalsSettings.tsx');
  assert.match(page, /const today = useTodayPlannedNutrition\(true\);/);
  assert.match(page, /const summary = <AppCard>\s*<NutritionGoalsToday targets=\{targets\} today=\{today\}/);
  assert.match(page, /\{Object\.keys\(targets\)\.length > 0 && summary\}/);
  assert.equal(existsSync('src/components/NutritionGoalSummary.tsx'), false);
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const summary = JSON.parse(read(`src/i18n/locales/${lang}.json`)).nutritionGoals.summary;
    assert.equal(summary.perDay, undefined, `${lang} summary.perDay`);
    assert.equal(summary.spokenEnergy, undefined, `${lang} summary.spokenEnergy`);
  }
});

test('the weight path shows its weeks as a progress bar, counted from the first weigh-in', () => {
  const card = read('src/components/NutritionGoalsToday.tsx');
  assert.match(card, /const totalWeeks = path && weight\?\.weeks != null && weight\.weeks > 0 \? elapsed \+ weight\.weeks : undefined;/);
  assert.match(card, /width: `\$\{Math\.min\(1, elapsed \/ totalWeeks\) \* 100\}%`/);
  assert.match(card, /t\('nutritionGoals\.today\.week', \{ week, count: totalWeeks \}\)/);
  const entry = read('src/components/settings/NutritionGoalsEntry.tsx');
  assert.match(entry, /startedOn: entries\[0\] \? new Date\(`\$\{entries\[0\]\.date\}T12:00:00`\) : since/);
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    assert.match(JSON.parse(read(`src/i18n/locales/${lang}.json`)).nutritionGoals.today.week, /\{\{week\}\}.*\{\{count\}\}/);
  }
});

test('the random week balance button keeps its flame when on: no validated tick', () => {
  const dialog = read('src/components/RandomWeekDialog.tsx');
  assert.match(dialog, /label=\{t\('mealPlan\.balanceGoals'\)\} icon="flame" selected=\{balancing\}/);
});

test('the body step shows compact sex tiles and measures that open their wheel on a tap', () => {
  const page = read('src/components/settings/NutritionGoalsSettings.tsx');
  // No round badge behind the venus/mars icons, and a tile no taller than a regular row.
  assert.match(page, /<AppIcon name=\{sexIcons\[key\]\} size=\{22\} color=\{colors\.accentIcon\} \/>/);
  assert.doesNotMatch(page, /sexIcon:/);
  assert.match(page, /sexTile: \{[^}]*flexDirection: 'row'/);
  // Year, height and weight are rows; only the tapped one shows its wheel.
  assert.match(page, /const \[openMeasure, setOpenMeasure\] = useState<Measure \| null>\(null\);/);
  assert.match(page, /accessibilityState=\{\{ expanded: open, disabled: saving \}\}/);
  assert.match(page, /\{open && <View style=\{styles\.wheels\}>/);
});

test('the weight entered in the goals setup becomes today\'s weigh-in, and a logged weight starts the setup', () => {
  const page = read('src/components/settings/NutritionGoalsSettings.tsx');
  assert.match(page, /if \(saved && kg != null && \(kg !== goals\.body\.weightKg \|\| weighIns\.length === 0\)\) \{\s*await updateWeighIns\(previous => withWeighIn\(previous, \{ date: formatCivilDate\(new Date\(\)\), kg \}\)\);/);
  assert.match(page, /setWeight\(String\(weighIns\.at\(-1\)\?\.kg \?\? WHEEL_START\.weightKg\)\)/);
  assert.match(page, /if \(!loaded \|\| !weighInsLoaded \|\| started\) return;/);
});

test('weight tracking opens on the chart, then the weigh-in form, with the history folded', () => {
  const page = read('src/components/settings/WeightTrackingPage.tsx');
  const chart = page.indexOf('<WeightChart');
  const form = page.indexOf("t('weightLog.add')");
  const history = page.indexOf("t('weightLog.history')");
  assert.ok(chart > 0 && chart < form && form < history);
  assert.match(page, /const \[historyOpen, setHistoryOpen\] = useState\(false\);/);
  assert.match(page, /\{historyOpen && history\.slice\(0, shown\)/);
  for (const removed of ['replaces', 'last', 'sinceStart', 'needWeek', 'notMoving']) {
    assert.ok(!page.includes(`weightLog.${removed}'`), removed);
    for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
      const locale = JSON.parse(read(`src/i18n/locales/${lang}.json`));
      assert.equal(locale.weightLog[removed], undefined, `${lang} weightLog.${removed}`);
    }
  }
});

test('the profile goals card compares today\'s planning with the goals on the card itself', () => {
  const entry = read('src/components/settings/NutritionGoalsEntry.tsx');
  assert.match(entry, /const today = useTodayPlannedNutrition\(set, focused\);/);
  assert.match(entry, /<NutritionGoalsToday targets=\{goals\.targets\} today=\{today\} weight=\{weight\} \/>/);
  const card = read('src/components/NutritionGoalsToday.tsx');
  // No inner tinted card: the values sit on the profile card.
  assert.doesNotMatch(card, /primaryLight/);
  // A partial sum is a lower bound, its remainder an upper bound, an excess a lower bound.
  assert.match(card, /energy\?\.complete \? '' : over \? '≥ ' : '≤ '/);
  assert.match(card, /value\.complete \? '' : '≥ '/);
  assert.match(card, /today\.entries === 0 \? \{ amount: 0, complete: true \} : undefined/);
  const hook = read('src/hooks/useTodayPlannedNutrition.ts');
  assert.match(hook, /dayNutritionTotal\(states, \{ minEntries: 1 \}\)/);
  assert.match(hook, /subscribeMealPlanChanges/);
  assert.doesNotMatch(hook, /createMealPlan|updateMealPlan|deleteMealPlan/);
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const today = JSON.parse(read(`src/i18n/locales/${lang}.json`)).nutritionGoals.today;
    for (const key of ['planned', 'remaining', 'over', 'goal', 'spoken', 'spokenRemaining', 'spokenOver', 'spokenMacro']) assert.ok(today[key], `${lang} today.${key}`);
  }
});

test('the planning goal rings end at the goal, without a tick', () => {
  const tiles = read('src/components/PlanningNutrition.tsx');
  assert.match(tiles, /ratio=\{item\.amount \/ goal\.target\}/);
  assert.doesNotMatch(tiles, /styles\.mark|1\.2/);
  assert.match(read('src/components/ProgressRing.tsx'), /Math\.max\(0, Math\.min\(1, ratio\)\)/);
});
