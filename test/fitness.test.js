import assert from "node:assert/strict";
import test from "node:test";
import { criticalPower, ftpSuggestion, ftpTimeline, forSport, activityLoad, decoupling, estimateFtp, estimateMaxHeartRate, formState, formSummary, freshInDays, goalForecast, goalPlan, heartRateLoad, averageHeartRateLoad, loadHistory, normalizedPower, powerCurve, weightOn, timeInZones, primaryBenefit, workKilojoules, aerobicEffect, withoutHeartRateDropouts, withCleanHeartRate, heartRateOf, trainingFocus, focusAdvice, recoveryNeed } from "../src/fitness.js";

// A steady workout at 1 Hz: power and heart rate from the functions given, each of the second.
function entry({ minutes = 60, power = () => 200, heartRate = () => 150, startMs = Date.UTC(2026, 9, 1, 8), sport = "cycling", laps = [] } = {}) {
  const seconds = Array.from({ length: minutes * 60 + 1 }, (_, index) => index);
  return {
    sport, startMs, laps,
    summary: { timerSeconds: minutes * 60, maxHeartRate: Math.max(...seconds.map(heartRate)) },
    records: {
      seconds,
      power: seconds.map(power),
      heartRate: seconds.map(heartRate),
      speed: seconds.map(() => 8),
      cadence: seconds.map(() => null),
      distance: seconds.map((second) => second * 8),
    },
  };
}

test("normalized power equals steady power and rises above the mean for surges", () => {
  assert.ok(Math.abs(normalizedPower(entry()) - 200) < 0.5);
  const surges = normalizedPower(entry({ power: (second) => (Math.floor(second / 60) % 2 ? 300 : 100) }));
  assert.ok(surges > 230, `got ${surges}`);
});

test("an hour at FTP makes a load of 100, from power before heart rate", () => {
  const result = activityLoad(entry(), { ftp: { cycling: 200 }, maxHeartRate: 190, restHeartRate: 50 });
  assert.equal(result.by, "power");
  assert.ok(Math.abs(result.load - 100) < 1);
  assert.ok(Math.abs(result.intensity - 1) < 0.01);
});

test("without an FTP the load comes from the heart rate, an hour at threshold making 100", () => {
  const settings = { maxHeartRate: 200, restHeartRate: 50 };
  const atThreshold = entry({ heartRate: () => 50 + 0.88 * 150 });
  const result = activityLoad(atThreshold, settings);
  assert.equal(result.by, "heartRate");
  assert.ok(Math.abs(result.load - 100) < 1);
  assert.ok(heartRateLoad(entry({ heartRate: () => 120 }), settings) < 50);
  assert.equal(activityLoad(entry({ heartRate: () => null, power: () => null }), settings), null);
});

test("fitness builds slowly and fatigue fast, and form is yesterday's difference", () => {
  const settings = { ftp: { cycling: 200 } };
  const entries = Array.from({ length: 7 }, (_, day) => entry({ startMs: Date.UTC(2026, 9, 1 + day, 8) }));
  const days = loadHistory(entries, settings, "UTC", "2026-10-10");
  assert.equal(days[0].day, "2026-10-01");
  assert.equal(days.length, 10);
  assert.equal(days[0].form, 0);
  const week = days[6];
  assert.ok(week.fatigue > week.fitness);
  assert.ok(days[7].form < 0);
  assert.ok(days[9].fatigue < week.fatigue);
  assert.equal(formState(20), "fresh");
  assert.equal(formState(-20), "productive");
  assert.equal(formState(-40), "overreaching");
});

test("time in zones counts seconds against the maximum heart rate or the FTP", () => {
  const halves = entry({ minutes: 10, heartRate: (second) => (second <= 300 ? 115 : 145), power: (second) => (second <= 300 ? 100 : 220) });
  const heart = timeInZones([halves], "heartRate", { maxHeartRate: 200 });
  assert.deepEqual(heart, [300, 0, 300, 0, 0]);
  const power = timeInZones([halves], "power", { ftp: { cycling: 200 } });
  assert.deepEqual(power, [300, 0, 0, 0, 300, 0]);
});

test("the power curve keeps each duration's best and the FTP is 95 % of 20 minutes", () => {
  const easy = entry({ power: () => 180 });
  const hard = entry({ minutes: 25, power: (second) => (second <= 60 ? 400 : 240) });
  const curve = powerCurve([easy, hard]);
  assert.equal(curve.find((point) => point.duration === 60).value, 400);
  assert.equal(curve.find((point) => point.duration === 3600).value, 180);
  assert.equal(curve.find((point) => point.duration === 3600).entry, easy);
  assert.equal(estimateFtp([easy]), 171);
  assert.equal(estimateMaxHeartRate([entry({ heartRate: () => 181 }), entry({ heartRate: () => 240 })]), 181);
});

test("decoupling compares output per heartbeat of a steady workout's halves after the warm-up", () => {
  const drifting = entry({ heartRate: (second) => 140 + (second / 3600) * 20 });
  const result = decoupling(drifting);
  assert.equal(result.by, "power");
  assert.ok(result.percent > 4 && result.percent < 8, `got ${result.percent}`);
  assert.ok(Math.abs(decoupling(entry()).percent) < 0.01);
  assert.ok(decoupling(entry()).efficiency > 0);
  assert.equal(decoupling(entry({ minutes: 25 })), null);
});

test("each sport keeps its own thresholds and zones, falling back to older settings", () => {
  const settings = { restHeartRate: 50, maxHeartRate: 190, ftp: { rowing: 180 }, sports: { cycling: { maxHeartRate: 200, ftp: 220, heartRateZones: [0, 0.5, 0.65, 0.8, 0.95] } } };
  const ride = entry({ minutes: 10, heartRate: () => 120 });
  assert.deepEqual(timeInZones([ride], "heartRate", settings), [0, 600, 0, 0, 0]);
  const row = { ...ride, sport: "rowing" };
  assert.deepEqual(timeInZones([row], "heartRate", settings), [0, 0, 0, 0, 0].map((_, index) => (index === 1 ? 600 : 0)));
  assert.equal(activityLoad(entry({ power: () => 220 }), settings).by, "power");
  assert.ok(Math.abs(activityLoad(entry({ power: () => 220 }), settings).load - 100) < 1);
  const broken = { sports: { cycling: { maxHeartRate: 200, heartRateZones: [0, 0.9, 0.5, 0.8, 0.95] } } };
  assert.deepEqual(timeInZones([ride], "heartRate", broken), [0, 600, 0, 0, 0]);
});

test("heart rate zones count from the maximum or from the reserve above the resting heart rate", () => {
  const ride = entry({ minutes: 10, heartRate: () => 140 });
  const byMax = { restHeartRate: 60, sports: { cycling: { maxHeartRate: 200 } } };
  assert.deepEqual(timeInZones([ride], "heartRate", byMax), [0, 0, 600, 0, 0]);
  const byReserve = { restHeartRate: 60, sports: { cycling: { maxHeartRate: 200, heartRateBasis: "reserve" } } };
  assert.deepEqual(timeInZones([ride], "heartRate", byReserve), [600, 0, 0, 0, 0]);
});

test("each activity counts with the FTP of its day, from the history or else the estimate up to then", () => {
  const day = (date) => Date.UTC(2026, 9, date, 8);
  const settings = { sports: { cycling: { ftpHistory: [{ from: "2026-10-10", ftp: 250 }, { from: null, ftp: 200 }] } } };
  const early = entry({ startMs: day(5), power: () => 200 });
  const late = entry({ startMs: day(12), power: () => 250 });
  assert.ok(Math.abs(activityLoad(early, settings).load - 100) < 1);
  assert.ok(Math.abs(activityLoad(late, settings).load - 100) < 1);

  const tests = [entry({ startMs: day(1), minutes: 25, power: () => 200 }), entry({ startMs: day(20), minutes: 25, power: () => 240 }), entry({ startMs: day(25), minutes: 25, power: () => 100 })];
  const timeline = ftpTimeline(tests).cycling;
  assert.deepEqual(timeline.map((point) => point.ftp), [190, 228, 228]);
  const estimated = { estimatedFtp: { cycling: timeline } };
  assert.equal(forSport(estimated, "cycling", day(10)).ftp, 190);
  assert.equal(forSport(estimated, "cycling", day(22)).ftp, 228);
  assert.equal(forSport(estimated, "cycling", Date.UTC(2026, 8, 1)).ftp, null);
});

test("critical power comes from three or more all-out efforts up to 20 minutes", () => {
  // 300 W for 20 minutes and a reserve of 20 kJ: P(t) = 300 + 20000 / t.
  const efforts = Object.fromEntries([180, 300, 600, 1200].map((t) => [t, 300 + 20000 / t]));
  const model = criticalPower(efforts);
  assert.ok(Math.abs(model.cp - 300) < 0.5);
  assert.ok(Math.abs(model.wPrime - 20000) < 50);
  assert.equal(criticalPower({ 180: 400, 300: 350 }), null);
  assert.equal(criticalPower({ 180: 300, 300: 300, 600: 300 }), null);
});

test("a typed FTP gets a suggestion once a later estimate beats it", () => {
  const day = (date) => Date.UTC(2026, 9, date, 8);
  const ride = entry({ startMs: day(20), minutes: 25, power: () => 240 });
  const settings = { timeZone: "UTC", sports: { cycling: { ftpHistory: [{ from: "2026-10-01", ftp: 200 }] } }, estimatedFtp: ftpTimeline([ride]) };
  assert.deepEqual({ ...ftpSuggestion(settings, "cycling", day(25)), entry: null }, { ftp: 228, from: "2026-10-20", entry: null });
  const higher = { ...settings, sports: { cycling: { ftpHistory: [{ from: "2026-10-01", ftp: 230 }] } } };
  assert.equal(ftpSuggestion(higher, "cycling", day(25)), null);
  assert.equal(ftpSuggestion({ ...settings, sports: {} }, "cycling", day(25)), null);
});

test("freshInDays counts the days of rest until the form is above +15", () => {
  assert.equal(freshInDays([]), null);
  assert.equal(freshInDays([{ day: "2026-11-04", fitness: 40, fatigue: 20 }]), 1);
  const days = freshInDays([{ day: "2026-11-04", fitness: 50, fatigue: 70 }]);
  assert.ok(days > 1 && days < 20);
  assert.equal(freshInDays([{ day: "2026-11-04", fitness: 0, fatigue: 0 }]), null);
  assert.equal(freshInDays([{ day: "2026-11-04", fitness: 7, fatigue: 17 }]), null);
  assert.ok(freshInDays([{ day: "2026-11-04", fitness: 7, fatigue: 17 }], 0) > 1);
});

test("weightOn takes the record in force on the day, one without a date from the start", () => {
  const settings = { timeZone: "UTC", weightHistory: [{ from: null, kg: 80 }, { from: "2026-10-01", kg: 76.5 }] };
  assert.equal(weightOn(settings, Date.parse("2026-09-15T08:00:00Z")), 80);
  assert.equal(weightOn(settings, Date.parse("2026-10-01T08:00:00Z")), 76.5);
  assert.equal(weightOn({ weightHistory: [] }, Date.now()), null);
});

test("weightOn with orFirst gives a day before every record the first one", () => {
  const settings = { timeZone: "UTC", weightHistory: [{ from: "2026-10-13", kg: 80 }, { from: "2026-11-20", kg: 80.8 }] };
  assert.equal(weightOn(settings, Date.parse("2026-05-09T08:00:00Z")), null);
  assert.equal(weightOn(settings, Date.parse("2026-05-09T08:00:00Z"), { orFirst: true }), 80);
  assert.equal(weightOn(settings, Date.parse("2026-11-21T08:00:00Z"), { orFirst: true }), 80.8);
  assert.equal(weightOn({ weightHistory: [] }, Date.now(), { orFirst: true }), null);
});

test("goalPlan finds the latest day to start resting for a fresh form on the goal day", () => {
  // Steady training at 60 a day for long: fitness and fatigue both near 60, form near 0.
  const history = Array.from({ length: 120 }, (_, index) => ({ day: `2026-${String(7 + Math.floor(index / 30)).padStart(2, "0")}-${String(1 + (index % 28)).padStart(2, "0")}`, load: 60, fitness: 60, fatigue: 60 }));
  history.at(-1).day = "2026-11-04";
  const plan = goalPlan(history, "2026-11-24", 15);
  assert.equal(plan.days, 20);
  assert.ok(plan.restFrom > "2026-11-05" && plan.restFrom < "2026-11-24", plan.restFrom);
  assert.ok(plan.form > 15);
  // Resting a day later would not be enough.
  const later = goalPlan(history, "2026-11-24", plan.form + 0.01);
  assert.ok(!later.restFrom || later.restFrom < plan.restFrom);
  assert.equal(goalPlan(history, "2026-11-04"), null);
  assert.equal(goalPlan([], "2026-11-24"), null);
  // Too little fitness for +15 by any rest.
  const weak = goalPlan([{ day: "2026-11-04", load: 0, fitness: 7, fatigue: 17 }], "2026-11-10", 15);
  assert.equal(weak.restFrom, null);
});

test("goalForecast projects the days to the goal by the plan, its form on the goal day matching the plan's", () => {
  const history = Array.from({ length: 60 }, (_, index) => ({ day: index === 59 ? "2026-11-04" : `2026-09-${String(1 + (index % 28)).padStart(2, "0")}`, load: 60, fitness: 60, fatigue: 60 }));
  const plan = goalPlan(history, "2026-11-24", 15);
  const days = goalForecast(history, "2026-11-24", plan.restFrom);
  assert.equal(days.length, 20);
  assert.equal(days[0].day, "2026-11-05");
  assert.equal(days.at(-1).day, "2026-11-24");
  assert.ok(days.every((day) => day.projected));
  assert.ok(Math.abs(days.at(-1).form - plan.form) < 1e-9);
  assert.ok(days.filter((day) => day.day >= plan.restFrom).every((day) => day.load === 0));
  assert.deepEqual(goalForecast(history, "2026-11-04", null), []);
});

test("formSummary reads the trend, the balance and what to do next", () => {
  const days = (count, at) => Array.from({ length: count }, (_, index) => at(index));
  assert.deepEqual(formSummary(days(10, () => ({ fitness: 1, fatigue: 1, form: 0 }))), { few: true });
  // Slow climb, fatigue a little above: building, carry on.
  const steady = formSummary(days(40, (index) => ({ fitness: index * 0.25, fatigue: index * 0.25 + 12, form: -12 })));
  assert.equal(steady.trend, "rising");
  assert.equal(steady.state, "productive");
  assert.equal(steady.advice, "keep");
  // Fast climb: hold.
  assert.equal(formSummary(days(40, (index) => ({ fitness: index, fatigue: index + 15, form: -15 }))).advice, "hold");
  // Deep and lasting overreaching: ease off.
  const tired = formSummary(days(40, () => ({ fitness: 30, fatigue: 65, form: -35 })));
  assert.equal(tired.longTired, true);
  assert.equal(tired.advice, "ease");
  // Flat and fresh: room to add.
  assert.equal(formSummary(days(40, () => ({ fitness: 20, fatigue: 2, form: 18 }))).advice, "add");
  // Ill or coming back: never add, rest or keep to the way back.
  const falling = days(40, (index) => ({ fitness: 40 - index * 0.5, fatigue: 5, form: 20 }));
  assert.equal(formSummary(falling).advice, "add");
  assert.equal(formSummary(falling, "ill").advice, "ill");
  assert.equal(formSummary(falling, "comeback").advice, "comeback");
  assert.equal(formSummary(days(40, () => ({ fitness: 30, fatigue: 65, form: -35 })), "comeback").advice, "ease");  // The week and the four weeks apart: still in the last week after a month's fall is not holding steady.
  const settled = formSummary(days(40, (index) => ({ fitness: Math.max(15, 21 - index * 0.25), fatigue: 12, form: 2 })));
  assert.deepEqual([settled.trend, settled.month], ["flat", "down"]);
  assert.equal(formSummary(days(40, () => ({ fitness: 20, fatigue: 2, form: 18 }))).month, "same");
  assert.equal(steady.month, "up");
});

test("zone bounds above the limit fall back to the defaults", () => {
  const settings = (zones) => ({ sports: { cycling: { heartRateZones: zones.heartRate, powerZones: zones.power } } });
  const silly = forSport(settings({ heartRate: [0, 0.6, 0.7, 0.8, 90], power: [0, 0.55, 0.75, 0.9, 1.05, 120] }), "cycling");
  const fine = forSport(settings({ heartRate: [0, 0.6, 0.7, 0.8, 0.9], power: [0, 0.55, 0.75, 0.9, 1.05, 1.5] }), "cycling");
  assert.deepEqual(silly.heartRateZones, forSport({}, "cycling").heartRateZones);
  assert.deepEqual(silly.powerZones, forSport({}, "cycling").powerZones);
  assert.deepEqual(fine.heartRateZones, [0, 0.6, 0.7, 0.8, 0.9]);
  assert.deepEqual(fine.powerZones, [0, 0.55, 0.75, 0.9, 1.05, 1.5]);
});

test("the primary benefit is the hardest zone held long enough, by heart rate before power", () => {
  const power = { ftp: { cycling: 200 } };
  assert.deepEqual(primaryBenefit(entry({ minutes: 12, power: () => 90 }), power), { benefit: "recovery", by: "power" });
  assert.equal(primaryBenefit(entry({ power: () => 130 }), power).benefit, "base");
  assert.equal(primaryBenefit(entry({ power: () => 165 }), power).benefit, "tempo");
  assert.equal(primaryBenefit(entry({ power: (second) => (second < 1800 ? 200 : 120) }), power).benefit, "threshold");
  assert.equal(primaryBenefit(entry({ power: (second) => (second % 300 < 60 ? 230 : 120) }), power).benefit, "vo2max");
  assert.equal(primaryBenefit(entry({ power: (second) => (second % 300 < 20 ? 400 : 120) }), power).benefit, "sprint");
  assert.equal(primaryBenefit(entry({ power: (second) => (second % 300 < 60 ? 300 : 120) }), power).benefit, "anaerobic");
  // With a maximum heart rate the heart rate decides, as in Garmin: easy beats at a power over the FTP stay easy;
  // short anaerobic efforts still come from the power.
  const both = { ftp: { cycling: 200 }, maxHeartRate: 200 };
  assert.deepEqual(primaryBenefit(entry({ power: () => 230, heartRate: () => 130 }), both), { benefit: "base", by: "heartRate" });
  assert.equal(primaryBenefit(entry({ power: (second) => (second % 300 < 60 ? 300 : 120), heartRate: () => 130 }), both).benefit, "anaerobic");
  // Short hard openers before ten minutes in the top heart rate zone, as a 20-minute FTP test: VO2 Max, not anaerobic.
  assert.equal(primaryBenefit(entry({ power: (second) => (second < 180 ? 300 : 120), heartRate: (second) => (second > 1200 && second < 1800 ? 185 : 130) }), both).benefit, "vo2max");
  // One 5-minute effort far over the FTP, the heart rate not long at the top yet: VO2 Max, not anaerobic.
  assert.equal(primaryBenefit(entry({ power: (second) => (second >= 600 && second < 900 ? 300 : 120), heartRate: (second) => (second >= 700 && second < 900 ? 185 : 130) }), both).benefit, "vo2max");
  assert.deepEqual(primaryBenefit(entry({ heartRate: () => 185 }), { maxHeartRate: 200 }), { benefit: "vo2max", by: "heartRate" });
  assert.equal(primaryBenefit(entry({ heartRate: () => 130 }), { maxHeartRate: 200 }).benefit, "base");
  assert.equal(primaryBenefit(entry(), {}), null);
});

test("the work sums the power over the time in kilojoules", () => {
  assert.ok(Math.abs(workKilojoules(entry({ minutes: 10, power: () => 100 })) - 60) < 0.01);
  assert.equal(workKilojoules(entry({ power: () => null })), null);
});

test("the aerobic Training Effect rises with the logarithm of the load, Garmin's levels named", () => {
  const settings = { ftp: { cycling: 200 } };
  // An hour at FTP makes a load of 100: 0.43 + 0.73 · ln 100 = 3.8, improving.
  assert.deepEqual(aerobicEffect(entry(), settings), { value: 3.8, level: "improving" });
  assert.equal(aerobicEffect(entry({ minutes: 10, power: () => 100 }), settings).level, "some");
  assert.equal(aerobicEffect(entry(), {}), null);
  // With a maximum heart rate it comes from the heart rate, as Garmin's does, whatever the FTP says.
  const easy = entry({ power: () => 400, heartRate: () => 120 });
  assert.ok(aerobicEffect(easy, { ftp: { cycling: 200 }, maxHeartRate: 190, restHeartRate: 50 }).value < aerobicEffect(easy, { ftp: { cycling: 200 } }).value);
});

test("a heart rate read too low until a jump of over 30 bpm is left out, a steady rise is kept", () => {
  const seconds = Array.from({ length: 300 }, (_, index) => index);
  const stuck = { seconds, heartRate: seconds.map((second) => (second < 90 ? 73 : second < 95 ? 73 + (second - 89) * 7 : 110)) };
  const cleaned = withoutHeartRateDropouts(stuck).heartRate;
  assert.ok(cleaned.slice(0, 92).every((value) => value == null));
  assert.equal(cleaned[200], 110);
  const warmUp = { seconds, heartRate: seconds.map((second) => 80 + Math.min(60, second / 3)) };
  assert.equal(withoutHeartRateDropouts(warmUp), warmUp);
});

test("the clean heart rate leaves the records as recorded and lifts the average", () => {
  const stuck = entry({ minutes: 10, heartRate: (second) => (second < 120 ? 70 : 150) });
  const cleaned = withCleanHeartRate(stuck);
  assert.equal(cleaned.records, stuck.records);
  assert.equal(cleaned.summary.avgHeartRate, 150);
  assert.equal(heartRateOf(stuck)[0], null);
});

test("the training focus splits the load by the benefit's group and counts each benefit", () => {
  const settings = { ftp: { cycling: 200 } };
  const focus = trainingFocus([entry({ power: () => 130 }), entry({ power: () => 165 }), entry({ minutes: 2 })], settings);
  assert.deepEqual(focus.counts, { base: 1, tempo: 1 });
  assert.ok(focus.load.highAerobic > focus.load.lowAerobic);
  assert.equal(focus.load.anaerobic, 0);
  assert.ok(Math.abs(focus.total - focus.load.lowAerobic - focus.load.highAerobic) < 1e-9);
});

test("the focus advice names the group furthest out of its range", () => {
  const focus = (lowAerobic, highAerobic, anaerobic) => ({ load: { lowAerobic, highAerobic, anaerobic }, total: lowAerobic + highAerobic + anaerobic });
  assert.equal(focusAdvice(focus(70, 25, 5)), null);
  assert.deepEqual(focusAdvice(focus(9, 63, 28)), { group: "lowAerobic", side: "low" });
  assert.deepEqual(focusAdvice(focus(95, 5, 0)), { group: "lowAerobic", side: "high" });
  assert.deepEqual(focusAdvice(focus(60, 20, 20)), { group: "anaerobic", side: "high" });
});

test("the output at a set heart rate takes workouts within 6 bpm, scaled by their efficiency", async () => {
  const { outputAtHeartRate, commonHeartRate } = await import("../src/fitness.js");
  assert.equal(outputAtHeartRate({ heart: 140, output: 140 }, 140), 140);
  assert.equal(outputAtHeartRate({ heart: 136, output: 136 }, 140), 140);
  assert.equal(outputAtHeartRate({ heart: 150, output: 150 }, 140), null);
  assert.equal(outputAtHeartRate(null, 140), null);
  assert.equal(commonHeartRate([{ heart: 131 }, { heart: 139 }, { heart: 141 }, { heart: 158 }]), 135);
  assert.equal(commonHeartRate([]), null);
});

const loadDay = (d, load, fitness, fatigue) => ({ day: d, load, fitness, fatigue, form: fitness - fatigue });
test("recoveryNeed: offers recovery when the form is deep below zero", () => {
  assert.deepEqual(recoveryNeed([loadDay("2026-11-29", 40, 50, 60), loadDay("2026-11-30", 0, 50, 75)], "2026-11-30"), { reason: "lowForm", minutes: 20 });
});
test("recoveryNeed: offers recovery after a day well over the usual load", () => {
  assert.deepEqual(recoveryNeed([loadDay("2026-11-28", 30, 40, 40), loadDay("2026-11-29", 90, 41, 47), loadDay("2026-11-30", 0, 41, 50)], "2026-11-30"), { reason: "hardDay", minutes: 15 });
});
test("recoveryNeed: a poor feel asks for recovery, the form first", () => {
  const ordinary = [loadDay("2026-11-28", 40, 40, 40), loadDay("2026-11-29", 45, 40, 41), loadDay("2026-11-30", 0, 40, 42)];
  assert.deepEqual(recoveryNeed(ordinary, "2026-11-30", 2), { reason: "lowFeel", minutes: 15 });
  assert.equal(recoveryNeed(ordinary, "2026-11-30", 3), null);
  assert.equal(recoveryNeed([loadDay("2026-11-29", 40, 50, 60), loadDay("2026-11-30", 0, 50, 75)], "2026-11-30", 1).reason, "lowForm");
});
test("recoveryNeed: nothing on an ordinary day or without today", () => {
  assert.equal(recoveryNeed([loadDay("2026-11-28", 40, 40, 40), loadDay("2026-11-29", 45, 40, 41), loadDay("2026-11-30", 0, 40, 42)], "2026-11-30"), null);
  assert.equal(recoveryNeed([loadDay("2026-11-29", 0, 40, 90)], "2026-11-30"), null);
  assert.equal(recoveryNeed([], "2026-11-30"), null);
});

test("an average heart rate gives the load of a steady workout, and loads from outside the app count from the first workout on", () => {
  const limits = { maxHeartRate: 185, restHeartRate: 50 };
  assert.ok(Math.abs(averageHeartRateLoad(3600, 150, limits) - heartRateLoad(entry({ minutes: 60 }), limits)) < 0.1);
  assert.equal(Math.round(averageHeartRateLoad(3385, 140, limits)), 47);
  assert.equal(averageHeartRateLoad(3600, 150, { maxHeartRate: null, restHeartRate: 50 }), null);
  const settings = { ...limits, sports: {} };
  const without = loadHistory([entry()], settings, "UTC", "2026-10-03");
  const otherLoads = [{ day: "2026-09-01", load: 50 }, { day: "2026-10-02", load: 50 }];
  const withOthers = loadHistory([entry()], { ...settings, otherLoads }, "UTC", "2026-10-03");
  assert.equal(withOthers.length, without.length);
  assert.equal(withOthers[1].load, 50);
  assert.ok(withOthers[1].fatigue > without[1].fatigue);
});
