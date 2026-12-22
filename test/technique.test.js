import assert from "node:assert/strict";
import test from "node:test";
import { bandText, powerPerStroke, strokeDistances, warmupSeconds } from "../src/technique.js";

// A row second by second: each part [seconds, speed m/s, stroke rate].
function row(parts) {
  const records = { seconds: [], speed: [], cadence: [] };
  let second = 0;
  for (const [length, speed, cadence] of parts) {
    for (let index = 0; index < length; index += 1) {
      records.seconds.push(second);
      records.speed.push(speed);
      records.cadence.push(cadence);
      second += 1;
    }
  }
  return { records };
}

const at = (entry, from) => strokeDistances(entry).find((item) => item.band[0] === from);

test("strokeDistances gives speed × 60 / rate within each band, after the warm-up", () => {
  // The first fifth at 21 SPM and a fast speed, left out; then 5 minutes at 21 SPM and 4 m/s: 4 × 60 / 21 m a stroke.
  const result = strokeDistances(row([[75, 5, 21], [300, 4, 21]]));
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].band, [20, 22]);
  assert.ok(Math.abs(result[0].metersPerStroke - (4 * 60) / 21) < 0.01, String(result[0].metersPerStroke));
  assert.equal(result[0].seconds, 300);
});

test("strokeDistances weighs each stroke rate by its strokes", () => {
  const result = at(row([[100, 4, 20], [200, 4, 20], [200, 4.4, 21.9]]), 20);
  const expected = (200 * 4 + 200 * 4.4) / ((200 * 20 + 200 * 21.9) / 60);
  assert.ok(Math.abs(result.metersPerStroke - expected) < 0.01);
});

test("strokeDistances gives every band with 25 strokes, the fast ones too", () => {
  // 70 s at 22 SPM is 25.7 strokes; 60 s is 22. 60 s at 32 SPM is 32 strokes, in the open band.
  const result = strokeDistances(row([[63, 4, 21], [70, 4, 22], [60, 4, 19], [60, 5, 32], [60, 4, 15]]));
  assert.deepEqual(result.map((item) => bandText(item.band)), ["22–24", "30+"]);
});

test("strokeDistances leaves out stops and workouts without records", () => {
  assert.deepEqual(strokeDistances(row([[75, 4, 21], [300, 0, 21]])), []);
  assert.deepEqual(strokeDistances({ records: {} }), []);
});

test("power per stroke is the power over the stroke rate, null without both", () => {
  assert.equal(powerPerStroke(105, 20), 5.25);
  assert.equal(powerPerStroke(null, 20), null);
  assert.equal(powerPerStroke(90, 0), null);
});

test("strokeDistances gives the power per stroke in a band, null without power", () => {
  const entry = row([[75, 4, 20], [300, 4, 20]]);
  entry.records.power = entry.records.seconds.map(() => 100);
  assert.equal(at(entry, 20).wattsPerStroke, 5);
  assert.equal(at(row([[75, 4, 20], [300, 4, 20]]), 20).wattsPerStroke, null);
});

test("the warm-up left out is a fifth of the row, at most ten minutes", () => {
  assert.equal(warmupSeconds(12 * 60), 144);
  assert.equal(warmupSeconds(60 * 60), 600);
  // An hour's row: its first ten minutes, fast, are left out, the rest counts.
  const result = at(row([[600, 5, 21], [3000, 4, 21]]), 20);
  assert.ok(Math.abs(result.metersPerStroke - (4 * 60) / 21) < 0.01);
});
