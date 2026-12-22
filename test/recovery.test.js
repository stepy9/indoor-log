import assert from "node:assert/strict";
import test from "node:test";
import { afterWorkout, exerciseCatalog as exerciseCatalogOf, exercises, restSeconds, steps, stretchStillOpen, switchSeconds } from "../src/recovery.js";

test("afterWorkout picks the set by the benefit and the length", () => {
  assert.equal(afterWorkout({ benefit: "recovery", seconds: 3600 }).set, "easy");
  assert.equal(afterWorkout({ benefit: "base", seconds: 20 * 60 }).set, "easy");
  assert.equal(afterWorkout({ benefit: "base", seconds: 60 * 60 }).set, "long");
  assert.equal(afterWorkout({ benefit: null, seconds: 50 * 60 }).set, "long");
  const hard = afterWorkout({ benefit: "vo2max", seconds: 30 * 60 });
  assert.equal(hard.set, "hard");
  assert.equal(hard.cooldown, true);
});

test("afterWorkout's sets take a few minutes and name known exercises", () => {
  for (const benefit of ["recovery", "base", "threshold"]) {
    const plan = afterWorkout({ benefit, seconds: 3600 });
    assert.ok(plan.minutes >= 3 && plan.minutes <= 12, `${benefit}: ${plan.minutes}`);
    for (const id of plan.exercises) assert.ok(exercises[id], id);
  }
});

test("steps rest before each exercise and between its sides", () => {
  assert.deepEqual(steps(["catCow", "hamstring"]), [
    { type: "rest", seconds: restSeconds, next: "catCow" },
    { type: "work", id: "catCow", side: null, seconds: 60 },
    { type: "rest", seconds: restSeconds, next: "hamstring" },
    { type: "work", id: "hamstring", side: 1, seconds: 30 },
    { type: "rest", seconds: switchSeconds, next: "hamstring" },
    { type: "work", id: "hamstring", side: 2, seconds: 30 },
  ]);
});

test("each figure's poses have the same parts, so they animate", () => {
  for (const [id, { poses, focus = [] }] of Object.entries(exercises)) {
    if (!poses) continue;
    const [a, b] = poses;
    // A figure drawn as a body: the same joints in each pose.
    if (a.body) {
      assert.deepEqual(Object.keys(b.body).sort(), Object.keys(a.body).sort(), id);
      continue;
    }
    assert.equal(a.arms.length, b.arms.length, id);
    assert.equal(a.legs.length, b.legs.length, id);
    a.legs.forEach((leg, index) => assert.equal(leg.length, b.legs[index].length, id));
    a.arms.forEach((arm, index) => assert.equal(arm.length, b.arms[index].length, id));
    for (const name of focus) {
      const [, kind, index] = name.match(/^(arm|leg|thigh)(\d+)$/) ?? [null, "trunk"];
      if (kind !== "trunk") assert.ok((kind === "arm" ? a.arms : a.legs)[index], `${id}: ${name}`);
    }
  }
});

test("warmupBefore gives the full set before a hard day and the short one before a steady row", async () => {
  const { warmupBefore, warmupRest } = await import("../src/recovery.js");
  const hard = warmupBefore("intervals");
  assert.equal(hard.set, "full");
  assert.equal(hard.onRower, 5);
  assert.equal(warmupBefore("goal").set, "full");
  const easy = warmupBefore("usual");
  assert.equal(easy.set, "short");
  assert.equal(easy.onRower, 0);
  for (const plan of [hard, easy]) {
    assert.ok(plan.minutes >= 1 && plan.minutes <= 6, String(plan.minutes));
    for (const id of plan.exercises) assert.ok(exercises[id], id);
  }
  // The warm-up's pauses are short and an exercise takes the set's own time.
  const list = steps(["catCow"], { rest: warmupRest, seconds: { catCow: 30 } });
  assert.deepEqual(list, [{ type: "rest", seconds: warmupRest, next: "catCow" }, { type: "work", id: "catCow", side: null, seconds: 30 }]);
});

test("exerciseCatalog lists every exercise once per group with the sets it is in", async () => {
  const { exerciseCatalog } = await import("../src/recovery.js");
  const { warmup, stretch } = exerciseCatalog();
  assert.deepEqual(warmup.map((item) => item.id), ["catCow", "bridge", "armSwings", "hipHinge", "squat", "legSwings"]);
  assert.deepEqual(warmup.find((item) => item.id === "catCow").sets, ["short", "full"]);
  assert.equal(stretch.length, 12);
  assert.deepEqual(stretch.find((item) => item.id === "chest").sets, ["hard"]);
  assert.equal(new Set([...warmup, ...stretch].map((item) => item.id)).size, 17);
});

test("the warm-up's moves and cat–cow repeat, the other stretches are held", async () => {
  const { exerciseCatalog } = await import("../src/recovery.js");
  const { warmup, stretch } = exerciseCatalog();
  for (const { id } of warmup) assert.ok(!exercises[id].hold, id);
  assert.deepEqual(stretch.filter(({ id }) => !exercises[id].hold).map(({ id }) => id), ["catCow", "openBook"]);
});

test("every view's poses have the same parts as its first, so they animate, and its focus names a part", () => {
  for (const [id, exercise] of Object.entries(exercises)) {
    if (!exercise.poses) continue;
    const views = [{ poses: exercise.poses, focus: exercise.focus ?? [] }, ...(exercise.more ?? []).map((view) => ({ focus: exercise.focus ?? [], ...view }))];
    for (const [number, { poses, focus }] of views.entries()) {
      const [first, ...rest] = poses;
      const label = `${id} view ${number}`;
      assert.ok(poses.length >= 2, label);
      if (first.body) {
        for (const pose of rest) assert.deepEqual(Object.keys(pose.body).sort(), Object.keys(first.body).sort(), label);
        for (const name of focus) assert.match(name, /^(trunk|[lr](Thigh|Shin|Leg|Arm|Fore))$/, `${label}: ${name}`);
        continue;
      }
      for (const pose of rest) {
        assert.equal(Boolean(pose.trunk), Boolean(first.trunk), label);
        assert.equal(pose.arms.length, first.arms.length, label);
        assert.equal(pose.legs.length, first.legs.length, label);
        pose.arms.forEach((arm, index) => assert.equal(arm.length, first.arms[index].length, label));
        pose.legs.forEach((leg, index) => assert.equal(leg.length, first.legs[index].length, label));
        assert.equal((pose.bands ?? []).length, (first.bands ?? []).length, label);
        assert.equal(Boolean(pose.strap), Boolean(first.strap), label);
      }
      for (const name of focus) {
        if (name.startsWith("band")) {
          assert.ok(first.bands?.[Number(name.slice(4))], `${label}: ${name}`);
          continue;
        }
        if (name === "chest" || name === "lat") {
          assert.ok(first.arms.length >= 2, `${label}: ${name}`);
          continue;
        }
        const [, kind, index] = name.match(/^(arm|leg|thigh|fore)(\d+)$/) ?? [null, "trunk"];
        if (kind === "trunk") assert.ok(first.trunk, `${label}: ${name}`);
        else assert.ok((kind === "arm" || kind === "fore" ? first.arms : first.legs)[index], `${label}: ${name}`);
      }
    }
  }
});

test("a figure drawn as a body animates its shapes, keeps a planted hand put and mirrors left for right", async () => {
  const { figureMarkup, between } = await import("../src/figure-svg.js");
  const { exerciseViews } = await import("../src/recovery.js");
  const [view] = exerciseViews("stabSide3");
  const [down, up] = view.poses; // long and drawn in
  assert.ok(down.body && up.body);
  // Halfway the planted hand stays on the mat and the thigh keeps about its length.
  const half = between(down, up, 0.5);
  assert.deepEqual(half.body.rWrist, down.body.rWrist);
  const thigh = (pose) => Math.hypot(pose.body.rKnee[0] - pose.body.rHip[0], pose.body.rKnee[1] - pose.body.rHip[1]);
  assert.ok(Math.abs(thigh(half) - (thigh(down) + thigh(up)) / 2) < 1);
  const svg = figureMarkup(view, { hold: true });
  assert.match(svg, /<polygon class="body-part left"[^>]*><animate attributeName="points"/);
  assert.match(svg, /class="body-part left"/);
  assert.ok(!svg.includes("matrix(-1"));
  // The other side: turned over and its left limbs now the right ones.
  const mirrored = figureMarkup(view, { hold: true, mirror: true });
  assert.ok(mirrored.includes('<g transform="matrix(-1 0 0 1 220 0)">'));
  assert.equal((mirrored.match(/body-part right/g) ?? []).length, (svg.match(/body-part left/g) ?? []).length);
});

test("figureMarkup animates a view's poses, ghosts a move's start and draws far limbs behind the body", async () => {
  const { figureMarkup } = await import("../src/figure-svg.js");
  const { exerciseViews } = await import("../src/recovery.js");
  const [hip] = exerciseViews("hipFlexor");
  const held = figureMarkup(hip, { hold: true });
  assert.ok(held.includes("<animate"));
  assert.ok(!held.includes('class="ghost"'));
  assert.ok(held.indexOf("body-part right far") < held.indexOf('class="torso chest"'));
  assert.ok(held.includes('class="mat pad"'));
  const [arms] = exerciseViews("armSwings");
  const moving = figureMarkup(arms);
  assert.ok(moving.includes('class="ghost"') && moving.includes("move-arrow"));
  assert.ok(!figureMarkup(arms, { frame: 1 }).includes("<animate"));
  assert.deepEqual(exerciseViews("chest").map((view) => view.key), ["side", "front"]);
});

test("the sets take their core every day and the rest in turn, each of the pool within a few days", () => {
  const days = Array.from({ length: 7 }, (_, index) => `2026-11-${String(10 + index).padStart(2, "0")}`);
  for (const benefit of ["recovery", "base", "threshold"]) {
    const plans = days.map((day) => afterWorkout({ benefit, seconds: 3600, day }));
    for (const plan of plans) {
      for (const id of ["catCow", "hamstring", "hipFlexor"]) assert.ok(plan.exercises.includes(id), `${benefit}: ${id}`);
      assert.ok(plan.minutes >= 3 && plan.minutes <= 12, `${benefit}: ${plan.minutes}`);
    }
    assert.ok(new Set(plans.map((plan) => plan.exercises.join())).size > 1, benefit);
    const seen = new Set(plans.flatMap((plan) => plan.exercises));
    const { stretch } = exerciseCatalogOf();
    for (const item of stretch.filter((entry) => entry.sets.includes(plans[0].set))) assert.ok(seen.has(item.id), `${benefit}: ${item.id}`);
  }
  // The same day gives the same set.
  assert.deepEqual(afterWorkout({ benefit: "base", seconds: 3600, day: "2026-11-19" }), afterWorkout({ benefit: "base", seconds: 3600, day: "2026-11-19" }));
});

test("a warm-up goes from the floor up and the short one varies by day", async () => {
  const { warmupBefore } = await import("../src/recovery.js");
  assert.equal(warmupBefore("intervals").exercises[0], "catCow");
  assert.equal(warmupBefore("intervals").exercises.at(-1), "legSwings");
  const shorts = ["2026-11-19", "2026-11-20", "2026-11-21"].map((day) => warmupBefore("usual", day).exercises);
  for (const list of shorts) assert.equal(list[0], "catCow");
  assert.ok(new Set(shorts.map((list) => list.join())).size > 1);
});

test("strength comes twice a week on easy days, a day apart, never in the goal's week, and grows every two sessions", async () => {
  const { strengthToday, strengthSession, strengthDoses } = await import("../src/recovery.js");
  // Thursday 19 November 2026.
  assert.deepEqual(strengthToday({}, "2026-11-19"), { due: true, done: 0, rest: null });
  assert.equal(strengthToday({}, "2026-11-19", { type: "intervals" }).rest, "hard");
  assert.equal(strengthToday({}, "2026-11-19", { type: "goal" }).rest, "hard");
  assert.equal(strengthToday({}, "2026-11-19", { type: "usual", taper: "final" }).rest, "taper");
  assert.equal(strengthToday({ "2026-11-18": true }, "2026-11-19").rest, "yesterday");
  assert.equal(strengthToday({ "2026-11-19": true }, "2026-11-19").rest, "today");
  assert.equal(strengthToday({ "2026-11-16": true, "2026-11-17": true }, "2026-11-19").rest, "enough");
  // Last week's sessions do not count against this one.
  assert.deepEqual(strengthToday({ "2026-11-12": true, "2026-11-14": true, "2026-11-17": true }, "2026-11-19"), { due: true, done: 1, rest: null });
  const first = strengthSession(0);
  assert.ok(first.minutes >= 8 && first.minutes <= 18, String(first.minutes));
  assert.equal(first.steps.filter((step) => step.type === "work" && step.id === "pushUp").length, 2);
  assert.ok(first.steps.filter((step) => step.type === "work" && step.reps).every((step) => !step.seconds));
  assert.equal(strengthDoses(1).find((dose) => dose.id === "pushUp").reps, strengthDoses(0).find((dose) => dose.id === "pushUp").reps + 1);
  assert.equal(strengthDoses(5).find((dose) => dose.id === "plank").seconds, 45);
  assert.equal(strengthDoses(5).find((dose) => dose.id === "pushUp").reps, 13);
  // At six steps a third round comes and the repeats start again from the bottom, to the top of their range.
  const third = strengthSession(6);
  assert.equal(third.rounds, 3);
  assert.equal(third.doses.find((dose) => dose.id === "pushUp").reps, 8);
  assert.equal(third.steps.filter((step) => step.type === "work" && step.id === "pushUp").length, 3);
  // Paced repeats (4–6.5 s each) make it longer than counted ones did, still under 25 min.
  assert.ok(third.minutes <= 25, String(third.minutes));
  assert.equal(strengthDoses(200).find((dose) => dose.id === "pushUp").reps, 15);
  assert.equal(strengthDoses(200).find((dose) => dose.id === "plank").seconds, 45);
});

test("the strength level grows half a step a session and loses a step for each week of a break beyond two", async () => {
  const { strengthLevel } = await import("../src/recovery.js");
  const twiceWeekly = Object.fromEntries(["2026-10-05", "2026-10-08", "2026-10-12", "2026-10-15", "2026-10-19", "2026-10-22"].map((day) => [day, true]));
  assert.deepEqual(strengthLevel(twiceWeekly, "2026-10-24"), { steps: 3, eased: 0 });
  // Two weeks off take nothing, three take a step, five take three.
  assert.deepEqual(strengthLevel(twiceWeekly, "2026-11-05"), { steps: 3, eased: 0 });
  assert.deepEqual(strengthLevel(twiceWeekly, "2026-11-12"), { steps: 2, eased: 1 });
  assert.deepEqual(strengthLevel(twiceWeekly, "2026-11-26"), { steps: 0, eased: 3 });
  // A break between sessions lowers the level the next ones build on.
  const after = { ...twiceWeekly, "2026-11-19": true, "2026-11-23": true };
  assert.deepEqual(strengthLevel(after, "2026-11-24"), { steps: 2, eased: 0 });
  assert.deepEqual(strengthLevel({}, "2026-11-24"), { steps: 0, eased: 0 });
});

test("a paced repeat goes out, holds, comes back and stops, and the set's time follows its tempo", async () => {
  const { paceAt, repLength, strengthSession } = await import("../src/recovery.js");
  assert.equal(repLength("bridge"), 6.5);
  assert.equal(repLength("rollUp"), 3);
  assert.deepEqual([0, 2.5, 4.5, 6.2, 6.6].map((gone) => paceAt("bridge", gone).phase), ["out", "hold", "back", "rest", "out"]);
  assert.equal(paceAt("bridge", 13.1).rep, 3);
  const base = strengthSession(0);
  assert.ok(base.minutes >= 12 && base.minutes <= 17, String(base.minutes));
});

test("the strength level moves by the answers after the sessions, the earlier half steps kept", async () => {
  const { strengthLevel } = await import("../src/recovery.js");
  // Two sessions before the answers began: a step.
  const log = { "2026-11-26": [], "2026-11-30": [], "2026-12-03": [], "2026-12-06": [], "2026-12-09": [], "2026-12-12": [], "2026-12-15": [] };
  assert.equal(strengthLevel(log, "2026-12-16").steps, 1);
  assert.equal(strengthLevel(log, "2026-12-16", { "2026-12-03": "easy", "2026-12-06": "easy" }).steps, 2);
  // An answer between breaks the run; one not given changes nothing.
  assert.equal(strengthLevel(log, "2026-12-16", { "2026-12-03": "easy", "2026-12-06": "ok", "2026-12-09": "easy" }).steps, 1);
  assert.equal(strengthLevel(log, "2026-12-16", { "2026-12-03": "easy", "2026-12-09": "easy" }).steps, 2);
  assert.equal(strengthLevel(log, "2026-12-16", { "2026-12-03": "hard", "2026-12-06": "hard" }).steps, 0);
  // After a step the run starts again: three easy give one step, four give two.
  assert.equal(strengthLevel(log, "2026-12-16", { "2026-12-03": "easy", "2026-12-06": "easy", "2026-12-09": "easy" }).steps, 2);
  assert.equal(strengthLevel(log, "2026-12-16", { "2026-12-03": "easy", "2026-12-06": "easy", "2026-12-09": "easy", "2026-12-12": "easy" }).steps, 3);
});

test("every tempo's words are written in both languages", async () => {
  const { exercises } = await import("../src/recovery.js");
  const { translations } = await import("../src/i18n.js");
  for (const [id, { pace }] of Object.entries(exercises)) {
    if (!pace) continue;
    for (const word of [pace.outWord, pace.backWord, "hold"]) for (const language of ["cs", "en"]) {
      assert.ok(translations[language][`paceSay_${word}`] && translations[language][`paceShow_${word}`], `${id} ${word} ${language}`);
    }
  }
});

test("the stretching can be done on the workout's day and until noon the next day", () => {
  const at = (iso) => Date.parse(iso);
  assert.equal(stretchStillOpen("2026-12-21", at("2026-12-21T22:30:00+01:00"), "Europe/Prague"), true);
  assert.equal(stretchStillOpen("2026-12-21", at("2026-12-22T11:59:00+01:00"), "Europe/Prague"), true);
  assert.equal(stretchStillOpen("2026-12-21", at("2026-12-22T12:00:00+01:00"), "Europe/Prague"), false);
  assert.equal(stretchStillOpen("2026-12-21", at("2026-12-23T08:00:00+01:00"), "Europe/Prague"), false);
});
