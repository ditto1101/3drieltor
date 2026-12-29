import test from 'node:test';
import assert from 'node:assert/strict';
import { focalFrom, lensMm } from '../src/studio/lens.js';

test('a wide picture is cut out of a 4:3 sensor, so its lens shows less from top to bottom', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.002, `${a} instead of ${b}`);
  near(focalFrom(14, 4 / 3), (14 / 43.27) * 1.25); near(focalFrom(14, 16 / 9), (14 / 43.27) * 1.25); // both use the full width of the sensor
  near(focalFrom(14, 3 / 4), (14 / 43.27) * (5 / 3)); near(focalFrom(14, 9 / 16), (14 / 43.27) * 1.25 * (16 / 9));
  for (const a of [0.5, 0.75, 1, 4 / 3, 1.5, 16 / 9]) assert.ok(Math.abs(lensMm(focalFrom(26, a), a) - 26) < 1e-9);
});
