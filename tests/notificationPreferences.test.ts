import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import {
  DEFAULT_NOTIFICATION_PREFERENCES, PLANNING_REMINDER_ID, readNotificationPreferences, reminderPlan,
} from '../src/lib/notifications/preferences';

test('stored notification preferences fall back to safe defaults', () => {
  assert.deepEqual(readNotificationPreferences(null), DEFAULT_NOTIFICATION_PREFERENCES);
  assert.deepEqual(readNotificationPreferences('{broken'), DEFAULT_NOTIFICATION_PREFERENCES);
  const prefs = readNotificationPreferences(JSON.stringify({ mealReminder: true, mealHours: { dinner: '25:00' }, planningDay: 9 }));
  assert.equal(prefs.mealReminder, true);
  assert.deepEqual(prefs.mealHours, DEFAULT_NOTIFICATION_PREFERENCES.mealHours);
  assert.equal(prefs.planningDay, DEFAULT_NOTIFICATION_PREFERENCES.planningDay);
});

test('meal times migrate, validate and step by quarter hours', () => {
  assert.deepEqual(DEFAULT_NOTIFICATION_PREFERENCES.mealHours, { breakfast: '08:00', lunch: '12:30', dinner: '19:30', snack: '16:00' });
  const migrated = readNotificationPreferences(JSON.stringify({ mealReminder: true, mealTime: '17:30' }));
  assert.equal(migrated.mealReminder, true);
  assert.deepEqual(migrated.mealHours, DEFAULT_NOTIFICATION_PREFERENCES.mealHours);
  assert.equal(migrated.mealLead, 'early');
  const custom = readNotificationPreferences(JSON.stringify({ mealHours: { breakfast: '07:45', lunch: '19:10', dinner: '04:45' }, mealLead: 'recipe' }));
  assert.deepEqual(custom.mealHours, { breakfast: '07:45', lunch: '12:30', dinner: '19:30', snack: '16:00' });
  assert.equal(custom.mealLead, 'recipe');
  assert.equal(readNotificationPreferences(JSON.stringify({ mealLead: 'bogus' })).mealLead, 'early');
});

test('reminder plan only schedules the weekly reminder with a fixed identifier', () => {
  assert.equal(DEFAULT_NOTIFICATION_PREFERENCES.mealReminder, true);
  assert.equal(reminderPlan(DEFAULT_NOTIFICATION_PREFERENCES)[0].id, PLANNING_REMINDER_ID);
  assert.deepEqual(reminderPlan({ ...DEFAULT_NOTIFICATION_PREFERENCES, planningReminder: false }), []);
  const plan = reminderPlan({ ...DEFAULT_NOTIFICATION_PREFERENCES, mealReminder: true, planningReminder: true, planningDay: 7, planningTime: '19:30' });
  assert.deepEqual(plan, [
    { id: PLANNING_REMINDER_ID, kind: 'planning', trigger: { type: 'weekly', weekday: 7, hour: 19, minute: 30 } },
  ]);
});

test('settings sub-pages use the page layout with back navigation', () => {
  const dialog = readFileSync('src/components/FormDialog.tsx', 'utf8');
  assert.match(dialog, /PanResponder\.create/);
  for (const file of ['DataCatalog', 'DeliverySettings', 'HouseholdMembers', 'HouseholdPreferences', 'HouseholdMealRules', 'NotificationSettings']) {
    assert.match(readFileSync(`src/components/settings/${file}.tsx`, 'utf8'), /<FormDialog[^>]*\bpage\b/, file);
  }
  assert.match(readFileSync('src/components/ProfileDialog.tsx', 'utf8'), /const page = true/);
  // Content's padding moves inside the swipe area so a swipe from the screen edge goes back too.
  assert.match(dialog, /page && styles\.pageContent/);
  assert.match(dialog, /pageContent: \{ padding: 0 \}/);
  const settings = readFileSync('src/screens/SettingsScreen.tsx', 'utf8');
  assert.equal(settings.match(/<FormDialog\b/g)?.length, settings.match(/<FormDialog visible page\b/g)?.length, 'every settings sub-page is a full page');
});

test('notification settings offer one switch for everything', () => {
  const source = readFileSync('src/components/settings/NotificationSettings.tsx', 'utf8');
  assert.match(source, /t\('appNotifications\.all'\)/);
  assert.match(source, /push\.change\(\{ kinds, enabled: target \}\)/);
  assert.match(source, /checked=\{allTarget \?\? \(\(subscribed \|\| !device\) && events\[kind\] === true\)\}/);
  assert.match(source, /mealReminder: target, planningReminder: target/);
  // The main switch uses the same card and switch row as the event groups.
  assert.doesNotMatch(source, /allHint|appNotifications\.activity/);
  assert.match(source, /<Card><SettingsToggle first label=\{t\('appNotifications\.all'\)/);
  assert.match(source, /<SettingsToggle first=\{index === 0\} key=\{kind\}/);
  assert.match(source, /<FormDialog nativePickers belowSheet visible page/);
});

test('a settings page slides over the screen it came from, like a stack screen', () => {
  const dialog = readFileSync('src/components/FormDialog.tsx', 'utf8');
  // The whole page moves, with the dim layer fading out, so the previous screen shows through.
  assert.match(dialog, /const reveal = fullScreen/);
  assert.match(dialog, /const Entrance = fullScreen \? PageEntrance : Fragment/);
  assert.match(dialog, /styles\.slide, reveal && \{ transform: \[\{ translateX: drag \}\] \}/);
  assert.match(dialog, /reveal \? <Animated\.View pointerEvents="none"/);
  // A released swipe finishes off screen before leaving; the back chevron does the same.
  const slide = readFileSync('src/hooks/useBackSlide.ts', 'utf8');
  assert.match(slide, /toValue: current\.width/);
  assert.match(dialog, /finishBack\(true\)/);
  assert.match(dialog, /useBackSlide\(back, busy, page && visible && swipeBack\)/);
  assert.match(dialog, /onPress=\{page \? slideBack : back\}/);
});

test('shopping swipes reveal icon-only Edit, optional Assign and Remove without deleting on release', () => {
  const screen = readFileSync('src/screens/ShoppingListDetailScreen.tsx', 'utf8');
  const swipe = screen.slice(screen.indexOf('function ShoppingSwipe'), screen.indexOf('type Props ='));
  assert.match(swipe, /\.onEnd\(event => settle\(/);
  assert.match(swipe, /settle\(false\); onEdit\(\)/);
  assert.match(swipe, /settle\(false\); onRemove\(\)/);
  assert.match(swipe, /settle\(false\); onAssign\(\)/);
  assert.doesNotMatch(swipe, /<Text\b/);
  assert.match(screen, /const assign = shoppingMode && !selecting && eligible && user/);
  assert.doesNotMatch(screen, /onPress=\{\(\) => openAssignment\(\[item\]\)/);
  assert.doesNotMatch(swipe, /deleteItem\(|removeNow|deleteAt/);
  assert.doesNotMatch(swipe, /scale:/);
  assert.match(screen, /swipeButton: \{ width: 48/);
  assert.match(screen, /onLongPress=.*openItemMenu\(item\)/);
  assert.match(screen, /onRemove=\{\(\) => handleDelete\(item\)/);
  assert.match(screen, /<ShoppingItemPhoto item=\{menuItem\}/);
  assert.match(screen, /editQuantity\(menuItem\)/);
  // While closed, a rightward swipe stays with the stack's back gesture.
  assert.match(screen, /failOffsetX\(\[-100000, 12\]\)/);
});

test('scroll containers never show a scroll bar', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.tsx'));
  const tag = /(?<![\w.)\]])<(?:Animated\.)?(?:ScrollView|FlatList|SectionList)(?:<[\w.[\]]+>)?(?=[\s/>])/g;
  for (const file of files) {
    const source = readFileSync('src/' + file, 'utf8');
    for (const match of source.matchAll(tag)) {
      const opening = source.slice(match.index, source.indexOf('>', match.index + match[0].length + 1) + 1);
      assert.match(source.slice(match.index, match.index + 400), /showsVerticalScrollIndicator=\{false\}/, `${file}: ${opening.slice(0, 60)}`);
    }
  }
});

test('notification settings choose meal hours and the reminder moment', () => {
  const source = readFileSync('src/components/settings/NotificationSettings.tsx', 'utf8');
  // Settings and the planning share one hours editor; each hour opens the time wheel.
  assert.match(source, /<MealHoursEditor hours=\{prefs\}/);
  assert.match(source, /updateReminders\(withMealHour\(prefs, type, time, day\)\)/);
  assert.match(readFileSync('src/components/MealHoursEditor.tsx', 'utf8'), /<MealTimeStepper /);
  const row = readFileSync('src/components/MealTimeStepper.tsx', 'utf8');
  assert.match(row, /onPress=\{choose\}/);
  assert.doesNotMatch(row, /icon="minus"|icon="plus"/);
  assert.match(source, /MEAL_LEADS/);
  assert.match(source, /appNotifications\.mealReminders/);
  assert.doesNotMatch(source, /mealTime|mealHint/);
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const section = JSON.parse(readFileSync(`src/i18n/locales/${lang}.json`, 'utf8')).appNotifications;
    for (const key of ['mealReminders', 'mealRemindersHint', 'mealLead', 'leadEarly', 'leadOnTime', 'leadRecipe',
      'mealAt', 'mealBodyRecipe', 'mealBodySoon', 'mealBodyNow']) {
      assert.ok(section[key], `${lang}.${key}`);
    }
    for (const key of ['mealHint', 'mealTitle', 'mealBody']) assert.equal(section[key], undefined, `${lang}.${key}`);
  }
});

test('the planning shows each main meal hour and edits it in place', () => {
  const meals = readFileSync('src/components/PlanningDayMeals.tsx', 'utf8');
  // The hour sits beside the meal label, and compact rows carry it in their caption.
  assert.match(meals, /const hour = mealHours\?\.\[type\]/);
  assert.match(meals, /accessibilityLabel=\{t\('mealPlan\.editMealHour', \{ meal, time: hour \}\)\}/);
  assert.match(meals, /compact \? hourLabel : undefined/);
  const screen = readFileSync('src/screens/MealPlanScreen.tsx', 'utf8');
  // Each day shows its own hours; tapping one opens the editor on that weekday.
  assert.match(screen, /mealHours=\{mealHoursFor\(mealHours, weekdayOfDate\(date\)\)\} onEditHours=\{meal => setShowHours\(\{ day: weekdayOfDate\(date\), meal \}\)\}/);
  assert.match(screen, /label=\{t\('mealPlan\.mealHours'\)\} icon="clock" onPress=\{\(\) => setShowHours\(\{\}\)\}/);
  assert.match(screen, /<MealHoursDialog hours=\{mealHours\} initialDay=\{showHours\.day\}/);
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const section = JSON.parse(readFileSync(`src/i18n/locales/${lang}.json`, 'utf8')).mealPlan;
    for (const key of ['mealHours', 'editMealHour']) assert.ok(section[key], `${lang}.${key}`);
  }
});
