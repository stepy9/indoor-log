import { isFtpTest, workoutKind } from "../analysis.js";
import { dayKey } from "../diary.js";
import { decoupling, forSport, heartRateAt, heartRateOf, steps } from "../fitness.js";
import { valueOn } from "../history.js";
import { steadyCadence, steadyStartWatts } from "../plan.js";
import { easedReasons, logPlan, plannedDay, progressionBuild, scoreWorkout, testPart, timeAboveCap, timeInRange, workoutFromName } from "../training.js";
import { saveDefaults, savedDefaults } from "./preferences.js";
import { zone } from "./context.js";
import { excuses } from "./excuse.js";
import { feelLog } from "./feel.js";
import { ownPlans } from "./settings.js";

// Why the day was ridden easier on purpose, set at any time, before or after: illness, injury or fatigue given as
// the day's reason, else the day's feel 2 or less. { reason } or { feel }, or null.
export function easedDay(day) {
  const excuse = excuses()[day];
  if (excuse && easedReasons.has(excuse.reason)) return { reason: excuse.reason };
  const feel = feelLog()[day];
  return feel > 0 && feel <= 2 ? { feel } : null;
}

// The plan of each day as it stood before it, per sport, kept with the synced settings so every device scores alike.
export function planLog(sport) {
  return savedDefaults().trainingLog?.[sport] ?? {};
}

// Keeps the days ahead as now planned; the days gone by stay. Written only when something changed.
export function keepPlan(sport, days, plan, today) {
  const all = savedDefaults().trainingLog ?? {};
  const next = logPlan(all[sport], days, plan, today);
  if (JSON.stringify(next) !== JSON.stringify(all[sport] ?? {})) saveDefaults({ trainingLog: { ...all, [sport]: next } });
}

// The day the sport's training plan began: the first the Training section held from, else the first day of the
// plan kept; null without either.
export function planStart(sport) {
  const records = savedDefaults().fitness?.sports?.[sport]?.history?.plan ?? [];
  const from = records.filter((record) => !record.deleted && record.value && record.from).map((record) => record.from).sort()[0];
  return from ?? Object.keys(planLog(sport)).sort()[0] ?? null;
}

// Whether the sport has the Training section filled in: then it gets the Training tab and its workouts a score.
export const hasTraining = (settings, sport) => Boolean(settings.sports?.[sport]?.plan);
export const anyTraining = (settings) => Object.keys(settings.sports ?? {}).some((sport) => hasTraining(settings, sport));

// What scoring reads from a workout: its time, kind, the heart rate against the zone 2 range after the first three
// minutes, the drift, the laps and an FTP test's all-out part.
export function workoutFacts(entry, heart, planned) {
  const ftpTest = isFtpTest(entry);
  const named = workoutFromName(entry.name ?? "");
  const extra = named.kind === "extra" ? named.extra : null;
  let heartTimes = null;
  if (heart && entry.records?.heartRate) {
    const { seconds } = entry.records;
    const values = heartRateOf(entry);
    const dts = steps(seconds);
    const start = (seconds[0] ?? 0) + 180;
    // A progression's last minutes go above zone 2 on purpose: left out.
    const end = extra === "progression" ? (seconds.at(-1) ?? 0) - progressionBuild * 60 : Infinity;
    const times = { inside: 0, below: 0, above: 0 };
    seconds.forEach((second, index) => {
      const value = values[index];
      if (second < start || second > end || !(value > 0)) return;
      times[value < heart[0] ? "below" : value > heart[1] ? "above" : "inside"] += dts[index];
    });
    // Too little heart rate to go by (a strap off most of the time): left out.
    if (times.inside + times.below + times.above >= Math.max(60, ((entry.summary?.timerSeconds ?? 0) - 180) * 0.5)) heartTimes = times;
  }
  const test = ftpTest ? testPart(entry, planned?.type === "ftpTestShort" ? 5 : planned?.type === "ftpTest" ? 20 : null) : null;
  return {
    minutes: (entry.summary?.timerSeconds ?? 0) / 60,
    extra,
    extraMinutes: extra === "progression" || extra === "technique" ? named.minutes : null,
    // A drive workout's efforts: those of its saved steps, else four in 20 minutes and five in 30 or more.
    driveRepeats: extra === "drive" ? (ownPlans(entry.sport)[(entry.name ?? "").replace(/^Kinomap\s*-\s*/i, "").trim()]?.filter((item) => item.intensity === "active").length || (named.minutes >= 30 ? 5 : 4)) : null,
    kind: workoutKind(entry),
    ftpTest,
    heart: heartTimes,
    drift: decoupling(entry)?.percent ?? null,
    laps: (entry.laps ?? []).map((lap) => ({ seconds: lap.timerSeconds ?? (lap.endMs - lap.startMs) / 1000, power: lap.avgPower ?? null, cadence: lap.avgCadence ?? null, intensity: lap.intensity ?? null })),
    // The start: the average power of the first three minutes, against the power the day said to start at.
    startPower: (() => {
      const { seconds = [], power = [] } = entry.records ?? {};
      const first = seconds.map((second, index) => index).filter((index) => seconds[index] - seconds[0] < 180 && power[index] > 0);
      return seconds.at(-1) - seconds[0] >= 360 && first.length >= 60 ? first.reduce((sum, index) => sum + power[index], 0) / first.length : null;
    })(),
    testMinutes: test?.minutes ?? null,
    testHalves: test?.halves ?? null,
  };
}

// The Training section and zone 2 as they stood on the workout's day; null when the section was not filled in then.
export function dayTargets(settings, entry) {
  const own = settings.sports?.[entry.sport] ?? {};
  if (!valueOn(own.history?.plan, dayKey(entry.startMs, settings.timeZone ?? zone), own.plan)) return null;
  const then = forSport(settings, entry.sport, entry.startMs);
  const bounds = [then.heartRateZones[1], then.heartRateZones[2]].map((fraction) => heartRateAt(fraction, then));
  return { heart: bounds.every(Number.isFinite) ? bounds.map(Math.round) : null };
}

// A workout's score against its day's plan, or against the current plan's targets for a day without one; null
// for a sport without the Training section or with nothing to score by. plan: the sport's current plan.
// With the settings, a day without its plan goes by the settings of its day: no score before the Training section
// was filled in, and zone 2 by the heart rate zones of then.
export function scoreFor(entry, plan, settings = null) {
  if (!plan) return null;
  const day = dayKey(entry.startMs, zone);
  const planned = planLog(entry.sport)[day] ?? null;
  const then = planned || !settings ? {} : dayTargets(settings, entry);
  if (!then) return null;
  const targets = planned ?? { ...plannedDay(null, plan), ...then };
  return scoreWorkout(workoutFacts(entry, targets.heart, planned), planned, targets, easedDay(day));
}

// What a steady workout was given to hold, for its chart: the heart rate in zone 2 and the cadence as ranges, the
// power to start at as one value, each with the shares of time below, inside and above after the first three
// minutes. From the day's plan as kept, else (before the plan kept them) zone 2 of the day and the sport's cadence;
// the watts only from a kept plan: one kept before it held them goes by the workouts before its day, as the plan
// then did. workouts: the sport's, as nextStep's. Null for a sport without the Training section then, or a workout
// not steady.
// An easy ride of another kind (a fartlek's changing rate, a recovery ride) gets only the heart rate's zone 2 band,
// with the time over its top, the cap.
const cappedKinds = ["fartlek", "recovery"];

export function steadyTargets(entry, settings, workouts = []) {
  const kind = workoutKind(entry);
  if (!settings.sports?.[entry.sport]?.plan || isFtpTest(entry) || (kind !== "steady" && !cappedKinds.includes(kind))) return null;
  const planned = planLog(entry.sport)[dayKey(entry.startMs, zone)] ?? null;
  const then = planned ? null : dayTargets(settings, entry);
  if (kind !== "steady") {
    const heart = dayTargets(settings, entry)?.heart;
    if (!heart || !entry.records?.heartRate) return null;
    const seconds = entry.records.seconds ?? [];
    const values = heartRateOf(entry);
    return { heartRate: { range: heart, shares: timeInRange(seconds, values, heart, 180), cap: heart[1], over: timeAboveCap(seconds, values, heart[1]) } };
  }
  if (!planned && !then) return null;
  // No heart rate band for one without its heart rate (read wrong).
  const heart = entry.records?.heartRate ? planned?.heart ?? then?.heart ?? null : null;
  const cadence = planned?.cadence ?? steadyCadence[entry.sport] ?? null;
  const day = dayKey(entry.startMs, zone);
  const watts = !planned ? null : "watts" in planned ? planned.watts : steadyStartWatts(workouts.filter((workout) => workout.day < day), planned.heart, day);
  const { seconds = [] } = entry.records ?? {};
  const shares = (values, range) => (range && values ? timeInRange(seconds, values, range, 180) : null);
  const targets = {
    heartRate: heart && { range: heart, shares: shares(entry.records?.heartRate ? heartRateOf(entry) : null, heart),
      // The time over the range's top, the cap the ride is held under, from the very start.
      cap: heart[1], over: entry.records?.heartRate ? timeAboveCap(seconds, heartRateOf(entry), heart[1]) : null },
    cadence: cadence && { range: cadence, shares: shares(entry.records?.cadence, cadence) },
    power: watts ? { value: watts } : null,
  };
  return Object.values(targets).some(Boolean) ? targets : null;
}

// The average power while the heart rate was in zone 2, from the fifth minute on (the heart catching up before);
// null with under three minutes of it or without power.
export function zoneTwoWatts(entry, heart) {
  if (!heart || !entry.records?.heartRate || !entry.records?.power) return null;
  const { seconds, power } = entry.records;
  const values = heartRateOf(entry);
  const dts = steps(seconds);
  const start = (seconds[0] ?? 0) + 300;
  let sum = 0;
  let time = 0;
  seconds.forEach((second, index) => {
    if (second < start || !(values[index] >= heart[0] && values[index] <= heart[1]) || !Number.isFinite(power[index])) return;
    sum += power[index] * dts[index];
    time += dts[index];
  });
  return time >= 180 ? sum / time : null;
}
