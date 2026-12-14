import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { liveTap, starMotion, STAR_STAGGER_MS } from '../src/lib/starMotion';

test('a rating fills left to right from the first star that changes, and only filling stars pop', () => {
  assert.deepEqual(starMotion(3, 1, 4), { delay: STAR_STAGGER_MS, pop: true });
  assert.deepEqual(starMotion(2, 1, 4), { delay: 0, pop: true });
  assert.deepEqual(starMotion(4, 1, 4), { delay: 2 * STAR_STAGGER_MS, pop: true });
  assert.deepEqual(starMotion(5, 1, 4), { delay: 0, pop: false });
  // Lowering a rating empties stars at once, without a pop.
  assert.deepEqual(starMotion(4, 4, 2), { delay: 0, pop: false });
});

test('a tap animates once, on its own value, and a later value spends it', () => {
  const tap = { from: 1, to: 3, reached: false };
  assert.equal(liveTap(tap, 1), tap);
  const reached = liveTap(tap, 3);
  assert.deepEqual(reached, { from: 1, to: 3, reached: true });
  assert.equal(liveTap(reached, 3), reached);
  assert.equal(liveTap(reached, 5), null);
  assert.equal(liveTap(null, 2), null);
});

test('Norish switch and stars carry the AGPL credit and replace the system switch and the old stars', () => {
  for (const file of ['src/components/norish/Switch.tsx', 'src/components/norish/StarRating.tsx', 'src/lib/starMotion.ts']) {
    assert.match(readFileSync(file, 'utf8'), /^\/\/ Adapted from Norish \(https:\/\/github\.com\/norish-recipes\/norish\)[\s\S]*GNU AGPL-3\.0/, file);
  }
  const detail = readFileSync('src/screens/RecipeDetailScreen.tsx', 'utf8');
  assert.match(detail, /import \{ StarRating \} from '\.\.\/components\/norish\/StarRating'/);
  assert.doesNotMatch(detail, /function StarRating\(/);
  for (const file of ['src/screens/AddRecipeScreen.tsx', 'src/components/settings/HouseholdControls.tsx']) {
    const source = readFileSync(file, 'utf8');
    assert.match(source, /<SwitchTrack on=\{/, file);
    assert.doesNotMatch(source, /<Switch\b/, file);
  }
  // The row owns the press: the drawn switch is hidden from assistive technology there.
  assert.match(readFileSync('src/screens/AddRecipeScreen.tsx', 'utf8'), /importantForAccessibility="no-hide-descendants"><SwitchTrack/);
});
