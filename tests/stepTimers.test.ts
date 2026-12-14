import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stepDurations, stepTextParts } from '../src/lib/stepTimers';

const found = (text: string) => stepDurations(text).map(match => [text.slice(match.start, match.end), match.seconds]);

test('durations written in a step become timers, in every app language', () => {
  assert.deepEqual(found('Grill the steak for 7 minutes. Turn and grill 5-8 minutes more.'), [['7 minutes', 420], ['5-8 minutes', 300]]);
  assert.deepEqual(found('Cuire 1 h 30 puis laisser reposer 10 min.'), [['1 h 30', 5400], ['10 min', 600]]);
  assert.deepEqual(found('Enfourner 1h30 à 180 °C'), [['1h30', 5400]]);
  assert.deepEqual(found('Bake 1 hour 15 minutes'), [['1 hour 15 minutes', 4500]]);
  assert.deepEqual(found('Backen Sie 20 Minuten, dann 2 Stunden ruhen lassen.'), [['20 Minuten', 1200], ['2 Stunden', 7200]]);
  assert.deepEqual(found('Cocinar de 3 a 4 minutos'), [['3 a 4 minutos', 180]]);
  assert.deepEqual(found('Cozinhe por 45 segundos'), [['45 segundos', 45]]);
  assert.deepEqual(found('Laisser mijoter 2,5 heures'), [['2,5 heures', 9000]]);
  assert.deepEqual(found('Faire cuire 5 à 6 minutes de chaque côté'), [['5 à 6 minutes', 300]]);
});

test('quantities and other units never become timers', () => {
  assert.deepEqual(found('Add 5 steaks, 200 g flour, 2 eggs and 3 tbsp oil; preheat to 180 °C.'), []);
  assert.deepEqual(found('Use a 20 cm tin and 2 mins'), [['2 mins', 120]]);
  assert.deepEqual(found('Rest for 0 minutes'), []);
  assert.deepEqual(found('Ferment 30 hours'), []);
  assert.deepEqual(found(''), []);
});

test('the step text splits into plain text and duration parts, losing nothing', () => {
  const text = 'Grill 7 minutes, then rest.';
  const parts = stepTextParts(text);
  assert.equal(parts.map(part => part.text).join(''), text);
  assert.deepEqual(parts.map(part => part.seconds ?? null), [null, 420, null]);
});

test('step by step renders the durations as tappable timer chips', () => {
  const modal = readFileSync('src/components/CookModeModal.tsx', 'utf8');
  assert.match(modal, /stepTextParts\(step\.text\)/);
  assert.match(modal, /accessibilityRole="link"/);
  assert.match(modal, /onPress=\{\(\) => startStepTimer\(seconds, part\.text\)\}/);
  // startCountdown ignores a running timer, so replacing one must reset it first.
  assert.match(modal, /const start = \(\) => \{ timer\.reset\(\); timer\.start\(seconds\);/);
});

test('recipe page: prep and cook share one bar split by their minutes, the photo fades into the page', () => {
  const bar = readFileSync('src/components/PrepCookBar.tsx', 'utf8');
  assert.match(bar, /flexGrow: part\.minutes \?\? 1/);
  assert.match(bar, /const measured = shown\.every\(part => part\.minutes !== null && part\.minutes > 0\)/, 'Unreadable text shows no invented share');
  const screen = readFileSync('src/screens/RecipeDetailScreen.tsx', 'utf8');
  assert.match(screen, /<PrepCookBar prep=\{prepTimeDisplay\} cook=\{cookTimeDisplay\}/);
  assert.match(screen, /<HeroFade \/>/);
  const fade = readFileSync('src/components/HeroFade.tsx', 'utf8');
  assert.match(fade, /<Svg key=\{height\} width="100%" height=\{height\}/);
  assert.match(fade, /<Rect width="100%" height=\{height\}/);
  assert.doesNotMatch(screen, /timePill/);
});
