import assert from 'node:assert/strict';
import test from 'node:test';
import { cookSwipe, cookTurn, type CookView } from '../src/lib/cookSwipe';

function turn(view: CookView, dx: number, dy: number, index = 1, start = 0, end = 0) {
  return cookTurn(cookSwipe(view, dx, dy, start, end, index, 3));
}

test('scrolling up brings the following step into view, down returns to the preceding step', () => {
  assert.equal(turn('scroll', 8, -48, 0), 1);
  assert.equal(turn('scroll', 0, 48, 2), -1);
  assert.equal(turn('scroll', 0, 90, 0), 0);
  assert.equal(turn('scroll', 0, -90, 2), 0);
  assert.equal(turn('scroll', 0, 12), 0);
  assert.equal(turn('scroll', 80, 60), 0);
});

test('long instructions only change step when starting at the relevant edge', () => {
  assert.equal(turn('scroll', 0, 120, 1, 60, 150), 0);
  assert.equal(turn('scroll', 0, -120, 1, 60, 150), 0);
  assert.equal(turn('scroll', 0, 120, 1, 0, 150), -1);
  assert.equal(turn('scroll', 0, -120, 1, 150, 150), 1);
});

test('classic mode uses only left and right, including midway through a long step', () => {
  assert.equal(turn('classic', -90, 10, 1, 60, 150), 1);
  assert.equal(turn('classic', 90, 10, 1, 60, 150), -1);
  assert.equal(turn('classic', 5, 120), 0);
  assert.equal(turn('classic', 90, 0, 0), 0);
  assert.equal(turn('classic', -90, 0, 2), 0);
  assert.equal(turn('classic', 20, 0), 0);
});
