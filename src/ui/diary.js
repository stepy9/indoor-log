import { cleanEntries } from "./entries.js";
import { kindColor, planLevelText } from "./units.js";
import { svgNode } from "./dom.js";
import { dayMs, noon, todayKey } from "../dates.js";
import { workoutKind, workoutKinds } from "../analysis.js";
import { addDays, calendarDays, dayKey, weekNumber, inPeriod, periodBuckets, periodRange, periodsWith, previousRange, shiftPeriod, totals } from "../diary.js";
import { aerobicEffect, benefitGroup, benefitGroups, benefits, focusAdvice, focusTargets, primaryBenefit, trainingFocus } from "../fitness.js";
import { saveDefaults, savedDefaults } from "./preferences.js";
import { byId, dayFormat, displayNumber, formatDuration, sportLabel, t, zone } from "./context.js";
import { kindLabel } from "./library.js";
import { healthBands, steadyGuide, trainingPlan, zoneGroups } from "./fitness.js";
import { bodyHistory, bodyToday, enterBodyValue, kinomapIds, ownPlans, settingsFor } from "./settings.js";
import { driveWattsPerStroke, kinomapLink } from "../training.js";
import { workoutProfile } from "./workouts.js";
import { hrvDays, hrvOn } from "../hrv.js";
import { shortSleepHours, sleepDebtOn, sleepParts } from "../sleep.js";
import { checkNumber, markField } from "./validate.js";
import { feelLog, feelValues, setFeel } from "./feel.js";
import { otherLog, setOtherOff } from "./games.js";
import { kindsOfWeek, kmByKindByWeek, weekKmByKind } from "../plan.js";
import { planLog, planStart } from "./score.js";
import { hoverTip, infoHint, richTip, tipOn } from "./info.js";
import { sessionParts } from "./recovery.js";
import { doneCards } from "./routine.js";
import { anyTraining, hasTraining, scoreFor } from "./score.js";
import { excuseIcons, excuses, excuseText, openExcuse } from "./excuse.js";
import { goalFor, yearLine, yearProgress } from "../year-goal.js";

// A workout's score as a small coloured number: green from 80, amber from 50, red below.
export function scoreBadge(score, title = "") {
  const badge = Object.assign(document.createElement("span"), { className: `score-badge is-${score >= 80 ? "good" : score >= 50 ? "fair" : "poor"}`, textContent: String(score) });
  return hoverTip(badge, title || t("scoreTitle", { score }));
}


const sports = ["rowing", "cycling", "running"];

// The sport, period and chart measure picked last come back with the page.
const remembered = savedDefaults().diary ?? {};

const view = {
  entries: [],
  // "all" or one sport.
  sport: remembered.sport ?? "all",
  period: ["week", "month", "year"].includes(remembered.period) ? remembered.period : "month",
  // Any day inside the period shown.
  day: null,
  // Sports or kinds turned off in the chart's legend.
  hidden: new Set(),
  // What the chart's bars add up: "distance", "seconds" or "calories".
  barMetric: ["seconds", "calories"].includes(remembered.barMetric) ? remembered.barMetric : "distance",
  // What the period is set against: "previous", "lastYear" (a week or a month only) or "pick", the period picked by hand.
  basis: ["lastYear", "pick"].includes(remembered.basis) ? remembered.basis : "previous",
  // While the period runs, the other one counts "whole" or only as many days as have gone by ("same").
  span: remembered.span === "same" ? "same" : "whole",
  // A day of the period picked by hand, kept per period type.
  picked: {},
  // The week's plan above the calendar, on unless turned off.
  showPlan: remembered.showPlan !== false,
};

// This week's plan in the diary, until a sport has the Training section filled in: then it lives in the
// Training tab alone, and so does its switch.
function renderPlan() {
  const card = byId("diaryPlan");
  const inTraining = anyTraining(settingsFor(view.entries));
  byId("diaryShowPlan").closest("label").hidden = inTraining;
  byId("diaryShowPlan").checked = view.showPlan;
  const result = view.showPlan && !inTraining ? trainingPlan(view.entries, view.sport) : null;
  card.hidden = !result?.checklist.length;
  if (!card.hidden) drawPlanCard(card, result);
}

// What a planned day asks for, in words: the workout, its length and how to ride it.
export function plannedText(plan, sport, type, { detail = false } = {}) {
  return plannedWords(plan, sport, type, detail) + kinomapPart(plan, type);
}

// The Kinomap workout for the day: its name, or for intervals none made yet, the name to give one.
function kinomapPart(plan, type) {
  const picked = plan.kinomap;
  if (!picked || !(type === "intervals" || type === "drive" || type.startsWith("ftpTest"))) return "";
  const name = picked[type];
  if (name) return ` · ${t("planKinomap", { name })}`;
  return type === "intervals" ? ` · ${t("planKinomapMissing", { name: `Intervaly ${picked.wanted}` })}` : "";
}

function plannedWords(plan, sport, type, detail) {
  if (type === "off") return t("planOff");
  if (type === "goal") return plan.goalName ? t("planGoalNamed", { name: plan.goalName }) : t("planGoal");
  if (type === "opener") return t("planOpener", { minutes: Math.max(15, Math.round(plan.usual.minutes / 2 / 5) * 5) });
  if (detail && type.startsWith("ftpTest")) return t(`plan${type[0].toUpperCase()}${type.slice(1)}Detail`);
  const km = (value) => displayNumber(value, value % 1 ? 1 : 0);
  const watts = (range) => (range ? ` · ${range[0]}–${range[1]} W` : "");
  // The trainer's resistance, a level or a range of them.
  const steady = steadyGuide(plan, sport);
  return type === "ftpTestShort" ? t("planFtpTestShort")
    : type === "ftpTest" ? t("planFtpTest")
    : type === "long" ? t("planLong", { from: km(plan.long.fromKm), to: km(plan.long.toKm), minutes: plan.long.minutes }) + steady
    : type === "drive" ? t("planDrive", { aim: driveWattsPerStroke, watts: driveWattsPerStroke * 19 })
    : type === "intervals" ? t(`planIntervalsKind_${plan.intervals.kind}`) + t("planIntervals", { repeats: plan.intervals.repeats, minutes: plan.intervals.minutes, rest: plan.intervals.rest }) + watts(plan.intervals.watts) + planLevelText(plan.levels?.intervals)
    : t("planUsual", { km: km(plan.usual.km), minutes: plan.usual.minutes }) + steady;
}

// A planned day in short: the kind and its distance, intervals by the Kinomap workout's name (else their repeats);
// null when the full text is short anyway. The full text goes in the tooltip.
export function plannedShort(plan, type) {
  const km = (value) => displayNumber(value, value % 1 ? 1 : 0);
  if (type === "usual") return t("planShortUsual", { km: km(plan.usual.km) });
  if (type === "long") return t("planShortLong", { from: km(plan.long.fromKm), to: km(plan.long.toKm) });
  if (type === "intervals") return plan.kinomap?.intervals ?? t("planShortIntervals", { repeats: plan.intervals.repeats, minutes: plan.intervals.minutes });
  if (type === "drive") return plan.kinomap?.drive ?? t("scorePlanned_drive");
  if (type.startsWith("ftpTest") && plan.kinomap?.[type]) return plan.kinomap[type];
  return null;
}

// The interval workout's steps as the plan asks for them, for its course when Kinomap has none of that name:
// ten minutes to warm up, the repeats with their rests, five to cool down.
function plannedIntervalSteps(plan) {
  const { repeats, minutes, rest } = plan.intervals;
  const work = Array.from({ length: repeats }, (_, index) => [{ seconds: minutes * 60, intensity: "active" }, ...(index < repeats - 1 ? [{ seconds: rest * 60, intensity: "recovery" }] : [])]).flat();
  return [{ seconds: 600, intensity: "warmup" }, ...work, { seconds: 300, intensity: "cooldown" }];
}

// A planned day's guidance as tooltip rows, each with a dot in the colour of its part (as the workout's course).
export function plannedTip(plan, sport, type, title) {
  const level = (value) => (value == null ? null : Array.isArray(value) ? (value[0] === value[1] ? `${value[0]}` : `${value[0]}–${value[1]}`) : `${value}`);
  const parts = [];
  if (type === "usual" || type === "long") {
    const minutes = type === "long" ? plan.long.minutes : plan.usual.minutes;
    parts.push({ label: t("planTipTime"), value: t("planTipMinutes", { minutes }) + (type === "long" ? ` · ${t("planTipEasy")}` : "") });
    if (plan.steadyHeartRate) parts.push({ label: t("planTipHeart"), value: `${plan.steadyHeartRate[0]}–${plan.steadyHeartRate[1]}`, color: "var(--compare-3)" });
    if (plan.startWatts) parts.push({ label: t("planTipStart"), value: `~${plan.startWatts} W`, color: "var(--compare-2)" });
    if (plan.cadence) parts.push({ label: t("planTipCadence"), value: `${plan.cadence[0]}–${plan.cadence[1]} ${sport === "rowing" ? "SPM" : "RPM"}` });
    // On the rower the watts and the rate go together: a strong stroke at a low rate, not a faster one.
    if (sport === "rowing" && plan.cadence) parts.push({ label: t("planTipStroke"), value: t("planTipStrokeText"), note: true });
    if (plan.levels?.steady != null) parts.push({ label: t("planTipLevel"), value: level(plan.levels.steady) });
  } else if (type === "intervals") {
    const { repeats, minutes, rest, watts } = plan.intervals;
    parts.push({ label: t("planTipWarmup"), value: t("planTipMinutes", { minutes: 10 }), color: "var(--compare-4)" });
    parts.push({ label: t("planTipWork"), value: `${repeats}× ${t("planTipMinutes", { minutes })}${watts ? ` · ${watts[0]}–${watts[1]} W` : ""}`, color: "var(--compare-2)" });
    parts.push({ label: t("planTipRest"), value: t("planTipMinutes", { minutes: rest }), color: "var(--compare-3)" });
    parts.push({ label: t("planTipCooldown"), value: t("planTipMinutes", { minutes: 5 }), color: "var(--compare-1)" });
    if (plan.levels?.intervals != null) parts.push({ label: t("planTipLevel"), value: level(plan.levels.intervals) });
  } else if (type === "drive") {
    // The efforts as the drive workout's steps have them, with the watts that make the power per stroke aimed at.
    const steps = plannedSteps(plan, sport, type) ?? [];
    const minutes = (item) => t("planTipMinutes", { minutes: Math.round((item?.seconds ?? 0) / 60) });
    const work = steps.filter((item) => item.intensity === "active");
    const rate = work[0]?.target ?? 19;
    const warmup = steps.find((item) => item.intensity === "warmup");
    const rest = steps.find((item) => item.intensity === "recovery");
    const cooldown = steps.find((item) => item.intensity === "cooldown");
    if (warmup) parts.push({ label: t("planTipWarmup"), value: minutes(warmup), color: "var(--compare-4)" });
    parts.push({ label: t("planTipWork"), value: `${work.length ? `${work.length}× ${minutes(work[0])} · ` : ""}${rate} SPM · ≥ ${driveWattsPerStroke * rate} W`, color: "var(--compare-2)" });
    if (rest) parts.push({ label: t("planTipRest"), value: minutes(rest), color: "var(--compare-3)" });
    if (cooldown) parts.push({ label: t("planTipCooldown"), value: minutes(cooldown), color: "var(--compare-1)" });
  } else return null;
  const missing = type === "intervals" && plan.kinomap && !plan.kinomap.intervals ? t("planKinomapMissing", { name: `Intervaly ${plan.kinomap.wanted}` }) : null;
  return { total: title, detail: missing, parts };
}

// The course of a planned day's workout: its Kinomap workout's steps, else for intervals the plan's; null for others.
export function plannedSteps(plan, sport, type) {
  const own = plan.kinomap?.[type] ? ownPlans(sport)[plan.kinomap[type]] : null;
  return own?.length ? own : type === "intervals" ? plannedIntervalSteps(plan) : null;
}

// The name of a planned day in short, a link to its Kinomap workout when that has an id.
export function plannedName(plan, sport, type, text) {
  const name = plan.kinomap?.[type];
  const id = name ? kinomapIds(sport)[name] : null;
  if (!id) return Object.assign(document.createElement("span"), { textContent: text });
  const link = Object.assign(document.createElement("a"), { href: kinomapLink(id), target: "_blank", rel: "noopener", className: "workout-link", textContent: text });
  link.addEventListener("click", (event) => event.stopPropagation());
  return link;
}

// A planned day's guidance shown in full, as the tooltip's rows: a dot in the part's colour, the label, the value.
export function plannedGuide(plan, sport, type) {
  const tip = plannedTip(plan, sport, type, "");
  if (!tip) return null;
  const box = Object.assign(document.createElement("div"), { className: "plan-guide" });
  if (tip.detail) box.append(Object.assign(document.createElement("p"), { className: "field-note", textContent: tip.detail }));
  // A part that is advice rather than a value goes under the rows, at the card's width.
  const notes = [];
  for (const { label, value, color, note } of tip.parts) {
    if (note) {
      notes.push(Object.assign(document.createElement("p"), { className: "field-note plan-guide-note", textContent: `${label}: ${value}` }));
      continue;
    }
    const row = Object.assign(document.createElement("div"), { className: "diary-tooltip-row" });
    const swatch = Object.assign(document.createElement("i"), { className: "compare-swatch" });
    if (color) swatch.style.background = color;
    row.append(swatch, Object.assign(document.createElement("span"), { textContent: label }), Object.assign(document.createElement("strong"), { textContent: value ?? "" }));
    box.append(row);
  }
  box.append(...notes);
  return box;
}

const gamesOn = (plan, day) => plan.games?.on[day] ?? [];
// A game as Garmin recorded it: its minutes and load.
const playedOn = (plan, day, id) => plan.others?.find((item) => item.day === day && item.sport === id);
const playedText = (item) => [`${Math.round(item.seconds / 60)} min`, t("otherLoad", { load: Math.round(item.load) })];

// A link for each game of the day, calling it off or putting it back; named when there are more.
function gameButtons(plan, day, today, onGame) {
  const items = gamesOn(plan, day);
  return items.filter(({ id }) => !playedOn(plan, day, id)).map(({ id, name, off }) => {
    const label = t(off ? "gameBackOn" : day < today ? "gameWasNot" : "gameCallOff");
    const button = Object.assign(document.createElement("button"), { type: "button", className: "link-button diary-plan-why", textContent: items.length > 1 ? `${name}: ${label}` : label });
    button.addEventListener("click", () => onGame(day, off ? "go" : "skip", id));
    return button;
  });
}

// This week's plan as a checklist: each training day marked done by its workouts (with their scores when given),
// missed, or what is planned; beside it the week's distance and the longest workouts.
// onSwap(day), when given, offers a swap on each day planned ahead; swappedWith(day) tells a day already swapped.
export function drawPlanCard(card, result, { scores = null, withNextStep = false, excused = null, onExcuse = null, onSwap = null, swappedWith = null, onGame = null, doneCell = null, title = null, weekTitle = undefined, longestLabel = undefined, longestNote = undefined } = {}) {
  const { plan, checklist, sport, chosenDays, longest } = result;
  const today = todayKey(zone);
  const km = (value) => displayNumber(value, value % 1 ? 1 : 0);
  const planned = (type) => plannedText(plan, sport, type);
  const rows = checklist.map((item) => {
    const row = Object.assign(document.createElement("div"), { className: `diary-plan-row is-${item.status}${item.day === today ? " is-today" : ""}` });
    // A mark, not a checkbox: the app marks a day by the workouts in the library.
    const mark = Object.assign(document.createElement("span"), { className: "diary-plan-mark", textContent: { done: "✓", missed: "–", planned: "", game: "●", gameOff: "–" }[item.status] });
    mark.setAttribute("aria-label", t(`planStatus_${item.status}`));
    const when = Object.assign(document.createElement("span"), { className: "diary-plan-day", textContent: dayFormat(item.day, { weekday: "short", day: "numeric", month: "numeric" }) });
    const atGame = item.status === "game" || item.status === "gameOff";
    const excuse = item.status !== "done" && !atGame ? excused?.[item.day] : null;
    if (atGame && gamesOn(plan, item.day).some(({ id }) => playedOn(plan, item.day, id))) {
      row.classList.replace("is-game", "is-done");
      mark.textContent = "✓";
    }
    if (excuse) {
      row.classList.add("is-excused");
      mark.textContent = "–";
    }
    const text = item.status === "done"
      ? item.workouts.map((workout) => `${km(Math.round(workout.km * 10) / 10)} km · ${workout.ftpTest ? t("scoreAs_ftpTest") : kindLabel(workout.kind, sport)}`).join(", ")
      : atGame ? gamesOn(plan, item.day).map(({ id, name, off }) => (playedOn(plan, item.day, id) ? [name, ...playedText(playedOn(plan, item.day, id))].join(" · ") : off ? t(off === "answer" ? "gameOff" : `gameOff_${off}`, { name }) : name)).join(", ")
      : excuse ? excuseText(excuse) : item.status === "missed" ? t("planMissed") : planned(item.type);
    row.append(mark, when);
    // The scores in a column of their own after the day, empty on the days not ridden, so the text lines up.
    if (scores) {
      const cell = Object.assign(document.createElement("span"), { className: "diary-plan-score" });
      cell.append(...(scores[item.day] ?? []).map((score) => scoreBadge(score)));
      row.append(cell);
      row.classList.add("has-score");
    }
    const swapped = item.status === "planned" && !excuse ? swappedWith?.(item.day) : null;
    // A day ridden drawn by the caller when it can (its workouts opening their detail), else as text.
    if (item.status === "done" && doneCell) row.append(doneCell(item.day));
    else {
      const swapNote = swapped ? t("swappedWith", { day: dayFormat(swapped, { weekday: "short", day: "numeric", month: "numeric" }) }) : "";
      // Ahead: the short name, a workout of Kinomap with its course under it, the rest in the tooltip.
      const short = item.status === "planned" && !excuse ? plannedShort(plan, item.type) : null;
      const cellText = Object.assign(document.createElement("span"), { className: "diary-plan-text" });
      if (short) {
        cellText.append(plannedName(plan, sport, item.type, swapped ? `⇄ ${short}` : short));
        const steps = plannedSteps(plan, sport, item.type);
        if (steps?.length) cellText.append(workoutProfile(steps));
        const tip = plannedTip(plan, sport, item.type, short);
        if (tip) row.append(richTip(cellText, swapNote ? [tip, { total: swapNote }] : tip));
        else row.append(hoverTip(cellText, [text, swapNote].filter(Boolean).join("\n")));
      } else {
        cellText.textContent = swapped ? `⇄ ${text}` : text;
        row.append(hoverTip(cellText, swapNote));
      }
    }
    // Why a day went unridden: to say on a day gone by or today, or ahead for a break known (a trip, an illness),
    // in a column of its own at the row's end, empty on the days ridden, so the links line up.
    if (onExcuse) {
      row.classList.add("has-why");
      const cell = Object.assign(document.createElement("span"), { className: "diary-plan-why-cell" });
      // Ridden: why it went easier (illness, fatigue), which the score then takes into account.
      if (atGame) {
        // The game: called off with one click, or back on.
        if (onGame) cell.append(...gameButtons(plan, item.day, today, onGame));
      } else if (item.status === "done") {
        // Asked in the activity's detail; here only the reason given, to change.
        const given = excused?.[item.day];
        if (given) {
          const why = Object.assign(document.createElement("button"), { type: "button", className: "link-button diary-plan-why", textContent: excuseText(given) });
          why.addEventListener("click", () => onExcuse(item.day));
          cell.append(why);
        }
      } else {
        const why = Object.assign(document.createElement("button"), { type: "button", className: "link-button diary-plan-why", textContent: excuse ? t("excuseEdit") : t(item.status === "missed" ? "excuseAsk" : "excuseSkip") });
        why.addEventListener("click", () => onExcuse(item.day));
        // Ahead and not excused, the day's workout can trade places with another day's.
        if (onSwap && item.status === "planned" && !excuse && result.days.length > 1) {
          const swap = Object.assign(document.createElement("button"), { type: "button", className: "link-button diary-plan-why", textContent: t("swapAsk") });
          swap.addEventListener("click", () => onSwap(item.day));
          cell.append(swap);
        }
        cell.append(why);
        if (onGame && item.status !== "missed") cell.append(...gameButtons(plan, item.day, today, onGame));
      }
      row.append(cell);
    }
    return row;
  });
  const head = Object.assign(document.createElement("div"), { className: "panel-title-row" });
  head.append(Object.assign(document.createElement("span"), { className: "field-label", textContent: title ?? `${t("planTitle")} · ${sportLabel(sport)}` }));
  const list = Object.assign(document.createElement("div"), { className: "diary-plan-list" });
  list.append(...rows);
  if (plan.lighter) list.append(Object.assign(document.createElement("p"), { className: "field-note", textContent: t("planLighter") }));
  if (plan.taper) list.append(Object.assign(document.createElement("p"), { className: "field-note", textContent: t(`planTaper_${plan.taper}`) }));
  // How the training focus steers the week, as on the fitness page.
  // The least to ride on a day without the will: easy, for the habit.
  // Beside the Today card, which says it already, it is left out.
  if (plan.minimal && !withNextStep) list.append(Object.assign(document.createElement("p"), { className: "field-note", textContent: t("planMinimal", { minutes: plan.minimal.minutes }) }));
  if (plan.focus && !withNextStep) list.append(Object.assign(document.createElement("p"), { className: "field-note", textContent: t(`nextFocus_${plan.focus}`) }));
  const side = Object.assign(document.createElement("div"), { className: "diary-plan-side" });
  const body = Object.assign(document.createElement("div"), { className: "diary-plan-body" });
  body.append(list, side);
  card.replaceChildren(head, body, infoHint(`${t("planInfo")}\n${t(chosenDays ? "planDaysChosen" : "planDaysAuto")}`));
  // Each ridden workout by the kind its day's plan meant, as in the weeks before.
  const log = planLog(sport);
  const start = planStart(sport);
  const parts = weekKmByKind(checklist, plan, kindsOfWeek(checklist.flatMap((item) => item.workouts ?? []), plan, log, start));
  // The weeks before by kind, the week shown last with what is still planned of it.
  const weeks = kmByKindByWeek(result.workouts ?? [], plan, checklist[0]?.day ?? today, 8, log, start);
  weeks[weeks.length - 1] = { ...weeks.at(-1), parts };
  // Drawn at the column's own width, so the text keeps its size: again once the width is known or changes (the card
  // drawn while its page was hidden measured nothing, and its charts stretched to twice the size).
  drawAtWidth(side, (width) => [weekBar(parts, km, width, weekTitle), longestChart(longest, plan.long.fromKm, km, width, { label: longestLabel, note: longestNote }), kindWeeksChart(weeks, km, width, longestLabel)]);
}

// The week's distance bar alone, for a week drawn without drawPlanCard: done and still planned.
export function weekDistance(parts, width, title) {
  return weekBar(parts, (value) => displayNumber(value, value % 1 ? 1 : 0), width, title);
}

// The longest steady workouts by week alone, the last of them the week shown (without an aim: a week gone by).
export function kindWeeks(weeks, width, label) {
  return kindWeeksChart(weeks, (value) => displayNumber(value, value % 1 ? 1 : 0), width, label);
}

// The distance of each of the last weeks as a column stacked by kind (usual at the bottom, then longer, intervals,
// FTP test), in the colours of the week's bar; the last column the week shown, what is still planned of it dashed
// on top. weeks: [{ monday, parts }] with parts as weekKmByKind's; label: the last column's name ("now" by default).
function kindWeeksChart(weeks, km, width, label = t("planThisWeek")) {
  const box = Object.assign(document.createElement("div"), { className: "diary-plan-figure" });
  const height = 130;
  const bottom = 18;
  const totals = weeks.map((week) => week.parts.reduce((sum, part) => sum + part.done + part.ahead, 0));
  const top = Math.max(...totals, 0.5) * 1.15;
  const slot = width / weeks.length;
  const yFor = (value) => height - bottom - (value / top) * (height - bottom - 14);
  const svg = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, class: "diary-plan-chart", role: "img", "aria-label": t("planKindsTitle") });
  // Over each column a spot of the page that shows its split on hover (the app's tooltip lives outside the SVG).
  const chart = Object.assign(document.createElement("div"), { className: "kind-weeks" });
  const round = (value) => km(Math.round(value * 10) / 10);
  weeks.forEach((week, index) => {
    const x = index * slot + slot * 0.2;
    const barWidth = slot * 0.6;
    const isLast = index === weeks.length - 1;
    let at = 0;
    // Ridden first, kind by kind from the bottom, then what is planned on top of it.
    for (const field of ["done", "ahead"]) {
      for (const part of week.parts) {
        if (!(part[field] > 0)) continue;
        const from = yFor(at);
        const to = yFor(at + part[field]);
        svg.append(svgNode("rect", field === "done"
          ? { x, y: to, width: barWidth, height: Math.max(0, from - to - 1), class: `diary-plan-done is-${part.kind}${isLast ? "" : " is-past"}` }
          : { x: x + 0.75, y: to + 0.75, width: barWidth - 1.5, height: Math.max(0, from - to - 1.5), class: `diary-plan-ahead is-${part.kind}` }));
        at += part[field];
      }
    }
    if (totals[index] > 0) svg.append(svgNode("text", { x: x + barWidth / 2, y: yFor(totals[index]) - 3, class: "diary-plan-value" }, km(Math.round(totals[index] * 10) / 10)));
    svg.append(svgNode("text", { x: x + barWidth / 2, y: height - 4, class: "diary-plan-week" }, isLast ? label : String(weekNumber(week.monday))));
    const ahead = week.parts.some((part) => part.ahead > 0);
    const title = totals[index] > 0 ? `${t("summaryWeek", { week: weekNumber(week.monday) })} · ${round(totals[index])} km` : t("planKindsNone", { week: weekNumber(week.monday) });
    const rows = week.parts.map((part) => [part.kind, `${t(`planKind_${part.kind}`)} ${ahead ? t("planKindPlanned", { done: round(part.done), total: round(part.done + part.ahead) }) : `${round(part.done)} km`}`]);
    // The app's tooltip, as hoverTip draws it, with each kind's colour as in the legend.
    // A column in the right half opens its tooltip leftwards, so it never runs past the screen's edge.
    const toLeft = (index + 0.5) * slot > width / 2;
    const spot = Object.assign(document.createElement("span"), { className: `kind-weeks-spot has-tip${toLeft ? " opens-left" : " opens-right"}`, tabIndex: 0 });
    spot.style.left = `${(index * slot / width) * 100}%`;
    spot.style.width = `${(slot / width) * 100}%`;
    spot.setAttribute("aria-label", [title, ...rows.map(([, text]) => text)].join(", "));
    const tip = Object.assign(document.createElement("span"), { className: "tile-info-text hover-tip-text kind-weeks-tip" });
    tip.setAttribute("role", "tooltip");
    tip.append(Object.assign(document.createElement("span"), { textContent: title }), ...rows.map(([kind, text]) => {
      const row = Object.assign(document.createElement("span"), { className: `diary-plan-key is-${kind}` });
      row.append(document.createElement("i"), text);
      return row;
    }));
    spot.append(tip);
    chart.append(spot);
  });
  chart.prepend(svg);
  const head = Object.assign(document.createElement("div"), { className: "diary-plan-figure-head" });
  head.append(Object.assign(document.createElement("span"), { className: "field-label", textContent: t("planKindsTitle") }));
  box.append(head, chart);
  return box;
}

// Fills box with draw(width)'s nodes at the box's own width, and again whenever that width changes.
export function drawAtWidth(box, draw) {
  let drawn = null;
  const fill = () => {
    const measured = Math.round(box.getBoundingClientRect().width);
    const width = Math.max(240, measured || 320);
    if (drawn != null && Math.abs(width - drawn) < 8) return;
    drawn = width;
    box.replaceChildren(...draw(width));
  };
  fill();
  new ResizeObserver(() => { if (box.isConnected) fill(); }).observe(box);
}

export function longestWeeks(weeks, width, label) {
  return longestChart(weeks, 0, (value) => displayNumber(value, value % 1 ? 1 : 0), width, { label, note: null });
}

// The week's distance as a bar split by kind (usual, longer, intervals, FTP test): each kind's ridden part solid,
// what is planned of it dashed after, in the kind's colour; the legend with each kind's distance.
// parts: weekKmByKind's.
function weekBar(parts, km, width, title = t("planWeekTitle")) {
  const round = (value) => Math.round(value * 10) / 10;
  const done = parts.reduce((sum, part) => sum + part.done, 0);
  const ahead = parts.reduce((sum, part) => sum + part.ahead, 0);
  const box = Object.assign(document.createElement("div"), { className: "diary-plan-figure" });
  const total = Math.max(done + ahead, 0.1);
  const at = (value) => (value / total) * width;
  const svg = svgNode("svg", { viewBox: `0 0 ${width} 18`, class: "diary-plan-bar", role: "img", "aria-label": t("planWeek", { done: km(round(done)), target: km(round(done + ahead)) }) });
  const clip = `week-bar-${Math.random().toString(36).slice(2)}`;
  const shape = svgNode("clipPath", { id: clip });
  shape.append(svgNode("rect", { x: 0, y: 3, width, height: 12, rx: 6 }));
  const segments = svgNode("g", { "clip-path": `url(#${clip})` });
  segments.append(svgNode("rect", { x: 0, y: 3, width, height: 12, class: "diary-plan-track" }));
  // The ridden parts first, kind by kind, then what is planned, so the bar reads done then ahead as before.
  let x = 0;
  for (const part of parts) {
    if (part.done > 0) segments.append(svgNode("rect", { x, y: 3, width: at(part.done), height: 12, class: `diary-plan-done is-${part.kind}` }));
    x += at(part.done);
  }
  for (const part of parts) {
    if (part.ahead > 0) segments.append(svgNode("rect", { x: x + 0.75, y: 3.75, width: Math.max(0, at(part.ahead) - 1.5), height: 10.5, class: `diary-plan-ahead is-${part.kind}` }));
    x += at(part.ahead);
  }
  svg.append(shape, segments);
  const label = Object.assign(document.createElement("div"), { className: "diary-plan-figure-head" });
  label.append(
    Object.assign(document.createElement("span"), { className: "field-label", textContent: title }),
    Object.assign(document.createElement("strong"), { textContent: ahead > 0 ? t("planWeek", { done: km(round(done)), target: km(round(done + ahead)) }) : `${km(round(done))} km` }),
  );
  const legend = Object.assign(document.createElement("div"), { className: "diary-plan-legend" });
  legend.append(...parts.map((part) => {
    const item = Object.assign(document.createElement("span"), { className: `diary-plan-key is-${part.kind}` });
    const text = part.ahead > 0 ? t("planKindPlanned", { done: km(round(part.done)), total: km(round(part.done + part.ahead)) }) : `${km(round(part.done))} km`;
    item.append(Object.assign(document.createElement("i"), {}), `${t(`planKind_${part.kind}`)} ${text}`);
    return item;
  }));
  // Solid and dashed told apart once, when the week has both.
  if (done > 0 && ahead > 0) legend.append(Object.assign(document.createElement("span"), { className: "diary-plan-key-note", textContent: t("planKindNote") }));
  box.append(label, svg, legend);
  return box;
}

// The longest steady workout of each of the last weeks as bars, this week's aim dashed after them.
// label: the shown week's name under its bar ("now" by default); note: the line by the title, null for none.
function longestChart(weeks, aim, km, width, { label: nowLabel = t("planThisWeek"), note = t("planLongestNote") } = {}) {
  const box = Object.assign(document.createElement("div"), { className: "diary-plan-figure" });
  const height = 130;
  const bottom = 18;
  const bars = [...weeks.slice(0, -1).map((week) => ({ ...week, aim: false })), { monday: weeks.at(-1).monday, km: Math.max(weeks.at(-1).km, 0), aim }];
  const top = Math.max(aim, ...bars.map((bar) => bar.km), 0.5) * 1.15;
  const slot = width / bars.length;
  const yFor = (value) => height - bottom - (value / top) * (height - bottom - 14);
  const svg = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, class: "diary-plan-chart", role: "img", "aria-label": t("planLongestTitle") });
  bars.forEach((bar, index) => {
    const x = index * slot + slot * 0.2;
    const barWidth = slot * 0.6;
    const isNow = index === bars.length - 1;
    if (isNow && bar.aim > 0) svg.append(svgNode("rect", { x, y: yFor(bar.aim), width: barWidth, height: yFor(0) - yFor(bar.aim), rx: 3, class: "diary-plan-aim" }));
    if (bar.km > 0) svg.append(svgNode("rect", { x, y: yFor(bar.km), width: barWidth, height: yFor(0) - yFor(bar.km), rx: 3, class: isNow ? "diary-plan-done" : "diary-plan-past" }));
    const value = isNow ? Math.max(bar.km, bar.aim) : bar.km;
    if (value > 0) svg.append(svgNode("text", { x: x + barWidth / 2, y: yFor(value) - 3, class: "diary-plan-value" }, km(Math.round(value * 10) / 10)));
    svg.append(svgNode("text", { x: x + barWidth / 2, y: height - 4, class: "diary-plan-week" }, isNow ? nowLabel : String(weekNumber(bar.monday))));
  });
  const label = Object.assign(document.createElement("div"), { className: "diary-plan-figure-head" });
  label.append(Object.assign(document.createElement("span"), { className: "field-label", textContent: t("planLongestTitle") }), ...(note ? [Object.assign(document.createElement("span"), { className: "field-note", textContent: note })] : []));
  box.append(label, svg);
  return box;
}

const basisFor = (period) => (period === "year" && view.basis === "lastYear" ? "previous" : view.basis);

// The period picked by hand, or else the latest before the one shown that has activities, or else the one before.
function pickedStart(range) {
  const kept = view.picked[view.period];
  if (kept) return kept;
  return periodsWith(view.period, shown(), zone).find((start) => start < range[0]) ?? shiftPeriod(view.period, range[0], -1);
}

// Opens an activity in the comparison; set by the app, which owns the switching between views.
let openActivity = () => {};

const sportIcon = { rowing: "🚣", cycling: "🚴", running: "🏃" };
// Each reason for a day off by an icon, in the calendar.
// A card in a calendar day for work done off the machine (strength, a set on the mat, breathing), shaped as an
// activity's, its stripe its kind's colour: the icon and the name, the length under it, the exercises in its tooltip
// as an activity's, a row each with a dot in the kind's colour. kind: "strength", "mat" or "breath"; parts: the
// exercises as { label, value }. On a phone's month only the icon shows.
function sessionCard(kind, icon, title, meta, parts, hint = null) {
  const card = Object.assign(document.createElement("div"), { className: `diary-session is-${kind}` });
  const name = Object.assign(document.createElement("span"), { className: "diary-session-name" });
  name.append(Object.assign(document.createElement("span"), { className: "diary-session-icon", textContent: icon, ariaHidden: "true" }), Object.assign(document.createElement("span"), { className: "diary-session-title", textContent: ` ${title}` }));
  card.append(name, ...(meta ? [Object.assign(document.createElement("span"), { className: "diary-session-meta", textContent: meta })] : []));
  const color = kind === "other" ? "var(--compare-5)" : `var(--session-${kind})`;
  const what = kind === "other" ? t("planStatus_game") : t(kind === "strength" ? "exercisesStrength" : kind === "breath" ? "routineStyle_breath" : "routineTitle");
  calendarTip(card, { when: [what, meta].filter(Boolean).join(" · "), total: title, parts: parts.map((part) => ({ ...part, color })), list: true, hint: hint ? t(hint) : "" });
  return card;
}

// Several sports at once: their distances do not add up, so the chart counts time and is split by sport.
const mixedSports = () => view.sport === "all" && new Set(view.entries.map((entry) => entry.sport)).size > 1;

// What a bar is split into: sports when several are shown, workout kinds within one.
function barGroups() {
  if (mixedSports()) {
    return sports.filter((sport) => view.entries.some((entry) => entry.sport === sport)).map((sport, index) => ({
      key: sport, label: sportLabel(sport), color: `var(--compare-${index + 1})`, has: (entry) => entry.sport === sport,
    }));
  }
  return workoutKinds.map((kind) => ({
    key: kind, label: kindLabel(kind, view.sport === "all" ? null : view.sport), color: kindColor(kind), has: (entry) => workoutKind(entry) === kind,
  }));
}
const km = (meters, digits = 1) => `${displayNumber(meters / 1000, digits)} km`;
const kcal = (value) => `${displayNumber(Math.round(value))} kcal`;
const hours = (seconds) => (seconds >= 3600 ? `${displayNumber(seconds / 3600, 1)} h` : `${Math.round(seconds / 60)} min`);

function periodTitle([from, to]) {
  if (view.period === "year") return from.slice(0, 4);
  if (view.period === "month") return dayFormat(from, { month: "long", year: "numeric" });
  return `${t("diaryWeekNumber", { week: weekNumber(from) })} · ${dayFormat(from, { day: "numeric", month: "numeric" })} – ${dayFormat(addDays(to, -1), { day: "numeric", month: "numeric", year: "numeric" })}`;
}

// The period's name without its dates, for a note that gives them anyway.
const shortTitle = (start) => (view.period === "week" ? t("diaryWeekNumber", { week: weekNumber(start) }) : periodTitle(periodRange(view.period, start)));

// The years to jump to: from the first activity, or this year, up to this year.
function jumpYears() {
  const thisYear = Number(todayKey(zone).slice(0, 4));
  const first = Math.min(thisYear, ...view.entries.map((entry) => Number(dayKey(entry.startMs, zone).slice(0, 4))));
  return Array.from({ length: thisYear - first + 1 }, (_, index) => thisYear - index);
}

// The jump list for the period shown: its year, and its month or week within that year.
// A year, then a month or a week of it: the lists of the jump under the title and of the period picked to compare with.
function fillPeriodPicker(yearSelect, partSelect, start) {
  const year = Number(start.slice(0, 4));
  const years = jumpYears();
  if (!years.includes(year)) years.push(year);
  yearSelect.replaceChildren(...years.sort((a, b) => b - a).map((value) => new Option(String(value), String(value))));
  yearSelect.value = String(year);
  if (view.period === "month") {
    partSelect.replaceChildren(...Array.from({ length: 12 }, (_, index) => {
      const key = `${year}-${String(index + 1).padStart(2, "0")}-01`;
      return new Option(dayFormat(key, { month: "long" }), key);
    }));
  }
  if (view.period === "week") {
    // Every week numbered in the year: from the one holding 4 January to the last before the next year's first.
    const options = [];
    for (let from = periodRange("week", `${year}-01-04`)[0]; from < periodRange("week", `${year + 1}-01-04`)[0]; from = addDays(from, 7)) {
      options.push(new Option(`${weekNumber(from)}. · ${dayFormat(from, { day: "numeric", month: "numeric" })} – ${dayFormat(addDays(from, 6), { day: "numeric", month: "numeric" })}`, from));
    }
    partSelect.replaceChildren(...options);
  }
  if (view.period !== "year") partSelect.value = start;
}

// The same period in another year: the month kept, or the week number as near as that year has it.
function inYear(year, from) {
  if (view.period !== "week") return `${year}${from.slice(4)}`;
  const firstWeek = periodRange("week", `${year}-01-04`)[0];
  const lastWeek = addDays(periodRange("week", `${Number(year) + 1}-01-04`)[0], -7);
  const wanted = addDays(firstWeek, 7 * (weekNumber(from) - 1));
  return wanted > lastWeek ? lastWeek : wanted;
}

function renderJump(range) {
  byId("diaryJumpMonthField").hidden = view.period !== "month";
  byId("diaryJumpWeekField").hidden = view.period !== "week";
  fillPeriodPicker(byId("diaryJumpYear"), byId(view.period === "week" ? "diaryJumpWeek" : "diaryJumpMonth"), range[0]);
}

function toggleJump(open = byId("diaryJump").hidden) {
  byId("diaryJump").hidden = !open;
  byId("diaryTitle").setAttribute("aria-expanded", String(open));
}

const shown = () => view.entries.filter((entry) => view.sport === "all" || entry.sport === view.sport);

function renderControls(range) {
  const sport = byId("diarySport");
  const present = sports.filter((value) => view.entries.some((entry) => entry.sport === value));
  sport.replaceChildren(new Option(t("diaryAllSports"), "all"), ...present.map((value) => new Option(sportLabel(value), value)));
  sport.value = present.includes(view.sport) ? view.sport : "all";
  view.sport = sport.value;
  for (const button of byId("diaryPeriod").querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.period === view.period));
  for (const button of byId("diaryBarMetric").querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.metric === view.barMetric));
  const basis = basisFor(view.period);
  for (const button of byId("diaryBasis").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.basis === basis));
    if (button.dataset.basis === "previous") button.textContent = t(`diaryBasisPrevious_${view.period}`);
    if (button.dataset.basis === "lastYear") button.hidden = view.period === "year";
  }
  // Only a running period has days still to come, and the choice of span.
  const today = todayKey(zone);
  const running = today >= range[0] && today < range[1];
  byId("diarySpan").hidden = !running;
  for (const button of byId("diarySpan").querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.span === view.span));
  byId("diaryBasisPick").hidden = basis !== "pick";
  byId("diaryBasisPickPart").hidden = view.period === "year";
  if (basis === "pick") fillPeriodPicker(byId("diaryBasisPickYear"), byId("diaryBasisPickPart"), pickedStart(range));
  byId("diaryTitle").textContent = periodTitle(range);
  byId("diaryCalendarTitle").textContent = periodTitle(range);
  renderJump(range);
  // Back to today only from another period.
  byId("diaryToday").hidden = running;
}

// The period's totals, each beside the change from the period before.
// Distance sport by sport, as several sports' kilometres do not add up.
function distanceBySport(entries) {
  return sports.map((sport) => [sport, entries.filter((entry) => entry.sport === sport)])
    .filter(([, list]) => list.length)
    .map(([sport, list]) => `${sportIcon[sport]} ${km(list.reduce((sum, entry) => sum + (entry.summary.distance ?? 0), 0))}`);
}

function renderTiles(current, previous, entries) {
  // A change that rounds away in its own units reads as none; amounts also show it in percent of what was before.
  const change = (now, before, text, percent = false) => {
    if (now == null || before == null) return "";
    const difference = now - before;
    const shown = text(Math.abs(difference));
    if (!/[1-9]/.test(shown)) return t("diarySame");
    const sign = difference > 0 ? "+" : "−";
    const share = percent && before > 0 ? ` (${sign}${displayNumber(Math.round((Math.abs(difference) / before) * 100))} %)` : "";
    return `${sign}${shown}${share}`;
  };
  const tiles = [
    [t("diarySessions"), String(current.count), change(current.count, previous.count, (value) => String(value), true)],
    mixedSports()
      ? [t("diaryDistance"), distanceBySport(entries).join("\n") || "0 km", "", "is-split"]
      : [t("diaryDistance"), km(current.distance), change(current.distance, previous.distance, (value) => km(value), true)],
    [t("diaryTime"), hours(current.seconds), change(current.seconds, previous.seconds, hours, true)],
    [t("calories"), kcal(current.calories), change(current.calories, previous.calories, kcal, true)],
    [t("lapPower"), current.avgPower == null ? "—" : `${displayNumber(current.avgPower)} W`, change(current.avgPower, previous.avgPower, (value) => `${displayNumber(value)} W`)],
    [t("lapHeartRate"), current.avgHeartRate == null ? "—" : `${displayNumber(current.avgHeartRate)} bpm`, change(current.avgHeartRate, previous.avgHeartRate, (value) => `${displayNumber(value)} bpm`)],
  ];
  byId("diaryPrevious").textContent = previous.partial && basisFor(view.period) !== "previous"
    ? t("diaryVersusPartOf", { name: shortTitle(previous.range[0]), from: dayFormat(previous.range[0], { day: "numeric", month: "numeric" }), to: dayFormat(addDays(previous.range[1], -1), { day: "numeric", month: "numeric" }) })
    : previous.partial
    ? t("diaryVersusPart", { from: dayFormat(previous.range[0], { day: "numeric", month: "numeric" }), to: dayFormat(addDays(previous.range[1], -1), { day: "numeric", month: "numeric" }) })
    : basisFor(view.period) === "pick"
      ? t("diaryVersusPick", { name: periodTitle(previous.range) })
      : t(basisFor(view.period) === "lastYear" ? `diaryVersusLastYear_${view.period}` : `diaryVersus_${view.period}`);
  byId("diaryTiles").replaceChildren(...tiles.map(([label, value, delta, modifier]) => {
    const tile = Object.assign(document.createElement("div"), { className: `diary-tile${modifier ? ` ${modifier}` : ""}` });
    tile.append(
      Object.assign(document.createElement("span"), { className: "diary-tile-label", textContent: label }),
      Object.assign(document.createElement("strong"), { className: "diary-tile-value", textContent: value }),
      Object.assign(document.createElement("span"), { className: "diary-tile-change", textContent: delta || " " }),
    );
    return tile;
  }));
}

const barField = { distance: "distance", seconds: "timerSeconds", calories: "calories" };
const barValue = (entries, metric) => entries.reduce((sum, entry) => sum + (entry.summary[barField[metric]] ?? 0), 0);
const barText = (value, metric) => (metric === "distance" ? km(value) : metric === "calories" ? kcal(value) : hours(value));

// A round step for the value axis, about three to a chart: 1, 2, 2.5 or 5 times a power of ten in metres,
// whole minutes or hours in time.
function axisStep(max, metric) {
  const rough = max / 3;
  const steps = metric !== "seconds"
    ? [1, 2, 2.5, 5].flatMap((factor) => [1, 10, 100, 1000, 10_000, 100_000].map((power) => factor * power))
    : [5, 10, 15, 20, 30, 60, 120, 180, 240, 360, 600, 1200, 1800, 3000, 6000].map((minutes) => minutes * 60);
  return steps.sort((a, b) => a - b).find((step) => step >= rough) ?? rough;
}

const axisText = (value, metric) => (metric === "calories" ? kcal(value) : metric === "distance"
  ? (value >= 1000 ? `${displayNumber(value / 1000, value % 1000 ? 1 : 0)} km` : `${displayNumber(value)} m`)
  : value >= 3600 ? `${displayNumber(value / 3600, value % 3600 ? 1 : 0)} h` : `${Math.round(value / 60)} min`);

// The bar's day or month, its total and what it is made of (the sessions are in the calendar), beside the bar under the pointer.
// list: rows even for a single part, as a session's exercises; the chart's one part is its total, so it shows none.
function showTooltip(bar, { when, total, parts, hint, detail, list = false }, tooltip = byId("diaryTooltip")) {
  const line = (className, text) => Object.assign(document.createElement("div"), { className, textContent: text });
  const rows = parts.length > (list ? 0 : 1) ? parts.map(({ label, color, value }) => {
    const row = Object.assign(document.createElement("div"), { className: "diary-tooltip-row" });
    const swatch = Object.assign(document.createElement("i"), { className: "compare-swatch" });
    swatch.style.background = color;
    row.append(swatch, Object.assign(document.createElement("span"), { textContent: label }), Object.assign(document.createElement("strong"), { textContent: value }));
    return row;
  }) : [];
  tooltip.replaceChildren(line("diary-tooltip-when", when), line("diary-tooltip-total", total), ...(detail ? [line("diary-tooltip-detail", detail)] : []), ...rows, ...(hint ? [line("diary-tooltip-hint", hint)] : []));
  tooltip.hidden = false;
  // Beside the bar, flipped to its left near the right edge, and kept inside the card.
  const card = tooltip.offsetParent.getBoundingClientRect();
  const box = bar.getBoundingClientRect();
  const width = tooltip.offsetWidth;
  const rightSide = box.right - card.left + 10;
  const left = rightSide + width > card.width - 8 ? box.left - card.left - width - 10 : rightSide;
  tooltip.style.left = `${Math.max(8, left)}px`;
  tooltip.style.top = `${Math.max(8, box.top - card.top)}px`;
}

// The calendar's own tooltip, as the chart's, on hovering an activity, a planned workout or a day off.
function calendarTip(element, content) {
  element.addEventListener("pointerenter", () => showTooltip(element, content, byId("diaryCalendarTooltip")));
  element.addEventListener("pointerleave", hideTooltip);
}

function hideTooltip() {
  byId("diaryTooltip").hidden = true;
  byId("diaryCalendarTooltip").hidden = true;
}

document.addEventListener("pointerdown", (event) => {
  if (event.pointerType !== "mouse" && !event.target.closest?.(".diary-bar, .diary-day-planned, .diary-activity, .diary-day-off, .diary-session")) hideTooltip();
});

// One chart of bars, a day of a week or month or a month of a year each, stacked by the groups given.
function drawBars(buckets, groups, metric, height) {
  const svg = svgNode("svg", { class: "diary-chart", role: "img" });
  svg.setAttribute("aria-label", t("diaryChart"));
  const width = Math.max(320, Math.round(byId("diaryCharts").getBoundingClientRect().width) || 1000);
  // The value axis takes the left edge, its labels right-aligned against the plot.
  const left = 56;
  const right = 8;
  const top = 22;
  const bottom = 26;
  const plotHeight = height - top - bottom;
  // Only what the chart draws counts, for the bar totals and the scale alike.
  const drawn = (entries) => entries.filter((entry) => groups.some(({ has }) => has(entry)));
  const highest = Math.max(...buckets.map((bucket) => barValue(drawn(bucket.entries), metric)), 0);
  const step = highest ? axisStep(highest, metric) : 0;
  // Bars are scaled to the round value above the highest, so the top gridline is labelled.
  const max = step ? Math.ceil(highest / step) * step : 0;
  const slot = (width - left - right) / buckets.length;
  const barWidth = Math.max(4, Math.min(48, slot * 0.6));
  const children = [];
  for (let value = step; step && value <= max + 1e-9; value += step) {
    const y = top + plotHeight - (value / max) * plotHeight;
    children.push(svgNode("line", { x1: left, x2: width - right, y1: y, y2: y, class: "diary-grid" }));
    children.push(svgNode("text", { x: left - 8, y: y + 4, class: "diary-axis-label" }, axisText(value, metric)));
  }
  children.push(svgNode("line", { x1: left, x2: width - right, y1: top + plotHeight, y2: top + plotHeight, class: "diary-axis" }));
  children.push(svgNode("text", { x: left - 8, y: top + plotHeight + 4, class: "diary-axis-label" }, "0"));
  // The days of illness and injury behind a week's or a month's days, so a gap in the bars tells its reason; a year's
  // bars are whole months, which a few days would not fill.
  if (view.period !== "year") {
    const indexOf = new Map(buckets.map((bucket, index) => [bucket.key, index]));
    children.unshift(...healthBands(buckets[0].key, buckets.at(-1).key, (key) => left + slot * indexOf.get(key) + slot / 2, slot, { top, height: plotHeight }));
  }
  // A week keeps all its days, by the weekday alone when the date does not fit.
  const shortWeek = view.period === "week" && slot < 44;
  const labelWidth = { year: 30, week: shortWeek ? 0 : 44 }[view.period] ?? 22;
  const labelStep = Math.max(1, Math.ceil(labelWidth / slot));
  buckets.forEach((bucket, index) => {
    const x = left + slot * index + (slot - barWidth) / 2;
    const total = barValue(drawn(bucket.entries), metric);
    const label = view.period === "year" ? dayFormat(`${bucket.key}-01`, { month: "short" })
      : view.period === "week" ? dayFormat(bucket.key, shortWeek ? { weekday: "short" } : { weekday: "short", day: "numeric" }) : String(Number(bucket.key.slice(8)));
    // A narrow chart labels every few bars only, as many as fit side by side.
    if (index % labelStep === 0) children.push(svgNode("text", { x: x + barWidth / 2, y: height - 8, class: "diary-tick" }, label));
    if (!total || !max) return;
    const group = svgNode("g", { class: "diary-bar" });
    let y = top + plotHeight;
    // Groups stack in their fixed order, each segment parted from the next by a surface gap.
    for (const { has, color } of groups) {
      const value = barValue(bucket.entries.filter(has), metric);
      if (!value) continue;
      const segment = (value / max) * plotHeight;
      y -= segment;
      group.append(svgNode("rect", { x, y, width: barWidth, height: Math.max(1, segment - 2), rx: 3, fill: color }));
    }
    const when = view.period === "year" ? dayFormat(`${bucket.key}-01`, { month: "long", year: "numeric" }) : dayFormat(bucket.key, { weekday: "long", day: "numeric", month: "numeric" });
    const parts = groups.map(({ has, label, color }) => ({ label, color, value: barValue(bucket.entries.filter(has), metric) })).filter(({ value }) => value);
    group.addEventListener("pointerenter", () => showTooltip(group, { when, total: barText(total, metric), parts: parts.map((part) => ({ ...part, value: barText(part.value, metric) })), hint: view.period === "year" ? t("diaryOpenMonth") : "" }));
    // A finger lifting is not leaving: its tooltip stays until a tap elsewhere.
    group.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "mouse") hideTooltip();
    });
    // A month of the year's chart opens that month.
    if (view.period === "year") {
      group.classList.add("is-link");
      group.addEventListener("click", () => {
        hideTooltip();
        view.period = "month";
        view.day = `${bucket.key}-01`;
        render();
      });
    }
    // A hit target the whole height of the column, wider than the bar.
    group.prepend(svgNode("rect", { x: left + slot * index, y: top, width: slot, height: plotHeight, fill: "transparent" }));
    children.push(group);
  });
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.style.height = `${height}px`;
  svg.replaceChildren(...children);
  return svg;
}

// Time adds up across sports, so it is one chart split by sport (or by kind within one).
// Distance does not: with several sports each gets its own row on its own scale.
function renderBars(range, entries) {
  const buckets = periodBuckets(view.period, range, entries, zone);
  const metric = view.barMetric;
  const charts = [];
  const shownGroups = barGroups().filter(({ key }) => !view.hidden.has(key));
  // Only the sports the period has get rows of their own, and a single one needs none.
  const present = shownGroups.filter(({ has }) => entries.some(has));
  if (metric === "distance" && mixedSports() && present.length > 1) {
    for (const group of present) {
      const row = Object.assign(document.createElement("div"), { className: "diary-chart-row" });
      row.append(Object.assign(document.createElement("span"), { className: "diary-chart-caption", textContent: `${sportIcon[group.key]} ${group.label}` }));
      row.append(drawBars(buckets, [group], metric, 130));
      charts.push(row);
    }
  } else {
    charts.push(drawBars(buckets, shownGroups, metric, 220));
  }
  // The year's view: for each sport shown with a yearly goal, the km added up against the even pace to it.
  if (view.period === "year") {
    const settings = settingsFor(view.entries);
    const year = range[0].slice(0, 4);
    // Each year by its own goal, so next year's leaves this one as it was.
    for (const sport of sports.filter((item) => (view.sport === "all" || view.sport === item) && goalFor(settings.sports[item], year) > 0)) {
      charts.push(yearGoalChart(sport, goalFor(settings.sports[sport], year), year, entries.filter((entry) => entry.sport === sport)));
    }
  }
  byId("diaryCharts").replaceChildren(...charts);
  byId("diaryChartEmpty").hidden = entries.length > 0;
}

// One sport's year against its goal: the km added up day by day as a solid line, the even pace from 0 to the goal
// on 31 December dashed, and where the year stands now: ahead or behind, and the km a day left.
function yearGoalChart(sport, goal, year, entries) {
  const today = todayKey(zone);
  const workouts = entries.map((entry) => ({ day: dayKey(entry.startMs, zone), km: (entry.summary?.distance ?? 0) / 1000 }));
  const line = yearLine({ workouts, goal, year, today });
  const row = Object.assign(document.createElement("div"), { className: "diary-chart-row diary-year-goal" });
  const kmText = (value) => `${displayNumber(value, value < 100 ? 1 : 0)} km`;
  // What the caption says: this year's standing, or for a year gone by whether the goal was reached.
  const progress = year === today.slice(0, 4) ? yearProgress({ workouts, goal, today }) : null;
  const standing = progress
    ? (progress.left > 0 ? [Math.abs(progress.ahead) < 0.05 ? "±0 km" : t(progress.ahead > 0 ? "yearGoalAhead" : "yearGoalBehind", { km: kmText(Math.abs(progress.ahead)).replace(" km", "") }), t("yearGoalPerDay", { km: displayNumber(progress.perDay, 1) })] : [t("yearGoalDone")])
    : line.through ? [t(line.total >= goal ? "yearGoalDone" : "yearGoalMissed")] : [];
  const caption = Object.assign(document.createElement("span"), { className: "diary-chart-caption" });
  caption.textContent = [`${view.sport === "all" ? `${sportIcon[sport]} ` : ""}${t("yearGoal", { year })}: ${kmText(line.total)} ${t("yearGoalOf", { goal: displayNumber(goal) })}`, ...standing].join(" · ");
  if (progress) caption.classList.add(progress.ahead >= 0 ? "is-ahead" : "is-behind");
  const height = 170;
  const width = Math.max(320, Math.round(byId("diaryCharts").getBoundingClientRect().width) || 1000);
  const left = 56;
  const right = 8;
  const top = 14;
  const bottom = 26;
  const plotHeight = height - top - bottom;
  const highest = Math.max(goal, line.total);
  const step = axisStep(highest, "distance");
  const max = Math.ceil(highest / step) * step;
  const xFor = (day) => left + (day / line.days) * (width - left - right);
  const yFor = (value) => top + plotHeight - (value / max) * plotHeight;
  const svg = svgNode("svg", { class: "diary-chart", role: "img" });
  svg.setAttribute("aria-label", caption.textContent);
  const children = [];
  for (let value = step; value <= max + 1e-9; value += step) {
    children.push(svgNode("line", { x1: left, x2: width - right, y1: yFor(value), y2: yFor(value), class: "diary-grid" }));
    children.push(svgNode("text", { x: left - 8, y: yFor(value) + 4, class: "diary-axis-label" }, axisText(value * 1000, "distance")));
  }
  children.push(svgNode("line", { x1: left, x2: width - right, y1: yFor(0), y2: yFor(0), class: "diary-axis" }));
  children.push(svgNode("text", { x: left - 8, y: yFor(0) + 4, class: "diary-axis-label" }, "0"));
  // The months along the bottom, every other one where they do not fit.
  const monthStep = width - left - right < 420 ? 2 : 1;
  for (let month = 0; month < 12; month += monthStep) {
    const key = `${year}-${String(month + 1).padStart(2, "0")}-01`;
    const day = (noon(key) - noon(`${year}-01-01`)) / dayMs;
    const nextDay = month === 11 ? line.days : (Date.parse(`${year}-${String(month + 2).padStart(2, "0")}-01T12:00:00Z`) - noon(`${year}-01-01`)) / dayMs;
    children.push(svgNode("text", { x: xFor((day + nextDay) / 2), y: height - 8, class: "diary-tick" }, dayFormat(key, { month: "short" })));
  }
  // The even pace to the goal, and the running total over it.
  children.push(svgNode("path", { class: "diary-year-pace", d: `M${xFor(0)},${yFor(0)}L${xFor(line.days)},${yFor(goal)}` }));
  children.push(svgNode("text", { x: width - right, y: yFor(goal) - 6, class: "diary-axis-label diary-year-pace-label" }, kmText(goal)));
  if (line.through) {
    children.push(svgNode("path", { class: "diary-year-total", d: line.points.map((point, index) => `${index ? "L" : "M"}${xFor(point.day).toFixed(1)},${yFor(point.km).toFixed(1)}`).join("") }));
    const end = line.points.at(-1);
    children.push(svgNode("circle", { cx: xFor(end.day), cy: yFor(end.km), r: 4, class: "diary-year-dot" }));
  }
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.style.height = `${height}px`;
  svg.replaceChildren(...children);
  row.append(caption, svg);
  return row;
}

// The primary benefit, coloured by its group as Garmin does, with the aerobic Training Effect; both estimates.
function benefitLine(entry, settings) {
  const benefit = primaryBenefit(entry, settings);
  if (!benefit) return null;
  const effect = aerobicEffect(entry, settings);
  const name = t(`benefit_${benefit.benefit}`);
  const group = benefitGroup[benefit.benefit];
  const node = Object.assign(document.createElement("span"), { className: `diary-activity-benefit is-${group}` });
  node.append(Object.assign(document.createElement("i"), { ariaHidden: "true" }), `${name}${effect ? ` · ${displayNumber(effect.value, 1)}` : ""}`);
  const text = `${t("compareBenefit")}: ${name} (${t(`benefitGroup_${group}`)})${effect ? ` · ${t("compareAerobicEffect")} ${displayNumber(effect.value, 1)} ${t(`teLevel_${effect.level}`)}` : ""} · ${t("estimate")}`;
  return { node, text };
}

// The workout's score in the diary, for a sport with the Training section filled in.
let scoreCache = new WeakMap();
function scoreNode(entry) {
  if (!scoreCache.has(entry)) {
    const plan = view.plans?.get(entry.sport) ?? null;
    const scored = plan ? scoreFor(entry, plan, view.scoreSettings) : null;
    scoreCache.set(entry, scored ? scoreBadge(scored.score) : null);
  }
  return scoreCache.get(entry);
}

function activityButton(entry, settings) {
  const effect = benefitLine(entry, settings);
  const button = Object.assign(document.createElement("button"), { type: "button", className: "diary-activity" });
  // The stripe matches the chart's legend: the sport's colour when several are shown, the kind's within one.
  const group = barGroups().find(({ has }) => has(entry));
  button.style.setProperty("--kind", group?.color ?? kindColor(workoutKind(entry)));
  const name = Object.assign(document.createElement("span"), { className: "diary-activity-name", textContent: entry.name.replace(/^Kinomap - /, "") });
  // With several sports shown, each activity also names its sport by an icon.
  if (mixedSports()) name.prepend(Object.assign(document.createElement("span"), { className: "diary-sport", textContent: `${sportIcon[entry.sport]} `, ariaHidden: "true" }));
  // Stretched after it, through the set in the activity's detail.
  if (entry.stretched) name.append(tipOn(Object.assign(document.createElement("span"), { className: "diary-stretched", textContent: " ✓" }), t("recoveryStretched")));
  button.append(
    name,
    Object.assign(document.createElement("span"), { className: "diary-activity-meta", textContent: `${km(entry.summary.distance ?? 0, 2)} · ${formatDuration(entry.summary.timerSeconds)}` }),
    ...(effect ? [effect.node] : []),
    ...(scoreNode(entry) ? [scoreNode(entry)] : []),
    // A phone's narrow day shows only the kilometres, to one decimal.
    Object.assign(document.createElement("span"), { className: "diary-activity-short", ariaHidden: "true", textContent: displayNumber((entry.summary.distance ?? 0) / 1000, 1) }),
  );
  calendarTip(button, { when: `${kindLabel(workoutKind(entry), entry.sport)} · ${sportLabel(entry.sport)}`, total: entry.name.replace(/^Kinomap - /, ""), detail: effect?.text ?? "", parts: [], hint: t("diaryOpen") });
  button.addEventListener("click", () => {
    hideTooltip();
    openActivity(entry);
  });
  return button;
}

// A month's calendar, or a week's single row; a year has its chart only.
function renderCalendar(range, entries) {
  const card = byId("diaryCalendarCard");
  card.hidden = view.period === "year";
  if (card.hidden) return;
  const days = view.period === "week" ? periodBuckets("week", range, [], zone).map((bucket) => bucket.key) : calendarDays(range[0]);
  const today = todayKey(zone);
  const settings = settingsFor(view.entries);
  const excused = excuses();
  const head = days.slice(0, 7).map((day) => Object.assign(document.createElement("div"), { className: "diary-weekday", textContent: dayFormat(day, { weekday: "short" }) }));
  // Days in a row with the same reason (illness, injury…) make one bar across the week's row, named once where it
  // starts (and again where a new row picks it up), ridden days as well as empty ones.
  const inside = (day) => day >= range[0] && day < range[1];
  const same = (a, b) => inside(a) && inside(b) && excused[a] && excused[b] && excused[a].reason === excused[b].reason && excuseText(excused[a]) === excuseText(excused[b]);
  const cells = days.map((day, index) => {
    const cell = Object.assign(document.createElement("div"), { className: "diary-day" });
    // Days of the months around only keep the weekdays in line, so they stay empty.
    if (day < range[0] || day >= range[1]) {
      cell.className = "diary-day is-outside";
      return cell;
    }
    cell.classList.toggle("is-today", day === today);
    cell.append(Object.assign(document.createElement("span"), { className: "diary-date", textContent: dayFormat(day, { day: "numeric" }) }));
    // A phone lists a week's days one under another, each named by its weekday and date.
    cell.append(Object.assign(document.createElement("span"), { className: "diary-day-label", textContent: dayFormat(day, { weekday: "short", day: "numeric", month: "numeric" }) }));
    const ridden = entries.filter((entry) => dayKey(entry.startMs, zone) === day).sort((a, b) => a.startMs - b.startMs);
    // The day off or ridden easier, at the top of the day so the days of a run line up into one bar; unlike an
    // activity a dashed outline without a stripe, the reason by its icon and its words.
    if (excused[day]) {
      const starts = index % 7 === 0 || !same(days[index - 1], day);
      const ends = index % 7 === 6 || !same(day, days[index + 1]);
      const off = Object.assign(document.createElement("div"), { className: `diary-day-off${ridden.length ? " is-eased" : ""}${starts ? " is-run-start" : ""}${ends ? " is-run-end" : ""}` });
      const reason = `${excuseIcons[excused[day].reason] ?? excuseIcons.other} ${excuseText(excused[day])}`;
      calendarTip(off, ridden.length
        ? { when: dayFormat(day, { weekday: "long", day: "numeric", month: "numeric" }), total: t("diaryDayEased", { reason: excuseText(excused[day]).toLowerCase() }), parts: [] }
        : { when: dayFormat(day, { weekday: "long", day: "numeric", month: "numeric" }), total: t("diaryDayOff", { reason: excuseText(excused[day]) }), parts: [], hint: day >= today ? t("diaryOffChange") : "" });
      off.append(Object.assign(document.createElement("span"), { className: "diary-day-off-name", textContent: reason }));
      cell.append(off);
    }
    cell.append(...ridden.map((entry) => activityButton(entry, settings)));
    // Strength work done that day, from the Training tab, and each set on the mat or of breathing: a card of its own.
    if (savedDefaults().strengthLog?.[day]) {
      const session = sessionParts("strength", day);
      cell.append(sessionCard("strength", "💪", t("exercisesStrength"), session?.rounds > 1 ? t("sessionRounds", { rounds: session.rounds }) : "", session?.parts ?? []));
    }
    for (const set of doneCards(day)) cell.append(sessionCard(set.breath ? "breath" : "mat", set.breath ? "🌬️" : "🧎", set.title, `${set.minutes} min`, set.parts));
    // What was played outside the app, from Garmin: a click takes it out of the load, or back.
    for (const [id, item] of Object.entries(otherLog()).filter(([, item]) => item?.start && dayKey(item.start, zone) === day)) {
      const counted = settings.otherLoads.find((other) => other.id === id);
      const card = sessionCard("other", "🏅", item.name, counted ? playedText(counted).join(" · ") : t("otherNotCounted"), [{ label: t("planTipHeart"), value: `${item.hr} bpm` }], item.off ? "otherCountBack" : counted ? "otherTakeOff" : null);
      if (item.off || counted) card.addEventListener("click", () => { hideTooltip(); setOtherOff(id, !item.off); });
      card.classList.toggle("is-off", !counted);
      cell.append(card);
    }
    // A day off with its reason, as said in the Training tab, so the calendar tells why it is empty: the bar above.
    const excuse = !ridden.length ? excused[day] : null;
    // This week's days ahead: the planned workout, faint, a click to take the day off instead.
    if (!ridden.length && !excuse) {
      for (const item of (view.planned ?? []).filter((item) => item.day === day)) {
        const text = plannedText(item.plan, item.sport, item.type);
        const planned = Object.assign(document.createElement("button"), { type: "button", className: "diary-day-planned" });
        const [name, ...rest] = text.split(" · ");
        calendarTip(planned, { when: dayFormat(day, { weekday: "long", day: "numeric", month: "numeric" }), total: name, detail: rest.join(" · "), parts: [], hint: t("diaryPlannedSkip") });
        planned.append(Object.assign(document.createElement("span"), { className: "diary-day-planned-name", textContent: name }));
        planned.addEventListener("click", () => {
          hideTooltip();
          openExcuse(day, render);
        });
        cell.append(planned);
      }
    }
    // Today or a day ahead off: a click changes or cancels it.
    if (excuse && day >= today) {
      const off = cell.querySelector(".diary-day-off");
      off.classList.add("is-editable");
      off.setAttribute("role", "button");
      off.tabIndex = 0;
      off.addEventListener("click", () => {
        hideTooltip();
        openExcuse(day, render);
      });
    }
    return cell;
  });
  // Each row opens with its week number, which opens that week.
  const weekCell = (day) => {
    const button = Object.assign(document.createElement("button"), { type: "button", className: "diary-week-number", textContent: String(weekNumber(day)) });
    button.dataset.tip = t("diaryOpenWeek", { week: weekNumber(day) });
    button.setAttribute("aria-pressed", String(view.period === "week"));
    button.addEventListener("click", () => {
      view.period = "week";
      view.day = day;
      render();
    });
    return button;
  };
  // Under each week's number its sum over the days shown: the distance and time ridden, then how many times
  // strength, the mat and breathing were done. Empty for a week with nothing.
  const sumCell = (week) => {
    const shown = week.filter((day) => day >= range[0] && day < range[1]);
    const ridden = entries.filter((entry) => shown.includes(dayKey(entry.startMs, zone)));
    const meters = ridden.reduce((sum, entry) => sum + (entry.summary.distance ?? 0), 0);
    const seconds = ridden.reduce((sum, entry) => sum + (entry.summary.timerSeconds ?? 0), 0);
    const sets = shown.flatMap((day) => doneCards(day));
    const counts = [
      ["💪", shown.filter((day) => savedDefaults().strengthLog?.[day]).length],
      ["🧎", sets.filter((set) => !set.breath).length],
      ["🌬️", sets.filter((set) => set.breath).length],
    ].filter(([, count]) => count);
    const cell = Object.assign(document.createElement("div"), { className: "diary-week-sum" });
    if (ridden.length) cell.append(
      Object.assign(document.createElement("strong"), { className: "diary-week-sum-km", textContent: km(meters) }),
      Object.assign(document.createElement("span"), { className: "diary-week-sum-time", textContent: formatDuration(seconds) }),
    );
    if (counts.length) cell.append(Object.assign(document.createElement("span"), { className: "diary-week-sum-sets", textContent: counts.map(([icon, count]) => `${icon} ${count}`).join("  ") }));
    return cell;
  };
  const rows = [];
  for (let index = 0; index < cells.length; index += 7) {
    const week = Object.assign(document.createElement("div"), { className: "diary-week" });
    week.append(weekCell(days[index]), sumCell(days.slice(index, index + 7)));
    rows.push(week, ...cells.slice(index, index + 7));
  }
  const corner = Object.assign(document.createElement("div"), { className: "diary-weekday", textContent: t("diaryWeekShort") });
  byId("diaryCalendar").replaceChildren(corner, ...head, ...rows);
  byId("diaryCalendar").classList.toggle("is-week", view.period === "week");
}

// Each legend entry turns its sport or kind on and off in the chart; the last one shown stays on.
// Only the sports or kinds the period has are listed.
function renderLegend(entries) {
  const groups = barGroups().filter(({ has }) => entries.some(has));
  byId("diaryLegend").replaceChildren(...groups.map(({ key, label, color }) => {
    const item = Object.assign(document.createElement("button"), { type: "button", className: "diary-legend-item" });
    item.setAttribute("aria-pressed", String(!view.hidden.has(key)));
    item.dataset.tip = t("diaryLegendToggle");
    const swatch = Object.assign(document.createElement("i"), { className: "compare-swatch" });
    swatch.style.background = color;
    item.append(swatch, label);
    item.addEventListener("click", () => {
      if (view.hidden.has(key)) view.hidden.delete(key);
      else if (groups.filter((group) => !view.hidden.has(group.key)).length > 1) view.hidden.add(key);
      render();
    });
    return item;
  }));
}

// Time in the heart rate and power zones over the period, each zone set against the period it is compared with.
// How the period's load splits by the primary benefit's group, against the period before, with the count of
// each benefit and a note when the base is missing or the high aerobic load outweighs the rest.
function renderFocus(current, previous) {
  const card = byId("diaryFocusCard");
  const settings = settingsFor(view.entries);
  const focus = trainingFocus(current, settings);
  card.hidden = !focus.total;
  if (card.hidden) return;
  if (!card.querySelector(".tile-info")) card.append(infoHint());
  card.querySelector(".tile-info").set(t("diaryFocusInfo"));
  const before = trainingFocus(previous, settings);
  const share = (value, total) => (total ? (value / total) * 100 : 0);
  const span = (className, textContent) => Object.assign(document.createElement("span"), { className, textContent });
  const rows = benefitGroups.map((group) => {
    const now = share(focus.load[group], focus.total);
    const difference = before.total ? now - share(before.load[group], before.total) : null;
    const row = Object.assign(document.createElement("div"), { className: `diary-focus-row is-${group}` });
    const track = Object.assign(document.createElement("div"), { className: "fitness-zone-track" });
    const fill = Object.assign(document.createElement("div"), { className: "fitness-zone-fill" });
    fill.style.width = `${now}%`;
    // The range the share should fall in, dashed over the bar.
    const [low, high] = focusTargets[group];
    const target = tipOn(Object.assign(document.createElement("div"), { className: "diary-focus-target" }), t("diaryFocusTarget", { low, high }));
    target.style.left = `${low}%`;
    target.style.width = `${high - low}%`;
    track.append(fill, target);
    const name = span(`diary-activity-benefit diary-focus-name is-${group}`, "");
    name.append(Object.assign(document.createElement("i"), { ariaHidden: "true" }), t(`benefitGroup_${group}`));
    row.append(
      name,
      track,
      span("fitness-zone-time", displayNumber(focus.load[group])),
      span("fitness-zone-share", `${displayNumber(now)} %`),
      span("fitness-zone-change", difference == null ? "" : Math.abs(difference) < 1 ? "=" : `${difference > 0 ? "+" : "−"}${displayNumber(Math.abs(difference))} %`),
    );
    return row;
  });
  const counts = benefits.filter((benefit) => focus.counts[benefit]).map((benefit) => `${t(`benefit_${benefit}`)} ${focus.counts[benefit]}`).join(" · ");
  // The advice for the group furthest out of its range; a week of a few workouts only hints at it.
  const advice = focusAdvice(focus);
  const notes = [
    advice ? `${t(`diaryFocus_${advice.group}_${advice.side}`)}${view.period === "week" ? ` ${t("diaryFocusWeek")}` : ""}` : t("diaryFocusBalanced"),
    t("diaryFocusTargetNote"),
  ];
  const note = (text, extra = "") => Object.assign(document.createElement("p"), { className: `field-note${extra}`, textContent: text });
  byId("diaryFocus").replaceChildren(...rows, note(`${counts} · ${t("estimate")}`), ...notes.map((text) => note(text, " diary-focus-note")));
}

function renderZones(current, previous) {
  byId("diaryZonesCard").hidden = !current.length;
  if (!current.length) return;
  const card = byId("diaryZonesCard");
  if (!card.querySelector(".tile-info")) card.append(infoHint());
  card.querySelector(".tile-info").set(t("fitnessZonesNote"));
  byId("diaryZones").replaceChildren(...zoneGroups(current, settingsFor(view.entries), view.sport, previous));
}

// The weight and the resting heart rate, to be entered quickly any day: each with how long ago it was entered
// and a field for today's value. One not touched for a while is asked about, the card then tinted, with a
// button keeping the value as it was; either answer puts the question off for another while.
const bodyRanges = { weight: { min: 30, max: 250, decimals: 1 }, restHeartRate: { min: 30, max: 100 }, hrv: { min: 5, max: 250 } };
const bodyUnits = { weight: "kg", restHeartRate: "bpm", hrv: "ms" };
// What was entered here since the page opened, shown in place of the value's age: { key: text }.
const entered = {};

const bodyNumber = (value) => displayNumber(value, value % 1 ? 1 : 0);
// The sleep as hours and minutes, "7 h 23 min".
export const sleepText = (hours) => ((parts) => t("sleepValue", parts))(sleepParts(hours));
// A value with its unit.
const bodyText = (key, value) => (key === "sleep" ? sleepText(value) : `${bodyNumber(value)} ${bodyUnits[key]}`);

function ageText(days) {
  if (days === null) return "";
  return days === 0 ? t("bodyToday") : days === 1 ? t("bodyYesterday") : t("bodyDaysAgo", { days });
}

// Number fields with arrows, starting at the value in force; out of range or not a number is marked, not saved.
const bodySteps = { weight: "0.1", restHeartRate: "1", hrv: "1" };
const sleepRanges = { hours: { min: 0, max: 16 }, minutes: { min: 0, max: 59 } };

function numberInput(label, value, range, step) {
  const input = Object.assign(document.createElement("input"), { type: "number", className: "level-input", min: String(range.min), max: String(range.max), step });
  if (value !== null && value !== undefined) input.value = String(value);
  input.setAttribute("aria-label", label);
  return input;
}

function renderReminders() {
  const box = byId("diaryReminders");
  const status = bodyToday();
  box.hidden = false;
  box.classList.toggle("is-due", status.some((item) => item.due));
  const firstDay = view.entries.length ? dayKey(Math.min(...view.entries.map((entry) => entry.startMs)), zone) : null;
  box.replaceChildren(...status.map(({ key, value, days, due }) => {
    const tile = document.createElement("div");
    tile.className = `diary-reminder${due ? " is-due" : ""}`;
    tile.dataset.fieldRow = "";
    const shown = value === null ? "" : bodyText(key, value);
    const head = document.createElement("div");
    head.className = "diary-reminder-head";
    head.append(Object.assign(document.createElement("strong"), { textContent: t(`body_${key}`) }), Object.assign(document.createElement("span"), { textContent: shown || t("bodyNone") }));
    // Under it how old it is and how it stands, the question when it is due, or what was just entered.
    const note = document.createElement("div");
    if (entered[key]) Object.assign(note, { className: "diary-reminder-done", textContent: entered[key] });
    else if (due) Object.assign(note, { className: "diary-reminder-ask", textContent: days === null ? t("reminderAsk") : t("reminderAskDays", { days }) });
    else {
      // The HRV with how its week stands against the usual range; a short night entered for today puts the intervals off.
      const standing = key === "hrv" ? hrvOn(hrvDays(bodyHistory().hrv), todayKey(zone))?.status : null;
      const short = key === "sleep" && days === 0 && value < shortSleepHours;
      const debt = key === "sleep" ? sleepDebtOn(bodyHistory(), todayKey(zone)) : null;
      Object.assign(note, { className: "diary-reminder-age", textContent: [ageText(days), standing ? t(`hrvStatus_${standing}`) : "", short ? t("sleepShort") : "", debt ? t("sleepDebt", { debt: sleepText(debt) }) : ""].filter(Boolean).join(" · ") || " " });
    }
    const controls = document.createElement("div");
    controls.className = "diary-reminder-controls";
    // The sleep in two fields, hours and minutes; the others in one with their unit.
    const parts = value !== null && key === "sleep" ? sleepParts(value) : null;
    const inputs = key === "sleep"
      ? [numberInput(t("sleepHours"), parts?.hours, sleepRanges.hours, "1"), numberInput(t("sleepMinutes"), parts?.minutes, sleepRanges.minutes, "5")]
      : [numberInput(t(`body_${key}`), value, bodyRanges[key], bodySteps[key])];
    const save = Object.assign(document.createElement("button"), { type: "button", className: "outline-button", textContent: t("save") });
    const answer = (next) => {
      enterBodyValue(key, next, firstDay);
      const change = next !== null && value !== null && next !== value ? next - value : null;
      entered[key] = next === null || next === value ? t("bodyConfirmed", { value: shown })
        : t("bodyEntered", { value: bodyText(key, next), change: change === null || key === "sleep" ? "" : ` (${change > 0 ? "+" : "−"}${bodyNumber(Math.round(Math.abs(change) * 10) / 10)})` });
      render();
    };
    save.addEventListener("click", () => {
      if (key === "sleep") {
        const hours = checkNumber(inputs[0], { ...sleepRanges.hours, required: true });
        const minutes = checkNumber(inputs[1], { ...sleepRanges.minutes, required: false });
        if (hours === undefined || minutes === undefined) return;
        const total = hours + (minutes ?? 0) / 60;
        if (markField(inputs[0], total > 0 ? null : t("sleepInvalid"))) answer(Math.round(total * 100) / 100);
        return;
      }
      const next = checkNumber(inputs[0], { ...bodyRanges[key], required: true });
      if (next !== undefined) answer(next);
    });
    for (const input of inputs) input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") save.click();
    });
    if (key === "sleep") controls.append(inputs[0], unitNode("h"), inputs[1], unitNode("min"));
    else controls.append(inputs[0], unitNode(bodyUnits[key]));
    controls.append(save);
    if (due) {
      const keep = Object.assign(document.createElement("button"), { type: "button", className: "link-button", textContent: t("reminderKeep") });
      keep.addEventListener("click", () => answer(null));
      controls.append(keep);
    }
    tile.append(head, note, controls);
    return tile;
  }), feelTile());
}

// How today feels, 1 to 5 in one click; the same one again takes it off.
function feelTile() {
  const today = todayKey(zone);
  const value = feelLog()[today] || null;
  const tile = document.createElement("div");
  tile.className = "diary-reminder";
  const head = document.createElement("div");
  head.className = "diary-reminder-head";
  head.append(Object.assign(document.createElement("strong"), { textContent: t("body_feel") }), Object.assign(document.createElement("span"), { textContent: value ? t(`feelDay_${value}`) : t("bodyNone") }));
  const note = Object.assign(document.createElement("div"), { className: "diary-reminder-age", textContent: value && value <= 2 ? t("feelDayLow") : t("feelDayAsk") });
  const buttons = document.createElement("div");
  buttons.className = "segmented";
  buttons.setAttribute("role", "group");
  buttons.setAttribute("aria-label", t("body_feel"));
  buttons.append(...feelValues.map((level) => {
    const item = Object.assign(document.createElement("button"), { type: "button", textContent: String(level) });
    item.setAttribute("aria-pressed", String(level === value));
    item.setAttribute("aria-label", t(`feelDay_${level}`));
    item.addEventListener("click", () => { setFeel(today, level); renderReminders(); });
    return item;
  }));
  tile.append(head, note, buttons);
  return tile;
}

const unitNode = (text) => Object.assign(document.createElement("span"), { className: "diary-reminder-unit", textContent: text });

function render() {
  if (byId("diaryView").hidden) return;
  saveDefaults({ diary: { sport: view.sport, period: view.period, barMetric: view.barMetric, basis: view.basis, span: view.span, showPlan: view.showPlan } });
  view.day ??= todayKey(zone);
  // Each sport's current plan, for its workouts' scores; drawn anew, as the settings or the library may have changed.
  const settings = settingsFor(view.entries);
  const results = Object.keys(settings.sports).filter((sport) => hasTraining(settings, sport)).map((sport) => [sport, trainingPlan(view.entries, sport)]);
  view.scoreSettings = settings;
  view.plans = new Map(results.map(([sport, result]) => [sport, result?.plan ?? null]));
  // The days ahead of this week with what the plan lays on them, for the calendar.
  view.planned = results.filter(([sport, result]) => result?.plan && (view.sport === "all" || view.sport === sport))
    .flatMap(([sport, result]) => result.checklist.filter((item) => item.status === "planned" && item.type !== "off").map((item) => ({ ...item, sport, plan: result.plan })));
  scoreCache = new WeakMap();
  const range = periodRange(view.period, view.day);
  const entries = shown();
  const current = inPeriod(entries, range, zone);
  const today = todayKey(zone);
  const basis = basisFor(view.period);
  const picked = basis === "pick" ? pickedStart(range) : null;
  const before = previousRange(view.period, view.day, view.span === "same" ? today : "", basis, picked);
  const previous = inPeriod(entries, before, zone);
  // With no day of the period gone by, the range before is never cut.
  const whole = previousRange(view.period, view.day, "", basis, picked);
  byId("diaryEmpty").hidden = view.entries.length > 0;
  renderReminders();
  renderControls(range);
  renderTiles(totals(current), { ...totals(previous), range: before, partial: before[1] !== whole[1] }, current);
  renderBars(range, current);
  renderLegend(current);
  renderCalendar(range, current);
  renderZones(current, previous);
  renderFocus(current, previous);
  renderPlan();
}

export async function showDiary() {
  view.entries = await cleanEntries();
  render();
}

export const rerenderDiary = render;

export function setupDiary({ onOpen }) {
  byId("diaryShowPlan").addEventListener("change", (event) => {
    view.showPlan = event.target.checked;
    render();
  });
  openActivity = onOpen;
  // Saved settings (a yearly goal, the plan) show at once in the diary open behind the dialog.
  window.addEventListener("settings-change", render);
  byId("diarySport").addEventListener("change", (event) => {
    view.sport = event.target.value;
    render();
  });
  byId("diaryPeriod").addEventListener("click", (event) => {
    const period = event.target.closest("button")?.dataset.period;
    if (!period) return;
    view.period = period;
    render();
  });
  byId("diaryBasis").addEventListener("click", (event) => {
    const basis = event.target.closest("button")?.dataset.basis;
    if (!basis) return;
    view.basis = basis;
    render();
  });
  byId("diarySpan").addEventListener("click", (event) => {
    const span = event.target.closest("button")?.dataset.span;
    if (!span) return;
    view.span = span;
    render();
  });
  byId("diaryBasisPickYear").addEventListener("change", (event) => {
    const range = periodRange(view.period, view.day);
    view.picked[view.period] = inYear(event.target.value, pickedStart(range));
    render();
  });
  byId("diaryBasisPickPart").addEventListener("change", (event) => {
    view.picked[view.period] = event.target.value;
    render();
  });
  byId("diaryBarMetric").addEventListener("click", (event) => {
    const metric = event.target.closest("button")?.dataset.metric;
    if (!metric) return;
    view.barMetric = metric;
    render();
  });
  // The calendar has its own arrows, so a long month need not be scrolled back up to move on.
  for (const [id, by] of [["diaryBack", -1], ["diaryForward", 1], ["diaryCalendarBack", -1], ["diaryCalendarForward", 1]]) {
    byId(id).addEventListener("click", () => {
      view.day = shiftPeriod(view.period, view.day, by);
      render();
    });
  }
  // The chart is drawn at its real width, so a new window width redraws it.
  window.addEventListener("resize", render);
  byId("diaryTitle").addEventListener("click", () => toggleJump());
  // A new year keeps the month, or the week number as near as that year has it.
  byId("diaryJumpYear").addEventListener("change", (event) => {
    view.day = inYear(event.target.value, periodRange(view.period, view.day)[0]);
    render();
  });
  for (const id of ["diaryJumpMonth", "diaryJumpWeek"]) {
    byId(id).addEventListener("change", (event) => {
      view.day = event.target.value;
      toggleJump(false);
      render();
    });
  }
  // A click elsewhere or Escape closes the jump list.
  document.addEventListener("click", (event) => {
    if (!byId("diaryJump").hidden && !event.target.closest(".diary-jump-wrap")) toggleJump(false);
  });
  byId("diaryJump").addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    toggleJump(false);
    byId("diaryTitle").focus();
  });
  byId("diaryToday").addEventListener("click", () => {
    view.day = todayKey(zone);
    render();
  });
}
