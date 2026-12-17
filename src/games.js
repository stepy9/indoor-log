import { addDays, weekdayOf } from "./dates.js";

// Sports played outside the app on the same weekdays most weeks (floorball on Wednesdays), so the plan can lay the
// hard workouts away from them: [{ id, name, days: [weekday, Monday 0], holidays, school }]. holidays and school:
// off by itself on Czech public holidays and over the summer and Christmas school holidays (both unless false).
// Not every week has one either way, so each can be answered for a day, ahead or on it: log { "YYYY-MM-DD|id":
// "go" | "skip" }, which wins over the holidays. Without an answer it counts as played, the careful side.
// It only steers the plan; its load is not known here.
export const gameKey = (day, id) => `${day}|${id}`;

// Easter Sunday of a year (the Gregorian computus).
function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const at = h + l - 7 * m + 114;
  return `${year}-${String(Math.floor(at / 31)).padStart(2, "0")}-${String((at % 31) + 1).padStart(2, "0")}`;
}

const fixedHolidays = new Set(["01-01", "05-01", "05-08", "07-05", "07-06", "09-28", "10-28", "11-17", "12-24", "12-25", "12-26"]);

// A Czech public holiday: the fixed ones, Good Friday and Easter Monday.
export function isHoliday(day) {
  if (fixedHolidays.has(day.slice(5))) return true;
  const sunday = easter(Number(day.slice(0, 4)));
  return day === addDays(sunday, -2) || day === addDays(sunday, 1);
}

// The school holidays that fall alike every year: July and August, and 23 December to 2 January (a year may add a
// day or two around them). The autumn, half-term and spring ones move by year and district, so they are left out.
export function isSchoolHoliday(day) {
  const date = day.slice(5);
  return (date >= "07-01" && date <= "08-31") || date >= "12-23" || date <= "01-02";
}

// The days from the one given, count of them, with a game on (days) and those with one only called off (off), and
// what is on each: on { day: [{ id, name, off: null | "answer" | "holiday" | "school" }] }.
// An excused day (ill, away) has no game either, unless answered that it has.
export function gameDays(games, log, excuses, from, count) {
  const result = { days: [], off: [], on: {} };
  for (let index = 0; index < count; index += 1) {
    const day = addDays(from, index);
    const items = (games ?? []).filter((game) => game.days?.includes(weekdayOf(day))).flatMap(({ id, name, holidays, school }) => {
      const answer = log?.[gameKey(day, id)];
      if (answer !== "go" && excuses?.[day]) return [];
      const off = answer === "go" ? null : answer === "skip" ? "answer" : holidays !== false && isHoliday(day) ? "holiday" : school !== false && isSchoolHoliday(day) ? "school" : null;
      return [{ id, name, off }];
    });
    if (!items.length) continue;
    result.on[day] = items;
    (items.some((item) => !item.off) ? result.days : result.off).push(day);
  }
  return result;
}

// The answers with every day from to (both in) of the games given answered.
export function answerGames(games, log, from, to, answer) {
  const next = { ...(log ?? {}) };
  for (let day = from; day <= to; day = addDays(day, 1)) {
    for (const game of games) if (game.days?.includes(weekdayOf(day))) next[gameKey(day, game.id)] = answer;
  }
  return next;
}
