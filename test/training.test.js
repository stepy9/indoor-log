import assert from "node:assert/strict";
import test from "node:test";
import { routeVideo } from "../src/kinomap-videos.js";
import { comeback, healthDays, healthSpells, weekRecap, periodSummary, kinomapIdFrom, kinomapVideoIdFrom, kinomapVideoLink, withAddedWorkouts, adherenceShare, dayStreak, defaultKinomapWorkouts, ftpFromTest, workoutFromName, fatigueByFeel, pickWorkouts, recentlyUnwell, routeSuggestions, setExcuse, workoutSuggestions, effortsInName, weekScore, lastMondays, logPlan, longestMinutesByWeek, plannedDay, scoreWorkout, timeInRange, testPart, planForName, defaultKinomapPlans, segmentsFromSteps, stepsFromSegments, stepsFromCreator, weekAdherence, zoneTwoTrend } from "../src/training.js";

const plan = {
  usual: { minutes: 13 },
  long: { minutes: 25 },
  minimal: { minutes: 10 },
  steadyHeartRate: [127, 141],
  intervals: { repeats: 6, minutes: 2, rest: 2, watts: [100, 110] },
};

test("the plan's log keeps the days gone by as planned and follows the plan from today on", () => {
  const before = { "2026-11-16": plannedDay("usual", plan), "2026-11-18": plannedDay("long", plan), "2026-01-01": plannedDay("usual", plan) };
  const log = logPlan(before, [{ day: "2026-11-18", type: "usual" }, { day: "2026-11-19", type: "intervals" }], plan, "2026-11-18");
  assert.equal(log["2026-11-16"].type, "usual");
  assert.equal(log["2026-11-18"].type, "usual");
  assert.equal(log["2026-11-19"].type, "intervals");
  // Older than half a year: kept, so a past period's scores stay.
  assert.equal(log["2026-01-01"].type, "usual");
  // Today already ridden, so not in the plan's days: kept as it was planned.
  assert.equal(logPlan(before, [{ day: "2026-11-19", type: "usual" }], plan, "2026-11-18")["2026-11-18"].type, "long");
});

test("a steady workout scores its time in zone 2, its length against the plan and the heart's drift", () => {
  const planned = plannedDay("long", plan);
  const good = scoreWorkout({ minutes: 25, kind: "steady", heart: { inside: 1200, below: 60, above: 60 }, drift: 3, laps: [] }, planned);
  assert.equal(good.as, "long");
  assert.ok(good.score >= 90, String(good.score));
  assert.equal(good.swapped, false);
  // Too short, above zone 2 half the time, drifting: low.
  const poor = scoreWorkout({ minutes: 12, kind: "steady", heart: { inside: 300, below: 0, above: 300 }, drift: 12, laps: [] }, planned);
  assert.ok(poor.score < 50, String(poor.score));
  assert.deepEqual(poor.parts.map((item) => item.key), ["zone", "time", "drift"]);
  // Without a heart rate: the length alone.
  assert.equal(scoreWorkout({ minutes: 25, kind: "steady", heart: null, drift: null, laps: [] }, planned).score, 100);
});

test("the least workout ridden easy on a usual day is a full score, not a short usual one", () => {
  const result = scoreWorkout({ minutes: 10, kind: "steady", heart: { inside: 200, below: 300, above: 0 }, drift: null, laps: [] }, plannedDay("usual", plan));
  assert.equal(result.as, "minimal");
  assert.equal(result.score, 100);
  assert.equal(result.swapped, false);
});

test("intervals score the repeats done, the work at the power and the easy rests", () => {
  const laps = [{ seconds: 300, power: 70 }];
  for (let index = 0; index < 6; index += 1) laps.push({ seconds: 120, power: index < 5 ? 105 : 90 }, { seconds: 120, power: 60 });
  const result = scoreWorkout({ minutes: 30, kind: "intervals", heart: null, drift: null, laps }, plannedDay("intervals", plan));
  assert.equal(result.as, "intervals");
  const parts = Object.fromEntries(result.parts.map((item) => [item.key, item]));
  assert.equal(parts.repeats.done, 6);
  assert.equal(parts.power.hit, 5);
  assert.equal(parts.rest.share, 1);
  assert.ok(result.score >= 90 && result.score < 100, String(result.score));
  // Ridden on a day planned as usual: scored as intervals, marked swapped.
  assert.equal(scoreWorkout({ minutes: 30, kind: "intervals", heart: null, drift: null, laps }, plannedDay("usual", plan)).swapped, true);
});

test("an FTP test scores how even it went and whether it lasted", () => {
  const even = scoreWorkout({ minutes: 45, kind: "intervals", ftpTest: true, testMinutes: 20, testHalves: [120, 118], laps: [] }, plannedDay("ftpTest", plan));
  assert.equal(even.as, "ftpTest");
  assert.equal(even.score, 100);
  const faded = scoreWorkout({ minutes: 45, kind: "intervals", ftpTest: true, testMinutes: 20, testHalves: [140, 112], laps: [] }, plannedDay("ftpTest", plan));
  assert.ok(faded.score <= 40, String(faded.score));
});

test("without a plan for the day the workout is scored by the current targets, marked approximate", () => {
  const result = scoreWorkout({ minutes: 13, kind: "steady", heart: { inside: 600, below: 0, above: 0 }, drift: null, laps: [] }, null, plannedDay(null, plan));
  assert.equal(result.approx, true);
  assert.equal(result.score, 100);
  assert.equal(scoreWorkout({ minutes: 13, kind: "steady", heart: null, drift: null, laps: [] }, null), null);
});

test("a week's adherence counts the planned days ridden, the longer and interval workouts and the score", () => {
  const log = {
    "2026-11-16": plannedDay("usual", plan),
    "2026-11-17": plannedDay("intervals", plan),
    "2026-11-18": plannedDay("usual", plan),
    "2026-11-19": plannedDay("long", plan),
    "2026-11-20": plannedDay("usual", plan),
  };
  const workouts = [
    { day: "2026-11-16", minutes: 13, kind: "steady", score: 90 },
    { day: "2026-11-17", minutes: 30, kind: "intervals", score: 80 },
    { day: "2026-11-19", minutes: 24, kind: "steady", score: 100 },
  ];
  const week = weekAdherence(log, workouts, "2026-11-16", "2026-11-19");
  // Wednesday gone by unridden counts; Thursday, today, is ridden.
  assert.equal(week.planned, 4);
  assert.equal(week.ridden, 3);
  assert.deepEqual(week.long, [1, 1]);
  assert.deepEqual(week.intervals, [1, 1]);
  assert.equal(week.score, 90);
  assert.equal(adherenceShare([week, { planned: 4, ridden: 4 }]), 88);
  assert.equal(adherenceShare([]), null);
  // Today still to ride: not counted against the week.
  assert.equal(weekAdherence(log, workouts.slice(0, 2), "2026-11-16", "2026-11-19").planned, 3);
});

test("the streak counts days in a row up to today, or yesterday while today is still to ride", () => {
  assert.deepEqual(dayStreak(["2026-11-16", "2026-11-17", "2026-11-18"], "2026-11-18"), { days: 3, today: true });
  assert.deepEqual(dayStreak(["2026-11-16", "2026-11-17"], "2026-11-18"), { days: 2, today: false });
  assert.deepEqual(dayStreak(["2026-11-15"], "2026-11-18"), { days: 0, today: false });
  assert.deepEqual(lastMondays("2026-11-18", 3), ["2026-11-02", "2026-11-09", "2026-11-16"]);
});

test("intervals of another shape than the plan's, on a day without a plan kept, are not scored", () => {
  const laps = [{ seconds: 600, power: 90 }, { seconds: 30, power: 120 }, { seconds: 30, power: 60 }];
  assert.equal(scoreWorkout({ minutes: 12, kind: "intervals", heart: null, drift: null, laps }, null, plannedDay(null, plan)), null);
  // Planned that day: scored, and the efforts missed count.
  assert.equal(scoreWorkout({ minutes: 12, kind: "intervals", heart: null, drift: null, laps }, plannedDay("intervals", plan)).parts[0].done, 0);
});

test("the longest workouts by week, in minutes", () => {
  const list = longestMinutesByWeek([{ day: "2026-11-10", minutes: 14.6, kind: "steady" }, { day: "2026-11-12", minutes: 30, kind: "intervals" }, { day: "2026-11-17", minutes: 20.2, kind: "steady" }], "2026-11-18", 3);
  assert.deepEqual(list.map((week) => week.minutes), [0, 15, 20]);
});

test("the zone 2 power's trend is the watts gained per four weeks, from four points over two weeks", () => {
  const points = [["2026-10-20", 80], ["2026-10-27", 82], ["2026-11-03", 84], ["2026-11-10", 86]].map(([day, watts]) => ({ day, watts }));
  assert.equal(zoneTwoTrend(points).perFourWeeks, 8);
  assert.equal(zoneTwoTrend(points.slice(0, 3)).perFourWeeks, null);
});

test("three workouts in a row felt harder than usual at a usual heart rate tell of fatigue", () => {
  const usual = ["2026-11-01", "2026-11-03", "2026-11-05", "2026-11-07"].map((day) => ({ day, rpe: 3, feel: 50, avgHeartRate: 132 }));
  const hard = ["2026-11-14", "2026-11-15", "2026-11-16"].map((day) => ({ day, rpe: 6, feel: 50, avgHeartRate: 131 }));
  assert.deepEqual(fatigueByFeel([...usual, ...hard], "2026-11-17"), { days: 3, rpe: 6, usualRpe: 3 });
  // Harder, but at a higher heart rate: ridden harder, not tired.
  assert.equal(fatigueByFeel([...usual, ...hard.map((workout) => ({ ...workout, avgHeartRate: 145 }))], "2026-11-17"), null);
  assert.equal(fatigueByFeel(usual, "2026-11-17"), null);
});

test("a week's score weighs the plan kept and the workouts' average", () => {
  assert.equal(weekScore({ planned: 7, ridden: 7, long: [2, 2], intervals: [1, 1], score: 90 }), 97);
  // Two days missed, one longer workout of two: lower.
  assert.equal(weekScore({ planned: 7, ridden: 5, long: [1, 2], intervals: [1, 1], score: 90 }), 78);
  // Without planned days: no score, though its workouts have theirs.
  assert.equal(weekScore({ planned: 0, ridden: 0, long: [0, 0], intervals: [0, 0], score: 71 }), null);
  assert.equal(weekScore({ planned: 0, ridden: 0, long: [0, 0], intervals: [0, 0], score: null }), null);
});

test("an excused day leaves the week's plan and keeps the streak, illness holds the plan", () => {
  const log = { "2026-11-16": plannedDay("usual", plan), "2026-11-17": plannedDay("usual", plan), "2026-11-18": plannedDay("usual", plan) };
  const excuses = setExcuse({}, "2026-11-17", "2026-11-18", { reason: "illness", note: "chřipka" });
  assert.deepEqual(Object.keys(excuses), ["2026-11-17", "2026-11-18"]);
  assert.equal(excuses["2026-11-17"].note, "chřipka");
  const week = weekAdherence(log, [{ day: "2026-11-16", minutes: 13, kind: "steady", score: 90 }], "2026-11-16", "2026-11-19", excuses);
  assert.equal(week.planned, 1);
  assert.equal(week.ridden, 1);
  assert.equal(week.excused, 2);
  // Ridden on the 14th to 16th, ill on the 17th and 18th: three days, unbroken.
  assert.deepEqual(dayStreak(["2026-11-14", "2026-11-15", "2026-11-16"], "2026-11-19", excuses), { days: 3, today: false });
  assert.equal(recentlyUnwell(excuses, "2026-11-19"), true);
  assert.equal(recentlyUnwell(setExcuse({}, "2026-11-17", null, { reason: "travel" }), "2026-11-19"), false);
  assert.deepEqual(setExcuse(excuses, "2026-11-17", "2026-11-18", null), {});
});

test("routes that fit the planned distance come ridden longest ago first, the nearest when none fits", () => {
  const rides = [
    { name: "Lake A", km: 4.6, day: "2026-11-10", kind: "steady" },
    { name: "Lake B", km: 4.8, day: "2026-10-20", kind: "steady" },
    { name: "Lake B", km: 4.8, day: "2026-10-01", kind: "steady" },
    { name: "River C", km: 2.4, day: "2026-11-01", kind: "steady" },
    { name: "Drill", km: 4.7, day: "2026-09-01", kind: "intervals" },
  ];
  assert.deepEqual(routeSuggestions(rides, [4.5, 4.9]).map((route) => [route.name, route.last]), [["Lake B", "2026-10-20"], ["Lake A", "2026-11-10"]]);
  assert.deepEqual(routeSuggestions(rides, [3, 3.3]).map((route) => route.name), ["River C", "Lake A"]);
});

test("the creator's workouts are offered for the FTP tests by name and for intervals by kind", () => {
  const rides = [
    { name: "FTP test 5 min", day: "2026-11-18", kind: "intervals" },
    { name: "FTP test 20 min", day: "2026-11-21", kind: "intervals" },
    { name: "6x2 min", day: "2026-11-05", kind: "intervals" },
    { name: "8x1 min", day: "2026-10-28", kind: "intervals" },
    { name: "Lake A", day: "2026-11-10", kind: "steady" },
  ];
  assert.deepEqual(workoutSuggestions(rides, "ftpTestShort").map((item) => item.name), ["FTP test 5 min"]);
  assert.deepEqual(workoutSuggestions(rides, "ftpTest").map((item) => item.name), ["FTP test 20 min"]);
  assert.deepEqual(workoutSuggestions(rides, "intervals").map((item) => item.name), ["8x1 min", "6x2 min"]);
  assert.deepEqual(workoutSuggestions(rides, "usual"), []);
});

test("the interval workout whose name tells the planned efforts comes first", () => {
  const rides = [
    { name: "Intervaly 4x2 min", day: "2026-10-01", kind: "intervals" },
    { name: "Intervaly 6× 2 min", day: "2026-11-10", kind: "intervals" },
    { name: "Krátké 8x1 min", day: "2026-09-01", kind: "intervals" },
  ];
  const list = workoutSuggestions(rides, "intervals", 3, { repeats: 6, minutes: 2 });
  assert.deepEqual(list.map((item) => item.name), ["Intervaly 6× 2 min", "Intervaly 4x2 min", "Krátké 8x1 min"]);
  assert.equal(list[0].exact, true);
  assert.deepEqual(effortsInName("Tempo 2 x 10 min"), { repeats: 2, minutes: 10 });
  assert.equal(effortsInName("Lake A"), null);
});

test("the plan's Kinomap workouts are picked from their names", () => {
  const picked = pickWorkouts(defaultKinomapWorkouts.rowing, { repeats: 6, minutes: 2 });
  assert.equal(picked.intervals, "Intervaly 6x2 min");
  assert.equal(picked.ftpTestShort, "FTP test 5 min");
  assert.equal(picked.ftpTest, "FTP test 20 min");
  assert.equal(picked.minimal, "Minimální jízda 10 min");
  assert.deepEqual(picked.extras, ["Pyramida 1-2-3-2-1 min", "Progrese 30 min", "Technika tempo záběrů 20 min", "Síla záběru 20 min", "Síla záběru 30 min"]);
  // Nine efforts planned and none made for them: none, and what to make.
  const missing = pickWorkouts(defaultKinomapWorkouts.rowing, { repeats: 9, minutes: 2 });
  assert.equal(missing.intervals, null);
  assert.equal(missing.wanted, "9x2 min");
  assert.deepEqual(pickWorkouts([], null), { intervals: null, ftpTestShort: null, ftpTest: null, minimal: null, extras: [], pyramid: null, progression: null, technique: null, drive: null, wanted: null });
});

test("the FTP from the latest 20-minute test after the one typed is 95 % of its best 20 minutes", () => {
  const tests = [{ day: "2026-10-01", best20: 110 }, { day: "2026-11-21", best20: 124.4 }, { day: "2026-11-22", best20: null }];
  assert.deepEqual(ftpFromTest(tests, "2026-11-01"), { day: "2026-11-21", best20: 124, ftp: 118 });
  assert.equal(ftpFromTest(tests, "2026-11-21"), null);
  assert.equal(ftpFromTest([], null), null);
});

test("the extras are known by name and scored by their own measure", () => {
  assert.deepEqual(workoutFromName("Pyramida 1-2-3-2-1 min"), { kind: "extra", extra: "pyramid", minutes: 1 });
  assert.deepEqual(workoutFromName("Progrese 30 min"), { kind: "extra", extra: "progression", minutes: 30 });
  assert.equal(workoutFromName("Technika tempo záběrů 20 min").extra, "technique");
  const picked = pickWorkouts(defaultKinomapWorkouts.rowing, null);
  assert.deepEqual([picked.pyramid, picked.progression, picked.technique], ["Pyramida 1-2-3-2-1 min", "Progrese 30 min", "Technika tempo záběrů 20 min"]);
  // A pyramid on an interval day: five efforts of 1 to 3 minutes, no swap.
  const laps = [{ seconds: 600, power: 70 }, ...[1, 2, 3, 2, 1].flatMap((minutes) => [{ seconds: minutes * 60, power: 105 }, { seconds: minutes * 60, power: 60 }])];
  const pyramid = scoreWorkout({ minutes: 32, kind: "intervals", extra: "pyramid", heart: null, drift: null, laps }, plannedDay("intervals", plan));
  assert.equal(pyramid.as, "pyramid");
  assert.equal(pyramid.parts[0].done, 5);
  assert.equal(pyramid.swapped, false);
  // A progression on a long day: by its own 30 minutes, its build left out, no drift, no swap.
  const progression = scoreWorkout({ minutes: 33, kind: "steady", extra: "progression", extraMinutes: 30, heart: { inside: 1200, below: 0, above: 0 }, drift: 12, laps: [] }, plannedDay("long", plan));
  assert.equal(progression.as, "progression");
  assert.equal(progression.score, 100);
  assert.equal(progression.swapped, false);
});

test("an FTP test with laps by distance only is found by its minutes at the most power", () => {
  // 30 minutes at 90 W with 5 minutes at 140 W from the 18th, a little stronger in their second half; laps of 500 m.
  const seconds = Array.from({ length: 1800 }, (_, index) => index + 1);
  const power = seconds.map((second) => (second > 1080 && second <= 1380 ? (second <= 1230 ? 138 : 142) : 90));
  const laps = Array.from({ length: 12 }, (_, index) => ({ timerSeconds: 150, avgPower: 95, startMs: index * 150_000, endMs: (index + 1) * 150_000 }));
  const entry = { name: "Kinomap - FTP test 5 min", startMs: 0, laps, records: { seconds, power } };
  for (const minutes of [5, null]) {
    const part = testPart(entry, minutes);
    assert.equal(part.minutes, 5);
    assert.deepEqual(part.halves, [138, 142]);
  }
});

test("a saved workout is found by its name, with or without Kinomap's prefix", () => {
  const plans = { "FTP test 5 min": defaultKinomapPlans.rowing["FTP test 5 min"], Empty: [] };
  assert.equal(planForName(plans, "Kinomap - FTP test 5 min").name, "FTP test 5 min");
  assert.equal(planForName(plans, "ftp TEST 5 min").steps.length, 9);
  assert.equal(planForName(plans, "FTP test 20 min"), null);
  assert.equal(planForName(plans, "Empty"), null);
  assert.equal(planForName(null, "FTP test 5 min"), null);
});

test("the FTP test's steps follow one another: warm-up, three strides, the test and the cool-down", () => {
  const segments = segmentsFromSteps(defaultKinomapPlans.rowing["FTP test 5 min"], 1000);
  assert.deepEqual(segments.map((segment) => (segment.startMs - 1000) / 1000), [0, 600, 630, 690, 720, 780, 810, 1080, 1380]);
  assert.deepEqual(segments.map((segment) => segment.intensity), ["warmup", "active", "recovery", "active", "recovery", "active", "recovery", "active", "cooldown"]);
  assert.deepEqual([segments[7].resistancePercent, segments[7].targetType, segments[7].target], [44, "cadence", 27]);
  assert.deepEqual(stepsFromSegments(segments, 1860), defaultKinomapPlans.rowing["FTP test 5 min"]);
});

test("a workout from Kinomap Creator gets its types by the resistance", () => {
  const json = { data: { intervals: [{ order: 2, time: 30, value: 44 }, { order: 1, time: 600, value: 37 }, { order: 3, time: 60, value: 30 }, { order: 4, time: 480, value: 37, optimal_cadence: 20 }] } };
  const steps = stepsFromCreator(json);
  assert.deepEqual(steps.map((item) => [item.seconds, item.percent, item.intensity]), [[600, 37, "warmup"], [30, 44, "active"], [60, 30, "recovery"], [480, 37, "cooldown"]]);
  assert.deepEqual([steps[3].targetType, steps[3].target], ["cadence", 20]);
  assert.equal(stepsFromCreator({ data: {} }), null);
});

test("the time in a range leaves out the warm-up and dropouts and comes as shares", () => {
  const seconds = Array.from({ length: 400 }, (_, index) => index);
  const values = seconds.map((second) => (second < 100 ? 0 : second < 200 ? 120 : second < 350 ? 135 : 150));
  const shares = timeInRange(seconds, values, [128, 142], 50);
  assert.deepEqual(shares, { below: 100 / 300, inside: 150 / 300, above: 50 / 300 });
  assert.equal(timeInRange(seconds.slice(0, 40), values.slice(0, 40), [128, 142]), null);
  assert.equal(plannedDay("usual", { ...plan, cadence: [20, 24], startWatts: 95 }).cadence[1], 24);
});

test("withAddedWorkouts puts the interval workouts made since into a saved list, before its first intervals", () => {
  const { names, plans, notes } = withAddedWorkouts("rowing", ["FTP test 5 min", "Intervaly 4x2 min", "Moje"], { "Intervaly 3x2 min": [{ seconds: 1 }] }, {});
  assert.deepEqual(names, ["FTP test 5 min", "Intervaly 2x2 min", "Intervaly 3x2 min", "Intervaly 4x2 min", "Moje", "Síla záběru 20 min", "Síla záběru 30 min"]);
  assert.equal(plans["Intervaly 2x2 min"].filter((step) => step.intensity === "active").length, 2);
  assert.deepEqual(plans["Intervaly 3x2 min"], [{ seconds: 1 }]);
  assert.match(notes["Intervaly 3x2 min"], /3 × 2 min/);
  assert.equal(plans["Síla záběru 30 min"].filter((step) => step.intensity === "active").length, 5);
  assert.match(notes["Síla záběru 30 min"], /95 W/);
  assert.equal(plans["Síla záběru 20 min"].reduce((sum, step) => sum + step.seconds, 0), 20 * 60);
  const full = ["Intervaly 2x2 min", "Intervaly 3x2 min", "Síla záběru 20 min", "Síla záběru 30 min"];
  assert.equal(withAddedWorkouts("rowing", full, {}, {}).names, full);
});

test("kinomapIdFrom reads a Kinomap workout's id from the id, its page or the creator's link", () => {
  assert.equal(kinomapIdFrom("86983"), "86983");
  assert.equal(kinomapIdFrom(" https://www.kinomap.com/en-us/browse/workout/86983 "), "86983");
  assert.equal(kinomapIdFrom("https://creator.kinomap.com/workout/create/88444"), "88444");
  assert.equal(kinomapIdFrom(""), "");
  assert.equal(kinomapIdFrom("https://example.com/workout/1"), null);
});

test("routeSuggestions keeps each route's latest ride known in Kinomap", () => {
  const rides = [
    { name: "Tahiti", km: 2.5, day: "2026-11-01", kind: "steady", activity: "1" },
    { name: "Tahiti", km: 2.5, day: "2026-11-29", kind: "steady", activity: "27147357" },
    { name: "Tahiti", km: 2.5, day: "2026-11-30", kind: "steady", activity: null },
  ];
  assert.equal(routeSuggestions(rides, [2, 3])[0].activity, "27147357");
});

test("kinomapVideoIdFrom reads a video's id from the id or its page", () => {
  assert.equal(kinomapVideoIdFrom("https://www.kinomap.com/en-us/browse/watch/889418"), "889418");
  assert.equal(kinomapVideoIdFrom("889418"), "889418");
  assert.equal(kinomapVideoIdFrom(""), "");
  assert.equal(kinomapVideoIdFrom("https://www.kinomap.com/en-us/browse/workout/86983"), "workout/86983");
  assert.equal(kinomapVideoIdFrom("https://example.com/watch/1"), null);
});

test("a coaching video's link keeps its path", () => {
  assert.equal(kinomapVideoIdFrom("https://www.kinomap.com/en-us/browse/coaching/906"), "coaching/906");
  assert.equal(kinomapVideoLink("coaching/906"), "https://www.kinomap.com/en-us/browse/coaching/906");
  assert.equal(kinomapVideoLink("889418"), "https://www.kinomap.com/en-us/browse/watch/889418");
});

test("routeVideo finds a route by its letters and digits, a video kept by hand first", () => {
  assert.equal(routeVideo("Tahiti Ocean - North coast"), "889418");
  assert.equal(routeVideo("Still As A Mirror Stockholm Winter Paddling (4_4)"), routeVideo("Still As A Mirror Stockholm Winter Paddling (4/4)"));
  assert.equal(routeVideo("Beginner Build Me Up - 20 minute workout"), "coaching/906");
  assert.equal(routeVideo("Tahiti Ocean - North coast", { "Tahiti Ocean - North coast": "1" }), "1");
  assert.equal(routeVideo("Nowhere"), null);
});

test("periodSummary sums a period up to today or its end, by week too", () => {
  const rides = [
    { day: "2026-12-06", km: 9, score: 10 },
    { day: "2026-12-07", km: 2.5, score: 80 },
    { day: "2026-12-09", km: 3, score: 90 },
    { day: "2026-12-15", km: 2.5, score: null },
    { day: "2027-04-02", km: 4, score: 70 },
  ];
  const log = { "2026-12-07": { type: "usual" }, "2026-12-08": { type: "usual" }, "2026-12-09": { type: "long" }, "2026-12-10": { type: "off" }, "2026-12-11": { type: "usual" } };
  const sum = periodSummary({ start: "2026-12-07", end: "2027-03-31" }, rides, log, "2026-12-16", { "2026-12-11": { reason: "sick" } });
  assert.deepEqual([sum.km, sum.rides, sum.planned, sum.done, sum.score], [8, 3, 3, 2, 85]);
  assert.deepEqual(sum.weeks.map((week) => [week.monday, week.km, week.rides]), [["2026-12-07", 5.5, 2], ["2026-12-14", 2.5, 1]]);
  assert.equal(periodSummary({ start: "2026-12-07", end: "2027-03-31" }, rides, log, "2027-05-01").to, "2027-03-31");
});

test("weekRecap: the plan kept, the rides, the best and the mat over a week", () => {
  const rides = [
    { day: "2026-11-23", meters: 10000, seconds: 3000, score: 80 },
    { day: "2026-11-25", meters: 5500, seconds: 1800, score: 92 },
    { day: "2026-11-30", meters: 9000, seconds: 2700, score: 99 },
  ];
  const planned = { "2026-11-23": { type: "usual" }, "2026-11-25": { type: "intervals" }, "2026-11-28": { type: "long" } };
  const mat = { "2026-11-24": [{ minutes: 15 }], "2026-11-29": [{ minutes: 10 }, { minutes: 5 }] };
  assert.deepEqual(weekRecap("2026-11-23", rides, planned, mat), { planned: 3, kept: 2, km: 15.5, minutes: 80, rides: 2, best: { day: "2026-11-25", score: 92 }, matSets: 3, matMinutes: 30, feel: null });
  assert.equal(weekRecap("2026-11-23", rides, planned, mat, { "2026-11-23": 4, "2026-11-24": 2, "2026-11-26": 0, "2026-11-30": 1 }).feel, 3);
  assert.deepEqual(weekRecap("2026-12-07", rides), { planned: 0, kept: 0, km: 0, minutes: 0, rides: 0, best: null, matSets: 0, matMinutes: 0, feel: null });
});

test("a day eased (illness, a poor feel) counts riding under zone 2 whole and tells why", () => {
  const plan = { usual: { minutes: 13 }, steadyHeartRate: [129, 141] };
  const facts = { minutes: 12, kind: "steady", heart: { inside: 0, below: 540, above: 0 }, drift: null, laps: [] };
  const plain = scoreWorkout(facts, plannedDay("usual", plan));
  const eased = scoreWorkout(facts, plannedDay("usual", plan), null, { reason: "illness" });
  assert.equal(plain.parts.find((part) => part.key === "zone").share, 0.5);
  assert.equal(eased.parts.find((part) => part.key === "zone").share, 1);
  assert.deepEqual(eased.eased, { reason: "illness" });
  assert.ok(eased.score > plain.score);
});

test("comeback: the volume over half the days without a workout, the intensity after a week at least", () => {
  // Ill for 14 days, ridden on the first six: eight idle days.
  const ill = setExcuse({}, "2026-11-30", "2026-12-13", { reason: "illness" });
  const ridden = ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-14"];
  assert.equal(comeback(ill, "2026-12-13", ridden), null);
  assert.equal(comeback(ill, "2026-12-14", ridden).share, 0.5);
  assert.deepEqual(comeback(ill, "2026-12-16", ridden), { from: "2026-11-30", to: "2026-12-13", idle: 8, day: 3, days: 4, easyDays: 7, share: 0.75, full: "2026-12-18", hard: "2026-12-21" });
  assert.equal(comeback(ill, "2026-12-17", ridden).share, 0.88);
  assert.equal(comeback(ill, "2026-12-18", ridden).share, 1);
  assert.equal(comeback(ill, "2026-12-20", ridden).share, 1);
  assert.equal(comeback(ill, "2026-12-21", ridden), null);
  // A month without a workout: two weeks at most.
  const month = comeback(setExcuse({}, "2026-11-01", "2026-11-30", { reason: "illness" }), "2026-12-01");
  assert.deepEqual([month.idle, month.days, month.easyDays], [30, 14, 14]);
  // A day's illness: three days; a gap of a day joins two spells.
  const short = setExcuse({}, "2026-12-06", null, { reason: "injury" });
  assert.equal(comeback(short, "2026-12-07").days, 3);
  assert.equal(comeback({ ...short, "2026-12-08": { reason: "illness" } }, "2026-12-09").idle, 3);
  assert.equal(comeback(setExcuse({}, "2026-12-06", null, { reason: "work" }), "2026-12-07"), null);
});

test("a week's days lost to illness and injury, up to today and without the other reasons", () => {
  let excuses = setExcuse({}, "2026-12-06", "2026-12-11", { reason: "illness" });
  excuses = setExcuse(excuses, "2026-12-12", null, { reason: "injury" });
  excuses = setExcuse(excuses, "2026-12-13", null, { reason: "work" });
  assert.deepEqual(healthDays(excuses, "2026-12-07", "2026-12-17"), { illness: 5, injury: 1, total: 6 });
  assert.deepEqual(healthDays(excuses, "2026-12-07", "2026-12-08"), { illness: 2, injury: 0, total: 2 });
  assert.deepEqual(healthDays(undefined, "2026-12-07", "2026-12-17"), { illness: 0, injury: 0, total: 0 });
});

test("spells of illness and injury, split by a gap, by the reason and by the range", () => {
  let excuses = setExcuse({}, "2026-11-29", "2026-12-02", { reason: "illness" });
  excuses = setExcuse(excuses, "2026-12-03", null, { reason: "injury" });
  excuses = setExcuse(excuses, "2026-12-04", null, { reason: "work" });
  excuses = setExcuse(excuses, "2026-12-05", "2026-12-09", { reason: "illness" });
  assert.deepEqual(healthSpells(excuses, "2026-11-30", "2026-12-07"), [
    { reason: "illness", from: "2026-11-30", to: "2026-12-02" },
    { reason: "injury", from: "2026-12-03", to: "2026-12-03" },
    { reason: "illness", from: "2026-12-05", to: "2026-12-07" },
  ]);
  assert.deepEqual(healthSpells(undefined, "2026-11-30", "2026-12-07"), []);
});

test("a drive workout is known by its name, picked by the usual length and scored by its efforts' power per stroke", () => {
  assert.equal(workoutFromName("Síla záběru 20 min").extra, "drive");
  const names = ["Síla záběru 30 min", "Síla záběru 20 min"];
  assert.equal(pickWorkouts(names, null, 13).drive, "Síla záběru 20 min");
  assert.equal(pickWorkouts(names, null, 25).drive, "Síla záběru 30 min");
  // Four efforts at 19 strokes: three at 95 W or more (5 W per stroke), one at 85 W.
  const laps = [{ seconds: 180, power: 80, cadence: 22, intensity: "warmup" },
    ...[100, 96, 85, 95].flatMap((power) => [{ seconds: 120, power, cadence: 19, intensity: "active" }, { seconds: 120, power: 60, cadence: 20, intensity: "recovery" }])];
  const scored = scoreWorkout({ minutes: 20, kind: "intervals", extra: "drive", driveRepeats: 4, heart: null, drift: null, laps }, { type: "drive", drive: { wattsPerStroke: 5 } });
  assert.equal(scored.as, "drive");
  assert.equal(scored.swapped, false);
  assert.deepEqual(scored.parts.map((part) => [part.key, part.share]), [["repeats", 1], ["push", 0.75]]);
  assert.equal(scored.score, 88);
});

test("a steady workout's start is told against the power to start at, not scored", () => {
  const facts = { minutes: 13, kind: "steady", heart: { inside: 600, below: 0, above: 0 }, drift: null, laps: [] };
  const planned = { type: "usual", usualMinutes: 13, heart: [129, 143], watts: 85 };
  const even = scoreWorkout({ ...facts, startPower: 86 }, planned);
  const fast = scoreWorkout({ ...facts, startPower: 108 }, planned);
  assert.deepEqual(fast.parts.find((part) => part.key === "start"), { key: "start", share: 0, power: 108, watts: 85, info: true });
  assert.equal(even.parts.find((part) => part.key === "start").share, 1);
  // Told only: the score is the same.
  assert.equal(fast.score, even.score);
  assert.equal(scoreWorkout(facts, planned).parts.some((part) => part.key === "start"), false);
});

test("timeAboveCap counts the time over the cap, when it was first crossed and the stretches", async () => {
  const { timeAboveCap } = await import("../src/training.js");
  const seconds = [0, 1, 2, 3, 4, 5, 30, 31, 32];
  const hr = [130, 140, 145, 146, 140, 140, 150, 151, 140];
  const over = timeAboveCap(seconds, hr, 143);
  assert.equal(over.first, 1);
  assert.equal(over.seconds, 2 + 10 + 1);
  assert.deepEqual(over.spans, [[1, 31]]);
  assert.equal(timeAboveCap(seconds, hr, null), null);
});
