import { allEntries, cleanEntries } from "./entries.js";
import { cadenceUnit, metricLabel, metricText, signedText, valueText } from "./units.js";
import { svgNode } from "./dom.js";
import { addDays, dayKey, dayMs, noon } from "../dates.js";
import { healthBands, rerenderFitness, setupFitness, showFitness } from "./fitness.js";
import { healthReasons } from "../training.js";
import { excuses } from "./excuse.js";
import { rerenderTraining, setupTraining, showTraining, trainingShown } from "./training.js";
import { bestAverage, bestTime, downsample, effortDistances, groupTrend, inLengthRange, invertedMetric, movingAverage, rangesFor, recordFlags, trendDirection, trendDistances, trendIsTime, trendMetrics, trendValue, paceFrom, powerDurations, series, workoutKind, workoutKinds, sliceEntry, lapValue, levelValues } from "../analysis.js";
import { periodRange, weekNumber } from "../diary.js";
import { sameIntervals, sameName, sameWorkoutHistory } from "../same-workout.js";
import { byId, displayNumber, formatDuration, locale, shortDateTime, shortDay, sportLabel, t, zone } from "./context.js";
import { editButton, kindBadge, kindLabel } from "./library.js";
import { rerenderDiary, setupDiary, showDiary } from "./diary.js";
import { saveDefaults, savedDefaults } from "./preferences.js";
import { renderLimited } from "./more.js";
import { infoHint, tipOn } from "./info.js";
import { benefitText, openActivity } from "./activity.js";
import { perKgText, settingsFor, weightOnDay } from "./settings.js";
import { aerobicEffect, forSport, primaryBenefit, workKilojoules } from "../fitness.js";

// Up to six activities at once, each keeping its colour slot while it stays selected.
const slotCount = 6;
// A phone compares two at most: more lines, columns and colours do not fit its width.
const limit = () => (matchMedia("(max-width: 640px)").matches ? 2 : slotCount);

const view = {
  pickerOpen: true,
  entries: [],
  // Selected entry id → colour slot 1–6.
  slots: new Map(),
  sport: null,
  search: "",
  length: "all",
  kind: "all",
  // "overlay" lays the selected activities over each other; "trend", the Progress tab, follows every filtered one over time.
  mode: "overlay",
  trendMetric: trendMetrics.includes(savedDefaults().trend?.metric) ? savedDefaults().trend.metric : "avgPower",
  // How far back the trend reaches ("month", "quarter", "half" or "year") and whether it shows each activity or a week's or month's value.
  trendRange: ["month", "quarter", "half", "year"].includes(savedDefaults().trend?.range) ? savedDefaults().trend.range : "quarter",
  trendGroup: ["week", "month"].includes(savedDefaults().trend?.group) ? savedDefaults().trend.group : "activity",
  metric: "power",
  // "All" stacks the heart rate, pace, power and cadence under each other; the metric stays for the tables.
  stacked: savedDefaults().compare?.stacked === true,
  axis: "distance",
  smoothSeconds: 10,
  hoverX: null,
  // The stretch of the x axis zoomed into by dragging over the chart, as [from, to]; null shows it all.
  zoom: null,
  // Where a drag over the chart started, in chart pixels.
  dragFrom: null,
  // The laps card groups laps by resistance level or lists them lap by lap; null picks one from the activities.
  lapGrouping: null,
  // A Shift-drag moving the zoomed stretch: where it started, in chart pixels, and the stretch at that moment.
  panFrom: null,
  // Where the longest selected activity ends on the x axis, so panning stops there.
  fullMaxX: 0,
  layout: null,
};

let previousView = "setupView";


const selected = () => view.entries.filter((entry) => view.slots.has(entry.id));

const axisText = (x) => (view.axis === "distance" ? (x >= 1000 ? `${displayNumber(x / 1000, 2)} km` : `${displayNumber(x)} m`) : formatDuration(x));
const distanceText = (meters) => (meters >= 1000 ? `${displayNumber(meters / 1000)} km` : `${displayNumber(meters)} m`);

// Steps of 1, 2 or 5 times a power of ten, or the given steps, that give about the asked number of ticks.
function niceTicks(low, high, count, steps = null) {
  const span = high - low || 1;
  const raw = span / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = (steps ?? [1, 2, 5, 10].map((factor) => factor * power)).find((candidate) => candidate >= raw) ?? steps?.at(-1);
  const ticks = [];
  for (let value = Math.ceil(low / step) * step; value <= high + step * 1e-6; value += step) ticks.push(value);
  return ticks;
}

// Time ticks fall on whole minutes and distance ticks on round meters.
function xTicks(low, high) {
  if (view.axis === "distance") return niceTicks(low, high, 6);
  const span = high - low;
  const step = [1, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600].find((seconds) => span / seconds <= 7) ?? 3600;
  const ticks = [];
  for (let tick = Math.ceil(low / step) * step; tick <= high; tick += step) ticks.push(tick);
  return ticks;
}

async function refresh() {
  view.entries = await cleanEntries();
  const ids = new Set(view.entries.map((entry) => entry.id));
  for (const id of view.slots.keys()) if (!ids.has(id)) view.slots.delete(id);
  const sports = [...new Set(view.entries.map((entry) => entry.sport))];
  if (!sports.includes(view.sport)) view.sport = sports[0] ?? null;
  render();
}

// Time ranges, then the sport's distance ranges; a choice the new options lack falls back to any length.
function renderLengths() {
  const select = byId("compareLength");
  const label = ([from, to], unit) => (from === 0 ? t("rangeUpTo", { to: `${displayNumber(to, 1)} ${unit}` })
    : to === Infinity ? t("rangeOver", { from: `${displayNumber(from, 1)} ${unit}` })
    : `${displayNumber(from, 1)}–${displayNumber(to, 1)} ${unit}`);
  const group = (by, key, unit) => {
    const optgroup = Object.assign(document.createElement("optgroup"), { label: t(key) });
    optgroup.append(...rangesFor(by, view.sport).map((range, index) => new Option(label(range, unit), `${by}:${index}`)));
    return optgroup;
  };
  select.replaceChildren(new Option(t("compareLengthAll"), "all"), group("time", "compareByTimeGroup", "min"), group("distance", "compareByDistanceGroup", "km"));
  select.value = view.length;
  if (select.value !== view.length) view.length = select.value = "all";
}

function renderKindFilter() {
  const select = byId("compareKind");
  select.replaceChildren(new Option(t("compareKindAll"), "all"), ...workoutKinds.map((kind) => new Option(kindLabel(kind, view.sport), kind)));
  select.value = view.kind;
}

function renderSports() {
  const select = byId("compareSport");
  const sports = [...new Set(view.entries.map((entry) => entry.sport))];
  select.replaceChildren(...sports.map((sport) => new Option(sportLabel(sport), sport)));
  select.value = view.sport ?? "";
  select.disabled = sports.length < 2;
}

function toggle(entry, on) {
  if (!on) view.slots.delete(entry.id);
  else if (view.slots.size < limit()) {
    const used = new Set(view.slots.values());
    view.slots.set(entry.id, [1, 2, 3, 4, 5, 6].find((slot) => !used.has(slot)));
  }
  render();
}

// Name, length and kind narrow the list; selected activities stay listed so they can still be unticked.
function matches(entry) {
  const search = view.search.trim().toLocaleLowerCase();
  return (!search || entry.name.toLocaleLowerCase().includes(search))
    && inLengthRange(entry, view.length)
    && (view.kind === "all" || workoutKind(entry) === view.kind);
}


function renderList() {
  const entries = view.entries.filter((entry) => entry.sport === view.sport && (view.slots.has(entry.id) || matches(entry)));
  byId("compareEmpty").hidden = view.entries.length > 0;
  byId("compareNoMatch").hidden = !view.entries.length || entries.length > 0;
  renderLimited(byId("compareList"), entries.map((entry) => {
    const slot = view.slots.get(entry.id);
    const row = document.createElement("label");
    row.className = `compare-item${slot ? " is-selected" : ""}`;
    const checkbox = Object.assign(document.createElement("input"), { type: "checkbox", checked: Boolean(slot) });
    checkbox.disabled = !slot && view.slots.size >= limit();
    checkbox.addEventListener("change", () => toggle(entry, checkbox.checked));
    const swatch = Object.assign(document.createElement("span"), { className: "compare-swatch" });
    if (slot) swatch.style.background = `var(--compare-${slot})`;
    const text = document.createElement("span");
    text.className = "compare-item-text";
    text.append(
      // Every converted name starts with "Kinomap - "; the list leaves it out, the tooltip keeps it.
      tipOn(Object.assign(document.createElement("strong"), { textContent: entry.name.replace(/^Kinomap - /, "") }), entry.name),
    );
    // Under the name: date, time and distance, with the workout type at the end of the line.
    const meta = Object.assign(document.createElement("span"), { className: "compare-item-meta" });
    meta.append(
      Object.assign(document.createElement("span"), {
        // Each value keeps together, so a narrow row wraps only between them.
        textContent: [shortDateTime(entry.startMs), formatDuration(entry.summary.timerSeconds), `${displayNumber(entry.summary.distance / 1000, 2)} km`]
          .map((part) => part.replaceAll(" ", " ")).join(" · "),
      }),
      kindBadge(entry),
    );
    text.append(meta);
    // The pencil edits the activity; preventDefault keeps the label from ticking the checkbox.
    row.append(checkbox, swatch, text, editButton(entry));
    return row;
  }), `compare:${view.sport}`);
  byId("compareLimit").hidden = view.slots.size < limit();
  byId("compareLimit").textContent = t("compareLimit", { count: limit() });
  // On a phone the picker folds to one line, so an activity opened from elsewhere shows its chart first.
  byId("comparePickerCount").textContent = view.slots.size ? ` · ${view.slots.size}` : "";
  byId("comparePickerToggle").setAttribute("aria-expanded", String(view.pickerOpen));
  document.querySelector(".compare-picker").classList.toggle("is-collapsed", !view.pickerOpen);
}

function renderControls() {
  if (view.metric === "stroke" && view.sport !== "rowing") view.metric = "power";
  for (const button of document.querySelectorAll("[data-compare-metric]")) {
    button.textContent = metricLabel(button.dataset.compareMetric, view.sport);
    // Metres per stroke only for rowing.
    button.hidden = button.dataset.compareMetric === "stroke" && view.sport !== "rowing";
    button.setAttribute("aria-pressed", String(!view.stacked && button.dataset.compareMetric === view.metric));
  }
  byId("compareStacked").setAttribute("aria-pressed", String(view.stacked));
  for (const button of document.querySelectorAll("[data-compare-axis]")) {
    button.setAttribute("aria-pressed", String(button.dataset.compareAxis === view.axis));
  }
}

// The points inside a zoomed stretch and the nearest one on each side, so the lines run to its edges.
function zoomed(points, zoom) {
  if (!zoom) return points;
  const first = points.findIndex((point) => point.x >= zoom[0]);
  if (first < 0) return [];
  let last = first;
  while (last + 1 < points.length && points[last + 1].x <= zoom[1]) last += 1;
  return points.slice(Math.max(0, first - 1), last + 2);
}

// Zooming stops at 20 m or 10 s, around the middle of what was dragged.
function widened([from, to]) {
  const shortest = view.axis === "distance" ? 20 : 10;
  if (to - from >= shortest) return [from, to];
  const middle = (from + to) / 2;
  const start = Math.max(0, middle - shortest / 2);
  return [start, start + shortest];
}

// Moves the zoomed stretch by the given amount on the x axis, keeping it within the activities.
function pan(by) {
  if (!view.zoom) return;
  const span = view.zoom[1] - view.zoom[0];
  const from = Math.min(Math.max(0, view.zoom[0] + by), Math.max(0, view.fullMaxX - span));
  view.zoom = [from, from + span];
  view.hoverX = null;
  renderZoomed();
}

// The metrics stacked under each other by "All", in the order the activity's own chart shows them.
const stackedMetrics = ["heartRate", "pace", "power", "cadence"];

// The laps of an interval workout on the x axis, each with its type, for the stripe over the chart and the bands
// behind the work; null for a workout of plain distance laps, which are all of one type.
function lapSpans(entry, axis) {
  const laps = entry.laps ?? [];
  if (laps.length < 2 || !(entry.intervalLaps || laps.some((lap) => lap.intensity && lap.intensity !== "active"))) return null;
  const { seconds, distance } = entry.records;
  const xAt = (second) => {
    if (axis === "time") return second;
    let index = 0;
    while (index + 1 < seconds.length && seconds[index + 1] <= second) index += 1;
    return distance[index] ?? null;
  };
  const end = seconds.at(-1);
  return laps.map((lap, index) => {
    const from = Math.max(0, (lap.startMs - entry.startMs) / 1000);
    const to = Math.min(end, laps[index + 1] ? (laps[index + 1].startMs - entry.startMs) / 1000 : (lap.endMs ? (lap.endMs - entry.startMs) / 1000 : end));
    return { from: xAt(from), to: xAt(to), intensity: lap.intensity ?? "active" };
  }).filter((span) => Number.isFinite(span.from) && Number.isFinite(span.to) && span.to > span.from);
}


function renderChart() {
  const chart = byId("compareChart");
  const picked = selected();
  byId("compareChartEmpty").hidden = picked.length > 0;
  chart.replaceChildren();
  view.layout = null;
  byId("compareZoomBar").hidden = true;
  byId("compareZoomHint").hidden = true;
  byId("compareIntervalLegend").hidden = true;
  chart.style.height = "";
  if (!picked.length) return;
  const zoom = view.zoom;
  const metrics = view.stacked ? stackedMetrics : [view.metric];
  const full = metrics.map((metric) => picked.map((entry) => ({ entry, points: series(entry, metric, { axis: view.axis, smoothSeconds: view.smoothSeconds }) })));
  view.fullMaxX = Math.max(0, ...full.flat().map(({ points }) => points.at(-1)?.x ?? 0));
  // A metric none of the activities recorded takes no panel.
  const panels = metrics.map((metric, index) => ({
    metric,
    lines: full[index].map(({ entry, points }) => ({
      entry, slot: view.slots.get(entry.id),
      // Thinning comes after the zoom, so a zoomed stretch keeps its detail.
      points: downsample(zoomed(points, zoom)),
    })).filter((line) => line.points.length),
  })).filter((panel) => panel.lines.length);
  byId("compareZoomBar").hidden = !zoom;
  byId("compareZoomHint").hidden = !panels.length;
  // The arrows move by half the zoomed stretch; their tooltips say how far.
  if (zoom) {
    const step = axisText((zoom[1] - zoom[0]) / 2);
    for (const [id, key] of [["compareZoomLeft", "zoomLeftBy"], ["compareZoomRight", "zoomRightBy"]]) {
      byId(id).dataset.tip = t(key, { step });
      byId(id).setAttribute("aria-label", byId(id).dataset.tip);
    }
  }
  if (!panels.length) {
    const empty = byId("compareChartEmpty");
    empty.textContent = t(zoom ? "zoomEmpty" : "compareChartEmpty");
    empty.hidden = false;
    chart.style.height = "";
    return;
  }
  byId("compareChartEmpty").textContent = t("compareChartEmpty");
  // One workout of intervals, alone or ridden several times (by its name or its intervals), shows its laps: a stripe over the
  // chart coloured by type and a band behind each effort. A workout repeated keeps its steps, so the first one
  // picked stands for all; different workouts show none, their laps would not line up.
  const sameWorkout = picked.every((entry) => sameName(entry, picked[0]) || sameIntervals(entry, picked[0]));
  const firstSpans = picked.length === 1 || sameWorkout ? lapSpans(picked[0], view.axis) : null;
  const spans = firstSpans?.length ? [{ entry: picked[0], spans: firstSpans }] : null;
  byId("compareIntervalLegend").hidden = !spans;
  const stacked = panels.length > 1;
  const width = chart.clientWidth || 800;
  const panelHeight = stacked ? 118 : 278;
  const panelGap = stacked ? 22 : 0;
  const stripeStep = 9;
  const margin = { top: spans ? 13 + spans.length * stripeStep : 12, right: 16, bottom: 30, left: 64 };
  const height = margin.top + panels.length * panelHeight + (panels.length - 1) * panelGap + margin.bottom;
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const all = panels.flatMap((panel) => panel.lines.flatMap((line) => line.points));
  const minX = zoom ? zoom[0] : 0;
  const maxX = zoom ? zoom[1] : Math.max(...all.map((point) => point.x)) || 1;
  const xFor = (x) => margin.left + ((x - minX) / (maxX - minX)) * plotWidth;
  chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
  chart.setAttribute("height", String(height));
  chart.style.height = `${height}px`;
  // Lines reaching past a zoomed stretch are cut at the edges of the plot.
  const clip = svgNode("clipPath", { id: "comparePlot" });
  clip.append(svgNode("rect", { x: margin.left, y: 0, width: plotWidth, height }));
  chart.append(clip);
  for (const [row, item] of (spans ?? []).entries()) {
    const y = 6 + row * stripeStep;
    for (const span of item.spans) {
      const x1 = Math.max(margin.left, xFor(span.from));
      const x2 = Math.min(margin.left + plotWidth, xFor(span.to));
      if (x2 <= x1) continue;
      if (span.intensity === "active") chart.append(svgNode("rect", { class: "compare-work-band", x: x1, y: margin.top, width: x2 - x1, height: plotHeight }));
      chart.append(svgNode("rect", { class: `compare-lap-stripe is-${span.intensity}`, x: x1 + 0.5, y, width: Math.max(1, x2 - x1 - 1), height: 5, rx: 2 }));
    }
  }
  for (const tick of xTicks(minX, maxX)) {
    const label = svgNode("text", { class: "compare-tick", x: xFor(tick), y: height - 10, "text-anchor": "middle" });
    label.textContent = axisText(tick);
    chart.append(label);
  }
  const laid = panels.map((panel, index) => {
    const top = margin.top + index * (panelHeight + panelGap);
    const titled = stacked ? 16 : 0;
    // The middle 98 % of values set the scale, so a single spike does not flatten the rest.
    const ys = panel.lines.flatMap((line) => line.points.map((point) => point.y)).sort((a, b) => a - b);
    const low = ys[Math.floor(ys.length * 0.01)];
    const high = ys[Math.ceil(ys.length * 0.99) - 1];
    const pad = (high - low) * 0.08 || 1;
    const inverted = invertedMetric(panel.metric, view.sport);
    // Paces tick on whole 5, 10, 15 or 30 seconds.
    const yTicks = niceTicks(Math.max(0, low - pad), high + pad, stacked ? 3 : 5, inverted ? [1, 2, 5, 10, 15, 20, 30, 60, 120] : null);
    const yLow = Math.min(yTicks[0], low - pad);
    const yHigh = Math.max(yTicks.at(-1), high + pad);
    const yFor = (y) => {
      const share = (Math.min(yHigh, Math.max(yLow, y)) - yLow) / (yHigh - yLow || 1);
      return top + titled + (inverted ? share : 1 - share) * (panelHeight - titled);
    };
    if (stacked) {
      const title = svgNode("text", { class: "compare-panel-title", x: margin.left, y: top + 10 });
      title.textContent = metricLabel(panel.metric, view.sport);
      chart.append(title);
    }
    for (const tick of yTicks) {
      chart.append(svgNode("line", { class: "compare-grid", x1: margin.left, x2: width - margin.right, y1: yFor(tick), y2: yFor(tick) }));
      const label = svgNode("text", { class: "compare-tick", x: margin.left - 8, y: yFor(tick) + 4, "text-anchor": "end" });
      label.textContent = panel.metric === "pace" && view.sport !== "cycling" ? formatDuration(tick) : displayNumber(tick, panel.metric === "pace" ? 1 : panel.metric === "stroke" ? 1 : 0);
      chart.append(label);
    }
    chart.append(svgNode("line", { class: "compare-axis", x1: margin.left, x2: width - margin.right, y1: top + panelHeight, y2: top + panelHeight }));
    for (const line of panel.lines) {
      const d = line.points.map((point, at) => `${at ? "L" : "M"}${xFor(point.x).toFixed(1)},${yFor(point.y).toFixed(1)}`).join("");
      chart.append(svgNode("path", { class: "compare-line", d, stroke: `var(--compare-${line.slot})`, "clip-path": "url(#comparePlot)" }));
    }
    return { ...panel, yFor };
  });
  const guide = svgNode("g", { class: "compare-hover" });
  chart.append(guide);
  view.layout = { panels: laid, lines: laid[0].lines, spans, margin, plotWidth, plotHeight, minX, maxX, xFor, guide };
  renderHover();
}

// Value of a line at x, from the nearest point not past it.
function valueAt(points, x) {
  let low = 0;
  let high = points.length - 1;
  if (x < points[0].x || x > points[high].x) return null;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (points[middle].x <= x) low = middle;
    else high = middle - 1;
  }
  return points[low].y;
}

const intensityKeys = { warmup: "intensityWarmup", active: "intensityActive", rest: "intensityRest", recovery: "intensityRecovery", cooldown: "intensityCooldown" };

function renderHover() {
  if (view.layout?.trend) {
    renderTrendHover();
    return;
  }
  if (view.dragFrom != null) return;
  const tooltip = byId("compareTooltip");
  const layout = view.layout;
  if (!layout || view.hoverX == null) {
    layout?.guide.replaceChildren();
    tooltip.hidden = true;
    return;
  }
  const x = layout.xFor(view.hoverX);
  const stacked = layout.panels.length > 1;
  const rows = layout.panels.flatMap((panel) => panel.lines.map((line) => ({ panel, line, value: valueAt(line.points, view.hoverX) })));
  layout.guide.replaceChildren(
    svgNode("line", { class: "compare-crosshair", x1: x, x2: x, y1: layout.margin.top, y2: layout.margin.top + layout.plotHeight }),
    ...rows.filter((row) => row.value != null).map((row) => svgNode("circle", {
      class: "compare-dot", cx: x, cy: row.panel.yFor(row.value), r: 4, fill: `var(--compare-${row.line.slot})`,
    })),
  );
  // The lap's type under the pointer, in the heading.
  const span = layout.spans?.[0].spans.find((candidate) => view.hoverX >= candidate.from && view.hoverX < candidate.to);
  const heading = Object.assign(document.createElement("strong"), { textContent: axisText(view.hoverX) });
  if (span) heading.append(` · ${t(intensityKeys[span.intensity] ?? "intensityActive")}`);
  const single = layout.panels[0].lines.length === 1;
  tooltip.replaceChildren(
    heading,
    ...rows.map((row) => {
      const item = document.createElement("span");
      const swatch = Object.assign(document.createElement("i"), { className: "compare-swatch" });
      swatch.style.background = `var(--compare-${row.line.slot})`;
      const label = stacked ? (single ? metricLabel(row.panel.metric, view.sport) : `${shortDateTime(row.line.entry.startMs)} · ${metricLabel(row.panel.metric, view.sport)}`) : shortDateTime(row.line.entry.startMs);
      item.append(swatch, `${label}  ${metricText(row.value, row.panel.metric, view.sport)}`);
      return item;
    }),
  );
  tooltip.hidden = false;
  const chartBox = byId("compareChart").getBoundingClientRect();
  const scale = chartBox.width / (layout.margin.left + layout.plotWidth + layout.margin.right);
  const left = x * scale;
  tooltip.style.left = `${left > chartBox.width / 2 ? left - tooltip.offsetWidth - 12 : left + 12}px`;
}

function renderTable(id, rows, picked) {
  const head = document.createElement("tr");
  head.append(document.createElement("th"), ...picked.map((entry) => {
    const th = document.createElement("th");
    const swatch = Object.assign(document.createElement("i"), { className: "compare-swatch" });
    swatch.style.background = `var(--compare-${view.slots.get(entry.id)})`;
    // The date alone keeps six columns narrow; the time and name are in the tooltip.
    th.append(swatch, shortDay(entry.startMs));
    th.dataset.tip = `${entry.name} · ${shortDateTime(entry.startMs)}`;
    return th;
  }));
  // A row none of the activities has a value for stays out.
  const filled = rows.map(([label, cell]) => [label, picked.map(cell)]).filter(([, values]) => values.some((value) => value !== "—"));
  byId(id).replaceChildren(head, ...filled.map(([label, values]) => {
    const row = document.createElement("tr");
    row.append(Object.assign(document.createElement("th"), { textContent: label }), ...values.map((text) => Object.assign(document.createElement("td"), { textContent: text })));
    return row;
  }));
}

// The split lengths offered for each sport, shortest first, each with the distance the longest activity needs for it:
// the shortest always, a longer one once it makes at least a few splits.
const splitDistances = {
  rowing: [[250, 0], [500, 0], [1000, 5000]],
  running: [[1000, 0], [5000, 10000], [10000, 20000]],
  cycling: [[1000, 0], [5000, 10000], [10000, 20000]],
};

// Every split of the given length: the metric over it, under the distance it covers.
function renderSplits(picked, length) {
  byId("compareLapsTitle").textContent = t("compareSplits", { length: distanceText(length), metric: metricLabel(view.metric, view.sport) });
  const longest = Math.max(...picked.map((entry) => entry.summary.distance ?? 0));
  const count = Math.ceil(longest / length);
  const rows = Array.from({ length: count }, (_, index) => {
    const from = index * length;
    const to = from + length;
    return [`${displayNumber(from)}–${displayNumber(to)} m`, (entry) => {
      // A split cut short by the end of the activity is left out rather than compared with whole ones.
      if ((entry.summary.distance ?? 0) < to - length * 0.1) return "—";
      const { summary } = sliceEntry(entry, "distance", from, to);
      return metricText(summary.timerSeconds > 0 ? lapValue(summary, view.metric, view.sport) : null, view.metric, view.sport);
    }];
  });
  renderTable("compareLapsTable", rows, picked);
}

// Laps, resistance levels or distance splits for the selected activities, in the metric the chart shows.
function renderLapTable(picked) {
  const withLaps = picked.filter((entry) => entry.laps?.length >= 2);
  const card = byId("compareLapsCard");
  card.hidden = !picked.length;
  if (!picked.length) return;
  const hasLevels = withLaps.some((entry) => entry.resistance || entry.laps.some((lap) => lap.resistance));
  const longest = Math.max(...picked.map((entry) => entry.summary.distance ?? 0));
  const splits = (splitDistances[view.sport] ?? splitDistances.rowing).filter(([, needs]) => longest >= needs).map(([length]) => length);
  // The longest split that still makes at least four, or the shortest: 500 m on a 2 km row, 1 km on a 10 km run.
  const usualSplit = splits.findLast((length) => longest / length >= 4) ?? splits[0];
  // Laps line up only between runs of the same interval plan; a steady row's laps are just the watch's
  // automatic splits, and different plans have different laps.
  const steady = picked.every((entry) => workoutKind(entry) !== "intervals");
  const sameWorkout = new Set(picked.map((entry) => entry.name)).size === 1;
  const byLap = withLaps.length > 0 && !steady && sameWorkout;
  const options = [
    ...(hasLevels ? [["level", t("compareByLevel")]] : []),
    ...(byLap ? [["lap", t("compareByLap")]] : []),
    ...splits.map((length) => [`split-${length}`, t("compareBySplit", { length: distanceText(length) })]),
  ];
  // Steady rows meet split by split, runs of the same intervals lap by lap, other intervals on the resistance they share.
  const fallback = byLap ? "lap" : hasLevels && !steady ? "level" : `split-${usualSplit}`;
  const grouping = options.some(([value]) => value === view.lapGrouping) ? view.lapGrouping : fallback;
  byId("compareLapsGrouping").replaceChildren(...options.map(([value, label]) => {
    const button = Object.assign(document.createElement("button"), { type: "button", textContent: label });
    button.dataset.grouping = value;
    button.setAttribute("aria-pressed", String(value === grouping));
    return button;
  }));
  if (grouping.startsWith("split-")) {
    renderSplits(picked, Number(grouping.slice(6)));
    return;
  }
  if (grouping === "level") {
    byId("compareLapsTitle").textContent = t("compareLevels", { metric: metricLabel(view.metric, view.sport) });
    const perEntry = new Map(withLaps.map((entry) => [entry.id, levelValues(entry, view.metric, view.sport)]));
    const levels = [...new Set([...perEntry.values()].flatMap((levelMap) => [...levelMap.keys()]))].sort((a, b) => a - b);
    const rows = levels.map((level) => [t("compareLevel", { level }), (entry) => {
      const group = perEntry.get(entry.id).get(level);
      const text = group ? metricText(group.value, view.metric, view.sport) : "—";
      return group && text !== "—" ? `${text} · ${formatDuration(group.seconds)}` : text;
    }]);
    renderTable("compareLapsTable", rows, withLaps);
    return;
  }
  byId("compareLapsTitle").textContent = t("compareLaps", { metric: metricLabel(view.metric, view.sport) });
  const count = Math.max(...withLaps.map((entry) => entry.laps.length));
  const intensityKey = { warmup: "intensityWarmup", active: "intensityActive", recovery: "intensityRecovery", rest: "intensityRest", cooldown: "intensityCooldown" };
  const rows = Array.from({ length: count }, (_, index) => {
    const lap = withLaps.find((entry) => entry.laps[index])?.laps[index];
    const type = intensityKey[lap?.intensity];
    return [`${index + 1}${type ? ` · ${t(type)}` : ""}`, (entry) => {
      const value = entry.laps[index] ? lapValue(entry.laps[index], view.metric, view.sport) : null;
      // The lap's resistance follows in brackets, its own or the activity's.
      const resistance = entry.laps[index] ? entry.laps[index].resistance ?? entry.resistance : null;
      const text = metricText(value, view.metric, view.sport);
      return resistance && text !== "—" ? `${text} (${resistance})` : text;
    }];
  });
  renderTable("compareLapsTable", rows, withLaps);
}

function renderTables() {
  const all = selected();
  byId("compareTables").hidden = !all.length;
  if (!all.length) return;
  const sport = view.sport;
  // A zoomed chart narrows the summary and best efforts to its stretch; laps stay whole.
  const zoom = view.zoom;
  const picked = zoom ? all.map((entry) => sliceEntry(entry, view.axis, zoom[0], zoom[1])) : all;
  const rangeNote = byId("compareRangeNote");
  rangeNote.hidden = !zoom;
  if (zoom) rangeNote.textContent = t("compareRange", { from: axisText(zoom[0]), to: axisText(zoom[1]) });
  renderLapTable(all);
  const unit = (value, suffix, digits = 0) => valueText(value, suffix, digits) ?? "—";
  // Watts with the W/kg by the weight on the workout's day.
  const watts = (value, entry) => (!Number.isFinite(value) ? "—" : [unit(value, "W"), perKgText(value, entry.startMs)].filter(Boolean).join(" · "));
  const cadence = cadenceUnit(sport);
  const settings = settingsFor(view.entries);
  // Beats with their share of the sport's maximum heart rate.
  const beats = (value, entry) => {
    const max = forSport(settings, entry.sport, entry.startMs).maxHeartRate;
    return !Number.isFinite(value) ? "—" : max > 0 ? `${unit(value, "bpm")} · ${displayNumber((value / max) * 100)} %` : unit(value, "bpm");
  };
  renderTable("compareSummary", [
    [t("lapTime"), (entry) => formatDuration(entry.summary.timerSeconds)],
    [t("lapDistanceColumn"), (entry) => unit(entry.summary.distance / 1000, "km", 2)],
    [metricLabel("pace", sport), (entry) => metricText(paceFrom(entry.summary.timerSeconds > 0 ? entry.summary.distance / entry.summary.timerSeconds : null, sport), "pace", sport)],
    [t("compareAvgPower"), (entry) => watts(entry.summary.avgPower, entry)],
    [t("compareMaxPower"), (entry) => watts(entry.summary.maxPower, entry)],
    [t("compareAvgHeartRate"), (entry) => beats(entry.summary.avgHeartRate, entry)],
    [t("compareMaxHeartRate"), (entry) => beats(entry.summary.maxHeartRate, entry)],
    [t("compareAvgCadence"), (entry) => unit(entry.summary.avgCadence, cadence)],
    [t("compareCalories"), (entry) => unit(entry.summary.calories, "kcal")],
    [t("compareWork"), (entry) => unit(workKilojoules(entry), "kJ")],
    [t("compareBenefit"), (entry) => {
      const result = primaryBenefit(entry, settings);
      return result ? `${benefitText(result.benefit)} · ${t(result.by === "power" ? "benefitByPower" : "benefitByHeartRate")}` : "—";
    }],
    [t("compareAerobicEffect"), (entry) => {
      const effect = aerobicEffect(entry, settings);
      return effect ? `${displayNumber(effect.value, 1)} ${t(`teLevel_${effect.level}`)} · ${t("estimate")}` : "—";
    }],
    [t("resistance"), (entry) => (entry.resistance ? String(entry.resistance) : "—")],
  ], picked);
  const distanceLabel = (meters) => (meters >= 1000 ? `${displayNumber(meters / 1000, 1)} km` : `${meters} m`);
  renderTable("compareBest", [
    ...(effortDistances[sport] ?? []).map((meters) => [t("compareBestTime", { distance: distanceLabel(meters) }), (entry) => {
      const seconds = bestTime(entry, meters);
      return seconds == null ? "—" : formatDuration(seconds);
    }]),
    ...powerDurations.map((seconds) => [t("compareBestPower", { duration: formatDuration(seconds) }), (entry) => watts(bestAverage(entry, "power", seconds), entry)]),
  ], picked);
  renderSame(all);
}


// With one activity open, the earlier times through the same workout: power, heart rate and the power per beat
// each time, with the change since; a date adds that time to the chart.
function renderSame(all) {
  const card = byId("compareSame");
  const history = all.length === 1 ? sameWorkoutHistory(all[0], view.entries) : null;
  card.hidden = !history?.earlier.length;
  if (card.hidden) return;
  const { current, earlier } = history;
  const cell = (text, className = "") => Object.assign(document.createElement("td"), { textContent: text, className });
  // Better now: more power, a lower heart rate, more power per beat.
  const tone = (value, higherBetter) => (value == null || Math.abs(value) < 0.5 ? "" : (value > 0) === higherBetter ? "is-better" : "is-worse");
  byId("compareSameTitle").textContent = t("sameTitle", { count: earlier.length });
  const last = earlier[0];
  const summary = byId("compareSameSummary");
  summary.replaceChildren();
  const part = (text, className) => Object.assign(document.createElement("span"), { textContent: text, className });
  const powerText = part(signedText(last.change.power, 0, " W"), tone(last.change.power, true));
  const heartText = part(signedText(last.change.heartRate, 0, " bpm"), tone(last.change.heartRate, false));
  const efficiencyText = part(signedText(last.change.efficiency, 1, " %"), tone(last.change.efficiency, true));
  // The sentence with its numbers coloured: built from the translation, each placeholder taking its span.
  const template = t(last.change.power != null ? "sameSummary" : "sameSummaryHeart", { day: shortDay(last.entry.startMs), power: "{power}", heart: "{heart}", efficiency: "{efficiency}" });
  const parts = { power: powerText, heart: heartText, efficiency: efficiencyText };
  for (const piece of template.split(/({power}|{heart}|{efficiency})/)) summary.append(parts[piece.slice(1, -1)] ?? piece);
  const table = byId("compareSameTable");
  const head = document.createElement("tr");
  const labels = [t("sameDate"), t("compareAvgPower"), t("compareAvgHeartRate"), t("samePerBeat"), t("sameChange")];
  head.append(...labels.map((label) => Object.assign(document.createElement("th"), { textContent: label })));
  const value = (number, unit, digits = 0) => (number == null ? "—" : `${displayNumber(number, digits)} ${unit}`);
  const row = (item, isCurrent) => {
    const line = document.createElement("tr");
    if (isCurrent) line.className = "is-current";
    const when = document.createElement("td");
    if (isCurrent) when.textContent = `${shortDay(item.entry.startMs)} (${t("sameThis")})`;
    else {
      const link = tipOn(Object.assign(document.createElement("button"), { type: "button", className: "link-button", textContent: shortDay(item.entry.startMs) }), t("sameAdd"));
      link.addEventListener("click", () => toggle(item.entry, true));
      when.append(link);
    }
    const change = isCurrent ? "" : [signedText(item.change.power, 0, " W"), signedText(item.change.heartRate, 0, " bpm")].join(" · ");
    line.append(when, cell(value(item.power, "W")), cell(value(item.heartRate, "bpm")), cell(value(item.efficiency, "W/bpm", 2)),
      isCurrent ? cell("") : cell(`${change} · ${signedText(item.change.efficiency, 1, " %")}`, tone(item.change.efficiency, true)));
    [...line.cells].forEach((td, index) => { td.dataset.label = isCurrent && index === 4 ? "" : labels[index]; });
    return line;
  };
  table.replaceChildren(document.createElement("thead"), document.createElement("tbody"));
  table.tHead.append(head);
  table.tBodies[0].append(row(current, true), ...earlier.map((item) => row(item, false)));
}

// Trend: one point per activity that passes the filters and falls in the range, oldest to newest.
const trendSince = () => {
  const now = new Date();
  if (view.trendRange === "month") return new Date(now.getFullYear(), now.getMonth() - 1, now.getDate()).getTime();
  if (view.trendRange === "quarter") return new Date(now.getFullYear(), now.getMonth() - 3, now.getDate()).getTime();
  if (view.trendRange === "half") return new Date(now.getFullYear(), now.getMonth() - 6, now.getDate()).getTime();
  return new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()).getTime();
};
const trendEntries = () => {
  const since = trendSince();
  return view.entries.filter((entry) => entry.sport === view.sport && entry.startMs >= since && matches(entry)).sort((a, b) => a.startMs - b.startMs);
};

// The activities averaged by the line drawn over each activity's point.
const averageSize = 5;

// The week or month a grouped point stands for.
function groupTitle(from) {
  if (view.trendGroup === "week") return `${t("diaryWeekNumber", { week: weekNumber(from) })} ${from.slice(0, 4)}`;
  return new Intl.DateTimeFormat(locale(), { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(noon(from)));
}

// The trend's points: one per activity, or per week or month put together; the best of the range is marked.
function trendPoints() {
  const metric = view.trendMetric;
  const perActivity = trendEntries().map((entry) => ({ entry, x: entry.startMs, y: trendValue(entry, metric, weightOnDay(entry.startMs)) })).filter((point) => Number.isFinite(point.y));
  const points = view.trendGroup === "activity" ? perActivity : groupTrend(perActivity, view.trendGroup, metric, view.sport, zone);
  const records = recordFlags(points.map((point) => point.y), trendDirection(metric, view.sport));
  return points.map((point, index) => ({ ...point, record: records[index] }));
}

function saveTrend() {
  saveDefaults({ trend: { metric: view.trendMetric, range: view.trendRange, group: view.trendGroup } });
}

// Ratios small enough to need two decimals on the axis and in the table.
const twoDecimals = (metric) => metric === "efficiency" || metric === "powerPerKg";

function trendLabel(metric, sport) {
  const { short, long } = trendDistances(sport);
  const distance = (meters) => (meters >= 1000 ? `${meters / 1000} km` : `${meters} m`);
  if (metric === "pace") return metricLabel("pace", sport);
  if (metric === "bestShort") return t("compareBestTime", { distance: distance(short) });
  if (metric === "bestLong") return t("compareBestTime", { distance: distance(long) });
  if (metric === "bestPower") return t("compareBestPower", { duration: formatDuration(300) });
  return t({ avgPower: "compareAvgPower", avgHeartRate: "compareAvgHeartRate", efficiency: "trendEfficiency", powerPerKg: "trendPowerPerKg", calories: "calories" }[metric]);
}

function trendText(value, metric, sport) {
  if (!Number.isFinite(value)) return "—";
  if (metric === "pace") return metricText(value, "pace", sport);
  if (trendIsTime(metric, sport)) return formatDuration(value);
  if (metric === "efficiency") return `${displayNumber(value, 2)} W/bpm`;
  if (metric === "powerPerKg") return `${displayNumber(value, 2)} W/kg`;
  return `${displayNumber(value)} ${metric === "avgHeartRate" ? "bpm" : metric === "calories" ? "kcal" : "W"}`;
}


// Calendar ticks between two instants: the finest of every week, every one, two, three or six months,
// or every one, two or five years that gives no more than the asked count.
// Weeks are named by their Monday's date, months by name (with the year on January and on the first), years by number.
// Points grouped by week or month tick no finer than that, weeks named by their ISO week number.
function dateTicks(low, high, maxCount, { group = "activity" } = {}) {
  const weekNumbers = group === "week";
  const monthName = (date, withYear) => {
    const name = new Intl.DateTimeFormat(locale(), { month: "short" }).format(date);
    return withYear ? `${name} ${date.getFullYear()}` : name;
  };
  const key = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const weeks = (step) => {
    const start = new Date(low);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() + ((8 - start.getDay()) % 7));
    const ticks = [];
    for (const date = start; date.getTime() <= high; date.setDate(date.getDate() + 7 * step)) {
      ticks.push({ x: date.getTime(), text: weekNumbers ? t("trendWeekTick", { week: weekNumber(key(date)) }) : new Intl.DateTimeFormat(locale(), { day: "numeric", month: "numeric" }).format(date) });
    }
    return ticks;
  };
  const months = (step) => {
    const first = new Date(low);
    const date = new Date(first.getFullYear(), first.getMonth() + 1, 1);
    while (date.getMonth() % step) date.setMonth(date.getMonth() + 1);
    const ticks = [];
    for (; date.getTime() <= high; date.setMonth(date.getMonth() + step)) {
      ticks.push({ x: date.getTime(), text: step >= 12 ? String(date.getFullYear()) : monthName(date, !ticks.length || date.getMonth() === 0) });
    }
    return ticks;
  };
  // Under two weeks, days, as many as fit.
  if (group === "activity" && high - low < 14 * dayMs) {
    const start = new Date(low);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() + 1);
    const step = Math.max(1, Math.ceil((high - low) / dayMs / maxCount));
    const ticks = [];
    for (const date = start; date.getTime() <= high; date.setDate(date.getDate() + step)) {
      ticks.push({ x: date.getTime(), text: new Intl.DateTimeFormat(locale(), { day: "numeric", month: "numeric" }).format(date) });
    }
    return ticks;
  }
  const candidates = [() => weeks(1), () => weeks(2), () => months(1), () => months(2), () => months(3), () => months(6), () => months(12), () => months(24), () => months(60)];
  for (const candidate of group === "month" ? candidates.slice(2) : candidates) {
    const ticks = candidate();
    if (ticks.length <= maxCount) return ticks;
  }
  return months(120);
}

function renderTrendControls() {
  const select = byId("trendMetric");
  select.replaceChildren(...trendMetrics.map((metric) => new Option(trendLabel(metric, view.sport), metric)));
  select.value = view.trendMetric;
  // What the metric is, in the chart card's top right corner like the other cards' ⓘ.
  const card = select.closest(".card");
  if (!card.querySelector(":scope > .tile-info")) card.append(Object.assign(infoHint(), { id: "trendInfo" }));
  byId("trendInfo").set(t(`trendInfo_${view.trendMetric}`));
  for (const button of document.querySelectorAll("[data-trend-range]")) button.setAttribute("aria-pressed", String(button.dataset.trendRange === view.trendRange));
  for (const button of document.querySelectorAll("[data-trend-group]")) button.setAttribute("aria-pressed", String(button.dataset.trendGroup === view.trendGroup));
}

function renderTrendChart() {
  const chart = byId("compareChart");
  const metric = view.trendMetric;
  const points = trendPoints();
  chart.replaceChildren();
  chart.style.height = "";
  view.layout = null;
  const empty = byId("compareChartEmpty");
  empty.hidden = points.length > 0;
  empty.textContent = t("trendEmpty");
  const count = view.trendGroup === "activity" ? points.length : points.reduce((sum, point) => sum + point.entries.length, 0);
  const average = view.trendGroup === "activity" && points.length >= 3;
  byId("trendNote").textContent = [
    t("trendCount", { count }),
    ...(average ? [t("trendAverage", { count: averageSize })] : []),
    ...(points.some((point) => point.record) ? [t("trendRecords")] : []),
  ].join(" · ");
  if (!points.length) return;
  const width = chart.clientWidth || 800;
  const height = 320;
  // A phone keeps the plot wide with a narrower label column.
  const margin = { top: 16, right: width < 500 ? 12 : 24, bottom: 30, left: width < 500 ? 48 : 72 };
  const day = dayMs;
  // A grouped point sits at its period's first day, so the axis reaches to the last period's end.
  const tail = { activity: day, week: 7 * day, month: 31 * day }[view.trendGroup];
  const minX = points[0].x - day;
  const maxX = points.at(-1).x + tail;
  const ys = points.map((point) => point.y);
  const low = Math.min(...ys);
  const high = Math.max(...ys);
  const pad = (high - low) * 0.15 || Math.abs(high) * 0.05 || 1;
  const isTime = trendIsTime(metric, view.sport);
  const yTicks = niceTicks(Math.max(0, low - pad), high + pad, 5, isTime ? [1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600] : twoDecimals(metric) ? [0.05, 0.1, 0.2, 0.25, 0.5, 1] : null);
  const yLow = Math.min(yTicks[0], low - pad);
  const yHigh = Math.max(yTicks.at(-1), high + pad);
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const xFor = (x) => margin.left + ((x - minX) / (maxX - minX)) * plotWidth;
  const yFor = (y) => {
    const share = (y - yLow) / (yHigh - yLow || 1);
    return margin.top + (isTime ? share : 1 - share) * plotHeight;
  };
  chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
  chart.setAttribute("height", String(height));
  // The days of illness and injury behind the line, as in the diary and Analysis, so a fall tells its reason.
  chart.append(...healthBands(dayKey(minX, zone), dayKey(maxX, zone), (key) => xFor(noon(key)), (plotWidth * dayMs) / (maxX - minX), { top: margin.top, height: plotHeight }));
  for (const tick of yTicks) {
    chart.append(svgNode("line", { class: "compare-grid", x1: margin.left, x2: width - margin.right, y1: yFor(tick), y2: yFor(tick) }));
    const label = svgNode("text", { class: "compare-tick", x: margin.left - 8, y: yFor(tick) + 4, "text-anchor": "end" });
    label.textContent = isTime ? formatDuration(tick) : displayNumber(tick, twoDecimals(metric) ? 2 : 0);
    chart.append(label);
  }
  // Date ticks fall on calendar marks (Mondays, months, years), as many as fit at one per 70px.
  for (const tick of dateTicks(minX, maxX, Math.max(2, Math.floor(plotWidth / 70)), { group: view.trendGroup })) {
    const x = xFor(tick.x);
    // A label too near an edge is pulled inside the plot.
    const anchor = x - margin.left < 24 ? "start" : margin.left + plotWidth - x < 24 ? "end" : "middle";
    const label = svgNode("text", { class: "compare-tick", x, y: height - 10, "text-anchor": anchor });
    label.textContent = tick.text;
    chart.append(label);
  }
  chart.append(svgNode("line", { class: "compare-axis", x1: margin.left, x2: width - margin.right, y1: margin.top + plotHeight, y2: margin.top + plotHeight }));
  const path = (list) => list.map((point, index) => `${index ? "L" : "M"}${xFor(point.x).toFixed(1)},${yFor(point.y).toFixed(1)}`).join("");
  // Each activity is a faint line under its moving average; a week's or a month's values make the line themselves.
  chart.append(svgNode("path", { class: `compare-line trend-line${average ? " is-faint" : ""}`, d: path(points), stroke: "var(--compare-1)" }));
  if (average) {
    const means = movingAverage(points.map((point) => point.y), averageSize);
    chart.append(svgNode("path", { class: "compare-line trend-average", d: path(points.map((point, index) => ({ x: point.x, y: means[index] }))), stroke: "var(--compare-1)" }));
  }
  for (const point of points) {
    chart.append(svgNode("circle", { class: `compare-dot${point.record ? " trend-record" : ""}`, cx: xFor(point.x), cy: yFor(point.y), r: point.record ? 6 : 4.5, fill: point.record ? "var(--trend-record)" : "var(--compare-1)" }));
  }
  const guide = svgNode("g", { class: "compare-hover" });
  chart.append(guide);
  view.layout = { trend: true, points, margin, plotWidth, plotHeight, minX, maxX, xFor, yFor, guide };
  renderHover();
}

// The activity nearest the pointer, marked with a ring and described in the tooltip.
function renderTrendHover() {
  const tooltip = byId("compareTooltip");
  const layout = view.layout;
  const point = view.hoverX == null ? null : layout.points.reduce((best, candidate) => (Math.abs(candidate.x - view.hoverX) < Math.abs(best.x - view.hoverX) ? candidate : best));
  if (!point) {
    layout.guide.replaceChildren();
    tooltip.hidden = true;
    return;
  }
  const x = layout.xFor(point.x);
  layout.guide.replaceChildren(svgNode("circle", { class: "trend-ring", cx: x, cy: layout.yFor(point.y), r: 8 }));
  const lines = point.entries
    ? [groupTitle(point.from), t("trendSessions", { count: point.entries.length })]
    : [shortDateTime(point.entry.startMs), point.entry.name];
  // Days of illness or injury in the point's day or period, by reason: what may lie behind a fall.
  const [from, end] = point.entries ? periodRange(view.trendGroup, point.from) : [dayKey(point.x, zone), addDays(dayKey(point.x, zone), 1)];
  const health = {};
  for (const [day, excuse] of Object.entries(excuses())) if (day >= from && day < end && healthReasons.has(excuse.reason)) health[excuse.reason] = (health[excuse.reason] ?? 0) + 1;
  lines.push(...Object.entries(health).map(([reason, days]) => (point.entries ? t(`trendHealthDays_${days === 1 ? "one" : days <= 4 ? "few" : "many"}`, { reason: t(`excuse_${reason}`), days }) : t(`excuse_${reason}`))));
  tooltip.replaceChildren(
    Object.assign(document.createElement("strong"), { textContent: trendText(point.y, view.trendMetric, view.sport) }),
    ...lines.map((text) => Object.assign(document.createElement("span"), { textContent: text })),
    ...(point.record ? [Object.assign(document.createElement("span"), { className: "trend-record-note", textContent: `★ ${t("trendRecord")}` })] : []),
  );
  tooltip.hidden = false;
  const chartBox = byId("compareChart").getBoundingClientRect();
  const left = x * (chartBox.width / (layout.margin.left + layout.plotWidth + layout.margin.right));
  tooltip.style.left = `${left > chartBox.width / 2 ? left - tooltip.offsetWidth - 12 : left + 12}px`;
}

// Every point of the trend, newest first. A week or a month shows its change against the one before it;
// an activity against the average of the five before it of the same kind (intervals with intervals, steady with
// steady), so one hard or easy day does not swing the next row.
// An activity's row opens it in the comparison; a week's or a month's row adds up its activities.
const trendAverageOf = 5;
// The columns styled by name: the name cut on a phone, time and distance left out there.
const trendCellClass = { 0: "is-when", 1: "is-name", 2: "is-extra", 3: "is-extra" };

function renderTrendTable() {
  const points = trendPoints();
  const metric = view.trendMetric;
  const sport = view.sport;
  const isTime = trendIsTime(metric, sport);
  const grouped = view.trendGroup !== "activity";
  const head = document.createElement("tr");
  head.append(...[grouped ? t("trendPeriod") : t("libraryDate"), grouped ? t("diarySessions") : t("libraryName"), t("lapTime"), t("lapDistanceColumn"), trendLabel(metric, sport), t(grouped ? "trendChange" : "trendChangeAverage")]
    .map((title, index) => Object.assign(document.createElement("th"), { textContent: title, className: trendCellClass[index] ?? "" })));
  if (!grouped) head.cells[0].after(Object.assign(document.createElement("th"), { textContent: t("compareKind"), className: "is-kind" }));
  if (!grouped) head.lastChild.dataset.tip = t("trendChangeAverageTip", { count: trendAverageOf });
  const earlier = new Map();
  let previous = null;
  const rows = points.map((point) => {
    const value = point.y;
    let change = "";
    let tone = "";
    const kind = grouped ? null : workoutKind(point.entry);
    const same = earlier.get(kind) ?? [];
    const base = grouped ? previous : same.length ? same.reduce((sum, item) => sum + item, 0) / same.length : null;
    if (Number.isFinite(value) && Number.isFinite(base)) {
      const raw = value - base;
      const delta = isTime ? Math.round(raw) : Number(raw.toFixed(twoDecimals(metric) ? 2 : 0));
      const better = metric === "avgHeartRate" || metric === "calories" ? null : isTime ? delta < 0 : delta > 0;
      change = `${delta > 0 ? "+" : delta < 0 ? "−" : "±"}${isTime ? formatDuration(Math.abs(delta)) : displayNumber(Math.abs(delta), twoDecimals(metric) ? 2 : 0)}`;
      tone = delta === 0 || better == null ? "" : better ? "is-better" : "is-worse";
    }
    if (Number.isFinite(value)) {
      previous = value;
      if (!grouped) earlier.set(kind, [...same, value].slice(-trendAverageOf));
    }
    const row = document.createElement("tr");
    const entries = point.entries ?? [point.entry];
    const seconds = entries.reduce((sum, entry) => sum + (entry.summary.timerSeconds ?? 0), 0);
    const meters = entries.reduce((sum, entry) => sum + (entry.summary.distance ?? 0), 0);
    // The record star leads, so the values stay lined up at the column's right edge.
    const shown = `${point.record ? "★ " : ""}${trendText(value, metric, sport)}`;
    const cells = grouped
      ? [groupTitle(point.from), String(entries.length), formatDuration(seconds), `${displayNumber(meters / 1000, 2)} km`, shown, change]
      : [shortDateTime(point.entry.startMs), point.entry.name, formatDuration(seconds), `${displayNumber(meters / 1000, 2)} km`, shown, change];
    row.append(...cells.map((text, index) => Object.assign(document.createElement("td"), { textContent: text, className: index === 5 ? tone : index === 4 && point.record ? "is-record" : trendCellClass[index] ?? "" })));
    if (point.record) row.cells[4].dataset.tip = t("trendRecord");
    if (!grouped && change) row.cells[5].dataset.tip = t("trendChangeAverageRow", { count: same.length, kind: kindLabel(kind, sport) });
    if (!grouped) {
      const kindCell = Object.assign(document.createElement("td"), { className: "is-kind" });
      const badge = kindBadge(point.entry);
      kindCell.append(badge);
      // A phone, short of room, puts the kind beside the date and the name on a line under it instead of columns.
      const below = Object.assign(document.createElement("div"), { className: "trend-below" });
      below.append(Object.assign(document.createElement("span"), { textContent: point.entry.name.replace(/^Kinomap - /, "") }));
      const phoneTag = kindBadge(point.entry);
      phoneTag.classList.add("trend-phone-tag");
      row.cells[0].append(phoneTag, below);
      row.cells[0].after(kindCell);
      row.className = "is-link";
      row.addEventListener("click", () => openActivity(point.entry));
    }
    return row;
  }).reverse();
  renderLimited(byId("trendTable"), rows, `trend:${view.sport}`, { before: [head] });
  byId("trendTableCard").hidden = !points.length;
}

function renderMode() {
  const trend = view.mode === "trend";
  byId("overlayControls").hidden = trend;
  // Zooming belongs to the overlay; the trend shows every workout.
  if (trend) byId("compareZoomBar").hidden = byId("compareZoomHint").hidden = true;
  byId("trendControls").hidden = !trend;
  // The trend has no list to pick from: its filters sit in a bar over the chart.
  byId("compareView").classList.toggle("is-trend", trend);
  // The metric's ⓘ belongs to the trend only.
  if (!trend && byId("trendInfo")) byId("trendInfo").hidden = true;
  byId("compareChartEmpty").textContent = t(trend ? "trendEmpty" : "compareChartEmpty");
}

// A new zoom redraws the chart and the tables under it, which follow the zoomed stretch.
function renderZoomed() {
  renderChart();
  renderTables();
}

function drawChart() {
  if (view.mode === "trend") renderTrendChart();
  else renderChart();
}

function render() {
  if (byId("compareView").hidden) return;
  renderSports();
  renderLengths();
  renderKindFilter();
  renderList();
  renderMode();
  if (view.mode === "trend") {
    renderTrendControls();
    renderTrendChart();
    renderTrendTable();
    byId("compareTables").hidden = true;
  } else {
    renderControls();
    renderChart();
    renderTables();
    byId("trendTableCard").hidden = true;
  }
}

// A new language redraws whichever of the comparison and the diary is open.
export function rerenderCompare() {
  render();
  rerenderDiary();
  rerenderFitness();
  rerenderTraining();
}

// The view shown: "converter" (its setup or workspace, whichever was open), "compare", "diary" or "trend".
// The trend is the comparison's page in its own mode, with the same activity list and filters.
let currentView = "converter";
// Where saving or leaving an activity goes back to: the tab open before it.
let returnView = "diary";

// The tabs that have an address of their own (#diary…), each a step back and forward in the browser's history.
const addressTabs = ["diary", "training", "trend", "fitness", "compare"];

// record: put the tab in the address as a new step of the history (false when the history itself moved there).
function showView(name, { record = true } = {}) {
  const converterViews = ["setupView", "workspaceView"];
  if (currentView === "converter" && name !== "converter") {
    previousView = converterViews.find((id) => !byId(id).hidden) ?? previousView;
    for (const id of converterViews) byId(id).hidden = true;
  }
  if (name === "converter") byId(previousView).hidden = false;
  if (name === "converter" && currentView !== "converter") returnView = currentView;
  currentView = name;
  if (name !== "converter") saveDefaults({ appView: name });
  // An address with no tab yet, or the activity's detail just left for this tab, is taken over rather than added to.
  if (name !== "converter" && record && location.hash !== `#${name}`) {
    const replace = !location.hash || location.hash.startsWith("#a=");
    history[replace ? "replaceState" : "pushState"]({ tab: name }, "", `#${name}`);
  }
  byId("addButton").setAttribute("aria-pressed", String(name === "converter"));
  byId("compareView").hidden = name !== "compare" && name !== "trend";
  if (name === "compare" || name === "trend") {
    view.mode = name === "trend" ? "trend" : "overlay";
    view.hoverX = null;
  }
  byId("diaryView").hidden = name !== "diary";
  byId("fitnessView").hidden = name !== "fitness";
  byId("trainingView").hidden = name !== "training";
  document.body.classList.toggle("is-comparing", name !== "converter");
  for (const button of document.querySelectorAll("[data-app-view]")) {
    button.setAttribute("aria-pressed", String(button.dataset.appView === name));
  }
  nameTab(name);
  window.scrollTo({ top: 0 });
  if (name === "compare" || name === "trend") refresh();
  if (name === "diary") showDiary();
  if (name === "fitness") showFitness();
  if (name === "training") showTraining();
}

// The converter has no tab of its own: Add and the library's pencil open it, and saving goes back to the tab before.
export function openConverter() {
  if (currentView !== "converter") showView("converter");
}

export function leaveConverter() {
  if (currentView === "converter") showView(returnView);
}

// A phone names the open tab in the header; the key keeps it translated on a language switch.
function nameTab(name) {
  const label = document.querySelector(name === "converter" ? "#addButton span" : `[data-app-view="${name}"] span`);
  const title = byId("topbarTitle");
  title.dataset.i18n = label.dataset.i18n;
  title.textContent = label.textContent;
}

// An activity in the comparison, as its detail sends it: on its own, or beside another one (the same workout last time).
export function openInCompare(entry, other = null) {
  view.sport = entry.sport;
  view.zoom = null;
  view.slots = new Map([[entry.id, 1], ...(other && other.sport === entry.sport ? [[other.id, 2]] : [])]);
  view.pickerOpen = false;
  showView("compare");
}

// canLeave asks before a tab leaves an activity not saved yet.
export function setupCompare({ onConverter, canLeave = () => true }) {
  for (const button of document.querySelectorAll("[data-app-view]")) {
    button.addEventListener("click", async () => {
      const name = button.dataset.appView;
      if (name === currentView) return;
      if (currentView === "converter" && !(await canLeave())) return;
      // The comparison opened from its tab shows the picker when nothing is picked yet.
      if (name === "compare") view.pickerOpen = view.slots.size === 0;
      showView(name);
      if (name === "converter") onConverter();
    });
  }
  byId("comparePickerToggle").addEventListener("click", () => {
    view.pickerOpen = !view.pickerOpen;
    renderList();
  });
  nameTab("converter");
  setupDiary({ onOpen: openActivity });
  setupFitness({ onOpen: openActivity });
  setupTraining({ onOpen: openActivity });
  // The Training tab shows once a sport has the Training section filled in; on a phone it takes a sixth of the bar.
  const trainingTab = document.querySelector('[data-app-view="training"]');
  const showTrainingTab = async () => {
    trainingTab.hidden = !trainingShown(await allEntries());
    if (trainingTab.hidden && currentView === "training") showView("diary");
  };
  showTrainingTab();
  window.addEventListener("settings-change", showTrainingTab);
  window.addEventListener("synced-settings-change", showTrainingTab);
  // The page opens on the tab its address names, else on the one open last, the diary at first; adding an activity
  // is a step of its own, not a place to open on. #exercises opens that page over the tab open last.
  const remembered = savedDefaults().appView;
  const named = location.hash.slice(1);
  const first = addressTabs.includes(named) ? named : addressTabs.includes(remembered) ? remembered : "diary";
  queueMicrotask(() => {
    showView(first, { record: false });
    if (!location.hash) history.replaceState({ tab: first }, "", `#${first}`);
    if (named === "exercises") byId("exercisesButton").click();
  });
  // Back and forward between tabs; an activity not saved yet asks first.
  window.addEventListener("popstate", async () => {
    const name = location.hash.slice(1);
    if (!addressTabs.includes(name) || name === currentView) return;
    if (currentView === "converter" && !(await canLeave())) return;
    showView(name, { record: false });
  });
  byId("trendMetric").addEventListener("change", (event) => {
    view.trendMetric = event.target.value;
    view.hoverX = null;
    saveTrend();
    render();
  });
  for (const [attribute, key] of [["trendRange", "trendRange"], ["trendGroup", "trendGroup"]]) {
    for (const button of document.querySelectorAll(`[data-${attribute.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}]`)) {
      button.addEventListener("click", () => {
        view[key] = button.dataset[attribute];
        view.hoverX = null;
        saveTrend();
        render();
      });
    }
  }
  // The trend follows the filters, so they redraw it; the overlay only narrows the list.
  const filtered = () => (view.mode === "trend" ? render() : renderList());
  byId("compareSearch").addEventListener("input", (event) => {
    view.search = event.target.value;
    filtered();
  });
  for (const [id, key] of [["compareLength", "length"], ["compareKind", "kind"]]) {
    byId(id).addEventListener("change", (event) => {
      view[key] = event.target.value;
      filtered();
    });
  }
  byId("compareSport").addEventListener("change", (event) => {
    view.sport = event.target.value;
    view.slots.clear();
    render();
  });
  for (const button of document.querySelectorAll("[data-compare-metric]")) {
    button.addEventListener("click", () => {
      view.metric = button.dataset.compareMetric;
      view.stacked = false;
      saveDefaults({ compare: { ...savedDefaults().compare, stacked: false } });
      render();
    });
  }
  byId("compareStacked").addEventListener("click", () => {
    view.stacked = true;
    saveDefaults({ compare: { ...savedDefaults().compare, stacked: true } });
    render();
  });
  for (const button of document.querySelectorAll("[data-compare-axis]")) {
    button.addEventListener("click", () => {
      view.axis = button.dataset.compareAxis;
      view.hoverX = null;
      view.zoom = null;
      render();
    });
  }
  byId("compareSmooth").addEventListener("change", (event) => {
    view.smoothSeconds = Number(event.target.value);
    render();
  });
  // Activities added or removed in Settings, or brought by a sync, show at once in the view open behind it.
  const refreshShown = () => {
    if (!byId("compareView").hidden) refresh();
    if (!byId("diaryView").hidden) showDiary();
    if (!byId("fitnessView").hidden) showFitness();
    if (!byId("trainingView").hidden) showTraining();
  };
  window.addEventListener("library-synced", refreshShown);
  const chart = byId("compareChart");
  // Pointer position in chart pixels, kept inside the plot.
  const plotX = (event) => {
    const layout = view.layout;
    const box = chart.getBoundingClientRect();
    const x = (event.clientX - box.left) * ((layout.margin.left + layout.plotWidth + layout.margin.right) / box.width);
    return Math.min(layout.margin.left + layout.plotWidth, Math.max(layout.margin.left, x));
  };
  const valueAtPixel = (x) => {
    const layout = view.layout;
    return layout.minX + ((x - layout.margin.left) / layout.plotWidth) * (layout.maxX - layout.minX);
  };
  // Dragging across the overlay chart marks a stretch to zoom into.
  chart.addEventListener("pointerdown", (event) => {
    if (!view.layout || view.layout.trend || event.button !== 0) return;
    // Shift-dragging a zoomed chart moves the stretch instead of zooming further.
    if (event.shiftKey && view.zoom) {
      view.panFrom = { x: plotX(event), zoom: view.zoom };
      chart.setPointerCapture(event.pointerId);
      chart.classList.add("is-panning");
      byId("compareTooltip").hidden = true;
      return;
    }
    view.dragFrom = plotX(event);
    chart.setPointerCapture(event.pointerId);
    byId("compareTooltip").hidden = true;
  });
  chart.addEventListener("pointerup", (event) => {
    if (view.panFrom) {
      view.panFrom = null;
      chart.classList.remove("is-panning");
      return;
    }
    if (view.dragFrom == null) return;
    const [from, to] = [view.dragFrom, plotX(event)].sort((a, b) => a - b);
    view.dragFrom = null;
    // A click or a tiny drag is not a zoom.
    if (to - from >= 8) {
      view.zoom = widened([valueAtPixel(from), valueAtPixel(to)]);
      view.hoverX = null;
      renderZoomed();
    } else {
      // A tap shows the values at that point, as a finger has no hover; it stays until a tap elsewhere.
      if (event.pointerType !== "mouse") view.hoverX = valueAtPixel(plotX(event));
      renderHover();
    }
  });
  // A finger scrolling the page up or down takes the gesture over: no stretch is left half marked.
  chart.addEventListener("pointercancel", () => {
    view.dragFrom = null;
    view.panFrom = null;
    chart.classList.remove("is-panning");
    view.layout?.guide.replaceChildren();
  });
  document.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" && view.hoverX != null && !chart.contains(event.target)) {
      view.hoverX = null;
      renderHover();
    }
  });
  chart.addEventListener("dblclick", () => {
    if (!view.zoom) return;
    view.zoom = null;
    renderZoomed();
  });
  chart.addEventListener("pointermove", (event) => {
    const layout = view.layout;
    if (!layout) return;
    if (view.panFrom) {
      const { x, zoom } = view.panFrom;
      const perPixel = (zoom[1] - zoom[0]) / layout.plotWidth;
      view.zoom = zoom;
      pan((x - plotX(event)) * perPixel);
      return;
    }
    if (view.dragFrom != null) {
      const x = plotX(event);
      layout.guide.replaceChildren(svgNode("rect", {
        class: "compare-brush", x: Math.min(x, view.dragFrom), y: layout.margin.top, width: Math.abs(x - view.dragFrom), height: layout.plotHeight,
      }));
      return;
    }
    const box = chart.getBoundingClientRect();
    const scale = (layout.margin.left + layout.plotWidth + layout.margin.right) / box.width;
    const x = (event.clientX - box.left) * scale;
    view.hoverX = x < layout.margin.left || x > layout.margin.left + layout.plotWidth ? null : layout.minX + ((x - layout.margin.left) / layout.plotWidth) * (layout.maxX - layout.minX);
    renderHover();
  });
  byId("compareZoomLeft").addEventListener("click", () => view.zoom && pan(-(view.zoom[1] - view.zoom[0]) / 2));
  byId("compareZoomRight").addEventListener("click", () => view.zoom && pan((view.zoom[1] - view.zoom[0]) / 2));
  byId("compareLapsGrouping").addEventListener("click", (event) => {
    const grouping = event.target.closest("button")?.dataset.grouping;
    if (!grouping) return;
    view.lapGrouping = grouping;
    renderLapTable(selected());
  });
  byId("compareZoomReset").addEventListener("click", () => {
    view.zoom = null;
    renderZoomed();
  });
  chart.addEventListener("pointerleave", (event) => {
    if (event.pointerType !== "mouse") return;
    view.hoverX = null;
    renderHover();
  });
  new ResizeObserver(() => {
    if (!byId("compareView").hidden) drawChart();
  }).observe(chart);
}
