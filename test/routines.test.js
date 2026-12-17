import assert from "node:assert/strict";
import test from "node:test";
import { exercises } from "../src/recovery.js";
import { translations } from "../src/i18n.js";
import { areasOf, balanceMoves, buildRoutine, byLength, extrasOf, logRoutine, pelvisMoves, routineAreas, routineMinutes, routineStyles, weakerExtra } from "../src/routines.js";

test("every set comes out near its length, from its own style's exercises", () => {
  for (const style of routineStyles.filter(byLength)) {
    for (const area of routineAreas) {
      for (const minutes of routineMinutes) {
        const set = buildRoutine({ style, area, minutes });
        const label = `${style} ${area} ${minutes}`;
        assert.ok(set.exercises.length >= 1, label);
        assert.ok(Math.abs(set.minutes - minutes) <= 2, `${label}: ${set.minutes}`);
        for (const id of set.exercises) assert.ok(exercises[id], `${label}: ${id}`);
        if (style !== "yin") for (const id of set.exercises) assert.ok(exercises[id].style === style || extrasOf(style).includes(id), `${label}: ${id}`);
        const total = set.steps.reduce((sum, step) => sum + step.seconds, 0);
        assert.equal(set.minutes, Math.max(1, Math.round(total / 60)), label);
      }
    }
  }
});

test("an area's set keeps to the area, and changes from day to day", () => {
  const hips = buildRoutine({ style: "flexibility", area: "hips", minutes: 5 });
  for (const id of hips.exercises) assert.ok(areasOf(id).includes("hips"), id);
  const legs = buildRoutine({ style: "mobility", area: "legs", minutes: 20 });
  assert.ok(legs.exercises.length > 3 && legs.exercises.every((id) => areasOf(id).includes("legs")), legs.exercises.join());
  // Other days, other exercises first; over a few days most of the style comes.
  const days = ["2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27"].map((day) => buildRoutine({ style: "mobility", minutes: 5, day }).exercises);
  assert.ok(new Set(days.map((list) => list.join())).size > 1, days.join(" | "));
  assert.ok(new Set(days.flat()).size >= 8, String(new Set(days.flat()).size));
  const yin = ["2026-11-24", "2026-11-25"].map((day) => buildRoutine({ style: "yin", minutes: 15, day }).exercises.join());
  assert.notEqual(yin[0], yin[1]);
});

test("mobility moves 45 s, flexibility holds 20 s or a minute, yin holds for minutes and never repeats", () => {
  const work = (set) => set.steps.filter((step) => step.type === "work");
  assert.ok(work(buildRoutine({ style: "mobility" })).every((step) => step.seconds === 45 && !exercises[step.id].hold));
  assert.ok(work(buildRoutine({ style: "flexibility", aim: "keep" })).every((step) => step.seconds === 20 && exercises[step.id].hold));
  assert.ok(work(buildRoutine({ style: "flexibility", aim: "gain" })).every((step) => step.seconds === 60));
  const yin = buildRoutine({ style: "yin", minutes: 20 });
  assert.ok(work(yin).every((step) => step.seconds === 180));
  assert.equal(yin.rounds, 1);
  assert.equal(new Set(work(yin).filter((step) => step.side !== 2).map((step) => step.id)).size, work(yin).filter((step) => step.side !== 2).length);
});

test("a set going round again numbers its rounds for the player; two sides switch with a short pause", () => {
  const set = buildRoutine({ style: "flexibility", area: "shoulders", minutes: 10 });
  assert.equal(set.rounds, 2);
  assert.ok(set.steps.every((step) => step.round === 1 || step.round === 2));
  const sides = set.steps.filter((step) => step.id === "crossArm" || step.next === "crossArm").slice(0, 4);
  assert.deepEqual(sides.map((step) => [step.type, step.side ?? null, step.seconds]), [["rest", null, 10], ["work", 1, 20], ["rest", null, 5], ["work", 2, 20]]);
});

test("the log keeps each day's sets and drops the old ones", () => {
  const log = logRoutine({ "2026-01-01": [{ style: "yin" }], "2026-11-20": [{ style: "mobility" }] }, "2026-11-20", { style: "yin", minutes: 10 });
  assert.deepEqual(Object.keys(log), ["2026-11-20"]);
  assert.equal(log["2026-11-20"].length, 2);
});

test("the new exercises have a name and a how-to in both languages", () => {
  for (const id of Object.keys(exercises).filter((key) => exercises[key].style)) {
    for (const language of ["cs", "en"]) {
      assert.ok(translations[language][`recovery_${id}`], `${language} ${id}`);
      assert.ok(translations[language][`recoveryHow_${id}`], `${language} how ${id}`);
    }
  }
  for (const key of ["routineTitle", ...routineStyles.map((style) => `routineStyle_${style}`), ...routineAreas.map((area) => `routineArea_${area}`)]) {
    assert.ok(translations.cs[key] && translations.en[key], key);
  }
});

test("stabilization takes each chain at its level, then the ball moves counted, or none without a ball", () => {
  const set = buildRoutine({ style: "stability", levels: { front: 2, back: 4, side: 1 } });
  assert.deepEqual(set.exercises, ["stabFront2", "stabBack4", "stabSide1", ...pelvisMoves]);
  const work = set.steps.filter((step) => step.type === "work");
  assert.deepEqual(work.filter((step) => step.id === "stabSide1").map((step) => [step.side, step.seconds]), [[1, 60], [2, 60]]);
  assert.ok(work.filter((step) => pelvisMoves.includes(step.id)).every((step) => step.reps > 0 && !step.seconds));
  assert.deepEqual(buildRoutine({ style: "stability", ball: false }).exercises, ["stabFront1", "stabBack1", "stabSide1"]);
  for (const chain of ["Front", "Back", "Side"]) for (let level = 1; level <= 4; level += 1) assert.equal(exercises[`stab${chain}${level}`].level, level);
});

test("balance does every move on the left, then the right, the weaker side more", () => {
  const set = buildRoutine({ style: "balance", weak: "right", reps: 12 });
  assert.deepEqual(set.exercises, balanceMoves);
  const chop = set.steps.filter((step) => step.type === "work" && step.id === "chop");
  assert.deepEqual(chop.map((step) => [step.side, step.reps]), [[1, 12], [2, 12 + weakerExtra]]);
  assert.ok(set.minutes >= 3 && set.minutes <= 12, String(set.minutes));
  for (const id of balanceMoves) assert.equal(exercises[id].gear, "dumbbell");
});

test("the plan keeps a set by weekday, a second tap on its style taking the day out", async () => {
  const { plannedRoutines, togglePlanDay, weekdayOf } = await import("../src/routines.js");
  assert.equal(weekdayOf("2026-11-23"), 0);
  assert.equal(weekdayOf("2026-11-29"), 6);
  let plan = togglePlanDay({}, 2, { style: "yin", minutes: 15 });
  assert.deepEqual(plannedRoutines(plan, "2026-11-25").map((item) => item.style), ["yin"]);
  assert.deepEqual(plannedRoutines(plan, "2026-11-24"), []);
  // A second set on the same day goes beside the first; pressed again, it comes out and the first stays.
  plan = togglePlanDay(plan, 2, { style: "stability" });
  assert.deepEqual(plannedRoutines(plan, "2026-11-25").map((item) => item.style), ["yin", "stability"]);
  plan = togglePlanDay(plan, 2, { style: "stability" });
  assert.deepEqual(plannedRoutines(plan, "2026-11-25").map((item) => item.style), ["yin"]);
  assert.deepEqual(togglePlanDay(plan, 2, { style: "yin" }), {});
  // A plan kept before, one choice a day, reads as a list of one.
  assert.deepEqual(plannedRoutines({ 2: { style: "yin" } }, "2026-11-25"), [{ style: "yin" }]);
});

test("the warm-up's moves and the stretches fill in where the book has few for an area", () => {
  const legs = buildRoutine({ style: "mobility", area: "legs", minutes: 10 });
  assert.ok(legs.exercises.some((id) => ["hipHinge", "squat", "legSwings"].includes(id)), legs.exercises.join());
  assert.ok(legs.exercises.every((id) => areasOf(id).includes("legs")), legs.exercises.join());
  const shoulders = buildRoutine({ style: "flexibility", area: "shoulders", minutes: 20, aim: "gain" });
  assert.ok(shoulders.exercises.includes("chest") || shoulders.exercises.includes("latStretch"), shoulders.exercises.join());
  // The whole body takes the style's own and the stretches after rowing alike.
  assert.ok(buildRoutine({ style: "flexibility", minutes: 15 }).exercises.every((id) => exercises[id].style === "flexibility" || extrasOf("flexibility").includes(id)));
});

test("a set by hand runs its exercises in the order given, each with its own time or repeats", async () => {
  const { exerciseGroups } = await import("../src/routines.js");
  const set = buildRoutine({ style: "custom", custom: [{ id: "swan", seconds: 120 }, { id: "ballLower", reps: 12 }, { id: "nothing" }] });
  assert.deepEqual(set.exercises, ["swan", "ballLower"]);
  assert.deepEqual(set.steps.filter((step) => step.type === "work").map((step) => [step.id, step.side, step.seconds ?? step.reps]), [["swan", 1, 120], ["swan", 2, 120], ["ballLower", null, 12]]);
  const groups = exerciseGroups();
  // Each group lists an exercise once, every exercise is in some group, and one can be in several.
  for (const group of groups) assert.equal(new Set(group.ids).size, group.ids.length, group.group);
  assert.equal(new Set(groups.flatMap((group) => group.ids)).size, Object.keys(exercises).length);
  const groupsOf = (id) => groups.filter((group) => group.ids.includes(id)).map((group) => group.group);
  assert.deepEqual(groupsOf("catCow"), ["mobility", "pilates", "warmup", "stretch"]);
  assert.ok(groupsOf("plank").includes("stability") && groupsOf("plank").includes("strength"));
});

test("a saved set holds its weekdays by its id, and taking it out clears them", async () => {
  const { togglePlanDay, withoutSaved } = await import("../src/routines.js");
  let plan = togglePlanDay({}, 1, { style: "saved", saved: "a" });
  plan = togglePlanDay(plan, 3, { style: "saved", saved: "a" });
  // Another saved set on the same day goes beside it; the same one again takes it out.
  plan = togglePlanDay(plan, 3, { style: "saved", saved: "b" });
  assert.deepEqual(plan, { 1: [{ style: "saved", saved: "a" }], 3: [{ style: "saved", saved: "a" }, { style: "saved", saved: "b" }] });
  assert.deepEqual(togglePlanDay(plan, 1, { style: "saved", saved: "a" }), { 3: [{ style: "saved", saved: "a" }, { style: "saved", saved: "b" }] });
  // Taken out, a set leaves its days, the other sets stay; a plan kept before (one choice a day) too.
  assert.deepEqual(withoutSaved({ ...plan, 5: { style: "yin" } }, "a"), { 3: [{ style: "saved", saved: "b" }], 5: [{ style: "yin" }] });
});

test("with equipment: a tool's exercises fill the length, and what is not at home is left out of the catalogue", async () => {
  const { exerciseGroups, gearStyleTools, hasGear, toolMoves } = await import("../src/routines.js");
  for (const tool of gearStyleTools) {
    assert.ok(toolMoves(tool).length >= 4, tool);
    const set = buildRoutine({ style: "gear", tool, minutes: 10 });
    assert.ok(Math.abs(set.minutes - 10) <= 2, `${tool}: ${set.minutes}`);
    assert.ok(set.exercises.every((id) => exercises[id].gear === tool), tool);
  }
  assert.equal(buildRoutine({ style: "gear", tool: null }).steps.length, 0);
  const groups = exerciseGroups(["band"]);
  const ids = groups.flatMap((group) => group.ids);
  assert.ok(ids.includes("bandRow") && !ids.includes("rollQuads") && !ids.includes("chop") && !ids.includes("ballLower"));
  assert.ok(!groups.some((group) => group.group === "balance" || group.group === "roller"));
  assert.equal(hasGear("catCow", []), true);
});

test("a chain's level goes up after two easy minutes in a row at it, down after two hard ones, and stays for 'just right'", async () => {
  const { nextLevel, recordFeel } = await import("../src/routines.js");
  let log = recordFeel({}, "front", "2026-11-20", 2, "easy");
  assert.deepEqual(nextLevel(log.front, 2), { level: 2, change: 0 });
  log = recordFeel(log, "front", "2026-11-22", 2, "easy");
  assert.deepEqual(nextLevel(log.front, 2), { level: 3, change: 1 });
  // Done, but struggling: no rise however many times.
  const struggled = ["2026-11-20", "2026-11-22", "2026-11-24"].reduce((acc, day) => recordFeel(acc, "back", day, 1, "ok"), {});
  assert.deepEqual(nextLevel(struggled.back, 1), { level: 1, change: 0 });
  // One easy after a just-right is not two in a row.
  assert.deepEqual(nextLevel(recordFeel(struggled, "back", "2026-11-26", 1, "easy").back, 1).change, 0);
  const hard = recordFeel(recordFeel({}, "side", "2026-11-20", 3, "hard"), "side", "2026-11-22", 3, "hard");
  assert.deepEqual(nextLevel(hard.side, 3), { level: 2, change: -1 });
  // Answers at a level left behind do not count at the new one; a day answered again replaces its answer.
  assert.equal(nextLevel(log.front, 3).change, 0);
  assert.equal(recordFeel(log, "front", "2026-11-22", 2, "ok").front.at(-1).feel, "ok");
  assert.deepEqual(nextLevel(recordFeel({}, "front", "1", 4, "easy").front.concat({ day: "2", level: 4, feel: "easy" }), 4).change, 0);
});

test("every exercise from the book has its video", async () => {
  const { videoOf } = await import("../src/book-videos.js");
  const books = Object.values(exercises).filter((exercise) => exercise.book).map((exercise) => exercise.book);
  assert.equal(books.length, 33);
  for (const book of books) assert.ok(videoOf(book), book);
});

test("pilates runs the classical order near its length, the teaser and more repeats only at the advanced level", async () => {
  const { pilatesMoves } = await import("../src/routines.js");
  for (const level of ["basic", "advanced"]) {
    for (const minutes of routineMinutes) {
      const set = buildRoutine({ style: "pilates", minutes, level });
      assert.ok(Math.abs(set.minutes - minutes) <= 1, `${level} ${minutes}: ${set.minutes}`);
      assert.equal(set.exercises.includes("teaser"), level === "advanced");
      assert.deepEqual(set.exercises, [...set.exercises].sort((a, b) => pilatesMoves.indexOf(a) - pilatesMoves.indexOf(b)));
      assert.equal(set.exercises.at(-1), "shoulderBridge");
      for (const id of set.exercises) assert.ok(translations.cs[`recoveryBreath_${id}`] && translations.en[`recoveryBreath_${id}`], id);
    }
  }
  assert.ok(buildRoutine({ style: "pilates", level: "advanced" }).reps.rollUp > buildRoutine({ style: "pilates" }).reps.rollUp);
});

test("breathing runs one technique in whole breaths for its length", async () => {
  const { breathTechniques, breathCycle } = await import("../src/routines.js");
  for (const technique of breathTechniques) {
    for (const minutes of [2, 5, 10]) {
      const set = buildRoutine({ style: "breath", technique, breathMinutes: minutes });
      const [work] = set.steps.filter((step) => step.type === "work");
      assert.equal(work.id, technique);
      assert.ok(Math.abs(work.seconds / breathCycle(technique) - Math.round(work.seconds / breathCycle(technique))) < 1e-9, technique);
      assert.ok(Math.abs(work.seconds - minutes * 60) <= breathCycle(technique), `${technique} ${minutes}`);
    }
  }
  assert.equal(buildRoutine({ style: "breath", technique: "nothing" }).technique, "resonant");
});

test("the sets around rowing are built as the Today card builds them, their kind picked", async () => {
  const { afterWorkout, strengthSession, warmupBefore } = await import("../src/recovery.js");
  const full = buildRoutine({ style: "warmup", warmupKind: "full" });
  assert.deepEqual(full.exercises, warmupBefore("intervals").exercises);
  assert.equal(buildRoutine({ style: "warmup" }).kind, "short");
  assert.deepEqual(buildRoutine({ style: "stretch", stretchKind: "hard" }).exercises, afterWorkout({ benefit: "threshold" }).exercises);
  assert.equal(buildRoutine({ style: "stretch", stretchKind: "long" }).kind, "long");
  const strength = buildRoutine({ style: "strength", strengthSteps: 6 });
  assert.deepEqual(strength.steps, strengthSession(6).steps);
  assert.equal(strength.rounds, 3);
});

test("the rowing drills run in strokes, each ended with Done, the single leg on both sides", () => {
  const set = buildRoutine({ style: "drills" });
  const work = set.steps.filter((step) => step.type === "work");
  assert.ok(work.every((step) => step.reps > 0 && !step.seconds));
  assert.deepEqual(work.filter((step) => step.id === "rowSingleLeg").map((step) => step.side), [1, 2]);
  assert.deepEqual([...new Set(work.map((step) => step.id))], ["rowLegs", "rowSingleLeg", "rowArmsBody", "rowArms", "rowHalfSlide", "rowFull"]);
  assert.ok(set.minutes >= 3 && set.minutes <= 8, String(set.minutes));
});
