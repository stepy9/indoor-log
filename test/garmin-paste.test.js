import assert from "node:assert/strict";
import { test } from "node:test";
import { missingDays, parseGarminPaste } from "../src/garmin-paste.js";

const hrv = { hrvSummary: { calendarDate: "2026-12-15", lastNightAvg: 61, feedbackPhrase: "a } \" {" }, hrvReadings: [{ hrvValue: 50 }] };
const sleep = { calendarDate: "2026-12-15", sleepTimeSeconds: 27000, averageRespirationValue: 13.456, sleepNeed: { calendarDate: "2026-12-15", baseline: 480, actual: 530 } };
const heart = { calendarDate: "2026-12-15", restingHeartRate: 47, heartRateValues: [[1, 60]] };

test("reads the answers one after another, with text and empty ones between", () => {
  const text = `${JSON.stringify(hrv)}\n\n${JSON.stringify(sleep, null, 2)}\nnote\n${JSON.stringify(heart)}`;
  assert.deepEqual(parseGarminPaste(text, "2026-12-16"), { hrv: { "2026-12-15": 61 }, sleep: { "2026-12-15": 7.5 }, sleepNeed: { "2026-12-15": 8.83 }, restHeartRate: { "2026-12-15": 47 }, respiration: { "2026-12-15": 13.46 } });
});

test("leaves out days without a value, days to come and other text", () => {
  const none = { hrv: {}, sleep: {}, sleepNeed: {}, restHeartRate: {}, respiration: {} };
  const text = JSON.stringify({ calendarDate: "2026-12-15", sleepTimeSeconds: null, restingHeartRate: null }) + JSON.stringify({ ...heart, calendarDate: "2026-12-17" });
  assert.deepEqual(parseGarminPaste(text, "2026-12-16"), none);
  for (const other of ["", null, "hello {", "{broken}", '{"error":"NOT_FOUND","status":404}']) assert.deepEqual(parseGarminPaste(other, "2026-12-16"), none);
});

test("reads a file in rich text or UTF-16, and past a broken answer", () => {
  const text = JSON.stringify(heart);
  const rich = `{\\rtf1\\ansi{\\fonttbl\\f0 Helvetica;}\n\\f0 ${text.replace(/[{}]/g, "\\$&")}\\\n}`;
  for (const other of [rich, [...text].join("\0"), `{${text}`, `${JSON.stringify(sleep).slice(0, -1)}\n${text}`]) {
    assert.deepEqual(parseGarminPaste(other, "2026-12-16").restHeartRate, { "2026-12-15": 47 });
  }
});

test("only the days without a value are filled, a deleted one counts as empty", () => {
  const found = { hrv: { "2026-12-14": 60, "2026-12-15": 61, "2026-12-16": 62 } };
  const history = { hrv: [{ from: "2026-12-14", value: 55 }, { from: "2026-12-15", value: 50, deleted: true }] };
  assert.deepEqual(missingDays(found, history), { hrv: { "2026-12-15": 61, "2026-12-16": 62 } });
});
