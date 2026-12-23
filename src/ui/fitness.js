import { cleanEntries } from "./entries.js";
import { planLevelText } from "./units.js";
import { labelCells, node } from "./dom.js";
import { ftpRecords, weightRecords, activityLoad, estimateMaxHeartRate, ftpOn, ftpSourceOn, ftpSuggestion, curveDurations, decoupling, outputAtHeartRate, commonHeartRate, heartRateWindow, heartRateAtOutput, commonOutput, outputWindow, fatigueDays, fitnessDays, forSport, formState, formSummary, heartRateAt, freshInDays, goalForecast, goalPlan, weightOn, heartRateZones, loadHistory, powerCurve, powerZones, timeInZones, lapHeartRates, focusAdvice, trainingFocus } from "../fitness.js";
import { bestTime, effortDistances, isFtpTest, workoutKind } from "../analysis.js";
import { longestByWeek, nextStep, planAdvice, steadyCadence, steadyStartWatts, suggestedLevels, trainingDays, weekChecklist, weekPlan, planSpan, outlookWeeks } from "../plan.js";
import { axisTicks, dayMs, mondayOf, noon, todayKey } from "../dates.js";
import { bodyPoints } from "../reminders.js";
import { hrvDays, hrvOn, hrvSeries } from "../hrv.js";
import { highSleepDebt, shortSleepHours, sleepDebtOn, sleepOn } from "../sleep.js";
import { feverish, illnessSigns } from "../illness.js";
import { sleepText } from "./diary.js";
import { bodyHistory, goalOn, addFtpRecord, currentFtp, dismiss, dismissed, openSettings, perKgText, setByHand, setMaxHeartRate, settingsFor, typedMaxHeartRate } from "./settings.js";
import { addDays, dayKey, weekNumber } from "../diary.js";
import { anyTraining, hasTraining, keepPlan, planLog } from "./score.js";
import { excuseIcons, excuses, swaps } from "./excuse.js";
import { gameDays, withHardGames } from "../games.js";
import { gameAnswers, gameSettings } from "./games.js";
import { defaultKinomapWorkouts, workoutFromName, comeback, healthDays, healthReasons, healthSpells, healthWeekDays, pickWorkouts, recentlyUnwell, withAddedWorkouts } from "../training.js";
import { regularity } from "../regularity.js";
import { goalFor, yearProgress } from "../year-goal.js";
import { bandText, strokeBands, strokeDistances } from "../technique.js";
import { hoverTip, infoHint, tipOn } from "./info.js";
import { renderLimited } from "./more.js";
import { saveDefaults, savedDefaults, settingsChanged } from "./preferences.js";
import { byId, displayNumber, formatDuration, locale, sportLabel, state, t, zone } from "./context.js";

// The Analysis tab: training load with fitness, fatigue and form, time in zones, the power curve and aerobic decoupling.

const sports = ["rowing", "cycling", "running"];
const ranges = { six: 42, quarter: 91, year: 365, all: Infinity };

const remembered = () => savedDefaults().fitness ?? {};

const view = {
  entries: [],
  sport: remembered().sport ?? "all",
  range: Object.hasOwn(ranges, remembered().range) ? remembered().range : "quarter",
  // The records show the best powers by duration or the best times by distance.
  recordsBy: "duration",
  // The aerobic efficiency as the output per beat ("beat") or as the output at a set heart rate ("heart").
  efficiencyBy: ["heart", "output"].includes(remembered().efficiencyBy) ? remembered().efficiencyBy : "beat",
  efficiencyHeart: Number.isFinite(remembered().efficiencyHeart) ? remembered().efficiencyHeart : null,
  efficiencyOutput: Number.isFinite(remembered().efficiencyOutput) ? remembered().efficiencyOutput : null,
  efficiencyShort: remembered().efficiencyShort === true,
  // The rowing technique's bands of stroke rates switched off in the legend, by their first rate.
  techniqueMetric: remembered().techniqueMetric === "power" ? "power" : "distance",
  hiddenStrokeBands: Array.isArray(remembered().hiddenStrokeBands) ? remembered().hiddenStrokeBands : [],
  layout: null,
};

let openActivity = () => {};


const dayText = (key, options = { day: "numeric", month: "numeric", year: "numeric" }) => new Intl.DateTimeFormat(locale(), { timeZone: "UTC", ...options }).format(new Date(noon(key)));

const ofSport = (entries) => (view.sport === "all" ? entries : entries.filter((entry) => entry.sport === view.sport));

function inRange(entries, offset = 0) {
  const days = ranges[view.range];
  if (!Number.isFinite(days)) return offset ? [] : entries;
  const to = addDays(todayKey(zone), 1 - offset * days);
  const from = addDays(to, -days);
  return entries.filter((entry) => {
    const day = dayKey(entry.startMs, zone);
    return day >= from && day < to;
  });
}

function save(patch) {
  saveDefaults({ fitness: { ...remembered(), ...patch } });
}

// info: what the values mean, in a tooltip from an ⓘ in the corner, opened by hover or, on a phone, a tap.
// tones: a colour for each range row, in order ("fresh", "neutral", "building", "over" or "" for none).
function tile(label, value, note = "", className = "", info = "", tones = []) {
  const element = node("div", { class: `diary-tile ${className}` });
  element.append(node("span", { class: "diary-tile-label" }, label), node("span", { class: "diary-tile-value" }, value));
  if (info) element.append(infoHint(info, tones));
  if (note) element.append(node("span", { class: "diary-tile-change" }, note));
  return element;
}

// What the library says the thresholds typed by hand have fallen behind: a higher FTP since the record in force,
// or a heart rate above the maximum. Each can be taken into the settings or turned down for good.
function renderSuggestions(settings) {
  const turnedDown = dismissed();
  const items = [];
  const present = sports.filter((sport) => view.entries.some((entry) => entry.sport === sport));
  for (const sport of present) {
    const ftp = ftpSuggestion(settings, sport);
    if (ftp && !turnedDown.has(`ftp-${sport}-${ftp.from}-${ftp.ftp}`)) {
      items.push({
        key: `ftp-${sport}-${ftp.from}-${ftp.ftp}`,
        text: t("suggestFtp", { sport: sportLabel(sport), ftp: ftp.ftp, current: currentFtp(settings, sport), date: dayText(ftp.from), name: ftp.entry.name ?? "" }),
        apply: () => addFtpRecord(sport, { from: ftp.from, ftp: ftp.ftp }),
        entry: ftp.entry,
      });
    }
  }
  // A sport's own maximum, then the general one against every sport without its own.
  const maxFor = (sport) => {
    const typed = typedMaxHeartRate(sport);
    if (!typed) return;
    const own = view.entries.filter((entry) => (sport ? entry.sport === sport : !typedMaxHeartRate(entry.sport)));
    const recorded = estimateMaxHeartRate(own);
    if (!(recorded > typed)) return;
    const key = `max-${sport ?? "general"}-${recorded}`;
    if (turnedDown.has(key)) return;
    const entry = own.find((item) => item.summary.maxHeartRate === recorded);
    items.push({
      key,
      text: t(sport ? "suggestSportMax" : "suggestMax", { sport: sport ? sportLabel(sport) : "", recorded, typed, date: entry ? dayText(dayKey(entry.startMs, zone)) : "" }),
      apply: () => setMaxHeartRate(sport, recorded),
      entry,
    });
  };
  maxFor(null);
  for (const sport of present) maxFor(sport);
  const box = byId("fitnessSuggestions");
  box.hidden = !items.length;
  box.replaceChildren(...items.map((item) => {
    const row = node("div", { class: "fitness-suggestion" });
    const text = node("span", { class: "fitness-suggestion-text" }, item.text);
    const actions = node("div", { class: "fitness-suggestion-actions" });
    if (item.entry) {
      const open = node("button", { type: "button", class: "link-button" }, t("suggestOpen"));
      open.addEventListener("click", () => openActivity(item.entry));
      actions.append(open);
    }
    const ignore = node("button", { type: "button", class: "outline-button" }, t("suggestIgnore"));
    ignore.addEventListener("click", () => {
      dismiss(item.key);
      render();
    });
    const apply = node("button", { type: "button", class: "export-button" }, t("suggestApply"));
    apply.addEventListener("click", () => {
      item.apply();
      settingsChanged();
    });
    actions.append(ignore, apply);
    row.append(text, actions);
    return row;
  }));
}

// The goals of the sports shown, each with its plan from the load the page shows, nearest first.
// The form aimed at is fresh (+15), or above 0 when the fitness is too low for that, as in the Fresh tile.
function shownGoals(history, settings) {
  const level = freshInDays(history, 15) ? 15 : 0;
  const shown = view.sport === "all" ? sports.filter((sport) => view.entries.some((entry) => entry.sport === sport)) : [view.sport];
  return shown.map((sport) => {
    const goal = settings.sports[sport]?.goal;
    const plan = goal?.day ? goalPlan(history, goal.day, level) : null;
    return plan && { sport, goal, plan, level };
  }).filter(Boolean).sort((a, b) => a.goal.day.localeCompare(b.goal.day));
}

// The next step for one sport, the one shown or, with all of them, the one trained most in the last four weeks:
// the distance of the longer workout to pick a video by, the usual one, the week's distance and the intervals.
// The plan for one sport from the library: the one given or, with all, the one trained most in the last four
// weeks; with the next seven days laid out on its training days. Shared with the diary's calendar.
// { sport, plan, days: [{ day, type }] } or null without enough to go on.
export function trainingPlan(entries, chosen = "all") {
  const since = Date.now() - 28 * dayMs;
  const counts = new Map();
  for (const entry of entries) if (entry.startMs >= since) counts.set(entry.sport, (counts.get(entry.sport) ?? 0) + 1);
  const sport = chosen !== "all" ? chosen : [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!sport) return null;
  const settings = settingsFor(entries);
  const history = loadHistory(entries.filter((entry) => chosen === "all" || entry.sport === chosen), settings, zone, todayKey(zone));
  const last = history.at(-1);
  const log = planLog(sport);
  const workouts = entries.filter((entry) => entry.sport === sport).map((entry) => {
    const zones = timeInZones([entry], "heartRate", settings);
    const total = zones.reduce((sum, value) => sum + value, 0);
    return {
      day: dayKey(entry.startMs, zone),
      km: (entry.summary?.distance ?? 0) / 1000,
      seconds: entry.summary?.timerSeconds ?? 0,
      kind: workoutKind(entry),
      // Meant as intervals: picked so by hand or laid out so by the plan; only these grow the repeats.
      // A drive workout, by its name or by the day it was planned on: a hard day of its own, not intervals.
      drive: workoutFromName(entry.name ?? "").extra === "drive" || log[dayKey(entry.startMs, zone)]?.type === "drive",
      intervalsMeant: !isFtpTest(entry) && workoutFromName(entry.name ?? "").extra !== "drive" && (entry.kind === "intervals" || log[dayKey(entry.startMs, zone)]?.type === "intervals"),
      // An FTP test, by its name (the Kinomap workouts made for it carry "FTP" in theirs) or its kind.
      ftpTest: isFtpTest(entry),
      decoupling: decoupling(entry)?.percent ?? null,
      hardShare: total ? (zones[3] + zones[4]) / total : null,
      level: entry.resistance ?? null,
      lapLevels: (entry.laps ?? []).map((lap) => lap.resistance).filter((level) => level > 0),
      avgHeartRate: entry.summary?.avgHeartRate ?? null,
      // The laps' heart rate over the clean readings, without the watch's dropouts and jumps.
      laps: (() => {
        const rates = lapHeartRates(entry);
        return (entry.laps ?? []).map((lap, index) => ({ offset: (lap.startMs - entry.startMs) / 1000, heartRate: rates[index], power: lap.avgPower }));
      })(),
    };
  });
  // The training focus of the sport's last four weeks: which way it leans out of the optimal ranges.
  const advice = focusAdvice(trainingFocus(entries.filter((entry) => entry.sport === sport && entry.startMs >= since), settings));
  const focus = !advice ? null : (advice.group === "lowAerobic") === (advice.side === "low") ? "intense" : "easy";
  // Between the plan's periods (after one ended, before the next) nothing is laid out; in one, its weeks count
  // from its start.
  const span = planSpan(settings.sports[sport]?.plan ?? {}, todayKey(zone));
  if (span.state === "ended") return null;
  // The games outside the app on their usual weekdays, from the day before this week to the end of the outlook.
  const outside = gameSettings();
  const gamesFrom = addDays(mondayOf(todayKey(zone)), -1);
  const games = withHardGames(gameDays(outside, gameAnswers(entries), excuses(), gamesFrom, outlookWeeks * 7 + 1), settings.otherLoads.filter((item) => item.day >= gamesFrom));
  const plan = last ? nextStep({ workouts, games: games?.days ?? [], form: last.fitness - last.fatigue, ramp: last.fitness - (history.at(-8)?.fitness ?? last.fitness), ftp: currentFtp(settings, sport), today: todayKey(zone), focus, prefs: { ...planPrefs(settings, sport), start: span.period?.start ?? null, drivePerWeek: drivePerWeek(settings, sport) }, lastFtpTest: lastFtpTyped(settings, sport), unwell: recentlyUnwell(excuses(), todayKey(zone)), hrvLow: hrvOn(hrvDays(bodyHistory().hrv), todayKey(zone))?.status === "low", shortSleep: (sleepOn(bodyHistory().sleep, todayKey(zone)) ?? Infinity) < shortSleepHours, illnessSigns: Boolean(illnessSigns(bodyHistory(), todayKey(zone))), comeback: comeback(excuses(), todayKey(zone), entries.map((entry) => dayKey(entry.startMs, zone))), goal: settings.sports[sport]?.goal?.day ?? null }) : null;
  if (!plan) return null;
  plan.games = games;
  // Those Garmin recorded, with their load.
  plan.others = settings.otherLoads;
  // A high sleep debt is only told, it holds nothing back.
  const debt = sleepDebtOn(bodyHistory(), todayKey(zone));
  plan.sleepDebt = debt >= highSleepDebt ? debt : null;
  // The goal's name, for the day it is planned on.
  plan.goalName = plan.goal ? settings.sports[sport]?.goal?.name || null : null;
  // The steady workouts' heart rate: the second zone of the sport's own zones.
  const own = forSport(settings, sport);
  const bounds = [own.heartRateZones[1], own.heartRateZones[2]].map((fraction) => heartRateAt(fraction, own));
  plan.steadyHeartRate = bounds.every(Number.isFinite) ? bounds.map(Math.round) : null;
  // The trainer's resistance for them, from the levels used before.
  plan.levels = suggestedLevels(workouts, plan.steadyHeartRate, todayKey(zone));
  // The power to start at, from the laps whose heart rate settled near zone 2's middle, else the middle of the
  // FTP's range; the heart rate leads once it has caught up. And the cadence to hold meanwhile.
  plan.startWatts = steadyStartWatts(workouts, plan.steadyHeartRate, todayKey(zone))
    ?? (plan.steadyWatts ? Math.round((plan.steadyWatts[0] + plan.steadyWatts[1]) / 10) * 5 : null);
  plan.cadence = steadyCadence[sport] ?? null;
  // The Kinomap creator's workouts to ride: the sport's list as set, the ones made for the plan until then.
  plan.kinomap = pickWorkouts(kinomapWorkouts(settings, sport), plan.intervals, plan.usual.minutes);
  const weekdays = trainingDays(workouts, todayKey(zone), settings.sports[sport]?.trainingDays);
  const excused = excuses();
  // Workouts swapped by hand between two days trade places.
  const swapped = swaps(sport);
  const days = weekPlan(plan, workouts, todayKey(zone), weekdays, excused, swapped);
  // With the Training section filled in, each day's plan is kept as it stands before the day, to score it by.
  if (hasTraining(settings, sport)) keepPlan(sport, days, plan, todayKey(zone));
  return { sport, plan, weekdays, chosenDays: Boolean(settings.sports[sport]?.trainingDays?.length), days, checklist: weekChecklist(plan, workouts, todayKey(zone), weekdays, excused, swapped), workouts, longest: longestByWeek(workouts, todayKey(zone)) };
}

// The names of the sport's workouts in the Kinomap creator: as typed in the Training section, else the ones made.
export function kinomapWorkouts(settings, sport) {
  const saved = settings.sports[sport]?.plan?.kinomapWorkouts;
  return saved ? withAddedWorkouts(sport, saved, {}, {}).names : defaultKinomapWorkouts[sport] ?? [];
}

// The sport's training settings for the plan, with the weekly volume.
// The drive workouts a week: as set, else one once the sport's Kinomap list has a drive workout (Síla záběru).
function drivePerWeek(settings, sport) {
  const set = settings.sports[sport]?.plan?.drivePerWeek;
  if (Number.isInteger(set)) return set;
  return kinomapWorkouts(settings, sport).some((name) => workoutFromName(name).extra === "drive") ? 1 : 0;
}

function planPrefs(settings, sport) {
  const own = settings.sports[sport] ?? {};
  return { ...(own.plan ?? {}), weeklyHours: own.weeklyHours ?? null, weeklyKm: own.weeklyKm ?? null };
}

// The day the latest FTP was typed by hand, an FTP test's result as the plan counts it; null without one.
export function lastFtpTyped(settings, sport) {
  return ftpRecords(settings.sports[sport]).map((record) => record.from).filter(Boolean).sort().at(-1) ?? null;
}

// How to ride a steady workout: the heart rate to hold, the power to start at, the cadence and the resistance.
export function steadyGuide(plan, sport) {
  const parts = [];
  if (plan.steadyHeartRate) parts.push(t("planHeart", { from: plan.steadyHeartRate[0], to: plan.steadyHeartRate[1] }));
  // The power and the cadence go together: the watts held at a low stroke rate is a strong stroke. On the rower
  // the hint says so, as the pace (and so the watts) comes as easily from a faster rate of weak strokes.
  const rate = plan.cadence ? `${plan.cadence[0]}–${plan.cadence[1]} ${sport === "rowing" ? "SPM" : "RPM"}` : null;
  if (plan.startWatts && rate) parts.push(t("planStartAt", { watts: plan.startWatts, rate }) + (sport === "rowing" ? t("planStrongStroke") : ""));
  else if (plan.startWatts) parts.push(t("planStartWatts", { watts: plan.startWatts }));
  else if (rate) parts.push(rate);
  const level = plan.levels?.steady;
  if (level != null) parts.push(t("planLevel", { level }));
  return parts.map((part) => ` · ${part}`).join("");
}

// The next step drawn into the card given, for the sport given (or the one trained most).
export function renderNextStep(card, entries, sport = "all") {
  const result = trainingPlan(entries, sport);
  card.hidden = !result;
  if (!result) return;
  const { plan } = result;
  sport = result.sport;
  const km = (value) => displayNumber(value, value % 1 ? 1 : 0);
  const watts = (range) => (range ? ` · ${range[0]}–${range[1]} W` : "");
  const line = (title, text, className = "") => {
    const row = node("div", { class: `fitness-next-row ${className}` });
    row.append(node("strong", {}, title), node("span", {}, text));
    return row;
  };
  const rows = [];
  const steady = steadyGuide(plan, sport);
  // The longer workout, or the note that this week's is done.
  rows.push(plan.doneLong
    ? line(t("nextLong"), t("nextLongDone", { km: km(plan.long.fromKm) }), "is-done")
    : line(t("nextLong"), (plan.long.count > 1 ? t("nextLongCount", { done: plan.longDone, count: plan.long.count }) : t("nextLongOnce")) + t("nextLongText", { from: km(plan.long.fromKm), to: km(plan.long.toKm), minutes: plan.long.minutes })));
  rows.push(line(t("nextUsual"), t("nextUsualText", { km: km(plan.usual.km), minutes: plan.usual.minutes }) + steady));
  if (plan.weekKm) rows.push(line(t("nextWeek"), t("nextWeekText", { target: km(plan.weekKm), done: km(plan.thisWeekKm), last: km(plan.lastWeekKm) })));
  // The FTP test when due, in place of the intervals that week.
  if (plan.ftpTest?.due) rows.push(line(t("nextFtpTest"), t(plan.ftpTest.done ? "nextFtpTestLong" : "nextFtpTestText")));
  if (plan.minimal) rows.push(line(t("nextMinimal"), t("nextMinimalText", { minutes: plan.minimal.minutes })));
  if (!plan.ftpTest?.due) rows.push(plan.intervals.due
    ? line(t("nextIntervals"), t(`nextIntervalsKind_${plan.intervals.kind}`) + t("nextIntervalsText", { repeats: plan.intervals.repeats, minutes: plan.intervals.minutes, rest: plan.intervals.rest }) + watts(plan.intervals.watts) + planLevelText(plan.levels?.intervals))
    : line(t("nextIntervals"), t(["tired", "hrvLow", "shortSleep", "illnessSigns", "comeback"].some((hold) => plan.holds.includes(hold)) ? "nextIntervalsRest" : "nextIntervalsDone", { done: plan.intervals.done }), "is-done"));
  const head = node("div", { class: "panel-title-row" });
  head.append(node("span", { class: "field-label" }, `${t("nextTitle")} · ${sportLabel(sport)}`));
  card.replaceChildren(head, ...rows, ...planNotes(plan), infoHint(t("nextNote")));
}

const shortDay = (day) => dayText(day, { day: "numeric", month: "numeric" });

// How much of the volume is back after illness today, and from when all of it.
function comebackVolume({ day, days, idle, share, full }) {
  return share < 1 ? t("comebackPart", { day, days, idle, share: Math.round(share * 100), full: shortDay(full) }) : t("comebackFull");
}

// The games outside the app this week and what they change.
function gameNotes(plan, kind) {
  const week = mondayOf(todayKey(zone));
  const names = (plan.games?.days ?? []).filter((day) => mondayOf(day) === week).flatMap((day) => plan.games.on[day].filter((item) => !item.off).map((item) => item.name));
  return names.length ? [t({ one: "nextGameOne", easy: "nextGameEasy", plain: "nextGame" }[kind], { name: [...new Set(names)].join(", ") })] : [];
}

// Why the plan holds back, or that this is a lighter week, as notes to show beside it.
export function planNotes(plan) {
  const advice = planAdvice(plan, todayKey(zone));
  return [
    ...(advice.lighter ? [t("nextLighter")] : []),
    ...(plan.taper ? [t(`nextTaper_${plan.taper}`, { day: dayText(plan.goal, { weekday: "short", day: "numeric", month: "numeric" }) })] : []),
    ...advice.holds.map((hold) => t(`nextHold_${hold}`, hold === "comeback" ? { volume: comebackVolume(plan.comeback), hard: shortDay(plan.comeback.hard) } : undefined)),
    ...gameNotes(plan, advice.game),
    ...(plan.sleepDebt ? [t("nextSleepDebt", { debt: sleepText(plan.sleepDebt) })] : []),
    ...(advice.tooHard ? [t("nextTooHard")] : []),
    ...(advice.trimmed ? [t("nextTrimmed", {
      km: plan.weekKm,
      what: [plan.trimmed.long ? t("nextTrimmedLong", { count: plan.trimmed.long }) : null, plan.trimmed.intervals ? t("nextTrimmedIntervals", { count: plan.trimmed.intervals }) : null].filter(Boolean).join(t("nextTrimmedAnd")),
    })] : []),
    ...(advice.focus ? [t(`nextFocus_${advice.focus}`)] : []),
  ].map((text) => node("p", { class: "field-note fitness-next-note" }, text));
}

function renderTiles(history, settings) {
  const last = history.at(-1);
  const week = history.slice(-7).reduce((sum, day) => sum + day.load, 0);
  const before = history.at(-8);
  const change = (now, then) => (then ? `${now - then >= 0 ? "+" : ""}${displayNumber(now - then)} ${t("fitnessVsWeek")}` : "");
  const tiles = last ? [
    tile(t("fitnessFitness"), displayNumber(last.fitness), change(last.fitness, before?.fitness), "is-fitness", t("fitnessInfoFitness")),
    tile(t("fitnessFatigue"), displayNumber(last.fatigue), change(last.fatigue, before?.fatigue), "is-fatigue", t("fitnessInfoFatigue"), ["fresh", "neutral", "building", "over"]),
    tile(t("fitnessForm"), `${last.fitness - last.fatigue >= 0 ? "+" : ""}${displayNumber(last.fitness - last.fatigue)}`, t(`fitnessState_${formState(last.fitness - last.fatigue)}`), "is-form", t("fitnessInfoForm"), ["fresh", "neutral", "building", "over"]),
    tile(t("fitnessWeekLoad"), displayNumber(week), "", "", t("fitnessInfoWeekLoad")),
  ] : [];
  // When a rest would make the form fresh, for planning a race or an FTP test.
  // With little fitness the form cannot reach +15, so then the day it turns positive.
  const level = freshInDays(history, 15) ? 15 : 0;
  const freshIn = freshInDays(history, level);
  // Each shown sport's goal from the settings: from when to rest for a fresh form on its day, by the same
  // level, from the load the page shows (that sport's, or all the sports' together).
  const goals = shownGoals(history, settings);
  for (const { sport, goal, plan } of goals) {
    const form = `${plan.form >= 0 ? "+" : ""}${displayNumber(plan.form, Math.abs(plan.form) < 10 ? 1 : 0)}`;
    const restNow = plan.restFrom && plan.restFrom <= addDays(last.day, 1);
    const note = !plan.restFrom ? t("fitnessGoalShort", { days: plan.days, form })
      : restNow ? t("fitnessGoalRestNow", { days: plan.days, form })
      : t("fitnessGoalRestFrom", { days: plan.days, level: level ? "+15" : "0", from: dayText(plan.restFrom, { weekday: "short", day: "numeric", month: "numeric" }) });
    const title = [goal.name || t("fitnessGoal"), ...(view.sport === "all" && goals.length > 1 ? [sportLabel(sport)] : [])].join(" · ");
    tiles.push(tile(title, dayText(goal.day, { weekday: "short", day: "numeric", month: "numeric" }), note));
  }
  // Each shown sport's yearly distance goal: the km done this year, ahead or behind the year's share, and per day left.
  const goalSports = view.sport === "all" ? sports.filter((sport) => view.entries.some((entry) => entry.sport === sport)) : [view.sport];
  for (const sport of goalSports) {
    const goal = goalFor(settings.sports[sport], todayKey(zone).slice(0, 4));
    const progress = yearProgress({ workouts: view.entries.filter((entry) => entry.sport === sport).map((entry) => ({ day: dayKey(entry.startMs, zone), km: (entry.summary?.distance ?? 0) / 1000 })), goal, today: todayKey(zone) });
    if (!progress) continue;
    const km = (value) => displayNumber(value, value < 100 ? 1 : 0);
    const ahead = Math.abs(progress.ahead) < 0.05 ? "±0 km" : t(progress.ahead > 0 ? "yearGoalAhead" : "yearGoalBehind", { km: km(Math.abs(progress.ahead)) });
    const note = [t("yearGoalOf", { goal: displayNumber(goal) }), ...(progress.left > 0 ? [ahead, t("yearGoalPerDay", { km: displayNumber(progress.perDay, 1) })] : [t("yearGoalDone")])].join(" · ");
    const title = [t("yearGoal", { year: todayKey(zone).slice(0, 4) }), ...(goalSports.length > 1 ? [sportLabel(sport)] : [])].join(" · ");
    tiles.push(tile(title, t("yearGoalValue", { done: km(progress.done), goal: displayNumber(goal) }), note, progress.ahead >= 0 ? "is-ahead" : "is-behind"));
  }
  if (last && freshIn) tiles.push(tile(t("fitnessFreshOn"), dayText(addDays(last.day, freshIn), { weekday: "short", day: "numeric", month: "numeric" }), t(freshIn === 1 ? "fitnessFreshTomorrow" : "fitnessFreshIn", { days: freshIn, level: level ? "+15" : "0" })));
  const shownSports = view.sport === "all" ? sports.filter((sport) => view.entries.some((entry) => entry.sport === sport)) : [view.sport];
  for (const sport of shownSports) {
    const ftp = currentFtp(settings, sport);
    const weight = weightOn(settings, Date.now());
    const perKg = weight ? ` · ${displayNumber(ftp / weight, 2)} W/kg` : "";
    if (ftp) tiles.push(tile(`FTP · ${sportLabel(sport)}`, `${displayNumber(ftp)} W`, `${setByHand(sport, "ftp") ? t("fitnessSetByHand") : t("fitnessEstimated")}${perKg}`));
  }
  byId("fitnessTiles").replaceChildren(...tiles);
}

// The date axis of a chart by days: ticks as dense as fit at least 64 px apart (each day, every other day, weeks
// from Monday, or months), the last day always closing it, each with a faint vertical grid line.
// xForKey places a day ("YYYY-MM-DD") at its centre.
function dateTicks(firstKey, lastKey, xForKey, { margin, width, height }) {
  const ticks = axisTicks(firstKey, lastKey, xForKey).map((tick, index) => ({
    ...tick,
    label: tick.kind === "month"
      ? dayText(tick.key, { month: "short", ...(tick.key.slice(5, 7) === "01" || !index ? { year: "numeric" } : {}) })
      : dayText(tick.key, { day: "numeric", month: "short", ...(tick.kind === "last" && tick.spacing > 14 ? { year: "numeric" } : {}) }),
  }));
  return ticks.flatMap((tick) => {
    const x = xForKey(tick.key);
    // A label near the right edge is right-aligned so it is not cut off.
    const near = width - margin.right - x < 30;
    return [
      node("line", { x1: x, x2: x, y1: margin.top, y2: height - margin.bottom, class: "diary-grid" }),
      node("text", { x, y: height - 8, class: "diary-tick", ...(near ? { style: "text-anchor: end" } : {}) }, tick.label),
    ];
  });
}

// Fitness, fatigue and form over the range, with each day's load as faint bars behind.
// With a goal ahead the chart goes on past today to its day, dashed, by the goal's plan.
function renderLoadChart(history, settings) {
  const chart = byId("fitnessLoadChart");
  const past = Number.isFinite(ranges[view.range]) ? history.slice(-ranges[view.range]) : history;
  const next = shownGoals(history, settings)[0];
  const ahead = next ? goalForecast(history, next.goal.day, next.plan.restFrom) : [];
  const days = [...past, ...ahead];
  byId("fitnessLoadEmpty").hidden = days.length > 0;
  chart.toggleAttribute("hidden", !days.length);
  view.layout = null;
  if (!days.length) return;
  const width = Math.max(320, Math.round(chart.parentElement.getBoundingClientRect().width) || 1000);
  const height = 300;
  const margin = { left: 44, right: 12, top: ahead.length ? 24 : 14, bottom: 26 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const values = days.flatMap((day) => [day.fitness, day.fatigue, day.form, day.load]);
  const niceStep = (span) => [5, 10, 20, 25, 50, 100, 200].find((step) => span / step <= 6) ?? 500;
  const rawMin = Math.min(0, ...values);
  const rawMax = Math.max(10, ...values);
  const step = niceStep(rawMax - rawMin);
  const minY = Math.floor(rawMin / step) * step;
  const maxY = Math.ceil(rawMax / step) * step;
  // Each day centred in its own slot, so the first and last have half a day of room like in the FTP chart.
  const xFor = (index) => margin.left + ((index + 0.5) / days.length) * plotWidth;
  const indexOf = new Map(days.map((day, index) => [day.day, index]));
  const yFor = (value) => margin.top + ((maxY - value) / (maxY - minY)) * plotHeight;
  const children = [];
  for (let value = minY; value <= maxY + 1e-9; value += step) {
    children.push(node("line", { x1: margin.left, x2: width - margin.right, y1: yFor(value), y2: yFor(value), class: value === 0 ? "diary-axis" : "diary-grid" }));
    children.push(node("text", { x: margin.left - 8, y: yFor(value) + 4, class: "diary-axis-label" }, displayNumber(value)));
  }
  children.push(...dateTicks(days[0].day, days.at(-1).day, (key) => xFor(indexOf.get(key) ?? 0), { margin, width, height }));
  children.push(...healthBands(days[0].day, days.at(-1).day, (key) => xFor(indexOf.get(key)), plotWidth / days.length, { top: margin.top, height: plotHeight }));
  // The form's zones: fresh above +15 and overreaching below −30, shaded where they fall in the scale.
  // Each named in its corner, as they are about the form line, not the load bars.
  const band = (from, to, className, label) => {
    const top = yFor(Math.min(maxY, to));
    const bottom = yFor(Math.max(minY, from));
    if (bottom <= top) return;
    children.push(node("rect", { x: margin.left, y: top, width: plotWidth, height: bottom - top, class: className }));
    if (bottom - top >= 16) children.push(node("text", { x: margin.left + 6, y: top + 13, class: `fitness-band-label ${className}` }, label));
  };
  band(15, maxY, "fitness-band-fresh", `${t("fitnessState_fresh")} · ${t("fitnessForm").toLowerCase()} > +15`);
  band(minY, -30, "fitness-band-over", `${t("fitnessState_overreaching")} · ${t("fitnessForm").toLowerCase()} < −30`);
  const barWidth = Math.max(1, Math.min(12, (plotWidth / days.length) * 0.7));
  days.forEach((day, index) => {
    if (day.load > 0) children.push(node("rect", { x: xFor(index) - barWidth / 2, y: yFor(day.load), width: barWidth, height: yFor(0) - yFor(day.load), class: `fitness-load-bar${day.projected ? " is-planned" : ""}` }));
  });
  // The past solid; the plan dashed from today on, joined to it.
  const path = (field, from, to) => days.slice(from, to).map((day, index) => `${index ? "L" : "M"}${xFor(from + index).toFixed(1)},${yFor(day[field]).toFixed(1)}`).join("");
  for (const [field, className] of [["form", "is-form"], ["fatigue", "is-fatigue"], ["fitness", "is-fitness"]]) {
    children.push(node("path", { class: `fitness-line ${className}`, d: path(field, 0, past.length) }));
    if (ahead.length) children.push(node("path", { class: `fitness-line ${className} is-ahead`, d: path(field, past.length - 1, days.length) }));
  }
  if (ahead.length) {
    // Today, where the plan starts, and the goal day with its name.
    const today = xFor(past.length - 1);
    const goal = xFor(days.length - 1);
    children.push(
      node("line", { x1: today, x2: today, y1: margin.top, y2: margin.top + plotHeight, class: "fitness-today" }),
      node("line", { x1: goal, x2: goal, y1: margin.top, y2: margin.top + plotHeight, class: "fitness-goal" }),
      // The goal named above the plot, clear of the lines and the band label.
      node("text", { x: goal, y: margin.top - 6, class: "fitness-goal-label" }, next.goal.name || t("fitnessGoal")),
    );
    if (next.plan.restFrom && indexOf.has(next.plan.restFrom)) {
      const rest = xFor(indexOf.get(next.plan.restFrom)) - plotWidth / days.length / 2;
      // Rest named right of its line, or left of it when the goal is too close for the word.
      const left = goal - rest < 44;
      children.push(node("text", { x: left ? rest - 4 : rest + 4, y: margin.top + plotHeight - 6, class: `fitness-goal-label is-rest${left ? " is-left" : ""}` }, t("fitnessRestFrom")));
      children.push(node("line", { x1: rest, x2: rest, y1: margin.top, y2: margin.top + plotHeight, class: "fitness-today" }));
    }
  }
  const guide = node("g");
  children.push(guide);
  chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
  chart.style.height = `${height}px`;
  chart.replaceChildren(...children);
  view.layout = { days, xFor, yFor, margin, plotWidth, plotHeight, guide, width };
}

function showLoadTooltip(event) {
  const layout = view.layout;
  const tooltip = byId("fitnessTooltip");
  if (!layout) return;
  const box = byId("fitnessLoadChart").getBoundingClientRect();
  const x = ((event.clientX - box.left) / box.width) * layout.width;
  const index = Math.floor(((x - layout.margin.left) / layout.plotWidth) * layout.days.length);
  const day = layout.days[Math.min(layout.days.length - 1, Math.max(0, index))];
  if (!day) return;
  const at = layout.xFor(layout.days.indexOf(day));
  layout.guide.replaceChildren(node("line", { x1: at, x2: at, y1: layout.margin.top, y2: layout.margin.top + layout.plotHeight, class: "fitness-guide" }));
  const row = (label, value, className) => {
    const element = node("div", { class: "diary-tooltip-row" });
    element.append(node("span", { class: `fitness-swatch ${className}` }), node("span", {}, label), node("strong", {}, value));
    return element;
  };
  const form = day.fitness - day.fatigue;
  tooltip.replaceChildren(
    node("div", { class: "diary-tooltip-when" }, `${dayText(day.day, { weekday: "long", day: "numeric", month: "numeric", year: "numeric" })}${day.projected ? ` · ${t("fitnessPlanned")}` : ""}`),
    row(t("fitnessLoad"), displayNumber(day.load), "is-load"),
    row(t("fitnessFitness"), displayNumber(day.fitness), "is-fitness"),
    row(t("fitnessFatigue"), displayNumber(day.fatigue), "is-fatigue"),
    // A form that rounds to nothing reads 0, not −0.
    row(t("fitnessFormNext"), Math.abs(form) < 0.5 ? "0" : `${form > 0 ? "+" : ""}${displayNumber(form)}`, "is-form"),
    ...healthRows(day.day),
  );
  tooltip.hidden = false;
  const card = tooltip.offsetParent.getBoundingClientRect();
  const left = (at / layout.width) * box.width + box.left - card.left;
  const right = left + 14;
  tooltip.style.left = `${Math.max(8, right + tooltip.offsetWidth > card.width - 8 ? left - tooltip.offsetWidth - 14 : right)}px`;
  tooltip.style.top = `${box.top - card.top + 12}px`;
}

// The load chart in two or three sentences: fitness's trend, fatigue against it, and what to do next.
function renderSummary(history) {
  const box = byId("fitnessSummary");
  box.hidden = !history.length;
  if (box.hidden) return;
  const today = todayKey(zone);
  const summary = formSummary(history, healthReasons.has(excuses()[today]?.reason) ? "ill" : comeback(excuses(), today, view.entries.map((entry) => dayKey(entry.startMs, zone))) ? "comeback" : null);
  if (summary.few) {
    box.textContent = t("summaryFew");
    return;
  }
  const number = (value) => displayNumber(Math.round(value));
  const signed = (value) => `${value >= 0.5 ? "+" : value <= -0.5 ? "−" : ""}${displayNumber(Math.abs(Math.round(value)))}`;
  box.textContent = [
    t(`summaryTrend_${summary.trend}`, { ramp: signed(summary.ramp) }),
    t(`summaryMonth_${summary.month}`, { before: number(summary.fitnessBefore), now: number(summary.fitness) }),
    t(`summaryState_${summary.state}`, { fatigue: number(summary.fatigue), form: signed(summary.form) }),
    ...(summary.longTired ? [t("summaryLongTired")] : []),
    t(`summaryAdvice_${summary.advice}`),
  ].join(" ");
}

function hideLoadTooltip() {
  byId("fitnessTooltip").hidden = true;
  view.layout?.guide.replaceChildren();
}

// Heart rate and power zones one below the other, each with its note when the threshold or the data is missing.
function renderZones(entries, settings) {
  byId("fitnessZones").replaceChildren(...zoneGroups(entries, settings, view.sport));
}

// Both groups, for the fitness page and the diary; with previous, each zone also shows how its time changed.
export function zoneGroups(entries, settings, sport, previous = null) {
  return ["heartRate", "power"].map((by) => zoneGroup(entries, settings, by, sport, previous));
}

function zoneGroup(entries, settings, by, sport, previous) {
  const group = node("div", { class: "fitness-zone-group" });
  group.append(node("h4", { class: "fitness-zone-title" }, t(by === "power" ? "settingsPowerZones" : "settingsHeartRateZones")));
  // One sport shows its own bounds; several show the defaults as a guide.
  const own = sport === "all" ? null : forSport(settings, sport);
  const bounds = own ? own[by === "power" ? "powerZones" : "heartRateZones"] : by === "power" ? powerZones : heartRateZones;
  const totals = timeInZones(entries, by, settings);
  const sum = totals.reduce((total, value) => total + value, 0);
  const field = by === "power" ? "ftp" : "maxHeartRate";
  const has = (sport) => (field === "ftp" ? currentFtp(settings, sport) : settings.sports[sport][field]);
  const missing = sport === "all" ? !sports.some(has) : !has(sport);
  const note = missing ? t(by === "power" ? "fitnessNeedFtp" : "fitnessNeedMaxHr") : !sum ? t("fitnessNoData") : "";
  if (note) {
    group.append(node("p", { class: "field-note" }, note));
    return group;
  }
  const highest = Math.max(...totals);
  // The bounds in beats or watts, for the tooltip: the sport's own, or with all sports the general maximum.
  const scale = own ?? { ...settings, heartRateBasis: "max", ftp: null };
  const valueAt = (fraction) => (by === "power" ? (scale.ftp ? fraction * scale.ftp : null) : heartRateAt(fraction, scale));
  const unit = by === "power" ? "W" : "bpm";
  const before = previous ? timeInZones(previous, by, settings) : null;
  // A change in whole minutes, as "2 h 42 min" rather than a clock time whose seconds would read as exact; under half
  // a minute reads as none.
  const change = (difference) => {
    const minutes = Math.round(Math.abs(difference) / 60);
    if (!minutes) return "=";
    const hours = Math.floor(minutes / 60);
    const text = hours ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}` : `${minutes} min`;
    return `${difference > 0 ? "+" : "−"}${text}`;
  };
  group.append(...totals.map((seconds, index) => {
    const from = Math.round(bounds[index] * 100);
    const to = bounds[index + 1] ? Math.round(bounds[index + 1] * 100) : null;
    const reference = by === "power" ? "FTP" : own?.heartRateBasis === "reserve" ? "HRR" : "HRmax";
    const range = to ? (from ? `${from}–${to} %` : `< ${to} %`) : `> ${from} %`;
    const low = valueAt(bounds[index]);
    const high = bounds[index + 1] ? valueAt(bounds[index + 1]) : null;
    const exact = low == null ? "" : high == null ? `> ${Math.round(low)} ${unit}` : index === 0 ? `< ${Math.round(high)} ${unit}` : `${Math.round(low)}–${Math.round(high) - 1} ${unit}`;
    const row = node("div", { class: `fitness-zone${before ? " has-change" : ""}`, ...(exact ? { "data-tip": `Z${index + 1}: ${exact}` } : {}) });
    const bar = node("div", { class: "fitness-zone-track" });
    const fill = node("div", { class: "fitness-zone-fill" });
    fill.style.width = `${(seconds / highest) * 100}%`;
    fill.style.background = `var(--zone-${index + 1})`;
    bar.append(fill);
    row.append(
      node("span", { class: "fitness-zone-name" }, `Z${index + 1}`),
      node("span", { class: "fitness-zone-range" }, `${range} ${reference}`),
      bar,
      node("span", { class: "fitness-zone-time" }, formatDuration(seconds)),
      node("span", { class: "fitness-zone-share" }, `${displayNumber((seconds / sum) * 100)} %`),
      ...(before ? [node("span", { class: "fitness-zone-change" }, change(seconds - before[index]))] : []),
    );
    return row;
  }));
  return group;
}

const durationText = (seconds) => (seconds < 60 ? `${seconds} s` : seconds < 3600 ? `${seconds / 60} min` : `${seconds / 3600} h`);

// The best power for each duration on a log scale, the range before as a dashed line.
function renderCurve(current, previous, earlier, settings) {
  const chart = byId("fitnessCurve");
  const curve = powerCurve(current);
  const before = Number.isFinite(ranges[view.range]) ? powerCurve(previous) : [];
  // Personal records: durations where the range beats everything before it (only when there is something before).
  const allTime = Number.isFinite(ranges[view.range]) ? powerCurve(earlier) : [];
  for (const point of curve) {
    const old = allTime.find((item) => item.duration === point.duration)?.value;
    point.record = point.value != null && old != null && point.value > old;
  }
  const has = curve.some((point) => point.value != null);
  byId("fitnessCurveEmpty").hidden = has;
  chart.toggleAttribute("hidden", !has);
  byId("fitnessCurveLegend").hidden = !has || !before.some((point) => point.value != null);
  renderCurveTable(curve, before, settings);
  if (!has) return;
  const width = Math.max(300, Math.round(chart.parentElement.getBoundingClientRect().width) || 600);
  const height = 260;
  const margin = { left: 48, right: 14, top: 14, bottom: 26 };
  const values = [...curve, ...before].map((point) => point.value).filter(Number.isFinite);
  const step = [10, 20, 25, 50, 100, 200].find((size) => (Math.max(...values) - Math.min(...values)) / size <= 5) ?? 250;
  const minY = Math.max(0, Math.floor(Math.min(...values) / step) * step - step);
  const maxY = Math.ceil(Math.max(...values) / step) * step;
  const logMin = Math.log(curveDurations[0]);
  const logMax = Math.log(curveDurations.at(-1));
  const xFor = (duration) => margin.left + ((Math.log(duration) - logMin) / (logMax - logMin)) * (width - margin.left - margin.right);
  const yFor = (value) => margin.top + ((maxY - value) / (maxY - minY)) * (height - margin.top - margin.bottom);
  const children = [];
  for (let value = minY; value <= maxY + 1e-9; value += step) {
    children.push(node("line", { x1: margin.left, x2: width - margin.right, y1: yFor(value), y2: yFor(value), class: value === minY ? "diary-axis" : "diary-grid" }));
    children.push(node("text", { x: margin.left - 8, y: yFor(value) + 4, class: "diary-axis-label" }, `${displayNumber(value)}`));
  }
  // Labels at least 44 px apart, the hour always shown: the log scale crowds the long durations.
  let lastTick = Infinity;
  for (const duration of [...curveDurations].reverse()) {
    if (lastTick - xFor(duration) < 44) continue;
    lastTick = xFor(duration);
    children.push(node("text", { x: lastTick, y: height - 8, class: "diary-tick" }, durationText(duration)));
  }
  const path = (points) => points.filter((point) => point.value != null).map((point, index) => `${index ? "L" : "M"}${xFor(point.duration).toFixed(1)},${yFor(point.value).toFixed(1)}`).join("");
  if (before.some((point) => point.value != null)) children.push(node("path", { class: "fitness-line is-previous", d: path(before) }));
  children.push(node("path", { class: "fitness-line is-curve", d: path(curve) }));
  for (const point of curve) {
    if (point.value == null) continue;
    const dot = node("circle", { cx: xFor(point.duration), cy: yFor(point.value), r: point.record ? 6 : 4.5, class: `fitness-curve-dot${point.record ? " is-record" : ""}` });
    dot.dataset.tip = `${durationText(point.duration)}: ${point.value} W${point.record ? ` · ${t("fitnessRecord")}` : ""} · ${point.entry.name ?? ""} ${dayText(dayKey(point.entry.startMs, zone))}`;
    dot.addEventListener("click", () => openActivity(point.entry));
    children.push(dot);
  }
  chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
  chart.style.height = `${height}px`;
  chart.replaceChildren(...children);
}

// The FTP each day of the range as a step line per sport, the 20-minute efforts it is estimated from as dots.
function renderFtpChart(settings) {
  const chart = byId("fitnessFtpChart");
  const shownSports = (view.sport === "all" ? sports : [view.sport]).filter((sport) => view.entries.some((entry) => entry.sport === sport));
  const end = Date.now();
  const days = ranges[view.range];
  const firstMs = Math.min(...view.entries.map((entry) => entry.startMs));
  const start = Number.isFinite(days) ? Math.max(firstMs, end - days * dayMs) : firstMs;
  const step = Math.max(dayMs, Math.ceil((end - start) / 400 / dayMs) * dayMs);
  // Whole days on the axis: half a day before the first one and after today, each day centred on its noon.
  const noonOf = (ms) => noon(dayKey(ms, zone));
  const todayNoon = noonOf(end);
  const axisStart = noonOf(start) - 43_200_000;
  const axisEnd = todayNoon + 43_200_000;
  const lines = shownSports.map((sport, index) => {
    // The FTP a day ends with, stepping at the day's noon so a change sits right under its tick, the diamond in the corner.
    const points = [];
    for (let noon = noonOf(start); noon <= todayNoon; noon += step) points.push({ ms: noon, ftp: ftpOn(settings, sport, Math.min(end, noon + 43_199_999)) });
    // Each day the FTP changes on, with where the new value comes from.
    const changes = [];
    for (let noon = noonOf(start) + dayMs; noon <= todayNoon; noon += dayMs) {
      const before = ftpOn(settings, sport, noon - 43_200_001);
      const source = ftpSourceOn(settings, sport, Math.min(end, noon + 43_199_999));
      if (source && before && Math.round(source.ftp) !== Math.round(before)) changes.push({ ms: noon, before, ...source });
    }
    const efforts = (settings.estimatedFtp[sport] ?? []).filter((point) => point.ms >= start && point.best).map((point) => ({ ms: noonOf(point.ms), ftp: point.best * 0.95, entry: point.entry }));
    return { sport, color: `var(--compare-${index + 1})`, points: points.filter((point) => point.ftp), efforts, changes };
  }).filter((line) => line.points.length || line.efforts.length);
  const has = lines.length > 0;
  byId("fitnessFtpEmpty").hidden = has;
  chart.toggleAttribute("hidden", !has);
  byId("fitnessFtpLegend").replaceChildren(...(lines.length > 1 ? lines.map((line) => {
    const key = node("span", { class: "fitness-key" });
    const swatch = node("span", { class: "fitness-swatch" });
    swatch.style.background = line.color;
    key.append(swatch, node("span", {}, sportLabel(line.sport)));
    return key;
  }) : []));
  if (!has) return;
  const width = Math.max(300, Math.round(chart.parentElement.getBoundingClientRect().width) || 600);
  const height = 220;
  const margin = { left: 48, right: 14, top: 14, bottom: 26 };
  const values = lines.flatMap((line) => [...line.points, ...line.efforts].map((point) => point.ftp));
  const low = Math.min(...values);
  const high = Math.max(...values);
  const yStep = [10, 20, 25, 50, 100].find((size) => (high - low) / size <= 4) ?? 100;
  const minY = Math.max(0, Math.floor(low / yStep) * yStep - yStep);
  const maxY = Math.ceil(high / yStep) * yStep + yStep;
  const xFor = (ms) => margin.left + ((ms - axisStart) / (axisEnd - axisStart)) * (width - margin.left - margin.right);
  const yFor = (value) => margin.top + ((maxY - value) / (maxY - minY)) * (height - margin.top - margin.bottom);
  const children = [];
  for (let value = minY; value <= maxY + 1e-9; value += yStep) {
    children.push(node("line", { x1: margin.left, x2: width - margin.right, y1: yFor(value), y2: yFor(value), class: value === minY ? "diary-axis" : "diary-grid" }));
    children.push(node("text", { x: margin.left - 8, y: yFor(value) + 4, class: "diary-axis-label" }, displayNumber(value)));
  }
  children.push(...dateTicks(dayKey(start, zone), dayKey(end, zone), (key) => xFor(noon(key)), { margin, width, height }));
  for (const line of lines) {
    // A step line: the FTP holds until the next change.
    let d = "";
    line.points.forEach((point, index) => {
      const x = xFor(point.ms).toFixed(1);
      const y = yFor(point.ftp).toFixed(1);
      d += index ? `H${x}V${y}` : `M${x},${y}`;
    });
    if (d) d += `H${xFor(axisEnd).toFixed(1)}`;
    if (d) children.push(node("path", { class: "fitness-line", d, style: `stroke: ${line.color}` }));
    for (const effort of line.efforts) {
      // A hollow ring: an effort to compare with, not a value of the line.
      const dot = node("circle", { cx: xFor(effort.ms), cy: yFor(effort.ftp), r: 3.5, class: "fitness-ftp-dot", style: `stroke: ${line.color}` });
      dot.dataset.tip = `${dayText(dayKey(effort.ms, zone))} · ${effort.entry.name ?? ""}: 95 % ${t("fitnessBest20")} = ${Math.round(effort.ftp)} W`;
      dot.addEventListener("click", () => openActivity(effort.entry));
      children.push(dot);
    }
    // A filled diamond on the line where the FTP changes, under the day's tick.
    for (const change of line.changes) {
      const x = xFor(change.ms);
      const y = yFor(change.ftp);
      const mark = node("path", { d: `M${x.toFixed(1)},${(y - 5).toFixed(1)}l5,5l-5,5l-5,-5z`, class: `fitness-ftp-change${change.entry ? " is-link" : ""}`, style: `fill: ${line.color}` });
      mark.dataset.tip = `${dayText(dayKey(change.ms, zone))}: ${ftpChangeText(change)}`;
      if (change.entry) mark.addEventListener("click", () => openActivity(change.entry));
      children.push(mark);
    }
  }
  const guide = node("g");
  children.push(guide);
  view.ftpLayout = { lines, settings, start, end, noonOf, axisStart, axisEnd, xFor, margin, width, height, guide };
  chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
  chart.style.height = `${height}px`;
  chart.replaceChildren(...children);
}

// The day under the pointer: the FTP of each sport then, and the effort nearest within a few pixels.
function showFtpTooltip(event) {
  const layout = view.ftpLayout;
  const tooltip = byId("fitnessFtpTooltip");
  if (!layout) return;
  const box = byId("fitnessFtpChart").getBoundingClientRect();
  const x = ((event.clientX - box.left) / box.width) * layout.width;
  const plotWidth = layout.width - layout.margin.left - layout.margin.right;
  // Snapped to the day under the pointer, its guide at the day's noon like the ticks and dots.
  const ms = layout.noonOf(Math.min(layout.end, Math.max(layout.start, layout.axisStart + ((x - layout.margin.left) / plotWidth) * (layout.axisEnd - layout.axisStart))));
  const at = layout.xFor(ms);
  layout.guide.replaceChildren(node("line", { x1: at, x2: at, y1: layout.margin.top, y2: layout.height - layout.margin.bottom, class: "fitness-guide" }));
  const rows = [node("div", { class: "diary-tooltip-when" }, dayText(dayKey(ms, zone), { weekday: "long", day: "numeric", month: "numeric", year: "numeric" }))];
  const several = layout.lines.length > 1;
  for (const line of layout.lines) {
    const swatch = () => {
      const element = node("span", { class: "fitness-swatch" });
      element.style.background = line.color;
      return element;
    };
    const ftp = ftpOn(layout.settings, line.sport, Math.min(layout.end, ms + 43_199_999));
    if (ftp) {
      const row = node("div", { class: "diary-tooltip-row" });
      row.append(swatch(), node("span", {}, several ? `FTP · ${sportLabel(line.sport)}` : "FTP"), node("strong", {}, `${Math.round(ftp)} W`));
      rows.push(row);
    }
    const change = line.changes.find((item) => item.ms === ms);
    if (change) {
      const row = node("div", { class: "diary-tooltip-row" });
      row.append(swatch(), node("span", {}, ftpChangeSource(change)), node("strong", {}, `${Math.round(change.before)} → ${Math.round(change.ftp)} W`));
      rows.push(row);
    }
    const near = line.efforts.filter((effort) => effort.ms === ms).at(-1);
    if (near) {
      const row = node("div", { class: "diary-tooltip-row" });
      row.append(swatch(), node("span", {}, `${near.entry.name ?? ""} ${dayText(dayKey(near.ms, zone))} · 95 % ${t("fitnessBest20")}`), node("strong", {}, `${Math.round(near.ftp)} W`));
      rows.push(row);
    }
  }
  tooltip.replaceChildren(...rows);
  tooltip.hidden = false;
  const card = tooltip.offsetParent.getBoundingClientRect();
  const left = (at / layout.width) * box.width + box.left - card.left;
  const right = left + 14;
  tooltip.style.left = `${Math.max(8, right + tooltip.offsetWidth > card.width - 8 ? left - tooltip.offsetWidth - 14 : right)}px`;
  tooltip.style.top = `${box.top - card.top + 12}px`;
}

// A chart's tooltip by mouse or by touch: a tap shows the day, a sideways drag moves along the days
// (the page still scrolls up and down), and the tooltip stays after the finger lifts until a tap elsewhere.
function hoverable(chart, show, hide) {
  chart.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse") show(event);
  });
  chart.addEventListener("pointermove", show);
  chart.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse") hide();
  });
  document.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" && !chart.contains(event.target)) hide();
  });
}

// Where a new FTP comes from, as words.
function ftpChangeSource(change) {
  if (change.method === "manual") return t("fitnessFtpManual");
  const how = t(change.method === "cp" ? "fitnessFtpByCp" : "fitnessFtpBy20");
  return change.entry?.name ? `${how} · ${change.entry.name}` : how;
}

const ftpChangeText = (change) => `${Math.round(change.before)} → ${Math.round(change.ftp)} W · ${ftpChangeSource(change)}`;

function hideFtpTooltip() {
  byId("fitnessFtpTooltip").hidden = true;
  view.ftpLayout?.guide.replaceChildren();
}

// Body and recovery in one chart: two series at most picked by the chips under it, the first on the left scale,
// the second on the right, so how one goes with the other shows (a short night and the HRV, a hard day and the
// resting heart rate). The weight and resting heart rate as entered, held until the next; the HRV's nights as dots
// with the week's average as the line and the usual range as a band; the sleep's nights with the 6-hour line;
// the day's training load as bars.
const bodySeries = [
  { key: "hrv", unit: "ms", color: "var(--compare-3)" },
  { key: "sleep", unit: "h", color: "var(--compare-4)" },
  { key: "restHeartRate", unit: "bpm", color: "var(--compare-2)" },
  { key: "weight", unit: "kg", color: "var(--compare-1)" },
  { key: "skinTemp", unit: "°C", color: "var(--compare-5, var(--danger-ink))" },
  { key: "respiration", unit: "/min", color: "var(--compare-6)" },
  { key: "load", unit: "TSS", color: "var(--subtle)" },
];
const defaultBodySeries = ["hrv", "sleep"];

const pickedSeries = () => {
  const saved = (remembered().bodySeries ?? []).filter((key) => bodySeries.some((item) => item.key === key)).slice(0, 2);
  return saved.length ? saved : defaultBodySeries;
};

// A series' values in [from, to] ({ day, value, carried? }), with the HRV's days and the first day it has a value.
function seriesData(key, from, end, history, load) {
  if (key === "load") {
    const days = load.filter((day) => day.day >= from && day.day <= end && day.load > 0).map((day) => ({ day: day.day, value: day.load }));
    return { points: days, first: load.find((day) => day.load > 0)?.day ?? null };
  }
  // The skin's temperature (its change each night, at or under zero too) and the breathing rate: the nights alone.
  if (key === "skinTemp" || key === "respiration") {
    const nights = (history[key] ?? []).filter((record) => !record.deleted && Number.isFinite(record.value) && record.from && record.from !== "0000-00-00")
      .map((record) => ({ day: record.from, value: record.value })).sort((a, b) => a.day.localeCompare(b.day));
    return { points: nights.filter((night) => night.day >= from && night.day <= end), first: nights[0]?.day ?? null };
  }
  const first = bodyPoints(history[key], "0000-00-01", end).find((point) => !point.carried)?.day ?? null;
  if (key === "hrv") {
    const series = hrvSeries(hrvDays(history.hrv), from, end);
    return { points: series.filter((day) => day.value).map((day) => ({ day: day.day, value: day.value })), series, first };
  }
  const points = bodyPoints(history[key], from, end);
  if (key === "sleep") return { points: points.filter((point) => !point.carried), needs: bodyPoints(history.sleepNeed, from, end).filter((point) => !point.carried), first };
  return { points, first };
}

// A scale over the values: { min, max, step }, from 0 for the load, held close to them.
function bodyScale(values, fromZero) {
  const low = fromZero ? 0 : Math.min(...values);
  const high = Math.max(...values);
  // Up to five steps, the scale ending on the steps around the values (a step more only where a value sits on the edge
  // of a scale with no room at all).
  const step = [0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200].find((size) => (high - low) / size <= 5) ?? 200;
  const min = fromZero ? 0 : Math.floor(low / step) * step;
  const max = Math.ceil(high / step) * step;
  return { min, max: max > min ? max : min + step, step };
}

function renderBodyChips() {
  const picked = pickedSeries();
  byId("fitnessBodyChips").replaceChildren(...bodySeries.map((item) => {
    const on = picked.includes(item.key);
    const chip = node("button", { type: "button", class: "fitness-body-chip", "aria-pressed": String(on) });
    const swatch = node("span", { class: "fitness-swatch" });
    swatch.style.background = item.color;
    chip.append(swatch, node("span", {}, t(`body_${item.key}`)));
    // A third series takes the place of the one picked longest ago; the last one stays.
    chip.addEventListener("click", () => {
      const next = on ? picked.filter((key) => key !== item.key) : [...picked, item.key].slice(-2);
      if (!next.length) return;
      save({ bodySeries: next });
      render();
    });
    return chip;
  }));
}

function renderBodyChart(load) {
  renderBodyChips();
  const chart = byId("fitnessBodyChart");
  const end = todayKey(zone);
  const days = ranges[view.range];
  const history = bodyHistory();
  const picked = pickedSeries().map((key) => bodySeries.find((item) => item.key === key));
  const rangeFrom = Number.isFinite(days) ? addDays(end, -(days - 1)) : "0000-00-01";
  // The chart starts with the period, or with the first day either series has a value when that is later.
  const firsts = picked.map((item) => seriesData(item.key, rangeFrom, end, history, load).first).filter(Boolean).sort();
  const from = firsts.length ? (firsts[0] > rangeFrom ? firsts[0] : rangeFrom) : end;
  // Only the series with values in the period take a scale, the first of them the left one with the grid.
  const data = picked.map((item) => ({ item, ...seriesData(item.key, from, end, history, load) })).filter((series) => series.points.length);
  const has = data.length > 0;
  chart.parentElement.hidden = !has;
  byId("fitnessBodyEmpty").hidden = has;
  const notes = has ? ["hrv", "sleep"].filter((key) => picked.some((item) => item.key === key)).map((key) => t(`${key}Note`)) : [];
  Object.assign(byId("fitnessBodyNote"), { textContent: notes.join("\n"), hidden: !notes.length });
  view.bodyLayout = null;
  if (!has) return;
  const width = Math.max(300, Math.round(chart.parentElement.getBoundingClientRect().width) || 600);
  const height = 240;
  const margin = { left: 44, right: data.length > 1 ? 44 : 14, top: 14, bottom: 26 };
  const axisStart = Date.parse(`${from}T00:00:00Z`);
  const axisEnd = Date.parse(`${end}T00:00:00Z`) + dayMs;
  const xForKey = (key) => margin.left + ((noon(key) - axisStart) / (axisEnd - axisStart)) * (width - margin.left - margin.right);
  const dayWidth = (width - margin.left - margin.right) / ((axisEnd - axisStart) / dayMs);
  const children = healthBands(from, end, xForKey, dayWidth, { top: margin.top, height: height - margin.top - margin.bottom });
  const layers = [];
  data.forEach((series, index) => {
    const { item, points } = series;
    if (!points.length) return;
    const values = [...points.map((point) => point.value), ...(series.series ?? []).flatMap((day) => [day.average, day.low, day.high]).filter(Number.isFinite), ...(item.key === "sleep" ? [shortSleepHours, ...series.needs.map((night) => night.value)] : []), ...(item.key === "skinTemp" ? [0] : [])];
    const scale = bodyScale(values, item.key === "load");
    const yFor = (value) => margin.top + ((scale.max - value) / (scale.max - scale.min)) * (height - margin.top - margin.bottom);
    series.yFor = yFor;
    // The scale: the first series' on the left with the grid, the second's on the right, each in its colour.
    const right = index === 1;
    for (let value = scale.min; value <= scale.max + 1e-9; value += scale.step) {
      if (!right) children.push(node("line", { x1: margin.left, x2: width - margin.right, y1: yFor(value), y2: yFor(value), class: value === scale.min ? "diary-axis" : "diary-grid" }));
      const label = node("text", { x: right ? width - margin.right + 8 : margin.left - 8, y: yFor(value) + 4, class: "diary-axis-label", style: `fill: ${item.color}${right ? "; text-anchor: start" : ""}` }, displayNumber(value, scale.step % 1 ? (scale.step < 0.5 ? 2 - (scale.step * 10 % 1 ? 0 : 1) : 1) : 0));
      children.push(label);
    }
    if (item.key === "load") {
      const barWidth = Math.max(2, Math.min(14, dayWidth * 0.6));
      for (const point of points) layers.unshift(node("rect", { x: xForKey(point.day) - barWidth / 2, y: yFor(point.value), width: barWidth, height: yFor(0) - yFor(point.value), rx: 2, class: "fitness-body-load" }));
      return;
    }
    if (series.series) layers.push(...hrvLayers(series.series, xForKey, yFor, item.color));
    if (item.key === "skinTemp") layers.push(node("line", { x1: margin.left, x2: width - margin.right, y1: yFor(feverish), y2: yFor(feverish), class: "fitness-sleep-limit", style: `stroke: ${item.color}` }));
    if (item.key === "sleep") layers.push(node("line", { x1: margin.left, x2: width - margin.right, y1: yFor(shortSleepHours), y2: yFor(shortSleepHours), class: "fitness-sleep-limit", style: `stroke: ${item.color}` }));
    // The sleep Garmin says each night needed, as a thin dashed line over the nights.
    if (series.needs?.length > 1) layers.push(node("path", { class: "fitness-line fitness-sleep-need", d: series.needs.map((night, at) => `${at ? "L" : "M"}${xForKey(night.day).toFixed(1)},${yFor(night.value).toFixed(1)}`).join(""), style: `stroke: ${item.color}` }));
    // The HRV's line is the week's average; the others join their values, the held ones going on to today.
    if (!series.series) {
      const held = item.key === "weight" || item.key === "restHeartRate";
      const path = [...points, ...(held ? [{ day: end, value: points.at(-1).value }] : [])].map((point, at) => `${at ? "L" : "M"}${xForKey(point.day).toFixed(1)},${yFor(point.value).toFixed(1)}`).join("");
      layers.push(node("path", { class: "fitness-line", d: path, style: `stroke: ${item.color}` }));
    }
    for (const point of points.filter((point) => !point.carried)) {
      layers.push(node("circle", { cx: xForKey(point.day), cy: yFor(point.value), r: series.series ? 2.5 : 3, class: `fitness-body-dot${series.series ? " is-faint" : ""}`, style: `fill: ${item.color}` }));
    }
  });
  children.push(...dateTicks(from, end, xForKey, { margin, width, height }), ...layers);
  const guide = node("g");
  children.push(guide);
  view.bodyLayout = { data, from, end, axisStart, axisEnd, xForKey, margin, width, height, guide, history };
  chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
  chart.style.height = `${height}px`;
  chart.replaceChildren(...children);
}

// A series' value on the day as text, "—" without one.
function bodyValueText(key, day, layout, series) {
  if (key === "load") {
    const point = series.points.find((item) => item.day === day);
    return point ? `${displayNumber(point.value)} TSS` : "—";
  }
  if (key === "skinTemp") {
    const night = series.points.find((item) => item.day === day);
    return night ? `${night.value > 0 ? "+" : ""}${displayNumber(night.value, 1)} °C` : "—";
  }
  if (key === "respiration") {
    const night = series.points.find((item) => item.day === day);
    return night ? `${displayNumber(night.value, 1)} ${t("perMinute")}` : "—";
  }
  if (key === "sleep") {
    const night = sleepOn(layout.history.sleep, day);
    return night ? sleepText(night) : "—";
  }
  if (key === "hrv") {
    const stood = series.series?.find((item) => item.day === day);
    const night = stood?.value ? `${displayNumber(stood.value)} ms` : "—";
    return Number.isFinite(stood?.average) ? `${night} · ${t("hrvAverage")} ${displayNumber(stood.average)}` : night;
  }
  const held = series.points.filter((point) => point.day <= day).at(-1);
  return held ? `${displayNumber(held.value, held.value % 1 ? 1 : 0)} ${series.item.unit}` : "—";
}

// The day under the pointer with each series' value on it.
function showBodyTooltip(event) {
  const layout = view.bodyLayout;
  if (!layout) return;
  const tooltip = byId("fitnessBodyTooltip");
  const box = byId("fitnessBodyChart").getBoundingClientRect();
  const x = ((event.clientX - box.left) / box.width) * layout.width;
  const plotWidth = layout.width - layout.margin.left - layout.margin.right;
  const ms = layout.axisStart + ((x - layout.margin.left) / plotWidth) * (layout.axisEnd - layout.axisStart);
  const day = new Date(Math.min(layout.axisEnd - 1, Math.max(layout.axisStart, ms))).toISOString().slice(0, 10);
  const at = layout.xForKey(day);
  layout.guide.replaceChildren(node("line", { x1: at, x2: at, y1: layout.margin.top, y2: layout.height - layout.margin.bottom, class: "fitness-guide" }));
  const rows = layout.data.map((series) => {
    const row = node("div", { class: "diary-tooltip-row" });
    const swatch = node("span", { class: "fitness-swatch" });
    swatch.style.background = series.item.color;
    row.append(swatch, node("span", {}, t(`body_${series.item.key}`)), node("strong", {}, bodyValueText(series.item.key, day, layout, series)));
    return row;
  });
  const status = layout.data.find((series) => series.series)?.series.find((item) => item.day === day)?.status;
  // The night's need and the debt of the week up to it.
  if (layout.data.some((series) => series.needs)) {
    const need = sleepOn(layout.history.sleepNeed, day);
    const debt = sleepDebtOn(layout.history, day);
    for (const [label, value] of [["body_sleepNeed", need], ["sleepDebtLabel", debt]]) {
      if (value === null) continue;
      const row = node("div", { class: "diary-tooltip-row" });
      row.append(node("span", {}, t(label)), node("strong", {}, sleepText(value)));
      rows.push(row);
    }
  }
  rows.push(...healthRows(day));
  if (status) rows.push(node("div", { class: "diary-tooltip-row" }, `HRV ${t(`hrvStatus_${status}`)}`));
  tooltip.replaceChildren(node("div", { class: "diary-tooltip-when" }, dayText(day, { weekday: "long", day: "numeric", month: "numeric", year: "numeric" })), ...rows);
  tooltip.hidden = false;
  const card = tooltip.offsetParent.getBoundingClientRect();
  const left = (at / layout.width) * box.width + box.left - card.left;
  const right = left + 14;
  tooltip.style.left = `${Math.max(8, right + tooltip.offsetWidth > card.width - 8 ? left - tooltip.offsetWidth - 14 : right)}px`;
  tooltip.style.top = `${box.top - card.top + 12}px`;
}

function hideBodyTooltip() {
  byId("fitnessBodyTooltip").hidden = true;
  view.bodyLayout?.guide.replaceChildren();
}

// The HRV's layers: the usual range as a band and the week's average as the line.
function hrvLayers(series, xForKey, yFor, color) {
  const layers = [];
  const ranged = series.filter((day) => Number.isFinite(day.low));
  if (ranged.length > 1) {
    const top = ranged.map((day, index) => `${index ? "L" : "M"}${xForKey(day.day).toFixed(1)},${yFor(day.high).toFixed(1)}`).join("");
    const bottom = [...ranged].reverse().map((day) => `L${xForKey(day.day).toFixed(1)},${yFor(day.low).toFixed(1)}`).join("");
    layers.push(node("path", { class: "fitness-hrv-band", d: `${top}${bottom}Z` }));
  }
  const averaged = series.filter((day) => Number.isFinite(day.average));
  if (averaged.length > 1) {
    const line = averaged.map((day, index) => `${index ? "L" : "M"}${xForKey(day.day).toFixed(1)},${yFor(day.average).toFixed(1)}`).join("");
    layers.push(node("path", { class: "fitness-line", d: line, style: `stroke: ${color}` }));
  }
  return layers;
}

// The activity a best came from: its name without the "Kinomap - " every conversion starts with, and its date kept on one line.
const fromText = (entry) => `${(entry.name ?? sportLabel(entry.sport)).replace(/^Kinomap - /, "")} · ${dayText(dayKey(entry.startMs, zone)).replaceAll(" ", " ")}`;

function renderCurveTable(curve, before, settings) {
  // Each best in W/kg by the weight on the day it was ridden.
  const weighed = weightRecords(settings).length > 0;
  const table = byId("fitnessCurveTable");
  const shown = curve.filter((point) => point.value != null);
  table.hidden = !shown.length;
  const head = node("tr");
  const hasBefore = before.some((point) => point.value != null);
  head.append(...[t("fitnessDuration"), t("fitnessBestPower"), ...(weighed ? ["W/kg"] : []), ...(hasBefore ? [t("fitnessPrevious"), t("trendChange")] : []), t("fitnessFrom")].map((label) => node("th", {}, label)));
  const rows = shown.map((point) => {
    const row = node("tr");
    const old = before.find((item) => item.duration === point.duration)?.value;
    const change = old ? ((point.value - old) / old) * 100 : null;
    const changeCell = node("td", { class: change > 0 ? "is-better" : change < 0 ? "is-worse" : "" }, change == null ? "—" : `${change >= 0 ? "+" : ""}${displayNumber(change, 1)} %`);
    const link = node("button", { type: "button", class: "link-button" }, fromText(point.entry));
    link.addEventListener("click", () => openActivity(point.entry));
    const from = node("td");
    from.append(link);
    const best = node("td", {}, `${point.value} W`);
    row.append(node("td", {}, durationText(point.duration)), best, ...(weighed ? [node("td", {}, ((kg) => (kg ? displayNumber(point.value / kg, 2) : "—"))(weightOn(settings, point.entry.startMs, { orFirst: true })))] : []), ...(hasBefore ? [node("td", {}, old ? `${old} W` : "—"), changeCell] : []), from);
    return row;
  });
  table.replaceChildren(node("thead"), node("tbody"));
  table.tHead.append(head);
  table.tBodies[0].append(...rows);
  labelCells(table);
}

// Week by week from Monday, the latest on top: workouts, time, distance and load (with a bar to compare),
// and how much the fitness rose or fell over the week, coloured when it climbs too fast.
// With a weekly time (or, for one sport, distance) set for the sports shown, each week tells how much of it was done, the running one what is left.
// A week's share of its time target, the running week with what is left: done in green, short of half in red.
// format writes what is left: a time or a distance.
// A week without a goal then has an empty cell.
function weekGoal(goal, cell) {
  return goal > 0 ? cell(goal) : node("td", {}, "—");
}

// eased: a week mostly lost to illness or injury, whose low share is no failure and stays grey.
function targetCell(done, target, running, format, eased = false) {
  const share = (done / target) * 100;
  const left = target - done;
  const text = `${displayNumber(share)} %${running && left > 0 ? ` · ${t("fitnessTargetLeft", { time: format(left) })}` : ""}`;
  return node("td", { class: share >= 100 ? "is-better" : !running && share < 50 ? (eased ? "is-eased" : "is-worse") : "" }, text);
}

// The days of a week lost to illness and to injury (healthDays) in words: [{ icon, count, text }].
function healthTexts(days) {
  return ["illness", "injury"].filter((reason) => days[reason]).map((reason) => {
    const count = t(`healthDays_${days[reason] === 1 ? "one" : days[reason] <= 4 ? "few" : "many"}`, { count: days[reason] });
    return { icon: excuseIcons[reason], count, text: `${t(`excuse_${reason}`)}: ${count}` };
  });
}

// The same as marks beside the week: the icon with the count, named in the tooltip.
const healthMarks = (days) => healthTexts(days).map(({ icon, count, text }) => tipOn(node("span", { class: "fitness-week-health", role: "img", "aria-label": text }, `${icon} ${count}`), text));

// The days of illness and injury from to, up to today, as bands behind a chart, each named small at its top left
// where the word fits, as the form's bands are. xFor: a day's middle; dayWidth: a day's width. The diary's chart
// draws them too.
export function healthBands(from, to, xFor, dayWidth, { top, height }) {
  const today = todayKey(zone);
  return healthSpells(excuses(), from, to < today ? to : today).flatMap((spell) => {
    const left = xFor(spell.from) - dayWidth / 2;
    const width = xFor(spell.to) + dayWidth / 2 - left;
    return [
      node("rect", { x: left, y: top, width, height, class: "fitness-band-health" }),
      ...(width >= 56 ? [node("text", { x: left + 6, y: top + 13, class: "fitness-band-label fitness-band-health-label" }, t(`excuse_${spell.reason}`))] : []),
    ];
  });
}

// The tooltip's row for a day of illness or injury, none on another day.
function healthRows(day) {
  const reason = excuses()[day]?.reason;
  if (!healthReasons.has(reason) || day > todayKey(zone)) return [];
  return [node("div", { class: "diary-tooltip-row" }, `${excuseIcons[reason]} ${t(`excuse_${reason}`)}`)];
}

function renderWeeks(history, entries, settings) {
  const shownSports = view.sport === "all" ? sports : [view.sport];
  const target = shownSports.reduce((sum, sport) => sum + (settings.sports[sport]?.weeklyHours ?? 0) * 3600, 0);
  // A distance target only for one sport: kilometres rowed and ridden do not add up to one aim.
  const targetKm = view.sport === "all" ? 0 : settings.sports[view.sport]?.weeklyKm ?? 0;
  const km = (meters) => `${displayNumber(meters / 1000, 1)} km`;
  const table = byId("fitnessWeeks");
  const days = Number.isFinite(ranges[view.range]) ? history.slice(-ranges[view.range]) : history;
  const weeks = new Map();
  const weekOf = (monday) => weeks.get(monday) ?? weeks.set(monday, { monday, workouts: 0, seconds: 0, meters: 0, calories: 0, load: 0, fitness: null }).get(monday);
  for (const day of days) {
    const week = weekOf(mondayOf(day.day));
    week.load += day.load;
    week.fitness = day.fitness;
  }
  for (const entry of entries) {
    const monday = mondayOf(dayKey(entry.startMs, zone));
    if (!weeks.has(monday)) continue;
    const week = weeks.get(monday);
    week.workouts += 1;
    week.seconds += entry.summary?.timerSeconds ?? 0;
    week.meters += entry.summary?.distance ?? 0;
    week.calories += entry.summary?.calories ?? 0;
  }
  // The fitness the week started from: the day before its Monday.
  const fitnessBefore = (monday) => history.find((day) => day.day === addDays(monday, -1))?.fitness ?? null;
  const list = [...weeks.values()].reverse();
  byId("fitnessWeeksEmpty").hidden = list.length > 0;
  table.hidden = !list.length;
  const highest = Math.max(1, ...list.map((week) => week.load));
  const head = node("tr");
  head.append(...[t("fitnessWeek"), t("fitnessWorkouts"), t("lapTime"), ...(target ? [t("fitnessOfTarget", { target: formatDuration(target) })] : []), t("fitnessDistance"), ...(targetKm ? [t("fitnessOfTarget", { target: km(targetKm * 1000) })] : []), t("calories"), t("fitnessLoad"), t("fitnessRamp")].map((label) => node("th", label === t("fitnessLoad") ? { class: "is-load" } : {}, label)));
  const thisMonday = mondayOf(todayKey(zone));
  const excused = excuses();
  const rows = list.map((week) => {
    const row = node("tr");
    const health = healthDays(excused, week.monday, todayKey(zone));
    const eased = health.total >= healthWeekDays;
    const sunday = addDays(week.monday, 6);
    const when = `${dayText(week.monday, { day: "numeric", month: "numeric" })} – ${dayText(sunday, { day: "numeric", month: "numeric" })}${week.monday === thisMonday ? ` (${t("fitnessWeekRunning")})` : ""}`;
    const whenCell = node("td", {}, when);
    whenCell.append(...healthMarks(health));
    const loadCell = node("td");
    const loadBox = node("div", { class: "fitness-week-load" });
    const track = node("div", { class: "fitness-zone-track" });
    const fill = node("div", { class: "fitness-zone-fill" });
    fill.style.width = `${(week.load / highest) * 100}%`;
    fill.style.background = "var(--compare-1)";
    track.append(fill);
    loadBox.append(node("span", {}, displayNumber(week.load)), track);
    loadCell.append(loadBox);
    const before = fitnessBefore(week.monday);
    const ramp = before == null || week.fitness == null ? null : week.fitness - before;
    const rampClass = ramp == null ? "" : ramp > 8 ? "is-worse" : ramp > 5 ? "is-middle" : "";
    row.append(
      whenCell,
      node("td", {}, String(week.workouts)),
      node("td", {}, week.seconds ? formatDuration(week.seconds) : "—"),
      ...(target ? [weekGoal(shownSports.reduce((sum, sport) => sum + goalOn(settings.sports[sport], "weeklyHours", week.monday) * 3600, 0), (goal) => targetCell(week.seconds, goal, week.monday === thisMonday, formatDuration, eased))] : []),
      node("td", {}, week.meters ? `${displayNumber(week.meters / 1000, 1)} km` : "—"),
      ...(targetKm ? [weekGoal(goalOn(settings.sports[view.sport], "weeklyKm", week.monday) * 1000, (goal) => targetCell(week.meters, goal, week.monday === thisMonday, km, eased))] : []),
      node("td", {}, week.calories ? `${displayNumber(Math.round(week.calories))} kcal` : "—"),
      loadCell,
      node("td", { class: rampClass }, ramp == null ? "—" : Math.abs(ramp) < 0.05 ? "±0" : `${ramp > 0 ? "+" : ""}${displayNumber(ramp, 1)}`),
    );
    return row;
  });
  table.replaceChildren(node("thead"), node("tbody"));
  table.tHead.append(head);
  renderLimited(table.tBodies[0], rows, "fitness:weeks", { step: 12 });
  labelCells(table);
}

// The last eight weeks' regularity: tiles with the workouts, those stretched, the strength sessions and the run of
// weeks kept, and the weeks side by side, each marked kept or not.
function renderRegularity(entries) {
  const result = regularity({
    workouts: entries.map((entry) => ({ day: dayKey(entry.startMs, zone), stretched: Boolean(entry.stretched) })),
    strengthDays: Object.keys(savedDefaults().strengthLog ?? {}).filter((day) => savedDefaults().strengthLog[day]),
    // The sets from Exercises, each day's one by one.
    mat: Object.entries(savedDefaults().routineLog ?? {}).flatMap(([day, sets]) => sets.map((set) => ({ day, style: set.style, minutes: set.minutes }))),
    today: todayKey(zone),
    excuses: excuses(),
  });
  const { totals, weeks, strengthGoal } = result;
  const plural = (count) => t(`regWeeks_${count === 1 ? "one" : count >= 2 && count <= 4 ? "few" : "many"}`, { count });
  const share = (done, total) => (total ? `${displayNumber((done / total) * 100)} %` : "");
  byId("fitnessRegularityTiles").replaceChildren(
    tile(t("regWorkouts"), String(totals.workouts), t("regPerWeek", { count: displayNumber(totals.workouts / weeks.length, 1) })),
    tile(t("regStretched"), t("regOf", { done: totals.stretched, total: totals.stretchable }), [share(totals.stretched, totals.stretchable), ...(weeks[0].stretchTracked ? [] : [t("regSince", { day: dayText(weeks.find((week) => week.stretchTracked)?.monday ?? todayKey(zone), { day: "numeric", month: "numeric" }) })])].filter(Boolean).join(" · ")),
    tile(t("regStrength"), t("regOf", { done: totals.strength, total: totals.strengthGoal }), [t("regStrengthGoal", { goal: strengthGoal }), ...(weeks[0].strengthTracked ? [] : [t("regSince", { day: dayText(weeks.find((week) => week.strengthTracked)?.monday ?? todayKey(zone), { day: "numeric", month: "numeric" }) })])].join(" · ")),
    // What ended the run, so a short one says what to make up: the week and the parts it lacked.
    tile(t("regStreak"), plural(result.streak), [t("regKept", { kept: totals.kept, weeks: weeks.length }), ...(result.broken ? [t("regBroken", { week: weekNumber(result.broken.monday), what: result.broken.missing.map((item) => t(`regMissing_${item.part}`, item)).join(", ") })] : [])].join(" · ")),
    // The sets from Exercises: how many and how long, and the styles most done.
    tile(t("regMat"), t("regMatCount", { count: totals.mat, minutes: totals.matMinutes }), totals.mat ? Object.entries(totals.matStyles).slice(0, 3).map(([style, count]) => `${t(`routineStyle_${style}`)} ${count}×`).join(" · ") : t("regMatNone")),
  );
  byId("fitnessRegularityWeeks").replaceChildren(...weeks.map((week) => {
    const cell = node("div", { class: `regularity-week${week.kept ? " is-kept" : ""}${week.running ? " is-running" : ""}` });
    const health = healthTexts(week.health);
    // One icon fits beside the week on a phone: what took more days; the tooltip names both.
    const icon = health.length ? excuseIcons[week.health.injury > week.health.illness ? "injury" : "illness"] : null;
    const tip = t("regWeekTitle", { week: weekNumber(week.monday), workouts: week.workouts, stretched: week.stretched, strength: week.strength }) + (week.mat ? t("regWeekMat", { count: week.mat, minutes: week.matMinutes }) : "") + health.map(({ text }) => `\n${text}`).join("");
    const dots = node("span", { class: "regularity-dots" });
    for (let index = 0; index < (week.strengthTracked ? Math.max(strengthGoal, week.strength) : 0); index += 1) dots.append(node("span", { class: `regularity-dot${index < week.strength ? " is-done" : ""}` }));
    cell.append(
      node("span", { class: "regularity-label" }, [week.running ? t("planThisWeek") : weekNumber(week.monday), ...(icon ? [icon] : [])].join(" ")),
      node("span", { class: "regularity-count" }, String(week.workouts)),
      node("span", { class: "regularity-stretched" }, week.stretchTracked ? `✓ ${week.stretched}` : ""),
      dots,
      node("span", { class: "regularity-mat" }, week.mat ? `🧎 ${week.mat}` : ""),
    );
    return hoverTip(cell, tip);
  }));
  byId("fitnessRegularityNote").textContent = t("regNote", { goal: strengthGoal });
}

// The efficiency factor of each steady workout over the range as dots, with a least-squares trend line.
// Power and speed do not share a scale, so the one with more workouts is shown.
const efficiencyOutlier = 0.3;

function renderEfficiency(entries) {
  const chart = byId("fitnessEfficiencyChart");
  const all = entries.map((entry) => ({ entry, result: decoupling(entry, { short: view.efficiencyShort }) })).filter((item) => item.result?.efficiency > 0);
  for (const button of document.querySelectorAll("[data-efficiency-short]")) button.setAttribute("aria-pressed", String(view.efficiencyShort));
  const by = all.filter((item) => item.result.by === "power").length >= all.filter((item) => item.result.by === "speed").length ? "power" : "speed";
  // A ride whose efficiency lies over 30 % off the median had its heart rate read wrong (a strap losing contact
  // reads far too low, doubling the work per beat): it is left out, and named under the chart.
  const kept = all.filter((item) => item.result.by === by);
  const median = kept.map((item) => item.result.efficiency).sort((a, b) => a - b)[Math.floor(kept.length / 2)];
  const sound = (item) => kept.length < 5 || Math.abs(item.result.efficiency / median - 1) <= efficiencyOutlier;
  const results = kept.filter(sound);
  const dropped = kept.filter((item) => !sound(item));
  // At a set heart rate: the one picked while it still takes a workout in, else the one taking the most.
  const atHeart = view.efficiencyBy === "heart";
  const takes = (bpm) => results.some((item) => outputAtHeartRate(item.result, bpm) != null);
  const bpm = !results.length ? null : Number.isFinite(view.efficiencyHeart) && takes(view.efficiencyHeart) ? view.efficiencyHeart : commonHeartRate(results.map((item) => item.result));
  // At a set output: the heart rate it took, the one picked while it still takes a workout in, else the most common.
  const atOutput = view.efficiencyBy === "output";
  const takesOutput = (value) => results.some((item) => heartRateAtOutput(item.result, value) != null);
  const output = !results.length ? null : Number.isFinite(view.efficiencyOutput) && takesOutput(view.efficiencyOutput) ? view.efficiencyOutput : commonOutput(results.map((item) => item.result));
  renderEfficiencyHeart(results, bpm, output, by);
  const valueOf = (result) => (atHeart ? outputAtHeartRate(result, bpm) : atOutput ? heartRateAtOutput(result, output) : result.efficiency);
  const points = results.map((item) => ({ entry: item.entry, ms: item.entry.startMs, value: valueOf(item.result), heart: item.result.heart, output: item.result.output })).filter((point) => point.value != null).sort((a, b) => a.ms - b.ms);
  // Two dots tell nothing over months: the chart waits for three, the least a trend is drawn from, and says till then
  // how many workouts counted and why so few (only steady ones over 30 minutes do).
  const has = points.length >= 3;
  chart.toggleAttribute("hidden", !has);
  const empty = byId("fitnessEfficiencyEmpty");
  empty.hidden = has;
  empty.textContent = view.efficiencyShort
    ? (points.length ? t("fitnessEfficiencyFewShort", { count: points.length }) : t("fitnessEfficiencyEmptyShort"))
    : points.length ? t("fitnessEfficiencyFew", { count: points.length }) : t("fitnessDecouplingEmpty");
  byId("fitnessEfficiencySummary").textContent = "";
  const droppedNote = byId("fitnessEfficiencyDropped");
  droppedNote.hidden = !dropped.length;
  droppedNote.textContent = dropped.length ? t("fitnessEfficiencyDropped", { count: dropped.length }) : "";
  droppedNote.dataset.tip = dropped.map((item) => `${dayText(dayKey(item.entry.startMs, zone))} · ${(item.entry.name ?? "").replace(/^Kinomap - /, "")}`).join("\n");
  if (!has) return;
  const outputUnit = by === "power" ? "W" : "m/min";
  const unit = atHeart ? outputUnit : atOutput ? "bpm" : `${outputUnit} ${t("fitnessPerBeat")}`;
  const actual = (point) => atHeart ? ` (${t("fitnessAtHeartActual", { bpm: Math.round(point.heart) })})`
    : atOutput ? ` (${t("fitnessAtOutputActual", { output: `${displayNumber(point.output, by === "power" ? 0 : 1)} ${outputUnit}` })})` : "";
  const trend = trendChart(chart, points, (point, digits) => `${dayText(dayKey(point.ms, zone))} · ${point.entry.name ?? ""}: ${displayNumber(point.value, digits)} ${unit}${actual(point)}`);
  if (!trend) return;
  const change = ((trend.to - trend.from) / trend.from) * 100;
  const changeText = `${change >= 0 ? "+" : ""}${displayNumber(change, 1)}`;
  // The picked value whole; the trend's ends with a decimal, so a small change does not read 91 W → 91 W.
  const outputText = (value, digits = by === "power" ? 0 : 1) => `${displayNumber(value, digits)} ${outputUnit}`;
  const beats = trend.to - trend.from;
  byId("fitnessEfficiencySummary").textContent = atHeart
    ? t("fitnessAtHeartTrend", { bpm, from: outputText(trend.from, 1), to: outputText(trend.to, 1), change: changeText })
    : atOutput
      ? t("fitnessAtOutputTrend", { output: outputText(output), from: displayNumber(trend.from, 1), to: displayNumber(trend.to, 1), change: `${beats >= 0 ? "+" : "−"}${displayNumber(Math.abs(beats), 1)}` })
      : t("fitnessEfficiencyTrend", { change: changeText });
}

// Points over the range's days as dots, each opening its workout, with a least-squares trend line from three of
// them. points: [{ entry, ms, value }] by time; label(point, digits) its tooltip. The trend's values at the first
// and the last point, or null without one.
// With seriesOf, the points fall into series by its number: each its own colour (class series-N) and trend line, and
// the trends come back by series number.
function trendChart(chart, points, label, seriesOf = null) {
  const width = Math.max(300, Math.round(chart.parentElement.getBoundingClientRect().width) || 600);
  const height = 200;
  const margin = { left: 48, right: 14, top: 14, bottom: 26 };
  const days = ranges[view.range];
  const lastKey = todayKey(zone);
  const firstKey = Number.isFinite(days) ? addDays(lastKey, 1 - days) : dayKey(points[0].ms, zone);
  const noonOf = (key) => noon(key);
  const axisStart = noonOf(firstKey) - 43_200_000;
  const axisEnd = noonOf(lastKey) + 43_200_000;
  const xFor = (ms) => margin.left + ((ms - axisStart) / (axisEnd - axisStart)) * (width - margin.left - margin.right);
  const values = points.map((point) => point.value);
  const spread = Math.max(...values) - Math.min(...values) || Math.max(...values) * 0.1;
  // Round values on the axis, 1, 2 or 5 times a power of ten apart, the range widened to whole steps.
  const rough = (spread * 1.5) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const tick = [1, 2, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rough);
  const minY = Math.max(0, Math.floor((Math.min(...values) - spread * 0.25) / tick) * tick);
  const maxY = Math.ceil((Math.max(...values) + spread * 0.25) / tick) * tick;
  const yFor = (value) => margin.top + ((maxY - value) / (maxY - minY)) * (height - margin.top - margin.bottom);
  // As many decimals as the step has.
  const digits = Math.max(0, -Math.floor(Math.log10(tick)));
  const children = [];
  for (let value = minY, index = 0; value <= maxY + tick / 1000; value += tick, index += 1) {
    children.push(node("line", { x1: margin.left, x2: width - margin.right, y1: yFor(value), y2: yFor(value), class: index ? "diary-grid" : "diary-axis" }));
    children.push(node("text", { x: margin.left - 8, y: yFor(value) + 4, class: "diary-axis-label" }, displayNumber(value, digits)));
  }
  children.push(...dateTicks(firstKey, lastKey, (key) => xFor(noonOf(key)), { margin, width, height }));
  // The least-squares line of each series, drawn between its first and its last workout.
  const seriesClass = (point) => (seriesOf ? ` series-${seriesOf(point)}` : "");
  const groups = new Map();
  for (const point of points) {
    const key = seriesOf ? seriesOf(point) : 0;
    groups.set(key, [...(groups.get(key) ?? []), point]);
  }
  const trends = new Map();
  for (const [key, group] of groups) {
    if (group.length < 3) continue;
    const n = group.length;
    const meanX = group.reduce((sum, point) => sum + point.ms, 0) / n;
    const meanY = group.reduce((sum, point) => sum + point.value, 0) / n;
    const slope = group.reduce((sum, point) => sum + (point.ms - meanX) * (point.value - meanY), 0) / (group.reduce((sum, point) => sum + (point.ms - meanX) ** 2, 0) || 1);
    const at = (ms) => meanY + slope * (ms - meanX);
    const from = group[0].ms;
    const to = group.at(-1).ms;
    children.push(node("path", { class: `fitness-line is-trend${seriesClass(group[0])}`, d: `M${xFor(from).toFixed(1)},${yFor(at(from)).toFixed(1)}L${xFor(to).toFixed(1)},${yFor(at(to)).toFixed(1)}` }));
    trends.set(key, { from: at(from), to: at(to) });
  }
  for (const point of points) {
    const dot = node("circle", { cx: xFor(point.ms), cy: yFor(point.value), r: 4, class: `fitness-curve-dot${seriesClass(point)}` });
    // A decimal more than the axis, so dots near each other tell apart.
    dot.dataset.tip = label(point, digits + 1);
    dot.addEventListener("click", () => openActivity(point.entry));
    children.push(dot);
  }
  chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
  chart.style.height = `${height}px`;
  chart.replaceChildren(...children);
  return seriesOf ? trends : trends.get(0) ?? null;
}

// The rowing technique over the range: the metres per stroke, or the power per stroke as switched, of each row in every band of stroke rates it rowed
// enough strokes in, a colour and a trend line a band; the legend switches bands off. Only where rowing shows.
function renderTechnique(entries) {
  const rows = entries.filter((entry) => entry.sport === "rowing");
  const card = byId("fitnessTechnique");
  card.hidden = !rows.length;
  if (!rows.length) return;
  const atPower = view.techniqueMetric === "power";
  for (const button of document.querySelectorAll("[data-technique-metric]")) button.setAttribute("aria-pressed", String(button.dataset.techniqueMetric === view.techniqueMetric));
  byId("fitnessTechniqueNote").hidden = atPower;
  byId("fitnessTechniquePowerNote").hidden = !atPower;
  const unit = atPower ? t("lapPowerPerStroke") : "m";
  const all = rows.flatMap((entry) => strokeDistances(entry).map((result) => ({ entry, ms: entry.startMs, result, value: atPower ? result.wattsPerStroke : result.metersPerStroke })))
    .filter((point) => point.value != null)
    .sort((a, b) => a.ms - b.ms);
  const series = (point) => strokeBands.indexOf(point.result.band);
  const present = strokeBands.filter((band) => all.some((point) => point.result.band === band));
  // At least one band always shows: with every band here switched off (as an older choice can leave it), all show.
  const hidden = present.every((band) => view.hiddenStrokeBands.includes(band[0])) ? [] : view.hiddenStrokeBands;
  const shown = (band) => !hidden.includes(band[0]);
  const last = present.filter(shown).length === 1;
  byId("fitnessTechniqueBand").replaceChildren(...present.map((band) => {
    const button = node("button", { type: "button", "aria-pressed": String(shown(band)) });
    button.append(node("i", { class: `series-${strokeBands.indexOf(band)}` }), bandText(band));
    button.addEventListener("click", () => {
      // The one band left on cannot be switched off.
      if (last && shown(band)) return;
      view.hiddenStrokeBands = shown(band) ? [...hidden, band[0]] : hidden.filter((from) => from !== band[0]);
      save({ hiddenStrokeBands: view.hiddenStrokeBands });
      render();
    });
    return button;
  }));
  const points = all.filter((point) => shown(point.result.band));
  const chart = byId("fitnessTechniqueChart");
  chart.toggleAttribute("hidden", !points.length);
  const empty = byId("fitnessTechniqueEmpty");
  empty.hidden = points.length > 0;
  empty.textContent = t("techniqueEmpty");
  const summary = byId("fitnessTechniqueSummary");
  summary.replaceChildren();
  if (!points.length) return;
  const trends = trendChart(chart, points, (point) => `${dayText(dayKey(point.ms, zone))} · ${point.entry.name ?? ""}: ${displayNumber(point.value, atPower ? 1 : 2)} ${unit} · ${bandText(point.result.band)} SPM · ${Math.round(point.result.strokes)} ${t("techniqueStrokes")}`, series);
  summary.replaceChildren(...strokeBands.flatMap((band, index) => {
    const trend = trends.get(index);
    if (!trend) return [];
    const change = ((trend.to - trend.from) / trend.from) * 100;
    return [node("span", { class: "technique-trend" }, t("techniqueTrend", { band: bandText(band), from: displayNumber(trend.from, atPower ? 1 : 2), to: displayNumber(trend.to, atPower ? 1 : 2), unit, change: `${change >= 0 ? "+" : ""}${displayNumber(change, 1)}` }))];
  }));
}

// The switch between the output per beat and at a set heart rate, and the heart rates to pick: each 5 bpm step
// that takes a workout in, with how many it takes.
function renderEfficiencyHeart(results, bpm, output, by) {
  const atHeart = view.efficiencyBy === "heart";
  const atOutput = view.efficiencyBy === "output";
  for (const button of document.querySelectorAll("[data-efficiency-by]")) button.setAttribute("aria-pressed", String(button.dataset.efficiencyBy === view.efficiencyBy));
  // The switch only with the chart: below three workouts there is nothing to switch.
  byId("fitnessEfficiencyBy").hidden = results.length < 3;
  const select = byId("fitnessEfficiencyHeart");
  select.hidden = !atHeart || bpm == null;

  // The outputs to pick, on a 5 W step, each with the workouts it takes in.
  const outputSelect = byId("fitnessEfficiencyOutput");
  outputSelect.hidden = !atOutput || output == null;
  if (output != null) {
    const outputs = results.map((item) => item.result.output);
    const unit = by === "power" ? "W" : "m/min";
    const choices = [];
    for (let value = Math.max(5, Math.floor(Math.min(...outputs) / 5) * 5); value <= Math.ceil(Math.max(...outputs) / 5) * 5; value += 5) {
      const count = outputs.filter((item) => Math.abs(item - value) <= value * outputWindow).length;
      if (count) choices.push(node("option", { value: String(value) }, t("fitnessAtOutputOption", { output: `${value} ${unit}`, count })));
    }
    outputSelect.replaceChildren(...choices);
    outputSelect.value = String(output);
  }
  if (bpm == null) return;
  const hearts = results.map((item) => item.result.heart);
  const options = [];
  for (let value = Math.floor(Math.min(...hearts) / 5) * 5; value <= Math.ceil(Math.max(...hearts) / 5) * 5; value += 5) {
    const count = hearts.filter((heart) => Math.abs(heart - value) <= heartRateWindow).length;
    if (count) options.push(node("option", { value: String(value) }, t("fitnessAtHeartOption", { bpm: value, count })));
  }
  select.replaceChildren(...options);
  select.value = String(bpm);
}

// Personal records over the whole library of the sport shown, whatever the range: the best power for each
// duration and, for one sport, the fastest time for each distance; each with its workout, how long ago,
// and the W/kg by the weight on that day. A record from the last 30 days is marked new.
function renderRecords(entries) {
  const recent = Date.now() - 30 * dayMs;
  const ago = (ms) => {
    const days = Math.floor((Date.now() - ms) / dayMs);
    return days < 1 ? t("fitnessToday") : days === 1 ? t("fitnessYesterday") : t("fitnessDaysAgo", { days });
  };
  const fromCell = (entry) => {
    const cell = node("td");
    const link = node("button", { type: "button", class: "link-button" }, fromText(entry));
    link.addEventListener("click", () => openActivity(entry));
    cell.append(link, node("span", { class: "field-note" }, ` · ${ago(entry.startMs).replaceAll(" ", " ")}`));
    return cell;
  };
  const valueCell = (text, ms) => {
    const cell = node("td", {}, text);
    if (ms >= recent) cell.append(" ", node("span", { class: "fitness-record" }, t("fitnessRecordNew")));
    return cell;
  };
  const fill = (table, head, rows) => {
    table.hidden = !rows.length;
    const header = node("tr");
    header.append(...head.map((label) => node("th", {}, label)));
    table.replaceChildren(node("thead"), node("tbody"));
    table.tHead.append(header);
    table.tBodies[0].append(...rows);
    labelCells(table);
  };
  const power = powerCurve(entries).filter((point) => point.value != null);
  const weighed = power.some((point) => perKgText(point.value, point.entry.startMs));
  fill(byId("fitnessRecords"), [t("fitnessDuration"), t("fitnessBestPower"), ...(weighed ? ["W/kg"] : []), t("fitnessFrom")], power.map((point) => {
    const row = node("tr");
    row.append(node("td", {}, durationText(point.duration)), valueCell(`${point.value} W`, point.entry.startMs), ...(weighed ? [node("td", {}, perKgText(point.value, point.entry.startMs).replace(" W/kg", "") || "—")] : []), fromCell(point.entry));
    return row;
  }));
  // Times only for one sport: a kilometre rowed and one ridden are not the same record.
  const times = view.sport === "all" ? [] : (effortDistances[view.sport] ?? []).map((meters) => {
    let best = null;
    for (const entry of entries) {
      const seconds = bestTime(entry, meters);
      if (seconds != null && (!best || seconds < best.seconds)) best = { seconds, entry };
    }
    return best && { meters, ...best };
  }).filter(Boolean);
  const distanceLabel = (meters) => (meters >= 1000 ? `${displayNumber(meters / 1000, meters % 1000 ? 1 : 0)} km` : `${meters} m`);
  // An empty column where the power has its W/kg, so both tables line up.
  fill(byId("fitnessRecordTimes"), [t("fitnessDistance"), t("fitnessBestTime"), ...(weighed ? [""] : []), t("fitnessFrom")], times.map((item) => {
    const row = node("tr");
    row.append(node("td", {}, distanceLabel(item.meters)), valueCell(formatDuration(item.seconds), item.entry.startMs), ...(weighed ? [node("td")] : []), fromCell(item.entry));
    return row;
  }));
  byId("fitnessRecordsEmpty").hidden = power.length > 0 || times.length > 0;
  // With both kinds of record a phone's switch shows one of them; with one, that one.
  const both = power.length > 0 && times.length > 0;
  const by = both ? view.recordsBy : times.length ? "distance" : "duration";
  byId("fitnessRecordsBy").hidden = !both;
  for (const button of document.querySelectorAll("[data-records-by]")) button.setAttribute("aria-pressed", String(button.dataset.recordsBy === by));
  // A desktop shows both side by side; the switch and the choice it makes only count on a phone.
  byId("fitnessRecordsPair").dataset.by = by;
}

function renderDecoupling(entries, settings) {
  const table = byId("fitnessDecoupling");
  const rows = entries.map((entry) => ({ entry, result: decoupling(entry), load: activityLoad(entry, settings) })).filter((item) => item.result);
  byId("fitnessDecouplingEmpty").hidden = rows.length > 0;
  table.hidden = !rows.length;
  const head = node("tr");
  head.append(...[t("libraryDate"), t("libraryName"), t("lapTime"), t("fitnessLoad"), t("fitnessDecouplingBy"), t("fitnessDecouplingColumn")].map((label) => node("th", {}, label)));
  const body = rows.map(({ entry, result, load }) => {
    const row = node("tr");
    const link = node("button", { type: "button", class: "link-button" }, entry.name ?? sportLabel(entry.sport));
    link.addEventListener("click", () => openActivity(entry));
    const name = node("td");
    name.append(link);
    const percent = result.percent;
    row.append(
      node("td", {}, dayText(dayKey(entry.startMs, zone))),
      name,
      node("td", {}, formatDuration(entry.summary.timerSeconds)),
      node("td", {}, load ? displayNumber(load.load) : "—"),
      node("td", {}, t(result.by === "power" ? "fitnessByPower" : "fitnessBySpeed")),
      node("td", { class: percent < 5 ? "is-better" : percent > 10 ? "is-worse" : "is-middle" }, `${percent >= 0 ? "+" : ""}${displayNumber(percent, 1)} %`),
    );
    return row;
  });
  table.replaceChildren(node("thead"), node("tbody"));
  table.tHead.append(head);
  const labels = [...head.cells].map((cell) => cell.textContent);
  for (const row of body) [...row.cells].forEach((cell, index) => { cell.dataset.label = labels[index]; });
  renderLimited(table.tBodies[0], body, "fitness:decoupling", { step: 15 });
}

function render() {
  const select = byId("fitnessSport");
  const present = sports.filter((sport) => view.entries.some((entry) => entry.sport === sport));
  select.replaceChildren(new Option(t("diaryAllSports"), "all"), ...present.map((sport) => new Option(sportLabel(sport), sport)));
  if (view.sport !== "all" && !present.includes(view.sport)) view.sport = "all";
  select.value = view.sport;
  for (const button of document.querySelectorAll("[data-fitness-range]")) button.setAttribute("aria-pressed", String(button.dataset.fitnessRange === view.range));
  byId("fitnessEmpty").hidden = view.entries.length > 0;
  byId("fitnessContent").hidden = !view.entries.length;
  if (!view.entries.length) return;
  const settings = settingsFor(view.entries);
  const shown = ofSport(view.entries);
  const history = loadHistory(shown, settings, zone, todayKey(zone));
  renderSuggestions(settings);
  renderTiles(history, settings);
  // The next step lives in the Training tab once a sport has the Training section filled in; here until then.
  const card = byId("fitnessNext");
  if (anyTraining(settings)) card.hidden = true;
  else renderNextStep(card, view.entries, view.sport);
  renderLoadChart(history, settings);
  const current = inRange(shown);
  renderWeeks(history, current, settings);
  renderRegularity(shown);
  renderZones(current, settings);
  const currentSet = new Set(current);
  renderCurve(current, inRange(shown, 1), shown.filter((entry) => !currentSet.has(entry)), settings);
  renderRecords(shown);
  renderEfficiency(current);
  renderTechnique(current);
  renderDecoupling(current, settings);
  renderFtpChart(settings);
  renderBodyChart(loadHistory(ofSport(view.entries), settings, zone, todayKey(zone)));
  renderSummary(history);
  byId("fitnessLoadNote").textContent = t("fitnessLoadNote", { fitness: fitnessDays, fatigue: fatigueDays });
}

export async function showFitness() {
  view.entries = await cleanEntries();
  render();
}

export const rerenderFitness = () => {
  if (!byId("fitnessView").hidden) render();
};

export function setupFitness({ onOpen }) {
  openActivity = onOpen;
  byId("fitnessSettingsLink").addEventListener("click", () => openSettings(view.sport === "all" ? undefined : view.sport, "zones"));
  window.addEventListener("settings-change", rerenderFitness);
  byId("fitnessSport").addEventListener("change", (event) => {
    view.sport = event.target.value;
    save({ sport: view.sport });
    render();
  });
  for (const button of document.querySelectorAll("[data-fitness-range]")) {
    button.addEventListener("click", () => {
      view.range = button.dataset.fitnessRange;
      save({ range: view.range });
      render();
    });
  }
  for (const button of document.querySelectorAll("[data-records-by]")) {
    button.addEventListener("click", () => {
      view.recordsBy = button.dataset.recordsBy;
      render();
    });
  }
  for (const button of document.querySelectorAll("[data-technique-metric]")) {
    button.addEventListener("click", () => {
      view.techniqueMetric = button.dataset.techniqueMetric;
      save({ techniqueMetric: view.techniqueMetric });
      render();
    });
  }
  for (const button of document.querySelectorAll("[data-efficiency-by]")) {
    button.addEventListener("click", () => {
      view.efficiencyBy = button.dataset.efficiencyBy;
      save({ efficiencyBy: view.efficiencyBy });
      render();
    });
  }
  for (const button of document.querySelectorAll("[data-efficiency-short]")) {
    button.addEventListener("click", () => {
      view.efficiencyShort = !view.efficiencyShort;
      save({ efficiencyShort: view.efficiencyShort });
      render();
    });
  }
  byId("fitnessEfficiencyOutput").addEventListener("change", (event) => {
    view.efficiencyOutput = Number(event.target.value);
    save({ efficiencyOutput: view.efficiencyOutput });
    render();
  });
  byId("fitnessEfficiencyHeart").addEventListener("change", (event) => {
    view.efficiencyHeart = Number(event.target.value);
    save({ efficiencyHeart: view.efficiencyHeart });
    render();
  });
  const chart = byId("fitnessLoadChart");
  hoverable(chart, showLoadTooltip, hideLoadTooltip);
  hoverable(byId("fitnessFtpChart"), showFtpTooltip, hideFtpTooltip);
  hoverable(byId("fitnessBodyChart"), showBodyTooltip, hideBodyTooltip);
  let width = 0;
  new ResizeObserver(([item]) => {
    const next = Math.round(item.contentRect.width);
    if (next && next !== width && !byId("fitnessView").hidden && view.entries.length) {
      width = next;
      render();
    }
  }).observe(byId("fitnessView"));
}
