import assert from 'node:assert/strict';
import test from 'node:test';
import { recipeLift } from '../src/lib/recipeLift';

const bounds = { left: 7, right: 383, top: 60, bottom: 800 };
const menuHeight = 262;

test('either grid column lifts inside the safe area with the menu beside the preview', () => {
  for (const x of [20, 202]) {
    for (const y of [0, 340, 620]) {
      const card = { x, y, width: 168, height: 240 };
      const lift = recipeLift(card, bounds, menuHeight);
      assert.ok(lift.scale > 1);
      const center = x + card.width / 2 + lift.dx;
      assert.ok(center - card.width * lift.scale / 2 >= bounds.left);
      assert.ok(center + card.width * lift.scale / 2 <= bounds.right);
      assert.ok(lift.top >= bounds.top && lift.bottom <= bounds.bottom);
      const gap = lift.up ? lift.top - bounds.top : bounds.bottom - lift.bottom;
      assert.ok(gap >= menuHeight + 8);
    }
  }
});

test('full-width compact and expanded cards enlarge without cropping their edges', () => {
  for (const height of [88, 330]) {
    const lift = recipeLift({ x: 20, y: 120, width: 350, height }, bounds, menuHeight);
    assert.ok(lift.scale > 1 && lift.scale < 1.13);
    assert.equal(lift.dx, 0);
    assert.ok(!lift.up);
    assert.ok(lift.bottom + 8 + menuHeight <= bounds.bottom);
  }
});
