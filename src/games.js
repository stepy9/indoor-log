import { addDays, weekdayOf } from "./dates.js";

// Sports played outside the app on the same weekdays most weeks (floorball on Wednesdays), so the plan can lay the
// hard workouts away from them: [{ id, name, days: [weekday, Monday 0], holidays, school }]. holidays and school:
// off by itself on Czech public holidays and over the summer and Christmas school holidays (both unless false).
// Not every week has one either way, so each can be answered for a day, ahead or on it: log { "YYYY-MM-DD|id":
// "go" | "skip" }, which wins over the holidays. Without an answer it counts as played, the careful side.
// Its load comes from the activity Garmin has of it (see countedGames).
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

const plain = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const teamSport = /hockey|floorball|soccer|football|basketball|volleyball|handball|rugby|lacrosse|team/;

// Which of the sports an activity from Garmin is (its id), or null for none of them, a walk say: the one its name
// has in it, else one usually on that weekday when Garmin calls it a team sport. day: the activity's day.
export function gameOfActivity(games, { name, type }, day) {
  const named = (games ?? []).find((game) => plain(game.name) && plain(name).includes(plain(game.name)));
  if (named) return named.id;
  return teamSport.test(type) ? (games ?? []).find((game) => game.days?.includes(weekdayOf(day)))?.id ?? null : null;
}

// Those played that count to the load: not taken off by hand, nor one that overlaps a workout of the library (the
// same one recorded by the watch too). log: { id: { start, seconds, hr, name, sport, off } }; entries: the library's.
export function countedGames(log, entries) {
  return Object.entries(log ?? {}).filter(([, item]) => item?.start && !item.off).map(([id, item]) => ({ id, ...item }))
    .filter((item) => !entries.some((entry) => entry.startMs < item.start + item.seconds * 1000 && item.start < entry.startMs + (entry.summary?.timerSeconds ?? 0) * 1000));
}

// The answers with each game played and recorded counted as gone to, whatever was said before it.
export function withPlayed(log, played, dayOf) {
  return { ...(log ?? {}), ...Object.fromEntries(played.map((item) => [gameKey(dayOf(item.start), item.sport), "go"])) };
}

// What was recorded as hard (a load of 40, some half an hour at the threshold, or more) is a game day whatever its
// weekday, so the day after it is kept easy too; a light one (an easy run) only counts to the load.
// games: gameDays' result; others: [{ day, load, sport, name }].
export const hardGameLoad = 40;
export function withHardGames(games, others) {
  const result = { days: [...games.days], off: [...games.off], on: { ...games.on } };
  for (const { day, load, sport, name } of others) {
    if (!(load >= hardGameLoad)) continue;
    if (!result.on[day]?.some((item) => item.id === sport)) result.on[day] = [...(result.on[day] ?? []), { id: sport, name, off: null }];
    if (!result.days.includes(day)) result.days.push(day);
    result.off = result.off.filter((item) => item !== day);
  }
  result.days.sort();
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
