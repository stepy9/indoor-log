import assert from "node:assert/strict";
import test from "node:test";
import { answerGames, countedGames, gameDays, gameOfActivity, withHardGames, withPlayed, isHoliday, isSchoolHoliday } from "../src/games.js";
import { nextStep, nextWeekPlan, planRuleBreaks, weekChecklist, weekPlan } from "../src/plan.js";
import { addDays, weekdayOf } from "../src/dates.js";

const floorball = [{ id: "f", name: "Florbal", days: [2] }];
// 2026-11-02 is a Monday, so the game is on 2026-11-04 and 2026-11-11.
const monday = "2026-11-02";
const workouts = [];
for (let week = 1; week <= 4; week += 1) for (const offset of [0, 1, 3, 5]) workouts.push({ day: addDays(monday, offset - 7 * week), km: 8, seconds: 2640, kind: "steady", decoupling: 2, hardShare: 0.1 });
const planWith = (today, log = {}, prefs = {}, excuses = {}) => {
  const games = gameDays(floorball, Object.fromEntries(Object.entries(log).map(([day, answer]) => [`${day}|f`, answer])), excuses, addDays(monday, -1), 43);
  const plan = nextStep({ workouts, today, prefs: { lighterEvery: 0, ...prefs }, games: games.days });
  plan.games = games;
  return plan;
};
const typesOf = (days) => Object.fromEntries(days.map(({ day, type }) => [day, type]));
const hard = new Set(["long", "intervals", "ftpTest", "ftpTestShort"]);

test("a game is on each usual weekday unless called off or the day is excused", () => {
  const { days, off } = gameDays(floorball, { "2026-11-11|f": "skip" }, { "2026-11-18": { reason: "illness" } }, monday, 28);
  assert.deepEqual({ days, off }, { days: ["2026-11-04", "2026-11-25"], off: ["2026-11-11"] });
  assert.deepEqual(gameDays([], {}, {}, monday, 28), { days: [], off: [], on: {} });
  assert.deepEqual(answerGames(floorball, {}, "2026-12-21", "2027-01-03", "skip"), { "2026-12-23|f": "skip", "2026-12-30|f": "skip" });
});

test("the Czech public holidays and the school holidays of every year", () => {
  for (const day of ["2026-04-03", "2026-04-06", "2027-03-26", "2027-03-29", "2028-04-14", "2028-04-17", "2026-10-28", "2026-11-17", "2027-01-01"]) assert.ok(isHoliday(day), day);
  for (const day of ["2026-04-05", "2026-12-23", "2026-11-18"]) assert.ok(!isHoliday(day), day);
  for (const day of ["2027-07-01", "2027-08-31", "2026-12-23", "2027-01-02"]) assert.ok(isSchoolHoliday(day), day);
  for (const day of ["2027-06-30", "2027-09-01", "2026-12-22", "2027-01-03"]) assert.ok(!isSchoolHoliday(day), day);
});

test("a game is off by itself on holidays, unless turned off or answered otherwise", () => {
  const at = (game, log = {}) => gameDays([{ ...floorball[0], ...game }], log, {}, "2026-12-21", 14);
  assert.deepEqual(at({}).off, ["2026-12-23", "2026-12-30"]);
  assert.equal(at({}).on["2026-12-23"][0].off, "school");
  assert.deepEqual(at({ school: false }).days, ["2026-12-23", "2026-12-30"]);
  assert.deepEqual(at({}, { "2026-12-30|f": "go" }).days, ["2026-12-30"]);
  assert.equal(gameDays(floorball, {}, {}, "2026-10-28", 1).on["2026-10-28"][0].off, "holiday");
});

test("two games on one day are answered apart, the day is off only with both off", () => {
  const two = [...floorball, { id: "v", name: "Volejbal", days: [2, 4] }];
  const one = gameDays(two, { "2026-11-04|f": "skip" }, {}, monday, 7);
  assert.deepEqual(one.days, ["2026-11-04", "2026-11-06"]);
  assert.deepEqual(one.on["2026-11-04"].map((item) => item.off), ["answer", null]);
  assert.deepEqual(gameDays(two, { "2026-11-04|f": "skip", "2026-11-04|v": "skip" }, {}, monday, 7).off, ["2026-11-04"]);
});

test("the game's day takes no workout and the day after it nothing hard, whatever days are trained on", () => {
  for (let mask = 1; mask < 128; mask += 1) {
    const days = [0, 1, 2, 3, 4, 5, 6].filter((day) => mask & (1 << day));
    for (let offset = 0; offset < 7; offset += 1) {
      const today = addDays(monday, offset);
      for (const prefs of [{}, { intervalsPerWeek: 3, longPerWeek: 2 }, { ftpTestWeeks: 6 }]) {
        const plan = planWith(today, {}, prefs);
        for (const { day, type } of [...weekPlan(plan, workouts, today, days), ...nextWeekPlan(plan, workouts, today, days).days]) {
          assert.notEqual(weekdayOf(day), 2, `${day} ${type}`);
          if (weekdayOf(day) === 3) assert.ok(!hard.has(type), `${day} ${type}`);
        }
      }
    }
  }
});

test("a week with the game has one interval workout, not the day before it when another day is left", () => {
  const every = [0, 1, 3, 4, 5, 6];
  const plan = planWith(monday);
  assert.equal(plan.intervals.max, 1);
  const types = typesOf(weekPlan(plan, workouts, monday, every));
  assert.equal(Object.values(types).filter((type) => type === "intervals").length, 1);
  assert.notEqual(types["2026-11-03"], "intervals");
  // With only the day before it left, the intervals go there rather than nowhere.
  assert.equal(typesOf(weekPlan(plan, workouts, monday, [1, 3, 5]))["2026-11-03"], "intervals");
  assert.equal(planWith(monday, {}, { intervalsPerWeek: 2 }).intervals.max, 2);
});

test("called off on the day, the day and the one after it can take the intervals again", () => {
  const today = "2026-11-04";
  const off = planWith(today, { [today]: "skip" });
  assert.equal(off.intervals.max, 2);
  const days = weekPlan(off, workouts, today, [0, 1, 3, 5]);
  assert.ok(days.some(({ day, type }) => type === "intervals" && day <= "2026-11-05"), JSON.stringify(days));
  // Not trained on otherwise, the day called off never gets more than intervals.
  for (const { day, type } of days) if (day === today) assert.equal(type, "intervals");
  assert.equal(weekPlan(planWith(today), workouts, today, [0, 1, 3, 5]).some(({ day, type }) => type === "intervals" && day <= "2026-11-05"), false);
});

test("the second interval workout comes back in a week without the game", () => {
  const plan = planWith(monday, { "2026-11-11": "skip" });
  assert.equal(nextWeekPlan(plan, workouts, monday, [0, 1, 3, 4, 5, 6]).plan.intervals.max, 2);
  assert.equal(plan.outlook[0].intervals, 1);
  assert.equal(plan.outlook[1].intervals, 2);
  const other = planWith(monday, { "2026-11-04": "skip" });
  assert.equal(nextWeekPlan(other, workouts, monday, [0, 1, 3, 4, 5, 6]).plan.intervals.max, 1);
});

test("the week's list shows the game, or that it is off", () => {
  const status = (log, today = monday, days = [0, 1, 3, 5]) => weekChecklist(planWith(today, log), workouts, today, days).find((item) => item.day === "2026-11-04")?.status;
  assert.equal(status({}), "game");
  assert.equal(status({}, "2026-11-06"), "game");
  assert.ok(["gameOff", "planned"].includes(status({ "2026-11-04": "skip" })));
  assert.equal(status({ "2026-11-04": "skip" }, "2026-11-06"), undefined);
  assert.equal(status({ "2026-11-04": "skip" }, monday, [0, 2, 5]), "planned");
});

test("a hard workout swapped to the day after the game is warned about", () => {
  assert.deepEqual(planRuleBreaks([{ day: "2026-11-05", type: "intervals" }], null, true, ["2026-11-04"]), [{ day: "2026-11-05", rule: "afterGame" }]);
  assert.deepEqual(planRuleBreaks([{ day: "2026-11-05", type: "usual" }], null, true, ["2026-11-04"]), []);
});

test("an activity is told by the sport's name, or a team sport by its weekday", () => {
  const of = (name, type, day = "2026-12-16") => gameOfActivity(floorball, { name, type }, day);
  assert.equal(of("Brno - FLORBAL", "other", "2026-12-18"), "f");
  assert.equal(of("Brno Hockey", "field_hockey"), "f");
  assert.equal(of("Brno Hockey", "field_hockey", "2026-12-17"), null);
  assert.equal(of("Brno Chůze", "walking"), null);
  assert.equal(gameOfActivity([{ id: "x", name: "", days: [2] }], { name: "Chůze", type: "walking" }, "2026-12-16"), null);
});

test("one taken off or recorded beside a workout of the library does not count; one played counts as gone to", () => {
  const start = Date.UTC(2026, 11, 16, 19);
  const game = { start, seconds: 3385, hr: 140, name: "Florbal", sport: "f" };
  const ride = (offset) => [{ startMs: start + offset, summary: { timerSeconds: 1200 } }];
  assert.equal(countedGames({ 1: game }, []).length, 1);
  assert.equal(countedGames({ 1: { ...game, off: true } }, []).length, 0);
  assert.equal(countedGames({ 1: game }, ride(600_000)).length, 0);
  assert.equal(countedGames({ 1: game }, ride(-7_200_000)).length, 1);
  assert.deepEqual(withPlayed({ "2026-12-16|f": "skip" }, [game], () => "2026-12-16"), { "2026-12-16|f": "go" });
});

test("a hard game recorded on any weekday keeps the next day easy, a light one does not", () => {
  const none = gameDays([], {}, {}, monday, 14);
  const played = (load) => withHardGames(none, [{ day: "2026-11-06", load, sport: "f", name: "Florbal" }]);
  assert.deepEqual(played(49).days, ["2026-11-06"]);
  assert.deepEqual(played(20).days, []);
  const today = "2026-11-07";
  const plan = nextStep({ workouts, today, prefs: { lighterEvery: 0 }, games: played(49).days });
  plan.games = played(49);
  assert.equal(typesOf(weekPlan(plan, workouts, today, [5, 6]))["2026-11-07"], "usual");
  assert.equal(withHardGames(gameDays(floorball, {}, {}, monday, 7), [{ day: "2026-11-04", load: 49, sport: "f", name: "Florbal" }]).on["2026-11-04"].length, 1);
});
