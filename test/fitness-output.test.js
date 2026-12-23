import test from "node:test";
import assert from "node:assert/strict";
import { heartRateAtOutput, commonOutput } from "../src/fitness.js";

test("heartRateAtOutput scales a near workout's heart rate to the output, leaves far ones out", () => {
  assert.equal(heartRateAtOutput({ output: 95, heart: 133 }, 100), 140);
  assert.equal(heartRateAtOutput({ output: 80, heart: 120 }, 100), null);
});

test("commonOutput picks the 5 W step taking the most workouts in", () => {
  assert.equal(commonOutput([{ output: 88 }, { output: 91 }, { output: 90 }, { output: 120 }]), 90);
  assert.equal(commonOutput([]), null);
});
