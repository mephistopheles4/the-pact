import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextRing } from './keeper.mts';

const ahead = { isPassed: false, isShut: false, isSeen: false };
const due = { isPassed: true, isShut: false, isSeen: true };
const gone = { isPassed: true, isShut: false, isSeen: false };
const shut = { isPassed: true, isShut: true, isSeen: true };

test('it closes the ring of the heading or step just passed, and nothing before one is passed', () => {
  assert.deepEqual(nextRing([ahead, ahead]), { next: -1, shut: [] });
  assert.deepEqual(nextRing([due, ahead]), { next: 0, shut: [] });
});

test('of several passed in one jump, the last one on screen is played and the rest are shut at once', () => {
  assert.deepEqual(nextRing([gone, due, due, ahead]), { next: 2, shut: [0, 1] });
  assert.deepEqual(nextRing([due, gone]), { next: 0, shut: [1] });
  assert.deepEqual(nextRing([gone, gone, ahead]), { next: -1, shut: [0, 1] });
});

test('a ring being walked keeps the creature until the next one is due, and one already shut is never walked again', () => {
  assert.deepEqual(nextRing([shut, ahead], 0), { next: 0, shut: [] });
  assert.deepEqual(nextRing([shut, due], 0), { next: 1, shut: [] });
  assert.deepEqual(nextRing([shut, ahead]), { next: -1, shut: [] });
});
