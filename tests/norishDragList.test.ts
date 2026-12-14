import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolveDrop, type DragRow } from '../src/components/norish/dragList/resolveDrop';
import { dropAt, gapAt, landingTop, placeAt, sectionBox, sectionsOf, shiftOf, targetAt, type Slot } from '../src/components/norish/dragList/dropTarget';

const DIR = 'src/components/norish/dragList';

test('every file of the ported drag list names its Norish source and the AGPL-3.0', () => {
  const files = readdirSync(DIR).filter(file => /\.tsx?$/.test(file));
  assert.ok(files.length >= 7, files.join(', '));
  for (const file of files) {
    const head = readFileSync(`${DIR}/${file}`, 'utf8').split(/\r?\n/).slice(0, 5).join('\n');
    assert.match(head, /^\/\/ Adapted from Norish \(https:\/\/github\.com\/norish-recipes\/norish\), apps\/mobile\/src\//, file);
    assert.match(head, /licensed under the GNU AGPL-3\.0\. Changes: /, file);
  }
});

test('the shopping list drags with the ported list and the app\'s haptics', () => {
  const screen = readFileSync('src/screens/ShoppingListDetailScreen.tsx', 'utf8');
  assert.match(screen, /import \{[^}]*\bDragList\b[^}]*\} from '\.\.\/components\/norish\/dragList';/);
  const list = readFileSync(`${DIR}/DragList.tsx`, 'utf8');
  assert.match(list, /const HOLD_MS = 250;/, 'a hold of 250 ms lifts the row');
  assert.match(list, /drag\.moving && !drag\.still \? MAKING_ROOM : null/, 'Reduce Motion: the rows jump instead of sliding');
  assert.match(list, /import \{ useReducedMotion \} from '\.\.\/\.\.\/\.\.\/hooks\/useReducedMotion';/);
  assert.match(list, /import \{ mediumImpact \} from '\.\.\/\.\.\/\.\.\/lib\/haptics';/);
  assert.doesNotMatch(list, /className=|@\/|heroui/, 'no Tailwind classes or Norish-only imports');
  assert.match(readFileSync(`${DIR}/motion.ts`, 'utf8'), /reduceMotion: ReduceMotion\.System/, 'timed moves snap under Reduce Motion');
  assert.match(readFileSync('src/components/EditorRows.tsx', 'utf8'), /<AppIcon name="grip-vertical"/);
  assert.match(readFileSync('src/components/AppIcon.tsx', 'utf8'), /'grip-vertical': GripVertical/);
});

type Row = DragRow<string, string>;
const heading = (key: string): Row => ({ kind: 'heading', key, value: key });
const entry = (key: string): Row => ({ kind: 'item', key, value: key });
// A: a1 a2 | B: b1
const rows = [heading('A'), entry('a1'), entry('a2'), heading('B'), entry('b1')];

test('a drop moves the item and names the heading above where it landed', () => {
  const drop = resolveDrop(rows, 1, 3)!;
  assert.equal(drop.item, 'a1');
  assert.equal(drop.heading, 'B');
  assert.deepEqual(drop.rows.map(row => row.key), ['A', 'a2', 'B', 'a1', 'b1']);
  assert.equal(resolveDrop(rows, 0, 2), null, 'a heading is never carried');
  assert.equal(resolveDrop([entry('x'), heading('A')], 1, 0)?.heading ?? null, null);
  assert.equal(resolveDrop([entry('x'), entry('y'), heading('A')], 0, 1)!.heading, null, 'above the first heading');
});

test('each row belongs to the section of the heading above it; a heading may take no drop', () => {
  assert.deepEqual(sectionsOf(rows), ['A', 'A', 'A', 'B', 'B']);
  assert.deepEqual(sectionsOf(rows, value => (value === 'B' ? null : value)), ['A', 'A', 'A', null, null]);
  assert.deepEqual(sectionsOf([entry('x'), entry('y')]), ['', ''], 'a list without headings is one section');
  assert.deepEqual(sectionsOf([entry('x'), heading('A')]), [null, 'A'], 'above the first heading: none');
});

// Five rows of 40 pt, laid out one under another; cards fill their cells.
const slot = (index: number, section: string | null, isHeading = false): Slot => ({
  top: index * 40, height: 40, heading: isHeading, section, card: { top: 0, height: 40, x: 8, width: 300 },
});
const slots: Slot[] = [slot(0, 'A', true), slot(1, 'A'), slot(2, 'A'), slot(3, 'B', true), slot(4, 'B')];

test('the finger picks a gap: a heading takes the row under it, an item\'s halves put it above or below', () => {
  assert.equal(gapAt(slots, 10), 1, 'on heading A: under it');
  assert.equal(gapAt(slots, 45), 1, 'top half of a1: above it');
  assert.equal(gapAt(slots, 75), 2, 'bottom half of a1: below it');
  assert.equal(gapAt(slots, 135), 4, 'on heading B');
  assert.equal(gapAt(slots, 500), 5, 'past the end');
  assert.equal(gapAt([], 10), null);
  assert.equal(gapAt([null, slot(1, 'A')], 10), 1, 'above the first drawn row: its gap');
  assert.deepEqual(targetAt(slots, 135), { gap: 4, section: 'B' });
  const closed = slots.map(at => (at && at.section === 'B' ? { ...at, section: null } : at));
  assert.equal(targetAt(closed, 135), null, 'a section that takes no drop: the row goes back');
});

test('the rows make room for the held row, and its faded copy moves to where it lands', () => {
  const own = { top: 40, height: 40 };
  assert.equal(landingTop(slots, 4, 1, own), 120, 'a1 down past a2 and B: it sits where B was');
  assert.equal(landingTop(slots, 2, 1, own), 40, 'its own gap: in place');
  assert.equal(landingTop(slots, null, 1, own), 40, 'no gap: back in place');
  assert.equal(landingTop([slot(0, 'A', true), slot(1, 'A'), null, null, null], 4, 1, own), null, 'neither side drawn');
  const place = placeAt(slots, 4, 1, own)!;
  assert.deepEqual(place, { from: 1, gap: 4, height: 40, offset: 80 });
  assert.deepEqual([0, 1, 2, 3, 4].map(index => shiftOf(index, place)), [0, 80, -40, -40, 0]);
  assert.equal(placeAt(slots, 2, 1, own), null, 'nothing moves for its own place');
  const up = placeAt(slots, 1, 2, { top: 80, height: 40 })!;
  assert.deepEqual([0, 1, 2, 3].map(index => shiftOf(index, up)), [0, 40, -40, 0], 'moving up pushes the rows between down');
  assert.equal(shiftOf(3, null), 0);
});

test('the target section is outlined around its cards as they make room, with the held row counted in', () => {
  const place = placeAt(slots, 4, 1, { top: 40, height: 40 });
  assert.deepEqual(sectionBox(slots, 'B', 1, place), { top: 80, height: 120, x: 8, width: 300 });
  assert.deepEqual(sectionBox(slots, 'A', 1, null), { top: 0, height: 120, x: 8, width: 300 });
  assert.equal(sectionBox(slots, '', 1, null), null, 'a list without headings has no outline');
});

test('a drop counts its gap in the rows as they were at the lift', () => {
  assert.equal(dropAt(rows, 1, 2), null, 'its own place: no drop');
  assert.equal(dropAt(rows, 1, 1), null);
  assert.deepEqual(dropAt(rows, 1, 5)!.rows.map(row => row.key), ['A', 'a2', 'B', 'b1', 'a1']);
  assert.equal(dropAt(rows, 4, 1)!.heading, 'A');
});
