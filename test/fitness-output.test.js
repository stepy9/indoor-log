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

test("a speed in whole metres a second comes again from the distance over 10 s", async () => {
  const { withSmoothSpeed } = await import("../src/library.js");
  const seconds = Array.from({ length: 21 }, (_, i) => i);
  const distance = seconds.map((s) => Math.floor(s * 3.3));
  const speed = distance.map((d, i) => (i ? d - distance[i - 1] : null));
  const smooth = withSmoothSpeed({ records: { seconds, distance, speed } }).records.speed;
  assert.ok(smooth.slice(1).every((v) => v > 3.1 && v < 3.5), smooth.join());
  const kept = { records: { seconds, distance, speed: seconds.map(() => 3.3) } };
  assert.equal(withSmoothSpeed(kept), kept);
});
