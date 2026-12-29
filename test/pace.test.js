import test from 'node:test';
import assert from 'node:assert/strict';
import { Pace } from '../src/walk/pace.js';

// A device that needs `ms` for a picture in full sharpness, and shows a picture at most every `least` ms.
const walk = (ms, least, pictures = 200) => { const p = new Pace(); let now = 0; for (let i = 0; i < pictures; i++) { now += Math.max(least, ms * p.scale ** 2); p.seen(now, true); } return p; };

test('a fast device always draws in full sharpness', () => { assert.equal(walk(6, 16.7).scale, 1); assert.equal(walk(15, 16.7).scale, 1); });
test('a slow one draws coarser until it runs smoothly, but never too coarse', () => {
  const p = walk(50, 16.7); assert.ok(p.scale < 0.75 && 50 * p.scale ** 2 < 24, `${p.scale}`);
  assert.equal(walk(400, 16.7).scale, 0.5);
});
test('where coarser does not help it stays sharp', () => { assert.equal(walk(5, 33.3).scale, 1); });
test('pauses between two walks are not slow pictures', () => { const p = new Pace(); for (let i = 0; i < 60; i++) p.seen(i * 900, false); assert.equal(p.scale, 1); });
