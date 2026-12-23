// The activity detail: everything known about one activity, read only, opened from the calendar, the library and
// wherever else an activity is clicked. Comparing it and editing it are a button away.
import { routeVideo } from "../kinomap-videos.js";
import { kinomapActivityLink, kinomapVideoLink } from "../training.js";
import { routeVideos } from "./settings.js";
import { cadenceUnit, metricLabel, metricText, paceText, signedText, valueText } from "./units.js";
import { element, svgNode } from "./dom.js";
import { confirmDialog } from "./confirm.js";
import { excuses, excuseText, openExcuse } from "./excuse.js";
import { hoverTip } from "./info.js";
import { saveDefaults, savedDefaults, settingsChanged } from "./preferences.js";
import { bestAverage, bestTime, effortDistances, lapValue, paceFrom, series, downsample, workoutKind } from "../analysis.js";
import { deleteEntry, listEntries, saveEntries } from "../library.js";
import { sameWorkoutHistory } from "../same-workout.js";
import { withoutHeartRate, activityLoad, aerobicEffect, benefitGroup, decoupling, formState, forSport, loadHistory, primaryBenefit, workKilojoules } from "../fitness.js";
import { hrvDays, hrvOn } from "../hrv.js";
import { powerPerStroke } from "../technique.js";
import { shortSleepHours, sleepDebtOn } from "../sleep.js";
import { bodyHistory } from "./settings.js";
import { addDays, dayKey, dayMs, mondayOf } from "../dates.js";
import { hasTraining, planLog, scoreFor, steadyTargets } from "./score.js";
import { scoreBadge, sleepText } from "./diary.js";
import { trainingPlan, zoneGroups } from "./fitness.js";
import { partsList, partsText } from "./training.js";
import { showToast } from "./toast.js";
import { byId, displayNumber, formatDuration, locale, shortDay, sportLabel, state, t, zone } from "./context.js";
import { kindLabel } from "./library.js";
import { perKgText, settingsFor } from "./settings.js";
import { sessionLines, stretchBlock } from "./recovery.js";
import { afterWorkout, exercises as stretchCatalogue, stretchStillOpen } from "../recovery.js";

// The day stretching after a row came into the app.
const stretchingSince = "2026-11-18";
const dialog = byId("activityDialog");
const view = { entry: null, entries: [] };
let onCompare = () => {};
let onEdit = () => {};

const longDate = (ms) => new Intl.DateTimeFormat(locale(), {
  timeZone: zone, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
}).format(new Date(ms));


// The metrics the activity has data for, in the order the chart offers them.
const metricsOf = (entry) => ["power", "pace", "heartRate", "cadence", "stroke", "push"].filter((metric) => {
  const has = (field) => (entry.records?.[field] ?? []).some((value) => Number.isFinite(value) && value > 0);
  // The stroke's length from the speed and the stroke rate, rowing only.
  if (metric === "stroke") return entry.sport === "rowing" && has("speed") && has("cadence");
  // The power per stroke from the power and the stroke rate, rowing only.
  if (metric === "push") return entry.sport === "rowing" && has("power") && has("cadence");
  return has({ power: "power", pace: "speed", heartRate: "heartRate", cadence: "cadence" }[metric]);
});

// The benefit with its group in brackets, unless its name says the group already ("Anaerobic capacity", not "… (Anaerobic)").
export function benefitText(benefit) {
  const name = t(`benefit_${benefit}`);
  const group = t(`benefitGroup_${benefitGroup[benefit]}`);
  return name.toLowerCase().includes(group.toLowerCase()) ? name : `${name} (${group})`;
}

function tiles(entry, settings) {
  const { summary, sport } = entry;
  const max = forSport(settings, sport, entry.startMs).maxHeartRate;
  // The heart rate shown as recorded; the benefit and the load without it when it was read wrong.
  const counted = entry.heartRateBad ? withoutHeartRate(entry) : entry;
  const benefit = primaryBenefit(counted, settings);
  const effect = aerobicEffect(counted, settings);
  const feelFaces = { 0: "😫", 25: "🙁", 50: "😐", 75: "🙂", 100: "😄" };
  // Average and maximum together, "86 / 121 W": either alone when the other is missing.
  const pair = (low, high, suffix, digits = 0) => {
    const values = [low, high].filter(Number.isFinite);
    return values.length ? `${values.map((value) => displayNumber(value, digits)).join(" / ")} ${suffix}` : null;
  };
  const kg = [summary.avgPower, summary.maxPower].filter(Number.isFinite).map((watts) => perKgText(watts, entry.startMs).replace(" W/kg", "")).filter(Boolean);
  const feel = summary.workoutFeel != null ? `${feelFaces[summary.workoutFeel] ?? ""} ${t(`feel${summary.workoutFeel}`)}`.trim() : null;
  const effort = summary.workoutRpe ? `${summary.workoutRpe} – ${t(`rpe${summary.workoutRpe}`)}` : null;
  // Pairs that belong together share a tile, the second value small under the first, so the numbers fit two rows.
  const list = [
    [t("feel"), feel ?? effort, feel && effort ? `${t("rpe")}: ${effort}` : null],
    [t("lapTime"), formatDuration(summary.timerSeconds)],
    [t("lapDistanceColumn"), summary.distance > 0 ? valueText(summary.distance / 1000, "km", 2) : null],
    [metricLabel("pace", sport), paceText(paceFrom(summary.timerSeconds > 0 ? summary.distance / summary.timerSeconds : null, sport), sport)],
    [t("activityPower"), pair(summary.avgPower, summary.maxPower, "W"), kg.length ? `${kg.join(" / ")} W/kg` : null],
    [t("activityHeart"), pair(summary.avgHeartRate, summary.maxHeartRate, "bpm"),
      max > 0 ? pair(...[summary.avgHeartRate, summary.maxHeartRate].map((value) => (Number.isFinite(value) ? (value / max) * 100 : null)), "% max") : null],
    [t("compareAvgCadence"), valueText(summary.avgCadence, cadenceUnit(sport))],
    [t("activityStroke"), strokeLength(entry) ? `${displayNumber(strokeLength(entry), 2)} m` : null,
      strokeLength(entry) && powerPerStroke(summary.avgPower, summary.avgCadence) != null ? `${displayNumber(powerPerStroke(summary.avgPower, summary.avgCadence), 1)} ${t("lapPowerPerStroke")}` : null],
    [t("compareCalories"), valueText(summary.calories, "kcal")],
    [t("compareWork"), valueText(workKilojoules(entry), "kJ")],
    [t("activityLoad"), loadText(counted, settings)],
    [t("compareBenefit"), benefit ? t(`benefit_${benefit.benefit}`) : effect ? `TE ${displayNumber(effect.value, 1)}` : null,
      // The group only when the name does not say it already (benefitText adds it in brackets then).
      [benefit && benefitText(benefit.benefit) !== t(`benefit_${benefit.benefit}`) ? t(`benefitGroup_${benefitGroup[benefit.benefit]}`) : null,
        benefit && effect ? `TE ${displayNumber(effect.value, 1)} ${t(`teLevel_${effect.level}`)}` : null].filter(Boolean).join(" · ") || null],
  ];
  const box = element("div", "diary-tiles activity-tiles");
  box.append(...list.filter(([, value]) => value).map(([label, value, sub]) => {
    const tile = element("div", "diary-tile");
    tile.append(element("span", "diary-tile-label", label), element("span", "diary-tile-value", value));
    if (sub) tile.append(element("span", "diary-tile-change activity-tile-sub", sub));
    return tile;
  }));
  // The day's plan and how it was kept, a wide tile at the end.
  const planned = planTile(entry.heartRateBad ? withoutHeartRate(entry) : entry, settings);
  if (planned) box.append(planned);
  return box;
}

// The metrics picked for the chart, at most two, each on a scale of its own,
// and whether a dashed line marks each one's average: both remembered.
const pickedMetrics = (metrics) => {
  const saved = (savedDefaults().activityMetrics ?? []).filter((metric) => metrics.includes(metric)).slice(-2);
  return saved.length ? saved : metrics.slice(0, 1);
};

// Where the warm-up ends: after the laps marked as warm-up when there are any, else after the first 3 minutes
// (as the time in the plan's band counts it); none for a workout too short to have one.
function warmupEnd(entry) {
  const end = entry.records.seconds.at(-1) || 0;
  const laps = entry.laps ?? [];
  const last = laps.findLastIndex((lap) => lap.intensity === "warmup");
  if (last >= 0 && laps[last + 1]) return Math.min(end, (laps[last + 1].startMs - entry.startMs) / 1000);
  return end > 360 ? 180 : 0;
}

// The average the dashed line marks: the pace from the distance over the time, the heart rate after the first
// 3 minutes (as the time in the plan's band is), the others over the whole workout.
function averageOf(entry, metric) {
  if (metric === "stroke") return strokeLength(entry);
  if (metric === "push") return powerPerStroke(entry.summary.avgPower, entry.summary.avgCadence);
  if (metric === "pace") return paceFrom(entry.summary.timerSeconds > 0 ? entry.summary.distance / entry.summary.timerSeconds : null, entry.sport);
  const end = entry.records.seconds.at(-1) || 0;
  const from = metric === "heartRate" && end > 360 ? 180 : 0;
  const values = series(entry, metric, { axis: "time" }).filter((point) => point.x >= from && Number.isFinite(point.y) && (metric !== "heartRate" || point.y > 0)).map((point) => point.y);
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

// One line over time, the laps' intensities shaded behind it, and what a steady workout was given to hold: a band
// for a range, a dashed line for the power to start at, with the time kept in the range under the chart.
// A second metric joins it on a scale of its own on the right, so power and heart rate are read against each other.
function chart(entry, targets = null) {
  const metrics = metricsOf(entry);
  if (!metrics.length || !(entry.records?.seconds?.length > 1)) return null;
  const picked = pickedMetrics(metrics);
  const average = Boolean(savedDefaults().activityAverage);
  const card = element("section", "card activity-chart-card");
  const redraw = () => card.replaceWith(chart(entry, targets) ?? element("div"));
  const head = element("div", "panel-title-row");
  const chips = element("div", "fitness-body-chips activity-chart-chips");
  chips.setAttribute("role", "group");
  chips.append(...metrics.map((metric, index) => {
    const on = picked.includes(metric);
    const chip = element("button", "fitness-body-chip");
    chip.type = "button";
    chip.setAttribute("aria-pressed", String(on));
    const swatch = element("span", "fitness-swatch");
    swatch.style.background = `var(--compare-${index + 1})`;
    chip.append(swatch, element("span", "", metricLabel(metric, entry.sport)));
    // A third metric takes the place of the one picked longest ago; the last one stays.
    chip.addEventListener("click", () => {
      const next = on ? picked.filter((key) => key !== metric) : [...picked, metric].slice(-2);
      if (!next.length) return;
      saveDefaults({ activityMetrics: next });
      redraw();
    });
    return chip;
  }));
  const averageChip = element("button", "fitness-body-chip activity-chart-average", t("activityAverage"));
  averageChip.type = "button";
  averageChip.setAttribute("aria-pressed", String(average));
  hoverTip(averageChip, t("activityAverageTip"));
  averageChip.addEventListener("click", () => {
    saveDefaults({ activityAverage: !average });
    redraw();
  });
  chips.append(averageChip);
  // Leaving the warm-up out (by default), so the climb at the start does not take the scale and the steady part fills the chart.
  const warmup = warmupEnd(entry);
  const skip = warmup > 0 && savedDefaults().activitySkipWarmup !== false;
  if (warmup > 0) {
    const skipChip = element("button", "fitness-body-chip", t("activitySkipWarmup"));
    skipChip.type = "button";
    skipChip.setAttribute("aria-pressed", String(skip));
    hoverTip(skipChip, t("activitySkipWarmupTip"));
    skipChip.addEventListener("click", () => {
      saveDefaults({ activitySkipWarmup: !skip });
      redraw();
    });
    chips.append(skipChip);
  }
  head.append(element("span", "field-label", t("activityCourse")));
  const end = entry.records.seconds.at(-1) || 1;
  const start = skip ? warmup : 0;
  const two = picked.length > 1;
  const width = 800;
  const height = 220;
  const pad = { left: 52, right: two ? 52 : 8, top: 16, bottom: 22 };
  const x = (second) => pad.left + ((second - start) / (end - start)) * (width - pad.left - pad.right);
  const smooth = (metric) => downsample(series(entry, metric, { axis: "time", smoothSeconds: 10 }).filter((point) => point.x >= start && Number.isFinite(point.y)), 600);
  const svg = svgNode("svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("class", "activity-chart");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", picked.map((metric) => metricLabel(metric, entry.sport)).join(", "));
  const add = (tag, attributes, text) => svg.appendChild(svgNode(tag, attributes, text));
  const back = svgNode("g");
  const grid = svgNode("g");
  const lines = svgNode("g");
  svg.append(back, grid, lines);
  const into = (group, tag, attributes, text) => group.appendChild(svgNode(tag, attributes, text));
  // Interval laps as the converter's chart shows them: a band along the top coloured by the lap's type
  // and a dashed line where each one starts. A steady row's distance laps are left out.
  const laps = entry.laps ?? [];
  if (laps.length >= 2 && (entry.intervalLaps || laps.some((lap) => lap.intensity && lap.intensity !== "active"))) {
    laps.forEach((lap, index) => {
      const from = Math.max(start, (lap.startMs - entry.startMs) / 1000);
      const to = Math.min(end, laps[index + 1] ? (laps[index + 1].startMs - entry.startMs) / 1000 : end);
      if (!(to > from)) return;
      const type = lap.intensity ?? "active";
      const cut = from > (lap.startMs - entry.startMs) / 1000;
      into(back, "rect", { x: x(from) + (index ? 1 : 0), y: 2, width: Math.max(1, x(to) - x(from) - (index ? 1 : 0)), height: 5, class: `activity-chart-band is-${type}` });
      if (index && !cut) into(back, "line", { x1: x(from), x2: x(from), y1: 8, y2: height - pad.bottom, class: `activity-chart-split is-${type}` });
    });
  }
  // Each metric with its own scale, as the body chart has them: the first on the left with the grid, the second on
  // the right, the labels in the line's colour.
  // The cap's names, drawn over the lines once they are all in.
  const capLabels = [];
  const layers = picked.map((metric, index) => {
    const points = smooth(metric);
    if (points.length < 2) return null;
    const color = `var(--compare-${metrics.indexOf(metric) + 1})`;
    const right = index === 1;
    const target = targets?.[metric] ?? null;
    const mean = average ? averageOf(entry, metric) : null;
    // Alone, the target stays in view even where the workout kept away from it. Two metrics are each centred on
    // their average with the same room either side, so the lines lie over each other and their swings compare;
    // the target is then cut at the chart's edge.
    const bounds = !target || two ? [] : target.range ?? (target.value != null ? [target.value, target.value] : [target.cap].filter(Number.isFinite));
    const ys = points.map((point) => point.y);
    let low = Math.min(...ys, ...bounds);
    let high = Math.max(...ys, ...bounds);
    if (two) {
      const centre = ys.reduce((sum, value) => sum + value, 0) / ys.length;
      const half = Math.max(high - centre, centre - low);
      low = centre - half;
      high = centre + half;
    }
    if (high === low) high = low + 1;
    const span = high - low;
    low -= span * 0.05;
    high += span * 0.05;
    const inverted = metric === "pace" && entry.sport !== "cycling";
    const y = (value) => {
      const share = (value - low) / (high - low);
      return pad.top + (inverted ? share : 1 - share) * (height - pad.top - pad.bottom);
    };
    // Round values on the axis (1, 2 or 5 times a power of ten apart), so a label sits where its number is.
    const rough = (high - low) / 4;
    const power = 10 ** Math.floor(Math.log10(rough));
    const tick = [1, 2, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rough);
    // The average's value goes on the axis at its line, in place of a round value too near it.
    const meanY = Number.isFinite(mean) ? y(mean) : null;
    for (let value = Math.ceil(low / tick) * tick; value <= high; value += tick) {
      if (!right) into(grid, "line", { x1: pad.left, x2: width - pad.right, y1: y(value), y2: y(value), class: "activity-chart-grid" });
      if (meanY != null && Math.abs(y(value) - meanY) < 14) continue;
      into(grid, "text", { x: right ? width - pad.right + 6 : pad.left - 6, y: y(value) + 4, class: "activity-chart-label", "text-anchor": right ? "start" : "end", ...(two ? { style: `fill: ${color}` } : {}) },
        inverted ? formatDuration(value) : displayNumber(Math.abs(value) < tick / 1000 ? 0 : value, tick < 1 ? 1 : 0));
    }
    const inside = (value) => Math.min(height - pad.bottom, Math.max(pad.top, value));
    // The stretches over the heart rate cap, shaded above it only, so the band below stays clear. Taken from the line
    // as drawn (smoothed), so the shading lies just where the line is over the band.
    const capY = Number.isFinite(target?.cap) ? inside(y(target.cap)) : height - pad.bottom;
    const spans = [];
    if (target?.over) {
      points.forEach((point, at) => {
        if (!(point.y > target.cap)) return;
        const from = at ? (points[at - 1].x + point.x) / 2 : point.x;
        const to = points[at + 1] ? (point.x + points[at + 1].x) / 2 : point.x;
        const last = spans.at(-1);
        if (last && from - last[1] <= 1) last[1] = to;
        else spans.push([from, to]);
      });
    }
    for (const [from, to] of spans) {
      const left = Math.max(pad.left, x(from));
      const right = Math.min(width - pad.right, x(to));
      if (right > left) into(back, "rect", { x: left, width: Math.max(1, right - left), y: pad.top, height: Math.max(0, capY - pad.top), class: "activity-chart-over" });
    }
    if (target?.range) {
      const [from, to] = target.range.map((value) => inside(y(value)));
      if (from !== to) into(back, "rect", { x: pad.left, width: width - pad.left - pad.right, y: Math.min(from, to), height: Math.abs(from - to), class: "activity-chart-target" });
    } else if (target && target.value == null && Number.isFinite(target.cap) && inside(y(target.cap)) === y(target.cap)) {
      // An easy ride without a band: the cap as a line, named at its right end so it is not taken for the average.
      into(back, "line", { x1: pad.left, x2: width - pad.right, y1: y(target.cap), y2: y(target.cap), class: "activity-chart-target-line" });
      capLabels.push([{ x: width - pad.right - 4, y: y(target.cap) - 5, class: "activity-chart-cap-label", "text-anchor": "end" }, t("activityCapLabel", { cap: target.cap })]);
    } else if (target && target.value != null && inside(y(target.value)) === y(target.value)) {
      into(back, "line", { x1: pad.left, x2: width - pad.right, y1: y(target.value), y2: y(target.value), class: "activity-chart-target-line" });
    }
    into(lines, "path", { d: points.map((point, at) => `${at ? "L" : "M"}${x(point.x).toFixed(1)},${y(point.y).toFixed(1)}`).join(""), class: "activity-chart-line", style: `stroke: ${color}` });
    // The average as a dashed line in the line's colour, its value outside the chart on the line's own axis, bold;
    // without the unit, as the axis has none either. The cadence with a decimal, so the value says where its line
    // lies (20,3, not 20).
    if (meanY != null) {
      into(lines, "line", { x1: pad.left, x2: width - pad.right, y1: meanY, y2: meanY, class: "activity-chart-average-line", style: `stroke: ${color}` });
      const digits = { cadence: 1, stroke: 2, push: 1 }[metric] ?? 0;
      const text = inverted ? formatDuration(mean) : displayNumber(mean, digits);
      into(grid, "text", { x: right ? width - pad.right + 6 : pad.left - 6, y: Math.min(height - pad.bottom, Math.max(pad.top + 8, meanY + 4)), class: "activity-chart-average-label", "text-anchor": right ? "start" : "end", style: `fill: ${color}` }, `Ø ${text}`);
    }
    return { metric, points, y, color, target };
  }).filter(Boolean);
  if (!layers.length) return null;
  for (const [attributes, text] of capLabels) add("text", attributes, text);
  const step = end > 3600 ? 900 : end > 1200 ? 300 : 60;
  for (let second = (Math.floor(start / step) + 1) * step; second < end; second += step) {
    add("text", { x: x(second), y: height - 6, class: "activity-chart-label", "text-anchor": "middle" }, formatDuration(second));
  }
  // On hover a guide at the moment, a dot on each line and the app's tooltip with the time and every metric then,
  // the ones shown first; by touch a tap or a sideways drag, kept after the finger lifts until a tap elsewhere.
  const guide = add("line", { y1: pad.top, y2: height - pad.bottom, class: "activity-chart-guide", visibility: "hidden" });
  for (const layer of layers) layer.dot = add("circle", { r: 4, class: "activity-chart-dot", visibility: "hidden", style: `fill: ${layer.color}` });
  const all = [...layers.map((layer) => [layer.metric, layer.points]), ...metrics.filter((metric) => !picked.includes(metric)).map((metric) => [metric, smooth(metric)])];
  const nearest = (list, second) => {
    let lo = 0;
    let hi = list.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].x < second) lo = mid + 1;
      else hi = mid;
    }
    return lo > 0 && second - list[lo - 1].x < list[lo].x - second ? list[lo - 1] : list[lo];
  };
  const figure = element("div", "activity-chart-figure");
  const tooltip = element("div", "diary-tooltip");
  tooltip.setAttribute("role", "tooltip");
  tooltip.hidden = true;
  const hide = () => {
    tooltip.hidden = true;
    guide.setAttribute("visibility", "hidden");
    for (const layer of layers) layer.dot.setAttribute("visibility", "hidden");
  };
  const show = (event) => {
    const box = svg.getBoundingClientRect();
    const second = Math.min(end, Math.max(start, start + ((event.clientX - box.left) / box.width * width - pad.left) / (width - pad.left - pad.right) * (end - start)));
    const moment = nearest(layers[0].points, second).x;
    const at = x(moment);
    guide.setAttribute("x1", at);
    guide.setAttribute("x2", at);
    guide.setAttribute("visibility", "visible");
    for (const layer of layers) {
      const point = nearest(layer.points, second);
      layer.dot.setAttribute("cx", x(point.x));
      layer.dot.setAttribute("cy", layer.y(point.y));
      layer.dot.setAttribute("visibility", "visible");
    }
    const row = (metric, value) => {
      const line = element("div", "diary-tooltip-row");
      // Cadence to a tenth: the line is smoothed, and a rounded 20 could sit just under a band from 20.
      const text = metric === "cadence" ? valueText(value, cadenceUnit(entry.sport), 1) : metricText(value, metric, entry.sport);
      line.append(element("span", "", metricLabel(metric, entry.sport)), element("strong", "", text ?? "—"));
      return line;
    };
    tooltip.replaceChildren(element("div", "diary-tooltip-when", formatDuration(moment)),
      ...all.filter(([, list]) => list.length).map(([metric, list]) => row(metric, nearest(list, second).y)));
    tooltip.hidden = false;
    const left = (at / width) * box.width;
    tooltip.style.left = `${Math.max(8, left + 14 + tooltip.offsetWidth > box.width - 8 ? left - tooltip.offsetWidth - 14 : left + 14)}px`;
    tooltip.style.top = "12px";
  };
  svg.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse") show(event);
  });
  svg.addEventListener("pointermove", show);
  svg.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse") hide();
  });
  const away = (event) => {
    if (!card.isConnected) return document.removeEventListener("pointerdown", away);
    if (event.pointerType !== "mouse" && !svg.contains(event.target)) hide();
  };
  document.addEventListener("pointerdown", away);
  figure.append(svg, tooltip);
  card.append(head, chips, figure);
  for (const layer of layers) {
    if (layer.target) card.append(element("p", "activity-chart-note", (two ? `${metricLabel(layer.metric, entry.sport)}: ` : "") + targetText(layer.target, layer.metric, entry.sport)));
  }
  return card;
}

// The plan's target under the chart: "Plan 128–142 bpm · in it 78 % · below 15 % · above 7 %".
function targetText(target, metric, sport) {
  const { over } = target;
  const overText = over && (over.seconds >= 5
    ? t("activityOverCap", { cap: target.cap, time: formatDuration(over.seconds), first: formatDuration(over.first) })
    : t("activityUnderCap", { cap: target.cap }));
  if (!target.range && target.value == null) return overText;
  if (!target.range) return t("activityTargetStart", { value: metricText(target.value, metric, sport) });
  const range = `${target.range.join("–")} ${metric === "heartRate" ? "bpm" : cadenceUnit(sport)}`;
  const percent = (share) => `${Math.round(share * 100)} %`;
  const { shares } = target;
  return [t("activityTarget", { range }), shares && t("activityTargetShares", { inside: percent(shares.inside), below: percent(shares.below), above: percent(shares.above) }), overText].filter(Boolean).join(" · ");
}

// The metres a stroke carried the boat on average: the distance over the strokes (stroke rate × time). Rowing only.
function strokeLength(entry) {
  const { summary } = entry;
  if (entry.sport !== "rowing" || !(summary.distance > 0) || !(summary.avgCadence > 0) || !(summary.timerSeconds > 0)) return null;
  return summary.distance / ((summary.avgCadence * summary.timerSeconds) / 60);
}

// How the day began, from what Garmin's shortcut (or the diary) gave for it: the HRV with how its week stood, the
// night's sleep with the debt of the week, the resting heart rate against the 30 days before, and the form before
// the day's workouts as the fitness page counts it. Explains a day that went heavy. Null with none of them.
function readinessCard(entry, settings) {
  const day = dayKey(entry.startMs, zone);
  const body = bodyHistory();
  const exact = (list) => (list ?? []).find((record) => !record.deleted && record.from === day && record.value > 0)?.value ?? null;
  const items = [];
  const hrv = exact(body.hrv);
  if (hrv) {
    const standing = hrvOn(hrvDays(body.hrv), day)?.status;
    items.push([t("body_hrv"), `${displayNumber(hrv)} ms`, standing ? t(`hrvStatus_${standing}`) : null, standing === "low" ? "is-worse" : ""]);
  }
  const sleep = exact(body.sleep);
  if (sleep) {
    const debt = sleepDebtOn(body, day);
    items.push([t("body_sleep"), sleepText(sleep), debt ? t("sleepDebt", { debt: sleepText(debt) }) : null, sleep < shortSleepHours ? "is-worse" : ""]);
  }
  const rest = exact(body.restHeartRate);
  if (rest) {
    const before = (body.restHeartRate ?? []).filter((record) => !record.deleted && record.value > 0 && record.from < day && record.from >= addDays(day, -30)).map((record) => record.value);
    const usual = before.length >= 5 ? before.reduce((sum, value) => sum + value, 0) / before.length : null;
    const change = usual != null ? rest - usual : null;
    items.push([t("body_restHeartRate"), `${displayNumber(rest)} bpm`, usual != null ? t("activityRestUsual", { value: displayNumber(usual), change: signedText(Math.round(change), 0, "") }) : null, change >= 5 ? "is-worse" : ""]);
  }
  const history = loadHistory(view.entries, settings, zone, day);
  const then = history.length >= 21 ? history.at(-1) : null;
  if (then?.day === day) {
    const state = formState(then.form);
    items.push([t("activityForm"), signedText(Math.round(then.form), 0, ""), t(`fitnessState_${state}`), state === "overreaching" ? "is-worse" : state === "fresh" ? "is-better" : ""]);
  }
  if (!items.length) return null;
  const card = element("section", "card");
  const box = element("div", "diary-tiles activity-tiles is-compact");
  box.append(...items.map(([label, value, sub, tone]) => {
    const tile = element("div", "diary-tile");
    tile.append(element("span", "diary-tile-label", label), element("span", `diary-tile-value ${tone}`, value));
    if (sub) tile.append(element("span", "diary-tile-change activity-tile-sub", sub));
    return tile;
  }));
  card.append(element("span", "field-label", t("activityReadiness")), box);
  return card;
}

// The work per heartbeat against the same sport's last steady workouts before it (up to 5, at least 3), in per cent:
// a plus is more work for the same heart, the clearest sign of the aerobic base growing. Null without enough.
function efficiencyChange(entry, drift) {
  const earlier = [];
  for (const other of view.entries) {
    if (earlier.length >= 5) break;
    if (other.sport !== entry.sport || other.startMs >= entry.startMs) continue;
    const result = cachedBest(other, "drift", () => decoupling(other));
    if (result?.efficiency > 0 && result.by === drift.by) earlier.push(result.efficiency);
  }
  if (earlier.length < 3) return null;
  const usual = earlier.reduce((sum, value) => sum + value, 0) / earlier.length;
  return { percent: ((drift.efficiency - usual) / usual) * 100, count: earlier.length };
}

// How evenly the working laps went: the fastest and the slowest of them (by their index among all laps) and the
// spread of their pace as a standard deviation, in seconds (km/h riding). The warm-up, rests and cool-down stay out,
// and a lap under half the usual length (a stub at the end) too. Null with fewer than three to compare.
function lapSpread(laps, sport) {
  const working = laps.map((lap, index) => ({ lap, index, pace: lapValue(lap, "pace", sport) }))
    .filter(({ lap, pace }) => Number.isFinite(pace) && (!lap.intensity || lap.intensity === "active") && lap.timerSeconds > 0);
  if (working.length < 3) return null;
  const times = working.map(({ lap }) => lap.timerSeconds).sort((a, b) => a - b);
  const usual = times[Math.floor(times.length / 2)];
  const kept = working.filter(({ lap }) => lap.timerSeconds >= usual / 2);
  if (kept.length < 3) return null;
  // Lower pace is faster; riding, the higher speed.
  const faster = sport === "cycling" ? (a, b) => b.pace - a.pace : (a, b) => a.pace - b.pace;
  const sorted = [...kept].sort(faster);
  const mean = kept.reduce((sum, item) => sum + item.pace, 0) / kept.length;
  const deviation = Math.sqrt(kept.reduce((sum, item) => sum + (item.pace - mean) ** 2, 0) / kept.length);
  return { fastest: sorted[0].index, slowest: sorted.at(-1).index, best: sorted[0].pace, worst: sorted.at(-1).pace, deviation };
}

function lapsTable(entry) {
  const laps = entry.laps ?? [];
  if (laps.length < 2) return null;
  const sport = entry.sport;
  const intensityKey = { warmup: "intensityWarmup", active: "intensityActive", recovery: "intensityRecovery", rest: "intensityRest", cooldown: "intensityCooldown" };
  const columns = [
    [t("activityLap"), (lap, index) => `${index + 1}${intensityKey[lap.intensity] ? ` · ${t(intensityKey[lap.intensity])}` : ""}`],
    [t("lapTime"), (lap) => formatDuration(lap.timerSeconds)],
    [t("lapDistanceColumn"), (lap) => valueText(lap.distance, "m")],
    [metricLabel("pace", sport), (lap) => paceText(lapValue(lap, "pace", sport), sport)],
    [metricLabel("power"), (lap) => valueText(lap.avgPower, "W")],
    [metricLabel("heartRate"), (lap) => valueText(lap.avgHeartRate, "bpm")],
    [metricLabel("cadence"), (lap) => valueText(lap.avgCadence, cadenceUnit(sport))],
    // The metres a stroke carried the boat in the lap: its distance over its strokes.
    [t("activityStroke"), (lap) => (sport === "rowing" && lap.avgCadence > 0 && lap.distance > 0 && lap.timerSeconds > 0 ? `${displayNumber(lap.distance / ((lap.avgCadence * lap.timerSeconds) / 60), 2)} m` : null)],
    // How hard each stroke pushed in the lap: its power over its stroke rate.
    [t("lapPowerPerStroke"), (lap) => (sport === "rowing" && powerPerStroke(lap.avgPower, lap.avgCadence) != null ? displayNumber(powerPerStroke(lap.avgPower, lap.avgCadence), 1) : null)],
    [t("resistance"), (lap) => (lap.resistance ?? entry.resistance ? String(lap.resistance ?? entry.resistance) : null)],
  ].filter(([, cell]) => laps.some((lap, index) => cell(lap, index)));
  const spread = lapSpread(laps, sport);
  const paceLabel = metricLabel("pace", sport);
  const table = element("table", "laps-table card-table");
  const head = document.createElement("tr");
  head.append(...columns.map(([label]) => element("th", "", label)));
  table.append(document.createElement("thead"), document.createElement("tbody"));
  table.tHead.append(head);
  table.tBodies[0].append(...laps.map((lap, index) => {
    const row = document.createElement("tr");
    const mark = spread?.fastest === index ? "is-fastest" : spread?.slowest === index ? "is-slowest" : "";
    row.append(...columns.map(([label, cell]) => {
      const td = element("td", label === paceLabel && mark ? mark : "", cell(lap, index) ?? "—");
      td.dataset.label = label;
      return td;
    }));
    return row;
  }));
  const card = element("section", "card");
  const scroll = element("div", "laps-scroll");
  scroll.append(table);
  card.append(element("span", "field-label", t("activityLaps")), scroll);
  if (spread) {
    const unit = sport === "cycling" ? "km/h" : "s";
    card.append(element("p", "field-note activity-lap-spread", t("activityLapSpread", {
      spread: `±${displayNumber(spread.deviation, 1)} ${unit}`,
      fastest: paceText(spread.best, sport), slowest: paceText(spread.worst, sport),
    })));
  }
  return card;
}

// Each activity's best power over a time and best time over a distance, kept while the dialog is open: the records
// compare one activity against all the earlier ones.
const bestCache = new Map();
function cachedBest(entry, key, compute) {
  const id = `${entry.id}:${key}`;
  if (!bestCache.has(id)) bestCache.set(id, compute());
  return bestCache.get(id);
}

// How the effort stands against the same sport's earlier activities: a personal record (★) when none before beat it,
// else the best of the last 90 days (☆); null otherwise or with nothing earlier to beat.
function recordMark(entry, value, key, compute, higherBetter) {
  if (!Number.isFinite(value)) return null;
  const earlier = view.entries.filter((other) => other.sport === entry.sport && other.startMs < entry.startMs);
  if (!earlier.length) return null;
  const better = (a, b) => (higherBetter ? a > b : a < b);
  const beats = (list) => list.every((other) => {
    const theirs = cachedBest(other, key, () => compute(other));
    return !Number.isFinite(theirs) || !better(theirs, value) && theirs !== value;
  });
  if (beats(earlier)) return "record";
  const recent = earlier.filter((other) => other.startMs >= entry.startMs - 90 * dayMs);
  return recent.length && beats(recent) ? "recent" : null;
}

function bestEfforts(entry) {
  const end = entry.records?.seconds?.at(-1) ?? 0;
  const powers = [10, 60, 300, 1200].filter((seconds) => end >= seconds).map((seconds) => {
    const compute = (one) => bestAverage(one, "power", seconds);
    const watts = cachedBest(entry, `p${seconds}`, () => compute(entry));
    return { label: formatDuration(seconds), value: valueText(watts, "W"), mark: recordMark(entry, watts, `p${seconds}`, compute, true), ok: Number.isFinite(watts) };
  });
  const times = (effortDistances[entry.sport] ?? []).filter((meters) => (entry.summary.distance ?? 0) >= meters).map((meters) => {
    const compute = (one) => (one.records?.distance ? bestTime(one, meters) : null);
    const seconds = cachedBest(entry, `d${meters}`, () => compute(entry));
    return { label: meters >= 1000 ? `${displayNumber(meters / 1000, meters % 1000 ? 1 : 0)} km` : `${meters} m`, value: Number.isFinite(seconds) ? formatDuration(seconds) : null, mark: recordMark(entry, seconds, `d${meters}`, compute, false), ok: Number.isFinite(seconds) };
  });
  const items = [...powers, ...times].filter((item) => item.ok);
  if (!items.length) return null;
  const card = element("section", "card");
  const box = element("div", "diary-tiles activity-tiles is-compact");
  box.append(...items.map((item) => {
    const tile = element("div", `diary-tile${item.mark ? ` is-${item.mark}` : ""}`);
    const value = element("span", "diary-tile-value", item.value);
    if (item.mark) {
      value.append(element("span", "activity-record", item.mark === "record" ? " ★" : " ☆"));
      tile.dataset.tip = t(item.mark === "record" ? "activityRecord" : "activityRecent");
    }
    tile.append(element("span", "diary-tile-label", item.label), value);
    return tile;
  }));
  card.append(element("span", "field-label", t("activityBest")), box);
  if (items.some((item) => item.mark)) card.append(element("p", "field-note", t("activityRecordNote")));
  return card;
}

// The activity's load and its share of the week's (Monday to Sunday, every sport), as the form curve counts it.
function loadText(entry, settings) {
  const own = activityLoad(entry, settings);
  if (!own) return null;
  const day = dayKey(entry.startMs, zone);
  const monday = mondayOf(day);
  const sunday = addDays(monday, 6);
  const week = view.entries.filter((other) => {
    const key = dayKey(other.startMs, zone);
    return key >= monday && key <= sunday;
  }).reduce((sum, other) => sum + (other.id === entry.id ? own.load : activityLoad(other, settings)?.load ?? 0), 0);
  const share = week > 0 ? Math.round((own.load / week) * 100) : null;
  return [displayNumber(own.load), share != null && share < 100 ? t("activityLoadShare", { share }) : null].filter(Boolean).join(" · ");
}

// A note of the user's own on the activity, kept with it in the library (the FIT has no place for one): read as
// text, and changed in place with its own Save, the one thing the detail edits besides the converter.
function noteCard(entry) {
  const card = element("section", "card activity-note");
  const head = element("div", "panel-title-row");
  const edit = element("button", "link-button", t(entry.note ? "edit" : "activityNoteAdd"));
  edit.type = "button";
  head.append(element("span", "field-label", t("activityNote")), edit);
  const text = element("p", "activity-note-text", entry.note ?? "");
  text.hidden = !entry.note;
  card.append(head, text);
  edit.addEventListener("click", () => {
    const area = Object.assign(document.createElement("textarea"), { className: "activity-note-input", value: entry.note ?? "", rows: 3, maxLength: 2000 });
    area.placeholder = t("activityNotePlaceholder");
    const actions = element("div", "activity-note-actions");
    const save = element("button", "export-button", t("save"));
    const cancel = element("button", "outline-button", t("cancel"));
    save.type = cancel.type = "button";
    actions.append(cancel, save);
    edit.hidden = true;
    text.hidden = true;
    card.append(area, actions);
    area.focus();
    cancel.addEventListener("click", () => card.replaceWith(noteCard(entry)));
    save.addEventListener("click", async () => {
      const note = area.value.trim();
      if (note) entry.note = note;
      else delete entry.note;
      await saveEntries([entry]).catch(() => {});
      card.replaceWith(noteCard(entry));
      showToast(t(note ? "savedNote" : "savedNoteRemoved"));
    });
  });
  return card;
}

// The last time through the same workout, against this one, and the way to put them side by side.
function sameWorkout(entry) {
  const history = sameWorkoutHistory(entry, view.entries);
  if (!history?.earlier.length) return null;
  const last = history.earlier[0];
  const text = t(last.change.power != null ? "sameSummary" : "sameSummaryHeart", {
    day: shortDay(last.entry.startMs), power: signedText(last.change.power, 0, " W"), heart: signedText(last.change.heartRate, 0, " bpm"), efficiency: signedText(last.change.efficiency, 1, " %"),
  });
  const card = element("section", "card");
  const link = element("button", "link-button", t("activityCompareSame"));
  link.type = "button";
  link.addEventListener("click", () => compare(last.entry));
  const line = element("p", "compare-same-summary", `${text} `);
  line.append(link);
  card.append(element("span", "field-label", t("sameTitle", { count: history.earlier.length })), line);
  return card;
}

// What the day's plan asked for and how the workout kept it: the score with each part's tick, as the Training tab
// lists them. Only for a sport with the Training section filled in, and a workout it scores.
function planTile(entry, settings) {
  if (!hasTraining(settings, entry.sport)) return null;
  const plan = trainingPlan(view.entries, entry.sport)?.plan ?? null;
  const scored = plan ? scoreFor(entry, plan, settings) : null;
  const planned = planLog(entry.sport)[dayKey(entry.startMs, zone)] ?? null;
  if (!scored && !planned) return null;
  // The score sits by the title. The tile names what was planned, capitalised; what it was scored as only when that
  // tells something: a day without a plan, a workout scored as other than planned, or one not scored.
  if (scored) byId("activityDetailName").append(scoreBadge(scored.score));
  const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
  // Either FTP test planned (5 or 20 minutes) is scored as the FTP test: the same thing.
  const kindOf = (type) => (type?.startsWith("ftpTest") ? "ftpTest" : type);
  const same = planned && scored && kindOf(planned.type) === kindOf(scored.as);
  const head = planned ? capital(t(`scorePlanned_${planned.type}`)) : t("activityUnplanned");
  const tile = element("div", "diary-tile activity-plan-tile");
  const value = element("span", "diary-tile-value", head);
  tile.append(element("span", "diary-tile-label", t("activityPlan")), value);
  // A score without the day's plan says so beside what it was scored as, rather than as a line of its own.
  const approx = scored?.approx ? t("scoreApprox") : null;
  const sub = [same ? null : scored ? t("activityScoredAs", { as: t(`scoreAs_${scored.as ?? "none"}`) }) : t("scoreNone"), approx].filter(Boolean).join(" · ");
  if (sub) tile.append(element("span", "diary-tile-change activity-tile-sub", sub));
  // The reason it went easier shows once, on the button under the ticks that changes it.
  const day = dayKey(entry.startMs, zone);
  const given = excuses()[day];
  const eased = t("scoreEased", { why: "" });
  if (scored) {
    const list = element("ul", "activity-plan-parts");
    // The ticks of the parts, coloured by their tone; then what else the score notes (swapped, eased), but not the
    // reason it went easier when the button under them names it, nor the approximation said beside the title.
    const extras = partsText(scored).split(" · ").slice(partsList(scored).length).filter((part) => part && part !== approx && !(given && part.startsWith(eased)));
    list.append(
      ...partsList(scored).map((part) => element("li", `is-${part.tone}`, part.text)),
      ...extras.map((part) => element("li", "", part)),
    );
    tile.append(list);
  }
  // Why it went easier (illness, fatigue), which the score then takes into account: asked here, by the workout.
  const why = element("button", "link-button activity-plan-why", given ? `${t("excuseGiven")}: ${excuseText(given)}` : t("easedAsk"));
  why.type = "button";
  why.addEventListener("click", () => openExcuse(day, settingsChanged));
  tile.append(why);
  return tile;
}

// How hard it was: the time in each heart rate and power zone, as Analysis shows them for a period, and for a steady
// workout the decoupling (the heart drifting from the work in the second half) and the work per heartbeat.
function intensityCard(entry, settings) {
  const drift = decoupling(entry);
  const zones = element("div", "fitness-zones");
  zones.append(...zoneGroups([entry], settings, entry.sport));
  const card = element("section", "card");
  card.append(element("span", "field-label", t("activityIntensity")), zones);
  if (drift) {
    const box = element("div", "diary-tiles activity-tiles is-compact activity-drift");
    const tile = (label, value, className = "") => {
      const node = element("div", "diary-tile");
      node.append(element("span", "diary-tile-label", label), element("span", `diary-tile-value ${className}`, value));
      return node;
    };
    const percent = drift.percent;
    box.append(
      tile(t("fitnessDecouplingTitle"), `${displayNumber(percent, 1)} %`, percent < 5 ? "is-better" : percent < 10 ? "" : "is-worse"),
      tile(t("samePerBeat"), drift.by === "power" ? `${displayNumber(drift.efficiency, 2)} W/bpm` : `${displayNumber(drift.efficiency, 2)} m/bpm`),
      tile(t("activityDriftHeart"), `${displayNumber(drift.heart)} bpm`),
    );
    const change = efficiencyChange(entry, drift);
    if (change) {
      const node = tile(t("activityEfficiencyRecent", { count: change.count }), signedText(change.percent, 1, " %"), change.percent >= 1 ? "is-better" : change.percent <= -1 ? "is-worse" : "");
      node.append(element("span", "diary-tile-change activity-tile-sub", t("activityEfficiencyNote")));
      box.append(node);
    }
    card.append(box, element("p", "field-note", t(percent < 5 ? "activityDriftGood" : percent < 10 ? "activityDriftFair" : "activityDriftPoor")));
  }
  return card;
}

// A chip for a set of exercises done around the row; hovering it, or tapping it on a phone, lists the exercises:
// their names, or lines given with the repeats or times, under the rounds when more than one.
// The stretches as the warm-up lists its moves: each with how long it is held, per side for one done on both.
const stretchLines = (ids) => ids.map((id) => [t(`recovery_${id}`), stretchCatalogue[id] ? [`${stretchCatalogue[id].seconds} s`, stretchCatalogue[id].sides > 1 ? t("sessionPerSide") : ""].filter(Boolean).join(" ") : ""].filter(Boolean).join(" · "));

function sessionChip(label, ids, done, { lines = null, rounds = 1 } = {}) {
  const chip = element("span", `activity-chip${done ? " is-done" : ""}`);
  chip.tabIndex = 0;
  chip.append(element("span", "", `${done ? "✓ " : ""}${label}`));
  const items = lines ?? ids.map((id) => t(`recovery_${id}`));
  if (items.length) {
    const list = element("ul", "activity-chip-list");
    if (rounds > 1) list.append(element("li", "activity-chip-rounds", t("sessionRounds", { rounds })));
    list.append(...items.map((text) => element("li", "", text)));
    chip.append(list);
  }
  return chip;
}

// The warm-up, the strength session and the stretching of the activity's day, beside its title. The warm-up and the
// strength show once done (the logs keep the day, the sets follow from it); the stretching offers its button until done.
// The warm-up's set is taken from the activity: the full one before intervals, the short one otherwise.
function renderSessions(entry, settings) {
  const box = byId("activitySessions");
  box.replaceChildren();
  if (entry.sport === "rowing") {
    const day = new Date(entry.startMs).toISOString().slice(0, 10);
    // Each exercise with its repeats or time, the strength's rounds over them.
    const warmed = sessionLines("warmup", day);
    if (warmed) box.append(sessionChip(t("exercisesWarmup"), [], true, warmed));
    const strong = sessionLines("strength", day);
    if (strong) box.append(sessionChip(t("exercisesStrength"), [], true, strong));
    const plan = afterWorkout({ benefit: primaryBenefit(entry, settings)?.benefit ?? null, seconds: entry.summary.timerSeconds, day });
    if (entry.stretched) box.append(sessionChip(t("exercisesStretch"), [], true, { lines: stretchLines(entry.stretchedExercises ?? plan.exercises) }));
    // Stretching came in on 18 November 2026: an activity before it is not offered one it could not have had. Past
    // noon of the next day it can no longer be done: what was due stays shown, greyed, without the button.
    else if (day >= stretchingSince && !stretchStillOpen(dayKey(entry.startMs, zone), Date.now(), zone)) {
      const missed = element("span", "activity-chip is-missed", `${t("exercisesStretch")} · ${plan.minutes} min`);
      missed.tabIndex = 0;
      missed.dataset.tip = [...stretchLines(plan.exercises).map((line) => `• ${line}`), t("stretchClosed")].join("\n");
      box.append(missed);
    } else if (day >= stretchingSince) {
      try {
        const button = stretchBlock(entry, settings).querySelector("button");
        if (button) {
          button.className = "activity-chip is-action";
          button.textContent = `▶ ${t("exercisesStretch")} · ${plan.minutes} min`;
          button.dataset.tip = stretchLines(plan.exercises).map((line) => `• ${line}`).join("\n");
          box.append(button);
        }
      } catch {}
    }
  }
  box.hidden = !box.childElementCount;
}

function render() {
  const entry = view.entry;
  const settings = settingsFor(view.entries);
  const counted = entry.heartRateBad ? withoutHeartRate(entry) : entry;
  byId("activityDetailName").textContent = entry.name.replace(/^Kinomap - /, "");
  const meta = [longDate(entry.startMs), sportLabel(entry.sport), kindLabel(workoutKind(entry), entry.sport),
    entry.resistance ? `${t("resistance")} ${entry.resistance}` : null,
    // Where it came from; a conversion saved as a FIT is the same file an import of that FIT would give.
    t(`activitySource_${entry.exported ? "export" : entry.source}`)].filter((part) => part && !part.startsWith("activitySource_"));
  byId("activityMeta").textContent = meta.join(" · ");
  // Its video and its ride in Kinomap, when known.
  const video = entry.source === "convert" || entry.source === "merge" || entry.kinomapActivity ? routeVideo(entry.name.replace(/^Kinomap - /, ""), routeVideos(entry.sport)) : null;
  const kinomapLinks = [
    video ? [kinomapVideoLink(video), t("suggestVideo")] : null,
    entry.kinomapActivity ? [kinomapActivityLink(entry.kinomapActivity), t("activityKinomapRide")] : null,
  ].filter(Boolean).map(([href, text]) => Object.assign(document.createElement("a"), { href, target: "_blank", rel: "noopener", className: "workout-link", textContent: text }));
  for (const link of kinomapLinks) byId("activityMeta").append(" · ", link);
  const index = view.entries.findIndex((other) => other.id === entry.id);
  byId("activityNewer").disabled = index <= 0;
  byId("activityOlder").disabled = index < 0 || index >= view.entries.length - 1;
  renderSessions(entry, settings);
  byId("activityBody").replaceChildren(...[
    // A heart rate read wrong stays in the tiles and the chart, but nothing is scored or measured by it.
    entry.heartRateBad ? element("p", "field-note activity-heart-bad", t("activityHeartRateBad")) : heartSuspect(entry),
    tiles(entry, settings), readinessCard(entry, settings), chart(entry, steadyTargets(counted, settings, trainingPlan(view.entries, entry.sport)?.workouts)), intensityCard(counted, settings), lapsTable(entry), bestEfforts(entry), sameWorkout(entry), noteCard(entry),
  ].filter(Boolean));
}

function show(entry) {
  view.entry = entry;
  render();
  byId("activityBody").scrollTop = 0;
}

function compare(other = null) {
  const entry = view.entry;
  leaving = true;
  close();
  onCompare(entry, other);
}

function step(by) {
  const index = view.entries.findIndex((other) => other.id === view.entry.id);
  const next = view.entries[index + by];
  if (!next) return;
  show(next);
  history.replaceState(history.state, "", `#a=${encodeURIComponent(next.id)}`);
}

// A heart rate that looks read wrong: the work per beat over 30 % off the median of the sport's other easy rides
// (at least five), as the aerobic efficiency leaves such a ride out; one too low also under 60 % of the maximum. Offered to mark, or to keep as it is; either
// answer is saved with the activity, so it is asked once. Null when nothing looks off.
const efficiencyMedians = new Map();
function efficiencyMedian(sport, by) {
  const key = `${sport}:${by}`;
  if (!efficiencyMedians.has(key)) {
    const values = view.entries.filter((other) => other.sport === sport && !other.heartRateBad)
      .map((other) => decoupling(other, { short: true })).filter((result) => result?.by === by && result.efficiency > 0)
      .map((result) => result.efficiency).sort((a, b) => a - b);
    efficiencyMedians.set(key, values.length >= 5 ? values[Math.floor(values.length / 2)] : null);
  }
  return efficiencyMedians.get(key);
}

function heartSuspect(entry) {
  if (entry.heartRateBad || entry.heartRateChecked) return null;
  const result = decoupling(entry, { short: true });
  const median = result?.efficiency > 0 ? efficiencyMedian(entry.sport, result.by) : null;
  if (!median || Math.abs(result.efficiency / median - 1) <= 0.3) return null;
  // Too low only when low outright too, under 60 % of the maximum: a hard ride has more work per beat by itself.
  const max = forSport(settingsFor(view.entries), entry.sport, entry.startMs).maxHeartRate;
  if (result.efficiency > median && !(result.heart < (max > 0 ? max * 0.6 : 100))) return null;
  const box = element("div", "activity-heart-suspect");
  const answer = (label, patch, toast) => {
    const button = element("button", "outline-button", t(label));
    button.type = "button";
    button.addEventListener("click", async () => {
      Object.assign(entry, patch);
      await saveEntries([entry]).catch(() => {});
      efficiencyMedians.clear();
      showToast(t(toast));
      render();
    });
    return button;
  };
  box.append(element("span", "", t(result.efficiency > median ? "activityHeartSuspectLow" : "activityHeartSuspectHigh", { heart: Math.round(result.heart) })),
    answer("activityHeartSuspectMark", { heartRateBad: true }, "activityHeartSuspectMarked"),
    answer("activityHeartSuspectKeep", { heartRateChecked: true }, "activityHeartSuspectKept"));
  return box;
}

// Set while the detail closes to go on elsewhere (comparison, editing) rather than back.
let leaving = false;
function close() {
  if (dialog.open) dialog.close();
}

export async function openActivity(entry) {
  bestCache.clear();
  efficiencyMedians.clear();
  view.entries = await listEntries();
  // The newest copy from the library, so an edit since the click shows.
  view.entry = view.entries.find((other) => other.id === entry.id) ?? entry;
  render();
  if (!dialog.open) {
    dialog.showModal();
    // Back on a phone closes the detail rather than leaving the app.
    if (!location.hash.startsWith("#a=")) history.pushState({ activity: true }, "", `#a=${encodeURIComponent(view.entry.id)}`);
  }
  byId("activityBody").scrollTop = 0;
}

export function setupActivity({ onCompare: compareWith, onEdit: edit }) {
  onCompare = compareWith;
  onEdit = edit;
  byId("activityClose").addEventListener("click", close);
  byId("activityCompare").addEventListener("click", () => compare());
  byId("edit").addEventListener("click", () => {
    const entry = view.entry;
    leaving = true;
    close();
    onEdit(entry);
  });
  byId("activityDelete").addEventListener("click", async () => {
    if (!(await confirmDialog({ title: t("libraryDeleteConfirm", { name: view.entry.name }), ok: t("delete"), danger: true }))) return;
    await deleteEntry(view.entry.id);
    close();
    showToast(t("savedDeleted"));
  });
  byId("activityNewer").addEventListener("click", () => step(-1));
  byId("activityOlder").addEventListener("click", () => step(1));
  dialog.addEventListener("keydown", (event) => {
    if (event.target.closest("input, select, textarea")) return;
    if (event.key === "ArrowLeft") step(1);
    if (event.key === "ArrowRight") step(-1);
  });
  dialog.addEventListener("close", () => {
    // Left for the comparison or the editing: the detail's step is taken over by where it went, not gone back from.
    if (leaving) {
      leaving = false;
      if (location.hash.startsWith("#a=")) history.replaceState(null, "", location.pathname + location.search);
      return;
    }
    if (location.hash.startsWith("#a=")) {
      if (history.state?.activity) history.back();
      else history.replaceState(null, "", location.pathname + location.search);
    }
  });
  // Back closes the detail; forward (or an address typed with #a=) opens the activity it names.
  window.addEventListener("popstate", () => {
    if (!location.hash.startsWith("#a=")) close();
    else openFromAddress();
  });
  window.addEventListener("settings-change", () => dialog.open && render());
  // A link straight to an activity opens it once the library is there.
  openFromAddress();
}

// The activity the address names (#a=<id>), opened unless it already shows; an unknown one is taken off the address.
function openFromAddress() {
  const match = location.hash.match(/^#a=(.+)$/);
  if (!match) return;
  const id = decodeURIComponent(match[1]);
  if (dialog.open && String(view.entry?.id) === id) return;
  listEntries().then((entries) => {
    const entry = entries.find((other) => String(other.id) === id);
    if (entry) openActivity(entry);
    else history.replaceState(null, "", location.pathname + location.search);
  }).catch(() => {});
}
