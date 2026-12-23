// How the training went against the plan: each workout scored 0–100 against what was planned for its day,
// each week's plan against what was ridden, and the run of days ridden. The plan of each day is kept as it
// stood before the day (logPlan), as the plan itself moves on with every workout. No DOM here.

import { isIntervalSession, weekOf } from "./workouts.js";
import { mean } from "./stats.js";
import { addDays, dayMs, mondayOf, noon } from "./dates.js";
const clamp = (value) => Math.max(0, Math.min(1, value));
const round = (value) => Math.round(value);

// Why a day went without its workout: the usual reasons, "other" with words of one's own. Illness and injury hold
// the plan back for the week after; the others are no reason to ease off.
export const excuseReasons = ["illness", "injury", "fatigue", "work", "travel", "family", "time", "rest", "other"];
export const healthReasons = new Set(["illness", "injury"]);
// The reasons that make a day ridden easier on purpose: a workout under its zone or its power is then no fault.
export const easedReasons = new Set(["illness", "injury", "fatigue"]);

// The excuses with the days from to (both kept) set to the reason, or cleared with none.
// excuses: { "YYYY-MM-DD": { reason, note } }.
export function setExcuse(excuses, from, to, excuse) {
  const next = { ...(excuses ?? {}) };
  for (let day = from; day <= (to ?? from); day = addDays(day, 1)) {
    if (excuse) next[day] = { reason: excuse.reason, ...(excuse.note ? { note: excuse.note } : {}) };
    else delete next[day];
  }
  return next;
}

// Whether illness or injury kept off training on a day of the week before today: the plan holds then.
export function recentlyUnwell(excuses, today) {
  return Object.entries(excuses ?? {}).some(([day, excuse]) => day < today && day >= addDays(today, -7) && healthReasons.has(excuse.reason));
}

// The days of the week from monday, up to today, lost to illness and to injury: { illness, injury, total }.
export function healthDays(excuses, monday, today) {
  const days = { illness: 0, injury: 0, total: 0 };
  for (let index = 0; index < 7; index += 1) {
    const day = addDays(monday, index);
    const reason = excuses?.[day]?.reason;
    if (day > today || !healthReasons.has(reason)) continue;
    days[reason] += 1;
    days.total += 1;
  }
  return days;
}

// From this many days lost, a week is one of illness or injury: a low share of its target or a break is no failure.
export const healthWeekDays = 4;

// The spells of illness and injury within from to (both included), each of days in a row for one reason:
// [{ reason, from, to }] oldest first.
export function healthSpells(excuses, from, to) {
  const spells = [];
  const days = Object.keys(excuses ?? {}).filter((day) => day >= from && day <= to && healthReasons.has(excuses[day].reason)).sort();
  for (const day of days) {
    const last = spells.at(-1);
    if (last && last.reason === excuses[day].reason && addDays(last.to, 1) === day) last.to = day;
    else spells.push({ reason: excuses[day].reason, from: day, to: day });
  }
  return spells;
}

// The way back after illness or injury: the last spell of health excuses before today (days up to two apart count
// as one spell). The volume comes back over half as many days as the spell had without a workout, three to fourteen,
// from half of it on the first day up; the longer workout and the intensity wait a week at least, and never come
// before the volume. ridden: the days with a workout. null once both are back, with today itself excused, or with
// the spell over eight weeks gone. { from, to, idle, day, days, easyDays, share, full, hard }: full the first day
// of the whole volume, hard the first one of the longer workout and the intervals.
export const comebackMin = 3;
export const comebackMax = 14;
export const comebackEasyMin = 7;
export function comeback(excuses, today, ridden = []) {
  if (healthReasons.has(excuses?.[today]?.reason)) return null;
  const health = Object.entries(excuses ?? {}).filter(([day, excuse]) => day < today && day >= addDays(today, -56) && healthReasons.has(excuse.reason)).map(([day]) => day).sort();
  if (!health.length) return null;
  const to = health.at(-1);
  let from = to;
  for (let index = health.length - 2; index >= 0 && health[index] >= addDays(from, -2); index -= 1) from = health[index];
  const ill = Math.round((noon(to) - noon(from)) / dayMs) + 1;
  const idle = ill - new Set([...ridden].filter((day) => day >= from && day <= to)).size;
  const days = Math.min(comebackMax, Math.max(comebackMin, Math.round(idle / 2)));
  const easyDays = Math.max(comebackEasyMin, days);
  const day = Math.round((noon(today) - noon(to)) / dayMs);
  if (day > easyDays) return null;
  const share = day > days ? 1 : Math.round((0.5 + (0.5 * (day - 1)) / days) * 100) / 100;
  return { from, to, idle, day, days, easyDays, share, full: addDays(to, days + 1), hard: addDays(to, easyDays + 1) };
}

// The plan's days kept this long, in days.
export const logDays = 26 * 7;

// What a day's plan keeps: its type and the targets of every kind, so a workout of another kind can be scored too.
// plan: nextStep's, with steadyHeartRate, cadence and startWatts. { type, usualMinutes, longMinutes, minimalMinutes,
// heart, cadence, watts, intervals }: cadence the range to hold and watts the power to start at, on a steady day.
export function plannedDay(type, plan) {
  return {
    type,
    usualMinutes: plan.usual?.minutes ?? null,
    longMinutes: plan.long?.minutes ?? null,
    minimalMinutes: plan.minimal?.minutes ?? null,
    heart: plan.steadyHeartRate ?? null,
    cadence: plan.cadence ?? null,
    watts: plan.startWatts ?? null,
    intervals: plan.intervals ? { repeats: plan.intervals.repeats, minutes: plan.intervals.minutes, rest: plan.intervals.rest, watts: plan.intervals.watts ?? null } : null,
    drive: { wattsPerStroke: driveWattsPerStroke },
  };
}

// The log with the days ahead set as now planned: today and later change with the plan, the days gone by stay as
// they were planned before them, for good (a past period's scores stay as they were). log: { "YYYY-MM-DD": plannedDay }.
export function logPlan(log, days, plan, today) {
  const next = Object.fromEntries(Object.entries(log ?? {}).filter(([day]) => day < today));
  for (const { day, type } of days) if (day >= today) next[day] = plannedDay(type, plan);
  // Today's stays as planned when it is already done (weekPlan leaves out a day trained on).
  if (log?.[today] && !days.some((item) => item.day === today)) next[today] = log[today];
  return next;
}

// The time below, inside and above a range [low, high] from skip seconds on, from samples at seconds; values not
// above zero (a strap's dropouts, a pause) left out. { below, inside, above } shares 0–1, or null with under a minute.
export function timeInRange(seconds, values, range, skip = 0) {
  const times = { below: 0, inside: 0, above: 0 };
  const start = (seconds[0] ?? 0) + skip;
  for (let index = 1; index < seconds.length; index += 1) {
    const value = values[index];
    if (seconds[index] <= start || !(value > 0)) continue;
    times[value < range[0] ? "below" : value > range[1] ? "above" : "inside"] += Math.min(seconds[index] - seconds[index - 1], 10);
  }
  const total = times.below + times.inside + times.above;
  return total >= 60 ? { below: times.below / total, inside: times.inside / total, above: times.above / total } : null;
}

// The time over a heart rate cap, from the start: the seconds over it, the second it was first crossed and the
// stretches over it [from, to] (gaps of up to 10 s joined); values not above zero left out. null without a cap.
export function timeAboveCap(seconds, values, cap) {
  if (!(cap > 0) || !seconds?.length || !values) return null;
  let total = 0;
  const spans = [];
  for (let index = 1; index < seconds.length; index += 1) {
    if (!(values[index] > cap)) continue;
    const from = seconds[index - 1];
    const to = seconds[index];
    total += Math.min(to - from, 10);
    const last = spans.at(-1);
    if (last && from - last[1] <= 10) last[1] = to;
    else spans.push([from, to]);
  }
  return { seconds: total, first: spans[0]?.[0] ?? null, spans };
}

// The power per stroke a drive workout's efforts aim at: watts over the stroke rate (see technique.js).
export const driveWattsPerStroke = 5;

// The score parts' weights, by the kind scored as.
const weights = {
  steady: { zone: 50, time: 30, drift: 20 },
  intervals: { repeats: 40, power: 40, rest: 20 },
  ftpTest: { even: 60, time: 40 },
  minimal: { easy: 60, time: 40 },
  drive: { repeats: 50, push: 50 },
};

// A score from parts { key: share 0–1 or null }: the weighted average of those known, 0–100; null without any.
function weighted(kind, shares) {
  let sum = 0;
  let total = 0;
  for (const [key, share] of Object.entries(shares)) {
    if (share == null) continue;
    sum += weights[kind][key] * share;
    total += weights[kind][key];
  }
  return total ? round((sum / total) * 100) : null;
}

// A workout's score against its day's plan. facts: { minutes, kind: "steady" | "intervals", ftpTest,
// heart: { inside, below, above } seconds after the first three minutes (or null without a heart rate),
// drift: percent or null, laps: [{ seconds, power }], testHalves: [first, second] average power or null }.
// planned: plannedDay or null (no plan for the day: the kind ridden is scored by the targets given in fallback).
// Scored as what was ridden: an FTP test, intervals, or a steady workout (as the minimal one when only that was
// planned or it came no longer than it). eased: { reason } or { feel } when the day was ridden easier on purpose
// (illness, fatigue, a poor day): under zone 2 then counts whole and the intervals' power is left out.
// { score, as, planned, swapped, eased, parts: [{ key, share, ...params }] } or null.
export function scoreWorkout(facts, planned, fallback = null, eased = null) {
  const targets = planned ?? fallback;
  if (!targets) return null;
  const type = planned?.type ?? null;
  // The goal day (a race, unless it was an FTP test) and the opener before it are ridden as the day asks: not scored.
  if ((type === "goal" && !facts.ftpTest) || type === "opener") return null;
  const parts = [];
  const part = (key, share, params = {}) => {
    parts.push({ key, share: share == null ? null : Math.round(share * 100) / 100, ...params });
    return share;
  };
  let as;
  let score;
  if (facts.ftpTest) {
    as = "ftpTest";
    const minutes = type === "ftpTestShort" ? 5 : type === "ftpTest" ? 20 : facts.testMinutes ?? null;
    // The second half within 5 % of the first is even; 20 % down or more is a fade.
    const fade = facts.testHalves ? (facts.testHalves[0] - facts.testHalves[1]) / facts.testHalves[0] : null;
    const even = part("even", fade == null ? null : clamp(1 - (Math.abs(fade) - 0.05) / 0.15), { fade: fade == null ? null : round(fade * 100) });
    const time = part("time", minutes && facts.testMinutes ? clamp(facts.testMinutes / minutes) : null, { done: facts.testMinutes ? round(facts.testMinutes) : null, planned: minutes });
    score = weighted("ftpTest", { even, time });
  } else if (facts.extra === "drive") {
    // A drive workout: its efforts (the laps marked active, else those well over the workout's middle power) done, and
    // how many of them pushed the power per stroke aimed at.
    as = "drive";
    const aim = targets.drive?.wattsPerStroke ?? driveWattsPerStroke;
    const powers = facts.laps.map((lap) => lap.power).filter((value) => value > 0).sort((a, b) => a - b);
    const middle = powers.length ? powers[Math.floor(powers.length / 2)] : 0;
    const marked = facts.laps.some((lap) => lap.intensity === "active");
    const work = facts.laps.filter((lap) => lap.seconds >= 90 && lap.power > 0 && (marked ? lap.intensity === "active" : lap.power >= middle * 1.1));
    const efforts = facts.driveRepeats ?? null;
    const repeats = part("repeats", efforts ? clamp(work.length / efforts) : null, { done: work.length, planned: efforts });
    const hit = work.filter((lap) => lap.cadence > 0 && lap.power / lap.cadence >= aim).length;
    const push = part("push", work.length && !eased ? hit / work.length : null, { hit, of: work.length, aim });
    score = weighted("drive", { repeats, push });
  } else if ((facts.kind === "intervals" || facts.extra === "pyramid") && targets.intervals) {
    // A pyramid's efforts are of 1 to 3 minutes, five of them: counted from the shortest.
    as = facts.extra === "pyramid" ? "pyramid" : "intervals";
    const plan = as === "pyramid" ? { ...targets.intervals, repeats: 5, minutes: 1, rest: 1 } : targets.intervals;
    // Work laps: at least 80 % of the planned length and harder than the workout's middle.
    const powers = facts.laps.map((lap) => lap.power).filter((value) => value > 0).sort((a, b) => a - b);
    const middle = powers.length ? powers[Math.floor(powers.length / 2)] : 0;
    const floor = plan.watts ? plan.watts[0] * 0.95 : middle * 1.1;
    const work = facts.laps.filter((lap) => lap.seconds >= plan.minutes * 60 * 0.8 && lap.power > 0 && lap.power >= Math.min(floor, middle * 1.1));
    // Without a plan for the day, a workout of other efforts than the plan's is no failure of it: not scored.
    if (!planned && !work.length) return null;
    const repeats = part("repeats", clamp(work.length / plan.repeats), { done: work.length, planned: plan.repeats });
    const hit = work.filter((lap) => lap.power >= floor).length;
    const power = part("power", plan.watts && work.length && !eased ? hit / work.length : null, { hit, of: work.length, watts: plan.watts?.[0] ?? null });
    // The rests easy: the laps between under 80 % of the work's floor.
    const rests = facts.laps.filter((lap) => !work.includes(lap) && lap.seconds >= plan.rest * 60 * 0.5 && lap.power > 0);
    const rest = part("rest", rests.length && work.length ? rests.filter((lap) => lap.power < floor * 0.8).length / rests.length : null);
    score = weighted("intervals", { repeats, power, rest });
  } else {
    // The least workout: about its time, clearly short of the one planned, and easy (a heart rate above zone 2
    // for under a fifth of the time).
    const minimal = targets.minimalMinutes;
    const heartTotal = facts.heart ? facts.heart.inside + facts.heart.below + facts.heart.above : 0;
    const steadyMinutes = type === "long" ? targets.longMinutes : targets.usualMinutes;
    const isMinimal = minimal && (type === null || type === "usual" || type === "long")
      && facts.minutes >= minimal * 0.8 && facts.minutes <= minimal * 1.2 && (!steadyMinutes || facts.minutes < steadyMinutes * 0.8)
      && (!heartTotal || facts.heart.above / heartTotal < 0.2);
    if (isMinimal) {
      as = "minimal";
      const easy = part("easy", heartTotal ? clamp(1 - Math.max(0, facts.heart.above / heartTotal - 0.2) / 0.3) : null, { above: heartTotal ? round((facts.heart.above / heartTotal) * 100) : null });
      const time = part("time", clamp(facts.minutes / minimal), { done: round(facts.minutes), planned: minimal });
      score = weighted("minimal", { easy, time });
    } else {
      // A progression and a technique drill by their own length, without the drift (built on purpose, or the
      // stroke rate changing); the progression's build left out of its zone 2 by the facts.
      as = facts.extra === "progression" || facts.extra === "technique" ? facts.extra : type === "long" ? "long" : "usual";
      const plannedMinutes = facts.extraMinutes ?? (as === "long" ? targets.longMinutes : targets.usualMinutes);
      // In zone 2 counts whole, below it half (easy, if not the aim; whole on a day eased), above it nothing.
      const zone = part("zone", heartTotal ? (facts.heart.inside + facts.heart.below * (eased ? 1 : 0.5)) / heartTotal : null, { inside: heartTotal ? round((facts.heart.inside / heartTotal) * 100) : null, above: heartTotal ? round((facts.heart.above / heartTotal) * 100) : null });
      const time = part("time", plannedMinutes ? clamp(facts.minutes / plannedMinutes) : null, { done: round(facts.minutes), planned: plannedMinutes });
      // The heart drifting up to 5 % is fine, from 10 % on it is the full loss.
      const driftValue = facts.extra ? null : facts.drift;
      const drift = part("drift", driftValue == null ? null : clamp(1 - (driftValue - 5) / 5), { drift: driftValue == null ? null : Math.round(driftValue * 10) / 10 });
      score = weighted("steady", { zone, time, drift });
      // The start, told but not scored: the first three minutes' power at most 5 % over the power to start at is
      // fine, 20 % over it or more too fast (the heart then climbs early and stays up).
      if (targets.watts && facts.startPower && !facts.extra) {
        const over = facts.startPower / targets.watts;
        part("start", clamp(1 - (over - 1.05) / 0.15), { power: round(facts.startPower), watts: targets.watts, info: true });
      }
    }
  }
  if (score == null) return null;
  // Another kind than planned is no fault: scored as ridden, only told.
  // An extra in place of its kind is no swap: a pyramid for intervals, a progression or a drill for a steady day.
  const inPlace = (as === "minimal" || as === "progression" || as === "technique") ? type === "usual" || type === "long"
    : as === "drive" ? type === "drive" : as === "pyramid" ? type === "intervals" : as === "ftpTest" ? type?.startsWith("ftpTest") : false;
  const swapped = Boolean(type) && type !== as && !inPlace;
  return { score, as, planned: type, swapped, approx: !planned, eased, parts };
}

// One week of the plan against the workouts: the training days planned and ridden, the longer workouts and the
// interval workouts planned and done (a longer one counted as one of at least 90 % of its planned time), and the
// average score. log: the plan's days; workouts: [{ day, minutes, kind, ftpTest, score }]. Today counts only once
// ridden, as it is still open; the days after it not at all. { monday, planned, ridden, long: [done, planned], intervals: [done, planned], score }.
export function weekAdherence(log, workouts, monday, today, excuses = {}) {
  const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index)).filter((day) => day <= today);
  const inWeek = weekOf(workouts, monday).filter((workout) => workout.day <= today);
  const riddenOn = (day) => inWeek.some((workout) => workout.day === day);
  // A day excused and not ridden is no day missed: it leaves the plan.
  const plannedDays = days.filter((day) => log[day] && (riddenOn(day) || (day < today && !excuses[day])));
  const ridden = new Set(inWeek.map((workout) => workout.day));
  const count = (type) => plannedDays.filter((day) => log[day].type === type).length;
  const longPlanned = count("long");
  const longDone = inWeek.filter((workout) => workout.kind === "steady" && log[workout.day]?.longMinutes && workout.minutes >= log[workout.day].longMinutes * 0.9).length;
  const intervalsDone = inWeek.filter(isIntervalSession).length;
  const driveDone = inWeek.filter((workout) => workout.drive).length;
  const scores = inWeek.map((workout) => workout.score).filter(Number.isFinite);
  return {
    monday,
    planned: plannedDays.length,
    ridden: plannedDays.filter((day) => ridden.has(day)).length,
    extra: [...ridden].filter((day) => !log[day]).length,
    excused: days.filter((day) => log[day] && excuses[day] && !riddenOn(day)).length,
    long: [Math.min(longDone, Math.max(longPlanned, longDone)), longPlanned],
    intervals: [intervalsDone, count("intervals")],
    drive: [driveDone, count("drive")],
    score: scores.length ? round(mean(scores)) : null,
  };
}

// The share of the planned training days ridden over the weeks given, 0–100, or null without any planned.
export function adherenceShare(weeks) {
  const planned = weeks.reduce((sum, week) => sum + week.planned, 0);
  return planned ? round((weeks.reduce((sum, week) => sum + week.ridden, 0) / planned) * 100) : null;
}

// The run of days in a row with a workout, up to today (or yesterday while today is still to ride); a day excused
// neither breaks it nor adds to it. { days, today: whether today is ridden }.
export function dayStreak(rideDays, today, excused = {}) {
  const set = new Set(rideDays);
  const ridden = set.has(today);
  let day = ridden ? today : addDays(today, -1);
  let days = 0;
  for (;;) {
    if (set.has(day)) days += 1;
    else if (!excused[day]) break;
    day = addDays(day, -1);
    if (day < addDays(today, -logDays)) break;
  }
  return { days, today: ridden };
}

// A plan period at a glance, up to today: the distance and the workouts, the days planned and how many were
// ridden, the mean score, and the same by week (Monday first). period: { start, end }; rides: [{ day, km, score }];
// log: the plan's days kept; excused: { day: excuse } (a day excused counts as neither planned nor missed).
export function periodSummary(period, rides, log, today, excused = {}) {
  const last = period.end && period.end < today ? period.end : today;
  const inside = (day) => day >= period.start && day <= last;
  const own = rides.filter((ride) => inside(ride.day));
  const rideDays = new Set(own.map((ride) => ride.day));
  const planned = Object.entries(log ?? {}).filter(([day, item]) => inside(day) && item?.type && item.type !== "off" && !excused[day]).map(([day]) => day);
  const scores = own.map((ride) => ride.score).filter(Number.isFinite);
  const sum = (list) => list.reduce((total, ride) => total + (ride.km || 0), 0);
  const weeks = new Map();
  for (const ride of own) {
    const monday = mondayKey(ride.day);
    const week = weeks.get(monday) ?? { monday, km: 0, rides: 0, scores: [] };
    week.km += ride.km || 0;
    week.rides += 1;
    if (Number.isFinite(ride.score)) week.scores.push(ride.score);
    weeks.set(monday, week);
  }
  const round = (value) => Math.round(value * 10) / 10;
  const meanOf = (list) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null);
  return {
    from: period.start,
    to: last,
    km: round(sum(own)),
    rides: own.length,
    planned: planned.length,
    done: planned.filter((day) => rideDays.has(day)).length,
    score: meanOf(scores),
    weeks: [...weeks.values()].sort((a, b) => a.monday.localeCompare(b.monday)).map((week) => ({ monday: week.monday, km: round(week.km), rides: week.rides, score: meanOf(week.scores) })),
  };
}
const mondayKey = (day) => {
  const date = new Date(`${day}T12:00:00Z`);
  return addDays(day, -((date.getUTCDay() + 6) % 7));
};

// The Mondays of the last weeks, oldest first, this week last.
export function lastMondays(today, weeks) {
  const monday = mondayOf(today);
  return Array.from({ length: weeks }, (_, index) => addDays(monday, (index - weeks + 1) * 7));
}

// The longest steady workout of each of the last weeks in minutes, oldest first, this week last:
// [{ monday, minutes }] with 0 for a week without one. workouts: [{ day, minutes, kind }].
export function longestMinutesByWeek(workouts, today, weeks = 8) {
  return lastMondays(today, weeks).map((monday) => {
    const inWeek = weekOf(workouts, monday).filter((workout) => workout.kind === "steady");
    return { monday, minutes: inWeek.length ? Math.round(Math.max(...inWeek.map((workout) => workout.minutes))) : 0 };
  });
}

// The power at a zone 2 heart rate over time: each steady workout's point, and the line through the last ones'
// as watts gained per four weeks. points: [{ day, watts }]; { points, perFourWeeks } with perFourWeeks null
// under four points or two weeks.
export function zoneTwoTrend(points) {
  const sorted = [...points].filter((point) => point.watts > 0).sort((a, b) => a.day.localeCompare(b.day));
  if (sorted.length < 4) return { points: sorted, perFourWeeks: null };
  const xs = sorted.map((point) => noon(point.day) / dayMs);
  if (xs.at(-1) - xs[0] < 14) return { points: sorted, perFourWeeks: null };
  const meanX = mean(xs);
  const meanY = sorted.reduce((sum, point) => sum + point.watts, 0) / sorted.length;
  const slope = xs.reduce((sum, x, index) => sum + (x - meanX) * (sorted[index].watts - meanY), 0) / xs.reduce((sum, x) => sum + (x - meanX) ** 2, 0);
  return { points: sorted, perFourWeeks: Math.round(slope * 28 * 10) / 10 };
}

// Fatigue by feel: the last three rated workouts each felt harder than usual (an effort 2 or more above the median
// of the four weeks before them, or a weak feel) at a heart rate no higher than usual. workouts: [{ day, rpe, feel,
// avgHeartRate }], rpe 1–10 and feel 0–100 or null. { days, rpe, usualRpe } or null.
export function fatigueByFeel(workouts, today) {
  const rated = workouts.filter((workout) => workout.day <= today && (workout.rpe > 0 || Number.isFinite(workout.feel))).sort((a, b) => a.day.localeCompare(b.day));
  const last = rated.slice(-3);
  if (last.length < 3 || last[0].day < addDays(today, -10)) return null;
  const before = rated.filter((workout) => workout.day < last[0].day && workout.day >= addDays(last[0].day, -28));
  const median = (values) => {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
  };
  const usualRpe = median(before.map((workout) => workout.rpe || null));
  const usualHeart = median(before.map((workout) => workout.avgHeartRate));
  const harder = (workout) => (usualRpe != null && workout.rpe >= usualRpe + 2) || (Number.isFinite(workout.feel) && workout.feel <= 25);
  const calmHeart = (workout) => usualHeart == null || !(workout.avgHeartRate > usualHeart + 3);
  if (!last.every((workout) => harder(workout) && calmHeart(workout))) return null;
  return { days: last.length, rpe: median(last.map((workout) => workout.rpe || null)), usualRpe };
}

// A week's overall score, 0–100: keeping to the plan (the planned days ridden 40, the longer workouts 15, the
// intervals 10) and riding well (the workouts' average score 35); the parts without a plan or a score left out and
// the rest weighed up. week: weekAdherence's. Null with nothing to go by, and for a week without planned days: its
// workouts' scores alone would read as a plan kept.
export function weekScore(week) {
  if (!week.planned) return null;
  const parts = [
    [40, week.planned ? week.ridden / week.planned : null],
    [15, week.long?.[1] ? Math.min(1, week.long[0] / week.long[1]) : null],
    [10, week.intervals?.[1] ? Math.min(1, week.intervals[0] / week.intervals[1]) : null],
    [35, week.score != null ? week.score / 100 : null],
  ].filter(([, share]) => share != null);
  const total = parts.reduce((sum, [weight]) => sum + weight, 0);
  return total ? Math.round((parts.reduce((sum, [weight, share]) => sum + weight * share, 0) / total) * 100) : null;
}

// Kinomap routes ridden before that fit a planned distance, those ridden longest ago first: each route (by name)
// with its usual distance and the last day ridden. rides: [{ name, km, day, kind }]; range: [fromKm, toKm].
// [{ name, km, last }] up to count; the nearest in length when none fits.
export function routeSuggestions(rides, range, count = 3) {
  const routes = new Map();
  for (const ride of rides) {
    if (ride.kind !== "steady" || !ride.name || !(ride.km > 0) || ride.workout) continue;
    const route = routes.get(ride.name) ?? { name: ride.name, kms: [], last: "", activity: null };
    route.kms.push(ride.km);
    if (ride.day > route.last) route.last = ride.day;
    // The latest ride known in Kinomap, for a link to it.
    if (ride.activity && (!route.activityDay || ride.day >= route.activityDay)) Object.assign(route, { activity: ride.activity, activityDay: ride.day });
    routes.set(ride.name, route);
  }
  const list = [...routes.values()].map((route) => ({ name: route.name, km: Math.max(...route.kms), last: route.last, activity: route.activity }));
  const fits = list.filter((route) => route.km >= range[0] - 0.05 && route.km <= range[1] + 0.05).sort((a, b) => a.last.localeCompare(b.last));
  if (fits.length) return fits.slice(0, count);
  const middle = (range[0] + range[1]) / 2;
  return list.sort((a, b) => Math.abs(a.km - middle) - Math.abs(b.km - middle)).slice(0, Math.min(count, 2));
}

// The efforts a workout's name tells: "6x2 min", "6× 2 min" or "2 x 10 min" as { repeats, minutes }, or null.
export function effortsInName(name) {
  const match = /(\d+)\s*[x×]\s*(\d+)\s*min/i.exec(name ?? "");
  return match ? { repeats: Number(match[1]), minutes: Number(match[2]) } : null;
}

// The workouts made in the Kinomap creator, ridden before, for a planned day: the FTP test by "FTP" and its
// minutes in the name, intervals by the other workouts of efforts; for intervals the one whose name tells the
// planned efforts first, then those of the planned length, then the rest, each those ridden longest ago first.
// rides as routeSuggestions'; type: the plan's day type; intervals: the plan's { repeats, minutes }. [{ name, last, exact }].
export function workoutSuggestions(rides, type, count = 3, intervals = null) {
  const byName = new Map();
  for (const ride of rides) {
    if (!ride.name) continue;
    const isTest = /\bftp\b/i.test(ride.name);
    const wanted = type === "ftpTestShort" ? isTest && /\b5\s*min/i.test(ride.name)
      : type === "ftpTest" ? isTest && /\b20\s*min/i.test(ride.name)
      : type === "intervals" ? !isTest && ride.kind === "intervals" : false;
    if (!wanted) continue;
    const last = byName.get(ride.name)?.last ?? "";
    byName.set(ride.name, { name: ride.name, last: ride.day > last ? ride.day : last });
  }
  const rank = (item) => {
    const efforts = effortsInName(item.name);
    if (!intervals || !efforts) return 2;
    return efforts.minutes === intervals.minutes ? (efforts.repeats === intervals.repeats ? 0 : 1) : 2;
  };
  return [...byName.values()].map((item) => ({ ...item, exact: rank(item) === 0 }))
    .sort((a, b) => rank(a) - rank(b) || a.last.localeCompare(b.last)).slice(0, count);
}

// The FTP from a 20-minute test: 95 % of its best 20 minutes, the latest such test after the FTP typed last.
// tests: [{ day, best20 }] (watts, null without power); typedFrom: the day of the FTP typed last, or null.
// { day, best20, ftp } or null.
export function ftpFromTest(tests, typedFrom) {
  const latest = tests.filter((test) => test.best20 > 0 && (!typedFrom || test.day > typedFrom)).sort((a, b) => a.day.localeCompare(b.day)).at(-1);
  return latest ? { day: latest.day, best20: Math.round(latest.best20), ftp: Math.round(latest.best20 * 0.95) } : null;
}

// The Kinomap creator's workouts made for the plan, by name; a sport's list starts from these until changed.
export const defaultKinomapWorkouts = {
  rowing: ["FTP test 5 min", "FTP test 20 min", "Intervaly 2x2 min", "Intervaly 3x2 min", "Intervaly 4x2 min", "Intervaly 5x2 min", "Intervaly 6x2 min", "Intervaly 7x2 min", "Intervaly 8x2 min", "Pyramida 1-2-3-2-1 min", "Progrese 30 min", "Technika tempo záběrů 20 min", "Síla záběru 20 min", "Síla záběru 30 min", "Minimální jízda 10 min"],
};

// The steps of the user's own Kinomap workouts, by name: Kinomap Creator keeps no types, nor a cadence for rowing,
// so they are kept here, and an import of the workout splits its laps by them. A step is { seconds, percent
// (resistance) | null, targetType: "cadence" | "power" | null, target | null, intensity }.
const step = (seconds, percent, cadence, intensity) => ({ seconds, percent, targetType: cadence ? "cadence" : null, target: cadence, intensity });
export const defaultKinomapPlans = {
  rowing: {
    "FTP test 5 min": [
      step(600, 37, 22, "warmup"), step(30, 44, 26, "active"), step(60, 30, 20, "recovery"), step(30, 44, 26, "active"), step(60, 30, 20, "recovery"),
      step(30, 44, 26, "active"), step(270, 30, 20, "recovery"), step(300, 44, 27, "active"), step(480, 37, 20, "cooldown"),
    ],
    "FTP test 20 min": [
      step(600, 37, null, "warmup"), step(60, 44, null, "active"), step(60, 30, null, "recovery"), step(60, 44, null, "active"), step(60, 30, null, "recovery"),
      step(60, 44, null, "active"), step(300, 30, null, "recovery"), step(300, 44, null, "active"), step(600, 44, null, "active"), step(300, 44, null, "active"),
      step(480, 37, null, "cooldown"),
    ],
    "Intervaly 2x2 min": [
      step(600, 37, null, "warmup"), step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(300, 37, null, "cooldown"),
    ],
    "Intervaly 3x2 min": [
      step(600, 37, null, "warmup"), step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(120, 30, null, "recovery"),
      step(120, 75, null, "active"), step(300, 37, null, "cooldown"),
    ],
    "Intervaly 4x2 min": [
      step(600, 37, null, "warmup"), step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(120, 30, null, "recovery"),
      step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(300, 37, null, "cooldown"),
    ],
    "Intervaly 5x2 min": [
      step(600, 37, null, "warmup"), step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(120, 30, null, "recovery"),
      step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"),
      step(300, 37, null, "cooldown"),
    ],
    "Intervaly 6x2 min": [
      step(600, 37, null, "warmup"), step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(120, 30, null, "recovery"),
      step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"),
      step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(300, 37, null, "cooldown"),
    ],
    "Intervaly 7x2 min": [
      step(600, 37, null, "warmup"), step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(120, 30, null, "recovery"),
      step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"),
      step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(300, 37, null, "cooldown"),
    ],
    "Intervaly 8x2 min": [
      step(600, 37, null, "warmup"), step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(120, 30, null, "recovery"),
      step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"),
      step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(120, 75, null, "active"), step(120, 30, null, "recovery"),
      step(120, 75, null, "active"), step(300, 37, null, "cooldown"),
    ],
    "Pyramida 1-2-3-2-1 min": [
      step(600, 37, null, "warmup"), step(60, 75, null, "active"), step(60, 30, null, "recovery"), step(120, 75, null, "active"), step(120, 30, null, "recovery"),
      step(180, 75, null, "active"), step(180, 30, null, "recovery"), step(120, 75, null, "active"), step(120, 30, null, "recovery"), step(60, 75, null, "active"),
      step(300, 37, null, "cooldown"),
    ],
    "Progrese 30 min": [
      step(1320, 37, null, "active"), step(300, 44, null, "active"), step(180, 51, null, "active"), step(180, 30, null, "cooldown"),
    ],
    "Technika tempo záběrů 20 min": [
      step(240, 37, null, "warmup"), step(180, 37, 18, "active"), step(180, 37, 22, "active"), step(120, 37, 26, "active"), step(180, 37, 18, "active"),
      step(180, 37, 22, "active"), step(120, 37, 26, "active"),
    ],
    "Síla záběru 20 min": [
      step(180, 37, 22, "warmup"),
      ...[1, 2, 3, 4].flatMap((effort) => [step(120, 55, 19, "active"), ...(effort < 4 ? [step(120, 30, 20, "recovery")] : [])]),
      step(180, 37, 20, "cooldown"),
    ],
    "Síla záběru 30 min": [
      step(300, 37, 22, "warmup"),
      ...[1, 2, 3, 4, 5].flatMap((effort) => [step(180, 55, 19, "active"), ...(effort < 5 ? [step(120, 30, 20, "recovery")] : [])]),
      step(180, 37, 20, "cooldown"),
    ],
    "Minimální jízda 10 min": [
      step(600, 30, null, "active"),
    ],
  },
};

// The workouts' ids in Kinomap, by name, for a link to each; a saved id takes the place of these.
export const defaultKinomapIds = {
  rowing: {
    "FTP test 5 min": "86969", "FTP test 20 min": "86970", "Intervaly 2x2 min": "88445", "Intervaly 3x2 min": "88444", "Intervaly 4x2 min": "86981",
    "Intervaly 5x2 min": "86982", "Intervaly 6x2 min": "86983", "Intervaly 7x2 min": "86984", "Intervaly 8x2 min": "86985", "Pyramida 1-2-3-2-1 min": "86988",
    "Progrese 30 min": "86989", "Technika tempo záběrů 20 min": "86991", "Síla záběru 20 min": "91456", "Síla záběru 30 min": "91454", "Minimální jízda 10 min": "86992",
  },
};

// A Kinomap workout's id from what was typed: the id itself, or a link to it (Kinomap's page or the creator's);
// "" for nothing typed, null for neither.
export function kinomapIdFrom(text) {
  const value = String(text ?? "").trim();
  if (!value) return "";
  if (/^\d+$/.test(value)) return value;
  return value.match(/kinomap\.com\/.*?workout\/(?:create\/)?(\d+)/i)?.[1] ?? null;
}

// A Kinomap video's id from what was typed: the id itself or a link to it ("…/browse/watch/889418"), or for a
// coaching video or a workout its path ("coaching/906"); "" for nothing typed, null for neither.
export function kinomapVideoIdFrom(text) {
  const value = String(text ?? "").trim();
  if (!value) return "";
  if (/^\d+$/.test(value)) return value;
  const match = value.match(/kinomap\.com\/.*?(watch|coaching|workout)\/(\d+)/i);
  return !match ? null : match[1].toLowerCase() === "watch" ? match[2] : `${match[1].toLowerCase()}/${match[2]}`;
}

// The pages of a Kinomap video and of a ride in Kinomap.
export const kinomapVideoLink = (id) => `https://www.kinomap.com/en-us/browse/${String(id).includes("/") ? id : `watch/${id}`}`;
export const kinomapActivityLink = (id) => `https://www.kinomap.com/en-us/browse/training-log/${id}`;

// The page of a Kinomap workout.
export const kinomapLink = (id) => `https://www.kinomap.com/en-us/browse/workout/${id}`;

// Workouts made for the plan after a sport's list may have been saved: added to a saved list when missing, before
// its first interval workout, with their steps and notes (a saved one of the name kept).
export const addedKinomapWorkouts = { rowing: ["Intervaly 2x2 min", "Intervaly 3x2 min", "Síla záběru 20 min", "Síla záběru 30 min"] };
export function withAddedWorkouts(sport, names, plans, notes) {
  const added = (addedKinomapWorkouts[sport] ?? []).filter((name) => !names.includes(name));
  if (!added.length) return { names, plans, notes };
  // Interval workouts before the list's first intervals, the others at its end.
  const intervals = added.filter((name) => /^intervaly/i.test(name));
  const others = added.filter((name) => !intervals.includes(name));
  const at = names.findIndex((name) => /^intervaly/i.test(name));
  const merged = [...(at < 0 ? [...names, ...intervals] : [...names.slice(0, at), ...intervals, ...names.slice(at)]), ...others];
  const pick = (from) => Object.fromEntries(added.filter((name) => from?.[sport]?.[name]).map((name) => [name, from[sport][name]]));
  return { names: merged, plans: { ...pick(defaultKinomapPlans), ...plans }, notes: { ...pick(defaultKinomapNotes), ...notes } };
}

// The descriptions of those workouts as written in Kinomap Creator, by name, shown with their steps.
export const defaultKinomapNotes = {
  rowing: {
    "FTP test 5 min": "Test maximálního výkonu na 5 minut (pro odhad FTP).\nOdpor drž po celý test stejný (stupeň 7), výkon zvyšuj tempem a silou záběru, 24–30 záběrů/min.\nRozjezdy svižně, ne naplno.\n5 min NAPLNO: start kolem 130–150 W, rovnoměrně, poslední minuta na doraz.\nNejez těsně před jízdou, měj pití a hrudní pás na tep.",
    "FTP test 20 min": "Test FTP: 20 minut naplno, FTP = 95 % průměrného výkonu.\nOdpor drž po celý test stejný (stupeň 7), výkon zvyšuj tempem a silou záběru, 24–28 záběrů/min.\nRozjezdy v tempu, které chceš držet v testu.\n20 min NAPLNO: prvních 5 min kolem 110–120 W opatrně, pak drž, posledních 5 min přidej.\nLepší začít pomaleji a zrychlit než odpadnout v půlce.\n2–3 dny po testu A, odpočatý, nejez těsně před jízdou.",
    "Intervaly 2x2 min": "Intervaly: 2 × 2 min svižně, mezi nimi 2 min volně.\nÚseky svižně, ale ať zvládneš oba; odpočinek opravdu volně.\nOdpor: úseky stupeň 11, odpočinky stupeň 5, rozjetí a vyjetí stupeň 6. Výkon drž tempem a silou záběru.\nCíl úseků zhruba 100–110 W (upřesní se po FTP testu).",
    "Intervaly 3x2 min": "Intervaly: 3 × 2 min svižně, mezi nimi 2 min volně.\nÚseky svižně, ale ať zvládneš všechny; odpočinky opravdu volně.\nOdpor: úseky stupeň 11, odpočinky stupeň 5, rozjetí a vyjetí stupeň 6. Výkon drž tempem a silou záběru.\nCíl úseků zhruba 100–110 W (upřesní se po FTP testu).",
    "Intervaly 4x2 min": "Intervaly: 4 × 2 min svižně, mezi nimi 2 min volně.\nÚseky svižně, ale ať zvládneš všechny; odpočinky opravdu volně.\nOdpor: úseky stupeň 11, odpočinky stupeň 5, rozjetí a vyjetí stupeň 6. Výkon drž tempem a silou záběru.\nCíl úseků zhruba 100–110 W (upřesní se po FTP testu).",
    "Intervaly 5x2 min": "Intervaly: 5 × 2 min svižně, mezi nimi 2 min volně.\nÚseky svižně, ale ať zvládneš všechny; odpočinky opravdu volně.\nOdpor: úseky stupeň 11, odpočinky stupeň 5, rozjetí a vyjetí stupeň 6. Výkon drž tempem a silou záběru.\nCíl úseků zhruba 100–110 W (upřesní se po FTP testu).",
    "Intervaly 6x2 min": "Intervaly: 6 × 2 min svižně, mezi nimi 2 min volně.\nÚseky svižně, ale ať zvládneš všechny; odpočinky opravdu volně.\nOdpor: úseky stupeň 11, odpočinky stupeň 5, rozjetí a vyjetí stupeň 6. Výkon drž tempem a silou záběru.\nCíl úseků zhruba 100–110 W (upřesní se po FTP testu).",
    "Intervaly 7x2 min": "Intervaly: 7 × 2 min svižně, mezi nimi 2 min volně.\nÚseky svižně, ale ať zvládneš všechny; odpočinky opravdu volně.\nOdpor: úseky stupeň 11, odpočinky stupeň 5, rozjetí a vyjetí stupeň 6. Výkon drž tempem a silou záběru.\nCíl úseků zhruba 100–110 W (upřesní se po FTP testu).",
    "Intervaly 8x2 min": "Intervaly: 8 × 2 min svižně, mezi nimi 2 min volně.\nÚseky svižně, ale ať zvládneš všechny; odpočinky opravdu volně.\nOdpor: úseky stupeň 11, odpočinky stupeň 5, rozjetí a vyjetí stupeň 6. Výkon drž tempem a silou záběru.\nCíl úseků zhruba 100–110 W (upřesní se po FTP testu).",
    "Pyramida 1-2-3-2-1 min": "Pyramida: svižně 1-2-3-2-1 min, volně vždy stejně dlouho jako úsek před tím.\nRozlož síly: prostřední 3 min jeď tak, ať druhá půlka pyramidy jde stejně svižně.\nOdpor: úseky stupeň 11, odpočinky stupeň 5, rozjetí a vyjetí stupeň 6.\nCíl úseků zhruba 100–110 W (upřesní se po FTP testu).",
    "Progrese 30 min": "Stupňovaná jízda: většinu klidně v Z2, na konci postupně přidej.\nPrvních 22 min jako běžná jízda v Z2 (tep 127–141), pak 5 min na horní hraně Z2 a 3 min těsně nad ní.\nOdpor: stupeň 6, pak 7 a 8, vyjetí stupeň 5. Tempo záběrů klidné, výkon silou záběru.\nMísto běžné delší jízdy jednou za 1–2 týdny.",
    "Technika tempo záběrů 20 min": "Technika: lehce na stupni 6, mění se jen tempo záběrů (SPM v názvu úseku).\n18 SPM: dlouhý záběr, síla z nohou, pomalý návrat. 26 SPM: rychleji, ale ne trhaně.\nTep držet v Z2; když vyleze výš, zpomal tempo, ne sílu.\nMísto běžné jízdy jednou za 1–2 týdny.",
    "Síla záběru 20 min": "Kratší silové záběry: 4 × 2 min na těžký odpor v pomalém tempu, síla z nohou. Na dny, kdy není čas na 30 minut.\nRozjetí 3 min; Technika na trenažéru před jízdou, když je čas.\nÚseky: stupeň 8, 18–20 záběrů/min. Trenažér W/záběr neukáže, hlídej watty: W/záběr = watty / tempo, cíl 5 a víc, tedy při 18 záběrech 90 W, při 19 záběrech 95 W, při 20 záběrech 100 W.\nKdyž watty nestačí, zatlač víc nohama; nezrychluj tempo.\nOdraz prudký s nataženými pažemi, návrat dopředu dvakrát pomaleji. Záda rovná, kříž netrhat.\nMezi úseky 2 min volně na stupni 5, vyjetí na stupni 6. Při bolesti zad nebo kolen stupeň 7 a o 2 záběry víc.",
    "Síla záběru 30 min": "Silové záběry: 5 × 3 min na těžký odpor v pomalém tempu, síla z nohou. Jednou týdně, ostatní jízdy klidné.\nNa začátek Technika na trenažéru (nohy, pak trup, pak paže), pak 5 min rozjetí.\nÚseky: stupeň 8, 18–20 záběrů/min. Trenažér W/záběr neukáže, hlídej watty: W/záběr = watty / tempo, cíl 5 a víc, tedy při 18 záběrech 90 W, při 19 záběrech 95 W, při 20 záběrech 100 W.\nKdyž watty nestačí, zatlač víc nohama; nezrychluj tempo.\nOdraz prudký s nataženými pažemi, návrat dopředu dvakrát pomaleji. Záda rovná, kříž netrhat.\nMezi úseky 2 min volně na stupni 5, vyjetí na stupni 6. Při bolesti zad nebo kolen stupeň 7 a o 2 záběry víc.\nV ostatních jízdách cíl 4,5 W/záběr: při 20 záběrech 90 W, při 22 záběrech 100 W.",
    "Minimální jízda 10 min": "Pro dny, kdy se nechce: 10 min úplně lehce na stupni 5.\nJde jen o to sednout si a udržet rutinu; tep klidně pod Z2.",
  },
};

// A Creator workout's description as plain text: its line breaks, kept as <br>, as new lines; null without one.
export function noteFromCreator(json) {
  const text = json?.data?.description ?? json?.description;
  return typeof text === "string" ? text.replace(/<br\s*\/?>/gi, "\n").trim() : null;
}

const plainName = (name) => String(name ?? "").replace(/^Kinomap\s*-\s*/i, "").trim().toLowerCase();

// The saved steps of the workout of that name (the "Kinomap - " the converter puts before it left out):
// { name, steps } or null.
export function planForName(plans, name) {
  const wanted = plainName(name);
  if (!wanted) return null;
  const found = Object.entries(plans ?? {}).find(([key, steps]) => plainName(key) === wanted && Array.isArray(steps) && steps.length);
  return found ? { name: found[0], steps: found[1] } : null;
}

// The steps as the converter's segments from startMs: one after another by their lengths.
export function segmentsFromSteps(steps, startMs) {
  let at = startMs;
  return steps.map((item) => {
    const segment = { startMs: at, intensity: item.intensity ?? "active" };
    if (item.percent > 0) segment.resistancePercent = item.percent;
    if (item.targetType && item.target > 0) Object.assign(segment, { targetType: item.targetType, target: item.target });
    at += Math.max(1, item.seconds || 0) * 1000;
    return segment;
  });
}

// Steps from a pasted plan: Kinomap Creator's workout as its API returns it ({ data: { intervals: [{ time, value }] } },
// time the length in seconds, value the resistance) or the steps' segments (each with its startMs) and the total
// length. Creator's steps get their types by the resistance: the higher half the work, a lower first the warm-up, a
// lower last the cool-down, the rest recovery. Null when nothing is read.
export function stepsFromCreator(json) {
  const intervals = json?.data?.intervals ?? json?.intervals;
  if (!Array.isArray(intervals) || !intervals.length) return null;
  const sorted = [...intervals].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const values = sorted.map((item) => Number(item.value)).filter(Number.isFinite);
  const middle = (Math.max(...values) + Math.min(...values)) / 2;
  return sorted.map((item, index) => {
    const hard = Math.max(...values) > Math.min(...values) && item.value > middle;
    const intensity = hard ? "active" : index === 0 ? "warmup" : index === sorted.length - 1 ? "cooldown" : "recovery";
    const cadence = Number(item.optimal_cadence);
    return { seconds: Number(item.time) || 60, percent: Number(item.value) || null, targetType: cadence > 0 ? "cadence" : null, target: cadence > 0 ? cadence : null, intensity };
  });
}
export function stepsFromSegments(segments, totalSeconds) {
  return segments.map((segment, index) => {
    const next = segments[index + 1]?.startMs ?? segments[0].startMs + totalSeconds * 1000;
    return {
      seconds: Math.max(1, Math.round((next - segment.startMs) / 1000)),
      percent: segment.resistancePercent ?? null,
      targetType: segment.targetType ?? null,
      target: segment.target ?? null,
      intensity: segment.intensity ?? "active",
    };
  });
}

// What a workout's name says it is: an FTP test by "FTP" and its minutes, intervals by "6x2 min", the least workout
// by "minimální" or "minimal", anything else an extra to ride for a change. { kind, repeats?, minutes? }.
export function workoutFromName(name) {
  if (/\bftp\b/i.test(name)) return /\b20\s*min/i.test(name) ? { kind: "ftpTest" } : /\b5\s*min/i.test(name) ? { kind: "ftpTestShort" } : { kind: "extra" };
  if (/minim/i.test(name)) return { kind: "minimal" };
  const efforts = effortsInName(name);
  if (efforts) return { kind: "intervals", ...efforts };
  // The extras the plan knows: a pyramid of efforts, a steady ride building at its end, a drill of stroke rates.
  const minutes = Number(/(\d+)\s*min\s*$/i.exec(name)?.[1]) || null;
  const extra = /pyramid/i.test(name) ? "pyramid" : /progres/i.test(name) ? "progression" : /techni/i.test(name) ? "technique" : /s[ií]la\s+z[aá]b[eě]r/i.test(name) ? "drive" : null;
  return { kind: "extra", extra, minutes };
}

// The last minutes of a progression, built up above zone 2 on purpose: left out of its time in zone 2.
export const progressionBuild = 8;

// The workouts to ride for the plan, from the names of those made: the interval workout of the planned efforts, the
// two FTP tests, the least workout, and the rest as extras; each null when none fits. intervals: the plan's
// { repeats, minutes }. { intervals, ftpTestShort, ftpTest, minimal, extras: [name], wanted: "6x2 min" }. The drive
// workout: the longest made up to half again the usual minutes (20 at the least), else the shortest.
export function pickWorkouts(names, intervals, usualMinutes = null) {
  const list = (names ?? []).map((name) => name.trim()).filter(Boolean).map((name) => ({ name, ...workoutFromName(name) }));
  const first = (test) => list.find(test)?.name ?? null;
  return {
    intervals: intervals ? first((item) => item.kind === "intervals" && item.repeats === intervals.repeats && item.minutes === intervals.minutes) : null,
    ftpTestShort: first((item) => item.kind === "ftpTestShort"),
    ftpTest: first((item) => item.kind === "ftpTest"),
    minimal: first((item) => item.kind === "minimal"),
    extras: list.filter((item) => item.kind === "extra").map((item) => item.name),
    pyramid: first((item) => item.extra === "pyramid"),
    progression: first((item) => item.extra === "progression"),
    technique: first((item) => item.extra === "technique"),
    drive: (() => {
      const drives = list.filter((item) => item.extra === "drive").sort((a, b) => (a.minutes ?? 0) - (b.minutes ?? 0));
      const most = Math.max(20, (usualMinutes ?? 0) * 1.5);
      return (drives.filter((item) => (item.minutes ?? 0) <= most).at(-1) ?? drives[0])?.name ?? null;
    })(),
    wanted: intervals ? `${intervals.repeats}x${intervals.minutes} min` : null,
  };
}

// The stretch of the minutes given at the highest average power, as [from, to] seconds; null without power.
function bestStretch(entry, minutes) {
  const { seconds = [], power = [] } = entry.records ?? {};
  const span = minutes * 60;
  let best = null;
  let sum = 0;
  let count = 0;
  let start = 0;
  for (let end = 0; end < seconds.length; end += 1) {
    if (Number.isFinite(power[end])) { sum += power[end]; count += 1; }
    while (seconds[end] - seconds[start] >= span) {
      if (Number.isFinite(power[start])) { sum -= power[start]; count -= 1; }
      start += 1;
    }
    if (seconds[end] - seconds[start] >= span - 2 && count && (!best || sum / count > best.average)) best = { average: sum / count, from: seconds[start] - 1, to: seconds[end] };
  }
  return best ? [best.from, best.to] : null;
}

// An FTP test's all-out part: the lap nearest the planned length (or of four minutes or more at the most power),
// with its two halves' average power. Laps by distance, none as long as the test, leave the stretch of the test's
// minutes (as planned, or by the workout's name) at the most power. { minutes, halves } or nulls.
export function testPart(entry, minutes) {
  const laps = (entry.laps ?? []).filter((lap) => lap.timerSeconds >= 180 && lap.avgPower > 0);
  const length = minutes ?? Number((entry.name ?? "").match(/(\d+)\s*min/i)?.[1]) ?? null;
  const lap = !laps.length ? null : minutes
    ? laps.reduce((best, item) => (Math.abs(item.timerSeconds - minutes * 60) < Math.abs(best.timerSeconds - minutes * 60) ? item : best))
    : laps.reduce((best, item) => (item.avgPower > best.avgPower ? item : best));
  const fits = lap && (!length || Math.abs(lap.timerSeconds - length * 60) <= length * 60 * 0.25);
  const stretch = fits ? [(lap.startMs - entry.startMs) / 1000, (lap.endMs - entry.startMs) / 1000] : length > 0 ? bestStretch(entry, length) : null;
  if (!stretch) return { minutes: null, halves: null };
  const { seconds, power = [] } = entry.records;
  const [from, to] = stretch;
  const middle = (from + to) / 2;
  const sums = [[0, 0], [0, 0]];
  seconds.forEach((second, index) => {
    if (second <= from || second > to || !Number.isFinite(power[index])) return;
    const half = sums[second <= middle ? 0 : 1];
    half[0] += power[index];
    half[1] += 1;
  });
  const halves = sums.every(([, count]) => count) ? sums.map(([sum, count]) => sum / count) : null;
  return { minutes: (to - from) / 60, halves };
}

// A week in short, monday to sunday: the planned days ridden of those planned, the distance and time ridden, the
// best workout by its score and the sets done on the mat. rides: [{ day, meters, seconds, score }]; planned: { day:
// plan item }; mat: { day: [{ minutes }] }. { planned, kept, km, minutes, rides, best: { day, score } | null,
// matSets, matMinutes, feel: the mean of the days felt (1–5) or null }. feel: { day: 1–5 }.
export function weekRecap(monday, rides, planned = {}, mat = {}, feel = {}) {
  const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  const inWeek = rides.filter((ride) => days.includes(ride.day));
  const plannedDays = days.filter((day) => planned[day]);
  const best = inWeek.filter((ride) => ride.score != null).reduce((top, ride) => (!top || ride.score > top.score ? ride : top), null);
  const sets = days.flatMap((day) => mat[day] ?? []);
  return {
    planned: plannedDays.length,
    kept: plannedDays.filter((day) => inWeek.some((ride) => ride.day === day)).length,
    km: inWeek.reduce((sum, ride) => sum + (ride.meters ?? 0), 0) / 1000,
    minutes: Math.round(inWeek.reduce((sum, ride) => sum + (ride.seconds ?? 0), 0) / 60),
    rides: inWeek.length,
    best: best ? { day: best.day, score: best.score } : null,
    matSets: sets.length,
    matMinutes: sets.reduce((sum, set) => sum + (set.minutes ?? 0), 0),
    feel: ((values) => (values.length ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10 : null))(days.map((day) => feel[day]).filter((value) => value >= 1)),
  };
}
