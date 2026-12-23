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

test("an activity marked with its heart rate read wrong comes to the analyses without it", async () => {
  const { withCleanHeartRate } = await import("../src/fitness.js");
  const entry = { heartRateBad: true, summary: { avgHeartRate: 90, maxHeartRate: 120, avgPower: 100 }, records: { seconds: [0, 1], heartRate: [90, 91], power: [100, 100] }, laps: [{ avgHeartRate: 90 }] };
  const clean = withCleanHeartRate(entry);
  assert.equal(clean.records.heartRate, undefined);
  assert.deepEqual(clean.records.power, [100, 100]);
  assert.equal(clean.summary.avgHeartRate, null);
  assert.equal(clean.summary.avgPower, 100);
  assert.equal(clean.laps[0].avgHeartRate, null);
  assert.deepEqual(entry.records.heartRate, [90, 91]);
});
