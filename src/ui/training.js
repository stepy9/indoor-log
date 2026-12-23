import { cleanEntries } from "./entries.js";
import { mean } from "../stats.js";
import { labelCells, node, svgNode } from "./dom.js";
import { dayMs, noon, todayKey } from "../dates.js";
import { dayRich, drillsBlock, drillsPerWeek, routineBlock, routineLog } from "./routine.js";
import { sessionRich, strengthBlock, strengthLog, stretchBlock, warmupBlock, warmupLog } from "./recovery.js";
import { bestAverage, workoutKind } from "../analysis.js";
import { addDays, dayKey, weekNumber } from "../diary.js";
import { regularity } from "../regularity.js";
import { ftpOn, ftpSourceOn, loadHistory, recoveryNeed } from "../fitness.js";
import { adherenceShare, dayStreak, fatigueByFeel, ftpFromTest, periodSummary, kinomapActivityLink, kinomapLink, kinomapVideoIdFrom, kinomapVideoLink, workoutFromName, routeSuggestions, workoutSuggestions, weekRecap, weekScore, lastMondays, longestMinutesByWeek, weekAdherence, zoneTwoTrend, healthReasons } from "../training.js";
import { drawAtWidth, drawPlanCard, kindWeeks, longestWeeks, plannedGuide, plannedName, plannedShort, plannedSteps, plannedText, scoreBadge, weekDistance } from "./diary.js";
import { lastFtpTyped, planNotes, trainingPlan } from "./fitness.js";
import { anyTraining, hasTraining, planLog, planStart, scoreFor, zoneTwoWatts } from "./score.js";
import { addFtpRecord, currentFtp, dismiss, dismissed, kinomapIds, openSettings, ownPlans, routeVideos, setRouteVideo, settingsFor } from "./settings.js";
import { inputDialog } from "./confirm.js";
import { feelLog } from "./feel.js";
import { routeVideo } from "../kinomap-videos.js";
import { saveDefaults, savedDefaults, settingsChanged } from "./preferences.js";
import { byId, dayFormat, displayNumber, locale, sportLabel, t, zone } from "./context.js";
import { hoverTip, infoHint, richTip } from "./info.js";
import { excuses, excuseText, openExcuse, swappedWith, swaps } from "./excuse.js";
import { kmByKindByWeek, longestByWeek, nextWeekPlan, planPeriods, planSpan } from "../plan.js";
import { openSwap } from "./swap.js";
import { answerGame, gameAnswer } from "./games.js";
import { kindLabel } from "./library.js";
import { workoutProfile } from "./workouts.js";

// The Training tab: this week's plan with the workouts' scores, the next step, how the plan was kept week by week,
// and the last workouts each with its score and why. For the sports with the Training section filled in.

const view = {
  entries: [],
  sport: savedDefaults().training?.sport ?? null,
  // The week the plan card shows: "last", "this" or "next"; this week on opening the page.
  week: "this",
};

let openActivity = () => {};



// The sports with the Training section, the one picked first.
function sportsWithTraining(settings) {
  return Object.keys(settings.sports).filter((sport) => hasTraining(settings, sport));
}

// Whether the tab shows: a sport has the Training section filled in.
export function trainingShown(entries) {
  return anyTraining(settingsFor(entries));
}

// The reasons under a score: each part marked ✓ (80 % and more), ~ (50 %) or ✗, with its numbers.
// Each part with its tone: good, fair or poor by its share; on a day eased (illness, injury, fatigue) the time in zone
// counts below zone 2 as kept, so its tick is eased (grey) and says so, rather than a green one for 27 % in zone 2.
// [{ text, tone }]; partsText joins the texts.
export function partsList(scored) {
  const mark = (share) => (share >= 0.8 ? "✓" : share >= 0.5 ? "~" : "✗");
  const tone = (share) => (share >= 0.8 ? "good" : share >= 0.5 ? "fair" : "poor");
  // A part only told, not scored (the start), stays grey: ✓ when kept, ↑ when too fast, never a red ✗.
  return scored.parts.filter((part) => part.share != null).map((part) => (part.info
    ? { text: `${part.share >= 0.8 ? "✓" : "↑"} ${t(`scorePart_${part.key}`, part)}`, tone: "eased" }
    : scored.eased && part.key === "zone" && part.share >= 0.8
    ? { text: `✓ ${t("scorePart_zone", part)} (${t("scoreEasedDay")})`, tone: "eased" }
    : { text: `${mark(part.share)} ${t(`scorePart_${part.key}`, part)}`, tone: tone(part.share) }));
}

export function partsText(scored) {
  const parts = partsList(scored).map((part) => part.text);
  if (scored.swapped) parts.push(t("scoreSwapped", { planned: t(`scorePlanned_${scored.planned}`) }));
  if (scored.approx) parts.push(t("scoreApprox"));
  if (scored.eased) parts.push(t("scoreEased", { why: scored.eased.reason ? t(`excuse_${scored.eased.reason}`).toLowerCase() : t("scoreEasedFeel", { feel: scored.eased.feel }) }));
  return parts.join(" · ");
}

// How the plan was kept: the last four weeks' share of the training days ridden, the run of days, the average score,
// and the last eight weeks one by one.
function adherenceCard(sport, workouts, log) {
  const card = node("section", { class: "card training-adherence" });
  const head = node("div", { class: "panel-title-row" });
  head.append(node("span", { class: "field-label" }, t("trainingAdherence")));
  card.append(head);
  const now = todayKey(zone);
  const excused = excuses();
  const weeks = lastMondays(now, 8).map((monday) => weekAdherence(log, workouts, monday, now, excused));
  const recent = weeks.slice(-4);
  const share = adherenceShare(recent);
  const scores = workouts.filter((workout) => workout.day > addDays(now, -28) && Number.isFinite(workout.score)).map((workout) => workout.score);
  const average = scores.length ? Math.round(mean(scores)) : null;
  const streak = dayStreak(workouts.map((workout) => workout.day), now, excused);
  const tiles = node("div", { class: "diary-tiles training-tiles" });
  const tile = (label, value, note) => {
    const box = node("div", { class: "diary-tile" });
    box.append(node("span", { class: "field-label" }, label), node("strong", {}, value), node("span", { class: "field-note" }, note));
    return box;
  };
  tiles.append(
    tile(t("trainingKept"), share == null ? "—" : `${share} %`, t("trainingKeptNote")),
    tile(t("trainingStreak"), t("trainingStreakDays", { days: streak.days }), t(streak.today ? "trainingStreakToday" : "trainingStreakOpen")),
    tile(t("trainingAverage"), average == null ? "—" : String(average), t("trainingAverageNote")),
  );
  card.append(tiles);
  if (!weeks.some((week) => week.planned)) {
    card.append(node("p", { class: "field-note" }, t("trainingNoLog")));
    return card;
  }
  // The routine around the rides, as Analysis judges it: the warm-ups and stretching against the rides, the strength
  // against its aim; each from the first time it was done, the weeks before showing none.
  const routineResult = regularity({
    workouts: workouts.map((workout) => ({ day: workout.day, stretched: workout.stretched })),
    strengthDays: Object.keys(strengthLog()).filter((day) => strengthLog()[day]),
    today: now,
    excuses: excused,
  });
  const routine = new Map(routineResult.weeks.map((week) => [week.monday, week]));
  const warmups = Object.keys(warmupLog()).filter((day) => warmupLog()[day] && day <= now).sort();
  // The technique drills on the rower, voluntary up to twice a week, logged with the Exercises sets.
  const drills = Object.entries(routineLog()).filter(([day, sets]) => day <= now && (sets ?? []).some((set) => set.style === "drills")).map(([day]) => day).sort();
  const of = (done, total) => t("trainingOf", { done, total });
  const table = node("table", { class: "laps-table training-weeks training-adherence-weeks card-table" });
  const headRow = node("tr");
  // The drive workouts' column once a week planned or rode one.
  const drives = weeks.some((week) => week.drive?.[0] || week.drive?.[1]);
  headRow.append(...["trainingWeek", "trainingRides", "trainingLong", "trainingIntervals", ...(drives ? ["trainingDrive"] : []), "exercisesWarmup", "trainingDrills", "exercisesStretch", "exercisesStrength", "trainingScore"].map((key) => node("th", {}, t(key))));
  table.append(node("thead"), node("tbody"));
  table.tHead.append(headRow);
  for (const week of [...weeks].reverse()) {
    if (!week.planned && !week.extra) continue;
    const row = node("tr");
    // Done over planned, more than planned reading at a glance as more; a tooltip says in words what each number
    // counts. kind: "Long" or "Intervals".
    const pair = ([done, planned], kind) => {
      const text = planned || done ? of(done, planned) : "—";
      const tip = planned || done ? t(`trainingTip${kind}`, { done, planned }) : "";
      return { text, tip };
    };
    const rides = week.planned
      ? { text: [of(week.ridden + week.extra, week.planned), ...(week.excused ? [t("weeksExcused", { days: week.excused })] : [])].join(" · "),
        tip: [t("trainingTipRides", { done: week.ridden + week.extra, planned: week.planned }), ...(week.extra ? [t("trainingTipRidesExtra", { count: week.extra })] : []), ...(week.excused ? [t("trainingTipExcused", { count: week.excused })] : [])].join("\n") }
      : { text: of(week.extra, 0), tip: t("trainingTipNoPlan") };
    const cell = ({ text, tip }) => {
      const td = node("td");
      td.append(hoverTip(node("span", {}, text), tip));
      return td;
    };
    const sunday = addDays(week.monday, 6);
    const rideDays = new Set(workouts.filter((workout) => workout.day >= week.monday && workout.day <= sunday && workout.day <= now).map((workout) => workout.day));
    // A day's warm-up against the week's ride days, from the week it was first done.
    const before = (days) => days.filter((day) => day >= week.monday && day <= sunday).length;
    const ridesOf = (days) => (days.length && sunday >= days[0] && rideDays.size ? of(before(days), rideDays.size) : "—");
    const kept = routine.get(week.monday);
    row.append(
      node("td", {}, `${weekNumber(week.monday)} · ${dayFormat(week.monday, { day: "numeric", month: "numeric" })}`),
      cell(rides),
      cell(pair(week.long, "Long")),
      cell(pair(week.intervals, "Intervals")),
      ...(drives ? [cell(pair(week.drive, "Drive"))] : []),
      node("td", {}, ridesOf(warmups)),
      // The drills against their voluntary aim of twice a week, from the week they were first done.
      node("td", {}, drills.length && sunday >= drills[0] ? of(before(drills), drillsPerWeek) : "—"),
      node("td", {}, kept?.stretchTracked && kept.stretchable ? of(kept.stretched, kept.stretchable) : "—"),
      node("td", {}, kept?.strengthTracked ? of(kept.strength, routineResult.strengthGoal) : "—"),
    );
    const scoreCell = node("td");
    const overall = weekScore(week);
    if (overall != null) scoreCell.append(scoreBadge(overall, t("weekScoreTitle", { score: overall })));
    row.append(scoreCell);
    table.tBodies[0].append(row);
  }
  labelCells(table);
  card.append(table, infoHint(t("trainingWeeksNote")));
  return card;
}

// The last two weeks' workouts, each with its score and the reasons.
function workoutsCard(sport, scored) {
  const card = node("section", { class: "card training-workouts" });
  card.append(node("span", { class: "field-label" }, t("trainingWorkouts")));
  const since = addDays(todayKey(zone), -14);
  const recent = scored.filter((item) => item.day > since).sort((a, b) => b.entry.startMs - a.entry.startMs);
  if (!recent.length) {
    card.append(node("p", { class: "field-note" }, t("trainingNoWorkouts")));
    return card;
  }
  const list = node("div", { class: "training-workout-list" });
  for (const { entry, day, result } of recent) {
    const row = node("button", { type: "button", class: "training-workout" });
    row.addEventListener("click", () => openActivity(entry));
    const top = node("span", { class: "training-workout-head" });
    top.append(
      node("span", { class: "training-workout-day" }, dayFormat(day, { weekday: "short", day: "numeric", month: "numeric" })),
      node("span", { class: "training-workout-name" }, `${entry.name.replace(/^Kinomap - /, "")} · ${t(`scoreAs_${result?.as ?? "none"}`)}`),
    );
    if (result) top.append(scoreBadge(result.score));
    // How it felt, when rated: the feel and the effort (RPE).
    const feel = [entry.summary?.workoutFeel != null ? t("trainingFeel", { feel: t(`feel${entry.summary.workoutFeel}`) }) : null, entry.summary?.workoutRpe ? t("trainingRpe", { rpe: entry.summary.workoutRpe }) : null].filter(Boolean).join(" · ");
    row.append(top, node("span", { class: "field-note training-workout-why" }, [result ? partsText(result) : t("scoreNone"), feel].filter(Boolean).join(" · ")));
    list.append(row);
  }
  card.append(list, infoHint(t("trainingScoreNote")));
  return card;
}

// A day's workouts as in the calendar: each by its name, opening its detail, its distance and kind under; by them
// an icon each for the day's warm-up, stretching after a workout and strength work. For the days ridden, this week's and last.
function daysWorkouts(entries, day, sport) {
  const cell = node("span", { class: "diary-plan-text training-rides" });
  for (const entry of entries) {
    const name = entry.name.replace(/^Kinomap - /, "");
    const open = node("button", { type: "button", class: "link-button training-summary-ride" });
    const km = displayNumber(Math.round((entry.summary?.distance ?? 0) / 100) / 10, 1);
    const kind = /ftp/i.test(entry.name ?? "") ? t("scoreAs_ftpTest") : kindLabel(workoutKind(entry), sport);
    open.append(node("span", { class: "training-summary-name" }, name), node("span", { class: "training-summary-meta" }, `${km} km · ${kind}`));
    open.addEventListener("click", () => openActivity(entry));
    cell.append(open);
  }
  const stretched = entries.filter((entry) => entry.stretched);
  // Each done off the machine an icon with the diary card's tooltip; warming up and stretching, which have no card
  // there, take the mat's colour.
  const mat = "var(--session-mat)";
  const stretch = stretched.length ? { total: t("recoveryStretched"), parts: stretched.flatMap((entry) => (entry.stretchedExercises ?? []).map((id) => ({ label: t(`recovery_${id}`), color: mat }))) } : null;
  const sets = dayRich(day, false);
  const breaths = dayRich(day, true);
  const extras = [
    ["🤸", warmupLog()[day], () => sessionRich("warmup", day, mat)],
    ["🧘", stretch, () => stretch],
    ["💪", strengthLog()[day], () => sessionRich("strength", day, "var(--session-strength)")],
    ["🧎", sets.length, () => sets],
    ["🌬️", breaths.length, () => breaths],
  ];
  for (const [icon, done, tip] of extras) if (done) cell.append(richTip(node("span", { class: "training-summary-extra" }, icon), tip()));
  return cell;
}

// Last week day by day, as the week's plan shows this one: each day ridden ticked with its score and workouts,
// a planned day not ridden with what was planned, a free day left out; over it the week's score and distance.
// { list, summary }, or null for a week with nothing ridden or planned.
// The week in one line above its days: the plan kept, what was ridden, the best workout and the mat.
function recapLine(scored, log, monday) {
  const rides = scored.map((item) => ({ day: item.day, meters: item.entry.summary?.distance ?? 0, seconds: item.entry.summary?.timerSeconds ?? 0, score: item.result?.score ?? null }));
  const recap = weekRecap(monday, rides, log, routineLog(), feelLog());
  const time = recap.minutes >= 60 ? `${Math.floor(recap.minutes / 60)} h ${recap.minutes % 60} min` : `${recap.minutes} min`;
  const parts = [
    ...(recap.planned ? [t("weekRecapKept", { kept: recap.kept, planned: recap.planned })] : []),
    ...(recap.rides ? [t("weekRecapRidden", { rides: recap.rides, km: displayNumber(recap.km, 1), time })] : []),
    ...(recap.best ? [t("weekRecapBest", { day: dayFormat(recap.best.day, { weekday: "short" }), score: recap.best.score })] : []),
    ...(recap.feel != null ? [t("weekRecapFeel", { feel: displayNumber(recap.feel, 1) })] : []),
    ...(recap.matSets ? [t("weekRecapMat", { minutes: recap.matMinutes, sets: recap.matSets })] : []),
  ];
  return node("p", { class: "field-note week-recap" }, parts.join(" · "));
}

function lastWeek(scored, workouts, log, sport) {
  const now = todayKey(zone);
  const excused = excuses();
  const monday = lastMondays(now, 2)[0];
  const sunday = addDays(monday, 6);
  const list = node("div", { class: "diary-plan-list" });
  // The week's distance, for the line that folds.
  const weekMeters = scored.filter((item) => item.day >= monday && item.day <= sunday).reduce((sum, item) => sum + (item.entry.summary?.distance ?? 0), 0);
  for (let index = 0; index < 7; index += 1) {
    const day = addDays(monday, index);
    const ridden = scored.filter((item) => item.day === day);
    const planned = log[day];
    if (!ridden.length && !planned) continue;
    const status = ridden.length ? "done" : "missed";
    const excuse = !ridden.length ? excused[day] : null;
    const row = node("div", { class: `diary-plan-row has-score is-${status}${excuse ? " is-excused" : ""}` });
    const mark = node("span", { class: "diary-plan-mark" }, status === "done" ? "✓" : "–");
    mark.setAttribute("aria-label", t(`planStatus_${status}`));
    const score = node("span", { class: "diary-plan-score" });
    for (const item of ridden) if (item.result) score.append(scoreBadge(item.result.score));
    const text = ridden.length
      ? null
      : excuse ? `${excuseText(excuse)} · ${t("summaryPlanned", { planned: t(`scorePlanned_${planned.type}`) })}` : t("summaryMissed", { planned: t(`scorePlanned_${planned.type}`) });
    const textCell = ridden.length ? daysWorkouts(ridden.map((item) => item.entry), day, sport) : node("span", { class: "diary-plan-text" }, text);
    const whyCell = node("span", { class: "diary-plan-why-cell" });
    // Ridden: why it went easier, asked in the activity's detail; here only the reason given, to change.
    if (!ridden.length || excused[day]) {
      const given = excused[day];
      const why = node("button", { type: "button", class: "link-button diary-plan-why" }, ridden.length ? (given ? excuseText(given) : t("easedAsk")) : excuse ? t("excuseEdit") : t("excuseAsk"));
      why.addEventListener("click", () => openExcuse(day, render));
      whyCell.append(why);
    }
    row.classList.add("has-why");
    row.append(mark, node("span", { class: "diary-plan-day" }, dayFormat(day, { weekday: "short", day: "numeric", month: "numeric" })), score, textCell, whyCell);
    list.append(row);
  }
  if (!list.children.length) return null;
  // The week as a whole: its score (the plan kept and the workouts' average), what makes it up in the score's title.
  return { list, badge: weekBadge(log, workouts, monday, sunday), km: weekMeters / 1000 };
}

// The week's score as a badge (the plan kept and the workouts' average), what makes it up in its title; until: the
// week's last day counted, today for this week. Null without a score.
function weekBadge(log, workouts, monday, until) {
  const week = weekAdherence(log, workouts, monday, until, excuses());
  const overall = weekScore(week);
  const numbers = [
    ...(week.planned ? [t("summaryDays", { ridden: week.ridden, planned: week.planned })] : []),
    ...(week.excused ? [t("summaryExcused", { days: week.excused })] : []),
    ...(week.long[1] ? [t("summaryLong", { done: week.long[0], planned: week.long[1] })] : []),
    ...(week.intervals[1] ? [t("summaryIntervals", { done: week.intervals[0], planned: week.intervals[1] })] : []),
    ...(week.score != null ? [t("summaryScore", { score: week.score })] : []),
  ];
  return overall == null ? null : scoreBadge(overall, [t("weekScoreTitle", { score: overall }), numbers.join(" · ")].join("\n"));
}

// The week's card head: its title and the switch between last week, this one and the next (each when there is one).
function weekHead(title, shown, weeks, onPick, badge = null) {
  const head = node("div", { class: "panel-title-row training-week-head" });
  const switcher = node("div", { class: "segmented" });
  switcher.setAttribute("role", "group");
  switcher.append(...weeks.map((week) => {
    const button = node("button", { type: "button" }, t(`weekTab_${week}`));
    button.setAttribute("aria-pressed", String(week === shown));
    button.addEventListener("click", () => onPick(week));
    return button;
  }));
  const name = node("span", { class: "training-week-title" });
  name.append(node("span", { class: "field-label" }, title), ...(badge ? [badge] : []));
  head.append(name, switcher);
  return head;
}

// What to ride for a planned day: Kinomap routes of the length for a steady one, the creator's workouts for intervals
// and the FTP test, those ridden longest ago first; for workouts not made yet, the way to the creator. A small
// button with a play mark that opens them in a dialog, out of the way of the day's text.
// Whether the plan holds the hard days back now (illness or its signs, the way back, a low HRV, short sleep, fatigue):
// then the extras offered for a change leave out the hard ones (the pyramid, the drive workout).
const hardHeld = (plan) => ["comeback", "unwell", "illnessSigns", "hrvLow", "shortSleep", "tired"].some((hold) => plan.holds?.includes(hold));
const hardExtra = (name) => ["pyramid", "drive"].includes(workoutFromName(name).extra);

function suggestionsButton(result, entries, type) {
  const rides = entries.map((entry) => ({ name: entry.name.replace(/^Kinomap - /, ""), km: (entry.summary?.distance ?? 0) / 1000, day: dayKey(entry.startMs, zone), kind: workoutKind(entry), workout: /\bftp\b/i.test(entry.name ?? ""), activity: entry.kinomapActivity ?? null }));
  const plan = result.plan;
  // The creator's workouts are no routes, even the steady ones.
  const made = new Set([...(plan.kinomap?.extras ?? []), plan.kinomap?.minimal].filter(Boolean));
  for (const ride of rides) if (made.has(ride.name)) ride.workout = true;
  const when = (day) => dayFormat(day, { day: "numeric", month: "numeric", year: "numeric" });
  const steady = type === "usual" || type === "long";
  const range = type === "long" ? [plan.long.fromKm, plan.long.toKm] : [plan.usual.km * 0.9, plan.usual.km * 1.1];
  const items = steady
    ? routeSuggestions(rides, range, 5).map((route) => ({ name: route.name, route: true, activity: route.activity, note: t("suggestRouteNote", { km: displayNumber(Math.round(route.km * 10) / 10, 1), last: when(route.last) }), exact: route.km >= range[0] - 0.05 && route.km <= range[1] + 0.05 }))
    : workoutSuggestions(rides, type, 5, plan.intervals).map((workout) => ({ name: workout.name, note: t("suggestWorkoutNote", { last: when(workout.last) }), exact: workout.exact || type !== "intervals" }));
  const offered = (plan.kinomap?.extras ?? []).filter((name) => !hardHeld(plan) || !hardExtra(name));
  const leftOut = (plan.kinomap?.extras ?? []).length - offered.length;
  if (steady && !items.length && !offered.length) return null;
  const button = node("button", { type: "button", class: "outline-button training-suggest-button" });
  const icon = svgNode("svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  icon.innerHTML = '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5v5l4.5-2.5z"/>';
  button.append(icon, node("span", {}, t(steady ? "suggestRoutesButton" : "suggestWorkoutsButton")));
  button.addEventListener("click", () => {
    const dialog = node("dialog", { class: "intervals-dialog suggest-dialog" });
    const head = node("div", { class: "dialog-head" });
    head.append(node("h2", {}, t(steady ? "suggestRoutesTitle" : "suggestWorkoutsTitle")));
    const intro = steady
      ? t("suggestRoutesIntro", { from: displayNumber(range[0], 1), to: displayNumber(range[1], 1) })
      : t(type === "intervals" ? "suggestIntervalsIntro" : "suggestTestIntro", { repeats: plan.intervals.repeats, minutes: plan.intervals.minutes });
    // One of the own Kinomap workouts shows its course and opens its steps in the settings; a route is only named.
    const plans = ownPlans(result.sport);
    const ids = kinomapIds(result.sport);
    const videos = routeVideos(result.sport);
    const link = (href, text) => node("a", { href, target: "_blank", rel: "noopener", class: "workout-link" }, text);
    // A route's links: its video when its link is kept, else the last ride in Kinomap (its video one click on);
    // a button to keep or change the video's link.
    const routeLinks = (item) => {
      const box = node("span", { class: "suggest-links field-note" });
      const video = routeVideo(item.name, videos);
      if (video) box.append(link(kinomapVideoLink(video), t("suggestVideo")));
      else if (item.activity) box.append(link(kinomapActivityLink(item.activity), t("suggestLastRide")));
      const set = node("button", { type: "button", class: "link-button" }, t(video ? "suggestVideoChange" : "suggestVideoAdd"));
      set.addEventListener("click", async () => {
        const typed = await inputDialog({ title: t("suggestVideoTitle", { name: item.name }), text: t("suggestVideoNote"), label: t("suggestVideoLabel"), value: video ? kinomapVideoLink(video) : "", placeholder: "https://www.kinomap.com/en-us/browse/watch/889418", ok: t("save"), check: (text) => kinomapVideoIdFrom(text) !== null });
        if (typed == null) return;
        const id = kinomapVideoIdFrom(typed);
        setRouteVideo(result.sport, item.name, id);
        if (id) videos[item.name] = id;
        else delete videos[item.name];
        box.replaceWith(routeLinks(item));
      });
      box.append(set);
      return box;
    };
    const suggestion = (name, note, exact, item = {}) => {
      const row = node("li", { class: exact ? "is-exact" : "" });
      const steps = plans[name] ?? [];
      const parts = [node("strong", {}, name), ...(note ? [node("span", { class: "field-note" }, note)] : []), ...(steps.length ? [workoutProfile(steps)] : [])];
      if (!steps.length) {
        row.append(...parts);
        if (item.route) row.append(routeLinks(item));
        return row;
      }
      const open = node("button", { type: "button", class: "suggest-open", "data-tip": t("edit") });
      open.append(...parts);
      open.addEventListener("click", () => {
        dialog.close();
        openSettings(result.sport, "kinomap", name);
      });
      row.classList.add("is-workout");
      row.append(open);
      // Its page in Kinomap, beside the button opening its steps.
      if (ids[name]) row.append(node("a", { href: kinomapLink(ids[name]), target: "_blank", rel: "noopener", class: "suggest-kinomap workout-link" }, "Kinomap"));
      return row;
    };
    const list = node("ul", { class: "suggest-list" });
    for (const item of items) list.append(suggestion(item.name, item.note, item.exact, item));
    const body = [node("p", { class: "field-note" }, intro)];
    if (items.length) body.push(list);
    // For a change instead of a steady workout: the workouts made that the plan does not lay out itself.
    const extras = steady ? offered : [];
    if (extras.length) {
      const extraList = node("ul", { class: "suggest-list" });
      for (const name of extras) extraList.append(suggestion(name, "", false));
      body.push(node("p", { class: "field-label" }, t("suggestExtras")), extraList);
    }
    if (steady && leftOut) body.push(node("p", { class: "field-note" }, t("suggestExtrasHeld")));
    if (!steady && !items.some((item) => item.exact)) body.push(node("p", { class: "field-note" }, t(type === "intervals" ? "suggestNoIntervals" : "suggestNoTest", { repeats: plan.intervals.repeats, minutes: plan.intervals.minutes })));
    if (!steady) body.push(node("a", { href: "https://creator.kinomap.com/workout", target: "_blank", rel: "noopener", class: "suggest-creator" }, t("suggestCreator")));
    const actions = node("div", { class: "dialog-actions" });
    const close = node("button", { type: "button", class: "outline-button" }, t("close"));
    close.addEventListener("click", () => dialog.close());
    actions.append(node("span", { class: "dialog-spacer" }), close);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.append(head, ...body, actions);
    document.body.append(dialog);
    dialog.showModal();
  });
  return button;
}

// After a 20-minute FTP test newer than the FTP typed: its result, to take as the FTP or turn down.
function ftpTestCard(sport, entries, settings, onOpen) {
  const typedFrom = lastFtpTyped(settings, sport);
  const tests = entries.filter((entry) => workoutFromName(entry.name ?? "").kind === "ftpTest")
    .map((entry) => ({ entry, day: dayKey(entry.startMs, zone), best20: bestAverage(entry, "power", 1200) }));
  const result = ftpFromTest(tests, typedFrom);
  if (!result) return null;
  const key = `ftptest-${sport}-${result.day}`;
  if (dismissed().has(key)) return null;
  const entry = tests.find((test) => test.day === result.day)?.entry;
  const card = node("section", { class: "card training-ftp-test" });
  const current = currentFtp(settings, sport);
  card.append(
    node("span", { class: "field-label" }, t("ftpTestTitle", { date: dayFormat(result.day, { day: "numeric", month: "numeric" }) })),
    node("p", { class: "training-ftp-result" }, t("ftpTestResult", { best: result.best20, ftp: result.ftp })),
    node("p", { class: "field-note" }, current ? t("ftpTestBefore", { ftp: current, change: `${result.ftp >= current ? "+" : ""}${result.ftp - current}` }) : t("ftpTestFirst")),
  );
  const actions = node("div", { class: "fitness-suggestion-actions" });
  const open = node("button", { type: "button", class: "link-button" }, t("suggestOpen"));
  open.addEventListener("click", () => onOpen(entry));
  const ignore = node("button", { type: "button", class: "outline-button" }, t("suggestIgnore"));
  ignore.addEventListener("click", () => {
    dismiss(key);
    render();
  });
  const save = node("button", { type: "button", class: "export-button" }, t("ftpTestSave"));
  save.addEventListener("click", () => {
    addFtpRecord(sport, { from: result.day, ftp: result.ftp });
    settingsChanged();
  });
  actions.append(open, ignore, save);
  card.append(actions);
  return card;
}

// An extra for a change in place of the day's workout, now and then: the technique drill on a usual day, the
// progression on a longer one in even weeks, the pyramid on an interval day in odd weeks.
function extraFor(kinomap, item) {
  if (!kinomap) return null;
  const week = weekNumber(item.day);
  if (item.type === "usual") return kinomap.technique;
  if (item.type === "long" && week % 2 === 0) return kinomap.progression;
  if (item.type === "intervals" && week % 2 === 1) return kinomap.pyramid;
  return null;
}

// What to ride today, large: today's planned workout, or with today done or free the next one; the least workout
// under it, and a warning when the last workouts felt harder than usual.
function todayCard(result, scored, fatigue, entries, settings) {
  const card = node("section", { class: "card training-today" });
  const now = todayKey(zone);
  const excused = excuses();
  // Today excused: the reason, and the next day not excused instead of today's workout.
  const item = excused[now] ? null : result.checklist.find((entry) => entry.day === now);
  const done = item?.status === "done";
  const next = result.checklist.find((entry) => entry.status === "planned" && entry.day > now && !excused[entry.day]) ?? result.days.find((entry) => entry.day > now && !excused[entry.day]);
  const showing = item?.status === "planned" ? item : next;
  const head = node("div", { class: "panel-title-row" });
  const dayLabel = (day) => dayFormat(day, { weekday: "long", day: "numeric", month: "numeric" });
  // With today ridden the card stays on today; the next workout is only named under it.
  const onToday = item?.status === "planned" || done;
  head.append(node("span", { class: "field-label" }, t(onToday ? "trainingToday" : "trainingNext", { day: onToday ? dayLabel(now) : showing ? dayLabel(showing.day) : "" })));
  card.append(head);
  // The day's workout on the left; beside it on a wide screen (under it on a phone) what goes with it: the warm-up,
  // strength work and the least to ride, each under a small heading.
  const main = node("div", { class: "training-today-main" });
  const side = node("div", { class: "training-today-side" });
  const extra = (title, ...content) => {
    const part = node("div", { class: "training-today-extra" });
    part.append(node("span", { class: "training-today-extra-title" }, title), ...content);
    side.append(part);
  };
  if (excused[now]) main.append(node("p", { class: "training-today-done is-excused" }, t("trainingTodayExcused", { reason: excuseText(excused[now]) })));
  // A game outside the app today: asked whether it is on, then only said, with a way to change it.
  const gameToday = item?.status === "game";
  for (const { id, name } of gameToday ? result.plan.games.on[now].filter((game) => !game.off && !result.plan.others.some((item) => item.day === now && item.sport === game.id)) : []) {
    const going = gameAnswer(now, id) === "go";
    const box = node("div", { class: "training-game" });
    const answer = (label, value, style = "outline-button") => {
      const button = node("button", { type: "button", class: style }, t(label));
      button.addEventListener("click", () => answerGame(now, now, value, [id]));
      return button;
    };
    box.append(node("span", {}, t(going ? "gameToday" : "gameAsk", { name })), ...(going ? [answer("gameNotGoing", "skip", "link-button")] : [answer("gameGoing", "go"), answer("gameNotGoing", "skip")]));
    main.append(box);
  }
  if (done) {
    const line = node("p", { class: "training-today-done" }, t("trainingTodayDone"));
    for (const scoredItem of scored.filter((entry) => entry.day === now)) {
      if (scoredItem.result) line.append(" ", scoreBadge(scoredItem.result.score));
      const open = node("button", { type: "button", class: "link-button" }, t("suggestOpen"));
      open.addEventListener("click", () => openActivity(scoredItem.entry));
      line.append(" ", open);
    }
    main.append(line);
  }
  if (showing && done) {
    // Tomorrow's (or the next) workout in short; its warm-up and the rest show on its day.
    const later = node("div", { class: "training-today-later" });
    later.append(
      node("span", { class: "training-today-extra-title" }, t("trainingNext", { day: dayLabel(showing.day) })),
      node("strong", {}, t(`scorePlanned_${showing.type}`)),
      node("p", { class: "field-note" }, plannedText(result.plan, result.sport, showing.type)),
    );
    main.append(later);
  } else if (showing) {
    // In short with its course and the guidance in rows, as the week's plan shows it; the others in words.
    const guide = plannedGuide(result.plan, result.sport, showing.type);
    const steps = plannedSteps(result.plan, result.sport, showing.type);
    const short = guide ? plannedShort(result.plan, showing.type) : null;
    const heading = node("strong", { class: "training-today-title" });
    heading.append(short ? plannedName(result.plan, result.sport, showing.type, short) : t(`scorePlanned_${showing.type}`));
    main.append(heading);
    if (steps?.length) main.append(workoutProfile(steps));
    main.append(guide ?? node("p", { class: "training-today-text" }, plannedText(result.plan, result.sport, showing.type, { detail: true })));
    const alternative = extraFor(result.plan.kinomap, showing);
    if (alternative) main.append(node("p", { class: "field-note" }, t("trainingAlternative", { name: alternative })));
    const suggestions = showing.type === "usual" || showing.type === "long" ? suggestionsButton(result, entries, showing.type) : null;
    if (suggestions) main.append(suggestions);
    // Before a row, a warm-up for the back, shoulders and hips, longer before the hard days.
    if (result.sport === "rowing") extra(t("trainingBefore"), warmupBlock(showing.type, showing.day, now));
    // Then, on the rower, a few minutes of technique drills, the stroke taken apart; kept as a set done today.
    const drills = result.sport === "rowing" ? drillsBlock(now) : null;
    if (drills) extra(t("drillsTitle"), drills);
  } else if (!done) main.append(node("p", { class: "field-note" }, t("trainingTodayFree")));
  // After today's row, its stretching: the set for the last one of the day, or a tick once done.
  const rowed = result.sport === "rowing" ? scored.filter((entry) => entry.day === now).map((entry) => entry.entry).sort((a, b) => a.startMs - b.startMs).at(-1) : null;
  if (rowed) extra(t("trainingAfter"), stretchBlock(rowed, settings));
  if (fatigue) main.append(node("p", { class: "training-warning" }, t("trainingFatigue", { rpe: fatigue.rpe ?? "—", usual: fatigue.usualRpe ?? "—", minutes: result.plan.minimal?.minutes ?? 10 })));
  // Strength work twice a week on an easy day (or one without a workout), for the muscles rowing leaves out; none
  // while ill or injured, nor in the first half of the way back after it.
  const back = result.plan.comeback;
  const unwellToday = healthReasons.has(excused[now]?.reason);
  const strength = gameToday || unwellToday || (back && back.day <= back.easyDays / 2) ? null : strengthBlock(now, { type: item?.status === "planned" && !excused[now] ? item.type : null, taper: result.plan.taper ?? null });
  if (strength) extra(t("exercisesStrength"), strength);
  // A set on the mat any day: mobility, flexibility or yin, and what of it was done today.
  extra(t("routineTitle"), routineBlock(now, { recovery: excused[now]?.reason === "illness" ? { reason: "ill", minutes: 10 } : unwellToday ? null : recoveryNeed(loadHistory(entries, settings, zone, now), now, feelLog()[now] || null) }));
  if (result.plan.minimal && showing && !done && !showing.type.startsWith("ftpTest")) {
    const minimal = result.plan.kinomap?.minimal;
    // Under the day's ride, as the least of it, rather than among the extras beside.
    const least = node("div", { class: "training-today-extra training-today-least" });
    least.append(node("span", { class: "training-today-extra-title" }, t("trainingLeast")), node("p", { class: "field-note" }, t("planMinimalShort", { minutes: result.plan.minimal.minutes }) + (minimal ? ` ${t("planKinomap", { name: minimal })}.` : "")));
    main.append(least);
  }
  const body = node("div", { class: `training-today-body${side.children.length ? "" : " is-single"}` });
  body.append(main, ...(side.children.length ? [side] : []));
  card.append(body);
  return card;
}


// The weeks ahead as the plan would go: the longer workouts' time, the intervals, the lighter weeks and FTP tests.
function outlookCard(plan) {
  const card = node("section", { class: "card training-outlook" });
  card.append(node("span", { class: "field-label" }, t("trainingOutlook")));
  const table = node("table", { class: "laps-table training-weeks card-table" });
  const headRow = node("tr");
  const drives = plan.outlook.some((week) => week.drive);
  headRow.append(...["trainingWeek", "trainingLong", "trainingIntervals", ...(drives ? ["trainingDrive"] : []), "trainingOutlookNote"].map((key) => node("th", {}, t(key))));
  table.append(node("thead"), node("tbody"));
  table.tHead.append(headRow);
  plan.outlook.forEach((week, index) => {
    const row = node("tr", { class: index === 0 ? "is-current" : "" });
    const notes = [
      ...(week.goal ? [t("trainingOutlookGoal", { day: dayFormat(week.goal, { weekday: "short", day: "numeric", month: "numeric" }) })] : []),
      ...(week.taper ? [t(`trainingOutlookTaper_${week.taper}`)] : []),
      ...(week.ftpTest ? [t("trainingOutlookTest")] : []),
      ...(week.lighter ? [t("trainingOutlookLighter")] : []),
    ];
    row.append(
      node("td", {}, `${index === 0 ? t("planThisWeek") : weekNumber(week.monday)} · ${dayFormat(week.monday, { day: "numeric", month: "numeric" })}`),
      node("td", {}, `${week.longCount > 1 ? `${week.longCount} × ` : ""}${week.longMinutes} min`),
      node("td", {}, String(week.intervals)),
      ...(drives ? [node("td", {}, String(week.drive))] : []),
      node("td", {}, notes.join(" · ")),
    );
    table.tBodies[0].append(row);
  });
  labelCells(table);
  card.append(table, infoHint(t("trainingOutlookInfo")));
  return card;
}

// A small chart: bars or points over time with an optional dashed line (a target or a trend), values labelled.
// items: [{ label, value, kind: "bar" | "point" }]; line: [from, to] values at the first and last item, or null.
function smallChart(items, { line = null, unit = "" } = {}) {
  const width = 320;
  const height = 120;
  const bottom = 16;
  const values = items.map((item) => item.value).filter((value) => value > 0).concat(line ?? []);
  const top = Math.max(...values, 1) * 1.15;
  const low = items.some((item) => item.kind === "point") ? Math.min(...values) * 0.85 : 0;
  const yFor = (value) => height - bottom - ((value - low) / (top - low)) * (height - bottom - 12);
  const slot = width / Math.max(1, items.length);
  const xFor = (index) => index * slot + slot / 2;
  const svg = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, class: "training-chart", role: "img" });
  if (line) svg.append(svgNode("line", { x1: xFor(0), x2: xFor(items.length - 1), y1: yFor(line[0]), y2: yFor(line[1]), class: "training-chart-line" }));
  items.forEach((item, index) => {
    if (item.value > 0) {
      if (item.kind === "bar") svg.append(svgNode("rect", { x: xFor(index) - slot * 0.3, y: yFor(item.value), width: slot * 0.6, height: yFor(low) - yFor(item.value), rx: 3, class: "training-chart-bar" }));
      else svg.append(svgNode("circle", { cx: xFor(index), cy: yFor(item.value), r: 3.5, class: "training-chart-point" }));
      svg.append(svgNode("text", { x: xFor(index), y: yFor(item.value) - 6, class: "training-chart-value" }, `${Math.round(item.value)}${unit}`));
    }
    if (item.label) svg.append(svgNode("text", { x: xFor(index), y: height - 3, class: "training-chart-label" }, item.label));
  });
  return svg;
}

// How the fitness moves: the power at a zone 2 heart rate, the longest workout of each week against the target,
// and the FTP over time.
function progressCard(sport, entries, plan, settings) {
  const card = node("section", { class: "card training-progress" });
  card.append(node("span", { class: "field-label" }, t("trainingProgress")));
  const grid = node("div", { class: "training-progress-grid" });
  const figure = (title, note, chart) => {
    const box = node("div", { class: "training-figure" });
    box.append(node("strong", {}, title), chart ?? node("p", { class: "field-note" }, t("trainingProgressFew")), node("span", { class: "field-note" }, note));
    return box;
  };
  // Power in zone 2: the last 12 steady workouts' points, the trend through all of the last four months dashed.
  const heart = plan.steadyHeartRate;
  const points = entries.filter((entry) => workoutKind(entry) === "steady" && entry.startMs > Date.now() - 120 * dayMs)
    .map((entry) => ({ day: dayKey(entry.startMs, zone), watts: zoneTwoWatts(entry, heart) })).filter((point) => point.watts);
  const trend = zoneTwoTrend(points);
  const shown = trend.points.slice(-12);
  const dayNumber = (key) => noon(key) / dayMs;
  let line = null;
  if (trend.perFourWeeks != null && shown.length > 1) {
    // Through the shown points' mean, at the trend's slope, from the first shown to the last.
    const slope = trend.perFourWeeks / 28;
    const mean = shown.reduce((sum, point) => sum + point.watts, 0) / shown.length;
    const middle = shown.reduce((sum, point) => sum + dayNumber(point.day), 0) / shown.length;
    line = [mean + slope * (dayNumber(shown[0].day) - middle), mean + slope * (dayNumber(shown.at(-1).day) - middle)];
  }
  const trendNote = trend.perFourWeeks == null ? "" : t("trainingZoneTwoTrend", { watts: `${trend.perFourWeeks > 0 ? "+" : ""}${displayNumber(trend.perFourWeeks, 1)}` });
  const label = (point, index) => (index === 0 || index === shown.length - 1 ? dayFormat(point.day, { day: "numeric", month: "numeric" }) : "");
  grid.append(figure(t("trainingZoneTwo"), trendNote, shown.length >= 2 ? smallChart(shown.map((point, index) => ({ label: label(point, index), value: point.watts, kind: "point" })), { line }) : null));
  // The longest workout of each week, the target dashed.
  const workouts = entries.map((entry) => ({ day: dayKey(entry.startMs, zone), minutes: (entry.summary?.timerSeconds ?? 0) / 60, kind: workoutKind(entry) }));
  const longest = longestMinutesByWeek(workouts, todayKey(zone), 8);
  const target = settings.sports[sport]?.plan?.longTargetMinutes ?? null;
  grid.append(figure(t("trainingLongest"), target ? t("trainingLongestTarget", { minutes: target }) : t("trainingLongestNote"),
    smallChart(longest.map((week, index) => ({ label: index === longest.length - 1 ? t("planThisWeek") : String(weekNumber(week.monday)), value: week.minutes, kind: "bar" })), { line: target ? [target, target] : null })));
  // The FTP in force at the end of each of the last six months, typed or estimated.
  const months = Array.from({ length: 6 }, (_, index) => {
    const start = new Date();
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() - 5 + index);
    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 1);
    return { label: start.toLocaleDateString(locale(), { month: "short", timeZone: "UTC" }), ms: Math.min(Date.now(), end.getTime() - 1) };
  });
  const ftps = months.map((month) => ({ label: month.label, value: ftpOn(settings, sport, month.ms) ?? 0, kind: "point" }));
  const typed = ftpSourceOn(settings, sport, Date.now())?.method === "manual";
  grid.append(figure(t("trainingFtp"), t(typed ? "trainingFtpTyped" : "trainingFtpEstimated"), ftps.some((item) => item.value > 0) ? smallChart(ftps, { unit: " W" }) : null));
  card.append(grid, infoHint([t("trainingZoneTwoNote"), t("trainingLongestNote")].join("\n")));
  return card;
}

function render() {
  const content = byId("trainingContent");
  const settings = settingsFor(view.entries);
  const sports = sportsWithTraining(settings);
  const select = byId("trainingSport");
  if (!sports.includes(view.sport)) view.sport = sports[0] ?? null;
  select.replaceChildren(...sports.map((sport) => new Option(sportLabel(sport), sport, false, sport === view.sport)));
  select.hidden = sports.length < 2;
  if (!view.sport) {
    const empty = node("section", { class: "card" });
    const link = node("button", { type: "button", class: "link-button" }, t("trainingSetUp"));
    link.addEventListener("click", () => openSettings(undefined, "plan"));
    empty.append(node("p", { class: "field-note" }, t("trainingEmpty")), link);
    content.replaceChildren(empty);
    return;
  }
  const sport = view.sport;
  const result = trainingPlan(view.entries, sport);
  const plan = result?.plan ?? null;
  const log = planLog(sport);
  const scored = view.entries.filter((entry) => entry.sport === sport).map((entry) => ({ entry, day: dayKey(entry.startMs, zone), result: scoreFor(entry, plan, settings) }));
  const workouts = scored.map(({ entry, day, result: item }) => ({ day, minutes: (entry.summary?.timerSeconds ?? 0) / 60, kind: workoutKind(entry), ftpTest: item?.as === "ftpTest", drive: workoutFromName(entry.name ?? "").extra === "drive", score: item?.score ?? null, stretched: Boolean(entry.stretched) }));
  const cards = [];
  const fatigue = fatigueByFeel(view.entries.filter((entry) => entry.sport === sport).map((entry) => ({ day: dayKey(entry.startMs, zone), rpe: entry.summary?.workoutRpe ?? null, feel: entry.summary?.workoutFeel ?? null, avgHeartRate: entry.summary?.avgHeartRate ?? null })), todayKey(zone));
  const ftpCard = ftpTestCard(sport, view.entries.filter((entry) => entry.sport === sport), settings, openActivity);
  if (ftpCard) cards.push(ftpCard);
  const last = lastWeek(scored, workouts, log, sport);
  // Between two periods: the last one ended, and when the next one starts.
  const span = planSpan(settings.sports?.[sport]?.plan ?? {}, todayKey(zone));
  if (!result && span.state === "ended") {
    const card = node("section", { class: "card" });
    const open = node("button", { type: "button", class: "link-button" }, t("trainingPlanEndedOpen"));
    open.addEventListener("click", () => openSettings(sport, "plan"));
    const longDay = (day) => dayFormat(day, { day: "numeric", month: "numeric", year: "numeric" });
    card.append(node("p", {}, t("trainingPlanEnded", { day: longDay(span.period.end) }) + (span.next ? ` ${t("trainingPlanNext", { day: longDay(span.next.start) })}` : "")), open);
    cards.push(card);
  }
  if (result?.checklist.length) cards.push(todayCard(result, scored, fatigue, view.entries.filter((entry) => entry.sport === sport), settings));
  const week = result?.checklist.length ? node("section", { class: "card diary-plan" }) : null;
  if (week) cards.push(week);
  if (plan?.outlook) cards.push(outlookCard(plan));
  cards.push(adherenceCard(sport, workouts, log));
  if (plan) cards.push(progressCard(sport, view.entries.filter((entry) => entry.sport === sport), plan, settings));
  const periods = periodsCard(sport, scored, log, settings);
  if (periods) cards.push(periods);
  cards.push(workoutsCard(sport, scored));
  const settingsLink = node("button", { type: "button", class: "link-button" }, t("trainingEditSettings"));
  settingsLink.addEventListener("click", () => openSettings(sport, "plan"));
  cards.push(settingsLink);
  content.replaceChildren(...cards);
  // Drawn once in the page, as the week's figures measure their column.
  if (week) drawWeek(week, { result, scored, sport, last, log, workouts });
}

// The week's plan card on the week picked: last week as ridden, this one as now, next week as it would be laid out.
function drawWeek(week, { result, scored, sport, last, log, workouts }) {
  const { plan } = result;
  const next = nextWeekPlan(plan, result.workouts, todayKey(zone), result.weekdays, excuses(), swaps(sport));
  const nextResult = { ...result, plan: next.plan, days: next.days, checklist: next.checklist, longest: longestByWeek(result.workouts, addDays(todayKey(zone), 7)) };
  const weeks = [...(last ? ["last"] : []), "this", ...(next.checklist.length ? ["next"] : [])];
  if (!weeks.includes(view.week)) view.week = "this";
  const pick = (shown) => {
    view.week = shown;
    drawWeek(week, { result, scored, sport, last, log, workouts });
  };
  const title = `${t("planTitleShort")} · ${sportLabel(sport)}`;
  const badge = view.week === "last" ? last.badge : view.week === "this" ? weekBadge(log, workouts, lastMondays(todayKey(zone), 1)[0], todayKey(zone)) : null;
  const head = () => weekHead(title, view.week, weeks, pick, badge);
  if (view.week === "last") {
    const side = node("div", { class: "diary-plan-side" });
    const body = node("div", { class: "diary-plan-body" });
    const list = node("div", {});
    list.append(recapLine(scored, log, lastMondays(todayKey(zone), 2)[0]), last.list);
    body.append(list, side);
    week.replaceChildren(head(), body);
    const lastWeekDay = addDays(todayKey(zone), -7);
    drawAtWidth(side, (width) => [weekDistance(kmByKindByWeek(result.workouts, plan, lastWeekDay, 1, log, planStart(sport))[0].parts, width, t("summaryLast")), longestWeeks(longestByWeek(result.workouts, lastWeekDay), width, String(weekNumber(lastWeekDay))), kindWeeks(kmByKindByWeek(result.workouts, plan, lastWeekDay, 8, log, planStart(sport)), width, String(weekNumber(lastWeekDay)))]);
    return;
  }
  if (view.week === "next") {
    drawPlanCard(week, nextResult, { scores: {}, withNextStep: true, excused: excuses(), onExcuse: (day) => openExcuse(day, render), onSwap: (day) => openSwap(nextResult, day, todayKey(zone), render), swappedWith: (day) => swappedWith(sport, day), onGame: (day, answer, id) => answerGame(day, day, answer, [id]), title, weekTitle: t("summaryNextWeek"), longestLabel: t("weekTab_next").toLowerCase(), longestNote: t("planLongestNoteNext") });
    week.querySelector(".panel-title-row").replaceWith(head());
    week.querySelector(".diary-plan-list").prepend(node("p", { class: "field-note" }, t("weekNextNote")));
    return;
  }
  {
    const byDay = {};
    for (const item of scored) if (item.result) (byDay[item.day] ??= []).push(item.result.score);
    drawPlanCard(week, result, { scores: byDay, withNextStep: true, excused: excuses(), onExcuse: (day) => openExcuse(day, render), onSwap: (day) => openSwap(result, day, todayKey(zone), render), swappedWith: (day) => swappedWith(sport, day), onGame: (day, answer, id) => answerGame(day, day, answer, [id]), doneCell: (day) => daysWorkouts(scored.filter((item) => item.day === day).sort((a, b) => a.entry.startMs - b.entry.startMs).map((item) => item.entry), day, sport), title });
    week.querySelector(".panel-title-row").replaceWith(head());
    // Why the plan holds back this week, under the days.
    const notes = planNotes(plan);
    if (notes.length) {
      const box = node("div", { class: "fitness-next" });
      box.append(...notes);
      week.append(box);
    }
  }
}

export async function showTraining() {
  view.entries = await cleanEntries();
  render();
}

export const rerenderTraining = () => {
  if (!byId("trainingView").hidden) render();
};

export function setupTraining({ onOpen }) {
  openActivity = onOpen;
  byId("trainingSport").addEventListener("change", (event) => {
    view.sport = event.target.value;
    saveDefaults({ training: { sport: view.sport } });
    render();
  });
  window.addEventListener("settings-change", rerenderTraining);
}


// The plan's periods begun so far, newest first: each one's dates, distance, workouts, the days planned and
// ridden, the mean score and the FTP at its start and end, its weeks behind a click. Null without periods.
function periodsCard(sport, scored, log, settings) {
  const today = todayKey(zone);
  const periods = planPeriods(settings.sports?.[sport]?.plan ?? {}).filter((period) => period.start <= today).reverse();
  if (!periods.length) return null;
  const rides = scored.map(({ entry, day, result }) => ({ day, km: (entry.summary?.distance ?? 0) / 1000, score: result?.score ?? null }));
  const short = (day) => dayFormat(day, { day: "numeric", month: "numeric", year: "numeric" });
  const card = node("section", { class: "card plan-periods" });
  card.append(node("h2", { class: "field-label" }, t("trainingPeriods")));
  for (const period of periods) {
    const sum = periodSummary(period, rides, log, today, excuses());
    const ftp = (day) => {
      const value = ftpOn(settings, sport, Date.parse(`${day}T12:00:00`));
      return value ? Math.round(value) : null;
    };
    const [ftpFrom, ftpTo] = [ftp(sum.from), ftp(sum.to)];
    const item = node("details", { class: "plan-period" });
    const head = node("summary", {});
    const title = period.name || t("trainingPeriodUnnamed");
    head.append(
      node("strong", {}, title),
      node("span", { class: "field-note" }, `${short(period.start)} – ${period.end ? short(period.end) : t("trainingPeriodOngoing")}`),
    );
    const facts = node("div", { class: "plan-period-facts" });
    const fact = (label, value) => {
      const box = node("span", {});
      box.append(node("strong", {}, value), node("span", { class: "field-note" }, label));
      return box;
    };
    facts.append(
      fact(t("trainingPeriodKm"), `${displayNumber(sum.km, sum.km % 1 ? 1 : 0)} km`),
      fact(t("trainingPeriodRides"), String(sum.rides)),
      fact(t("trainingPeriodDone"), sum.planned ? `${sum.done}/${sum.planned} · ${Math.round((sum.done / sum.planned) * 100)} %` : "—"),
      fact(t("trainingPeriodScore"), sum.score != null ? String(sum.score) : "—"),
      fact("FTP", ftpFrom || ftpTo ? `${ftpFrom ?? "—"} → ${ftpTo ?? "—"} W` : "—"),
    );
    head.append(facts);
    item.append(head);
    const table = node("table", { class: "laps-table plan-period-weeks" });
    const headRow = node("tr", {});
    for (const label of [t("trainingPeriodWeek"), "km", t("trainingPeriodRides"), t("trainingPeriodScore")]) headRow.append(node("th", {}, label));
    const body = node("tbody", {});
    for (const week of sum.weeks) {
      const row = node("tr", {});
      row.append(
        node("td", {}, `${weekNumber(week.monday)} · ${dayFormat(week.monday, { day: "numeric", month: "numeric" })}`),
        node("td", {}, displayNumber(week.km, week.km % 1 ? 1 : 0)),
        node("td", {}, String(week.rides)),
        node("td", {}, week.score != null ? String(week.score) : "—"),
      );
      body.append(row);
    }
    const thead = node("thead", {});
    thead.append(headRow);
    table.append(thead, body);
    item.append(sum.weeks.length ? table : node("p", { class: "field-note" }, t("trainingPeriodNoRides")));
    card.append(item);
  }
  return card;
}
