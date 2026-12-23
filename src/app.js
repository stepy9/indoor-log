import { showToast } from "./ui/toast.js";
import { writeText } from "./ui/storage.js";
import { cadenceUnit, speedText } from "./ui/units.js";
import "./styles.css";
import { confirmDialog } from "./ui/confirm.js";
import { buildWorkout, decodeGarminFit, defaultFeel, defaultLapDistance, defaultMetricSources, estimateOffset, lapDistancePresets, parseKinomap } from "./core.js";
import { segmentsFromSteps } from "./training.js";
import { buildBatchWorkout, planBatch } from "./batch.js";
import { checkWorkout } from "./checks.js";
import { collectDirectoryFiles, fitFileName, kinomapActivityId, kinomapExportKey, titleFromKinomapFileName } from "./files.js";
import { renderBatchTabs } from "./ui/batch.js";
import { drawChart, isTrimMode, setTrimMode, setupChartLegend, setupChartTrim } from "./ui/chart.js";
import { rememberWorkout, renderKindOptions, setupLibrary } from "./ui/library.js";
import { lastTrainerId, levelFromPercent, rememberTrainer, trainerFor, trainers } from "./ui/trainers.js";
import { kinomapPlanFor, perKgText, setupSettings } from "./ui/settings.js";
import { setupCloud } from "./ui/cloud.js";
import { detectedKind } from "./analysis.js";
import { powerPerStroke } from "./technique.js";
import { entryFromWorkout, workoutFromEntry } from "./library.js";
import { leaveConverter, openConverter, openInCompare, rerenderCompare, setupCompare } from "./ui/compare.js";
import { openActivity, setupActivity } from "./ui/activity.js";
import { setupInfoNotes, setupTips } from "./ui/info.js";
import { setupExercises } from "./ui/recovery.js";
import { setupRoutine } from "./ui/routine.js";
import { intensitySelectElement, openIntervalsDialog } from "./ui/intervals.js";
import {
  locale,
  applyStaticTranslations, byId, displayNumber, elements, formatDuration, setNotice, sportLabel, state, t, timeRange, translateMessage, setZone, zone,
} from "./ui/context.js";
import { exportFit, saveFit, saveToLibrary, workoutFingerprint } from "./ui/export.js";
import { exportedKeys, rememberExport, saveDefaults, savedDefaults, savedLanguage, savedTheme, setLanguageMenu, setTheme } from "./ui/preferences.js";
import { checkNumber, checkText, markField } from "./ui/validate.js";
import { allZones, defaultZoneFor, offsetLabel, systemZone, zoneOffsetMinutes } from "./zones.js";

// Cadence targets go as watts by default for intervals and races, the workouts Connect should chart a target for.
const cadenceAsPowerFor = (kind) => kind === "intervals" || kind === "test" || kind === "race";
let cadenceRerender = false;

function lapLabel(meters) {
  if (Math.abs(meters - 1609.344) < 1) return "1 mi";
  return meters >= 1000 ? `${meters / 1000} km` : `${meters} m`;
}

function renderLapOptions(sport, selected = elements.lapPreset.value) {
  const fallback = defaultLapDistance(sport);
  const presets = lapDistancePresets[sport] ?? lapDistancePresets.rowing;
  const options = [
    ...presets.map((meters) => [String(meters), meters === fallback ? t("lapDefault", { label: lapLabel(meters) }) : lapLabel(meters)]),
    ["0", t("lapNone")],
    ["intervals", t("lapIntervals")],
    ["custom", t("lapCustomOption")],
  ];
  elements.lapPreset.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
  elements.lapPreset.value = options.some(([value]) => value === selected) ? selected : String(fallback);
  elements.lapCustomField.hidden = elements.lapPreset.value !== "custom";
  byId("editIntervalsButton").hidden = elements.lapPreset.value !== "intervals";
}

// Trimming is a mode: the toggle shows the chart handles and the start/end fields below the chart.
function showTrim(on) {
  setTrimMode(on);
  byId("trimToggle").setAttribute("aria-expanded", String(on));
  byId("trimFields").hidden = !on;
  renderTrimStatus();
}

// The line under the chart always says what the export leaves out.
function renderTrimStatus() {
  const cut = [[elements.trimStart.value, "trimStartCut"], [elements.trimEnd.value, "trimEndCut"]]
    .filter(([seconds]) => Number(seconds) > 0)
    .map(([seconds, key]) => t(key, { time: formatDuration(Number(seconds)) }));
  byId("trimStatus").textContent = cut.length ? cut.join(" · ") : t("trimNone");
  byId("trimToggle").textContent = t(isTrimMode() ? "trimDone" : "edit");
}

// Each activity starts untrimmed, or with the trim its tab already had.
function resetTrim(settings = {}) {
  state.lapIntensities = settings.lapIntensities ?? [];
  state.segments = settings.segments ?? null;
  elements.trimStart.value = settings.trimStartSeconds ?? "0";
  elements.trimEnd.value = settings.trimEndSeconds ?? "0";
  showTrim(Number(elements.trimStart.value) > 0 || Number(elements.trimEnd.value) > 0);
}

// A new activity starts from the lap distance last used for its sport.
// The sport's trainers to pick from, keeping the chosen one when it is still there.
function renderTrainerOptions(sport, selected = elements.trainer.value) {
  elements.trainer.replaceChildren(new Option(t("noTrainer"), ""), ...trainers().filter((trainer) => trainer.sport === sport).map((trainer) => new Option(trainer.name, trainer.id)));
  elements.trainer.value = trainerFor(selected)?.sport === sport ? selected : "";
  const trainer = trainerFor(elements.trainer.value);
  elements.resistance.max = trainer ? String(trainer.levels) : "";
}

// The trainer's usual resistance, which follows later changes to it until the user types another.
function useDefaultResistance() {
  elements.resistance.value = trainerFor(elements.trainer.value)?.defaultLevel ?? "";
  elements.resistance.dataset.fromDefault = "true";
}

// A new activity starts on the trainer last used for its sport, at its usual resistance.
function applyTrainerDefaults(sport) {
  renderTrainerOptions(sport, lastTrainerId(sport));
  useDefaultResistance();
}

function applySavedLapDistance(sport) {
  applyTrainerDefaults(sport);
  const saved = savedDefaults().laps?.[sport];
  renderLapOptions(sport, saved?.preset ?? "");
  elements.lapDistance.value = saved?.custom ?? defaultLapDistance(sport);
  elements.lapCustomField.hidden = elements.lapPreset.value !== "custom";
}

// A new lap distance renumbers the laps, so their warm-up and cool-down marks start over.
function saveLapDistance() {
  state.lapIntensities = [];
  const sport = state.kinomap?.sport;
  if (!sport) return;
  saveDefaults({ laps: { ...savedDefaults().laps, [sport]: { preset: elements.lapPreset.value, custom: elements.lapDistance.value } } });
}

// Settings for a folder activity that was never opened: the remembered defaults.
function rememberedSettings(sport) {
  const saved = savedDefaults();
  const lap = saved.laps?.[sport];
  return {
    lapDistanceMeters: lap ? (lap.preset === "custom" ? lap.custom : lap.preset) : undefined,
    workoutFeel: saved.workoutFeel,
    workoutRpe: saved.workoutRpe,
  };
}

// The saved steps of the workout, once: laps by them, from the start of the workout as built, each step's
// resistance in the trainer's levels. True when they were applied and the workout needs building again.
function applySavedPlan() {
  const saved = state.savedPlan;
  state.savedPlan = null;
  if (!saved || !state.result) return false;
  const { startMs, endMs } = state.result;
  const segments = segmentsFromSteps(saved.steps, startMs).filter((segment) => segment.startMs < endMs - 1000);
  if (segments.length < 2) return false;
  const trainer = trainerFor(elements.trainer.value);
  for (const segment of segments) {
    const level = levelFromPercent(segment.resistancePercent, trainer);
    if (level) segment.resistance = level;
  }
  state.segments = segments;
  state.planFrom = saved.name;
  renderLapOptions(state.kinomap.sport, "intervals");
  render();
  return true;
}

function lapDistanceValue() {
  return elements.lapPreset.value === "custom" ? elements.lapDistance.value : elements.lapPreset.value;
}

function setLanguage(language, persist = true) {
  const previousFallback = `Kinomap - ${t("fallbackActivity")}`;
  state.language = language === "en" ? "en" : "cs";
  document.documentElement.lang = state.language;
  elements.languageCode.textContent = state.language.toUpperCase();
  elements.languageFlag.src = state.language === "en" ? "./flags/gb.svg" : "./flags/cz.svg";
  for (const option of elements.languageMenu.querySelectorAll("[data-language]")) {
    option.setAttribute("aria-selected", String(option.dataset.language === state.language));
  }
  applyStaticTranslations();
  renderLapOptions(state.kinomap?.sport);
  renderFeelOptions();
  renderTrainerOptions(state.kinomap?.sport);
  if (!state.kinomapFile && (!elements.activityName.value || elements.activityName.value === previousFallback || elements.activityName.value === "Kinomap - Rowing Workout")) {
    elements.activityName.value = `Kinomap - ${t("fallbackActivity")}`;
  }
  if (state.estimate) updateEstimateNote();
  renderZone();
  if (persist) writeText("kinomap-fit-language", state.language);
  renderBatch();
  render();
  rerenderCompare();
}

// Garmin's own label for each perceived effort value, 1 very light to 10 maximum.
const rpeLabel = (value) => t(`rpe${value}`);

// Faces from very weak to very strong: the mouth turns from a frown into a wide smile.
const feelMouths = {
  0: "M8 16.6c2.2-2.6 5.8-2.6 8 0",
  25: "M8.6 16c2-1.4 4.8-1.4 6.8 0",
  50: "M8.6 15.2h6.8",
  75: "M8.6 14.4c2 1.6 4.8 1.6 6.8 0",
  100: "M7.8 13.6c2.2 3.6 6.2 3.6 8.4 0Z",
};
const feelBrows = { 0: "M7.2 8.6l2.6-1.1M16.8 8.6l-2.6-1.1" };

// The hidden feel select keeps the value; the faces show it, and a second click on the chosen face clears it.
function renderFeelFaces() {
  const value = elements.workoutFeel.value;
  const faces = byId("feelFaces");
  if (!faces.childElementCount) {
    for (const level of [0, 25, 50, 75, 100]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "feel-face";
      button.dataset.value = String(level);
      button.setAttribute("role", "radio");
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><circle class="eye" cx="9.2" cy="10.4" r="1.1"/><circle class="eye" cx="14.8" cy="10.4" r="1.1"/>${feelBrows[level] ? `<path d="${feelBrows[level]}"/>` : ""}<path d="${feelMouths[level]}"/></svg>`;
      button.addEventListener("click", () => {
        elements.workoutFeel.value = elements.workoutFeel.value === button.dataset.value ? "" : button.dataset.value;
        renderFeelFaces();
        saveDefaults(feelSettings());
        render();
      });
      faces.append(button);
    }
  }
  for (const button of faces.children) {
    const checked = button.dataset.value === value;
    button.setAttribute("aria-checked", String(checked));
    button.dataset.tip = t(`feel${button.dataset.value}`);
    button.setAttribute("aria-label", button.dataset.tip);
  }
  const label = byId("feelLabel");
  label.textContent = value === "" ? t("feelNotSet") : t(`feel${value}`);
  label.classList.toggle("is-empty", value === "");
}

// Thumb colour per effort value along the blue-to-red track; 0 means not set.
const rpeColors = ["#9aa4b2", "#1e88e5", "#1a98c4", "#16a89a", "#2fb06b", "#43b649", "#a4c639", "#f2c230", "#f28c28", "#ec6a2c", "#e53935"];

// The effort slider runs 0–10, where 0 leaves perceived effort out of the FIT.
function renderRpeLabel() {
  const value = Number(elements.workoutRpe.value);
  elements.workoutRpe.style.setProperty("--rpe-color", rpeColors[value]);
  const label = byId("rpeLabel");
  label.textContent = value ? `${value} – ${rpeLabel(value)}` : t("rpeNotSet");
  label.classList.toggle("is-empty", !value);
}

// Relabels the feel options and effort value in the current language and keeps the chosen values.
function renderFeelOptions() {
  const value = elements.workoutFeel.value;
  elements.workoutFeel.replaceChildren(...[0, 25, 50, 75, 100].map((level) => new Option(t(`feel${level}`), String(level))), new Option(t("notSet"), ""));
  elements.workoutFeel.value = value;
  renderFeelFaces();
  renderRpeLabel();
}

function rememberedFeel() {
  const { workoutFeel, workoutRpe } = savedDefaults();
  return Object.fromEntries(Object.entries({ workoutFeel, workoutRpe }).filter(([, value]) => value !== undefined));
}

function feelSettings() {
  const rpe = Number(elements.workoutRpe.value);
  return { workoutFeel: elements.workoutFeel.value === "" ? null : Number(elements.workoutFeel.value), workoutRpe: rpe || null };
}

function setFeel(settings = { ...defaultFeel, ...rememberedFeel() }) {
  const feel = settings.workoutFeel === undefined ? defaultFeel.workoutFeel : settings.workoutFeel;
  const rpe = settings.workoutRpe === undefined ? defaultFeel.workoutRpe : settings.workoutRpe;
  elements.workoutFeel.value = feel == null ? "" : String(feel);
  elements.workoutRpe.value = String(rpe ?? 0);
  renderFeelFaces();
  renderRpeLabel();
}

function metricSources() {
  return Object.fromEntries(Object.entries(elements.sources).map(([field, select]) => [field, select.value]));
}

function setMetricSources(sources = defaultMetricSources) {
  for (const [field, select] of Object.entries(elements.sources)) select.value = sources[field] ?? defaultMetricSources[field];
}

// Each folder activity keeps its own editor settings while the user switches between preview tabs.
function currentSettings() {
  return {
    mode: state.mode,
    alignmentMode: elements.alignmentMode.value,
    offsetSeconds: Number(elements.offset.value) || 0,
    trimStartSeconds: elements.trimStart.value,
    trimEndSeconds: elements.trimEnd.value,
    lapPreset: elements.lapPreset.value,
    customLapDistance: elements.lapDistance.value,
    lapDistanceMeters: lapDistanceValue(),
    sources: metricSources(),
    ...feelSettings(),
    lapIntensities: state.lapIntensities,
    segments: state.segments,
    zoneChoice: state.zoneChoice,
    workoutKind: elements.workoutKind.value,
    cadenceAsPower: state.cadenceManual ?? undefined,
    trainerId: elements.trainer.value,
    resistance: elements.resistance.value,
    activityName: elements.activityName.value,
    manualStart: elements.manualStart.value || undefined,
  };
}

function applySettings(settings) {
  state.mode = settings.mode;
  elements.alignmentMode.value = settings.alignmentMode;
  elements.offset.value = String(settings.offsetSeconds);
  resetTrim(settings);
  renderLapOptions(state.kinomap?.sport, settings.lapPreset);
  elements.lapDistance.value = settings.customLapDistance;
  elements.activityName.value = settings.activityName;
  setMetricSources(settings.sources);
  setFeel(settings);
  state.lapIntensities = settings.lapIntensities ?? [];
  state.segments = settings.segments ?? null;
  state.zoneChoice = settings.zoneChoice ?? null;
  elements.workoutKind.value = settings.workoutKind ?? "";
  state.cadenceManual = settings.cadenceAsPower ?? null;
  if (settings.trainerId !== undefined) {
    renderTrainerOptions(state.kinomap?.sport, settings.trainerId);
    elements.resistance.value = settings.resistance ?? "";
    delete elements.resistance.dataset.fromDefault;
  }
  if (settings.manualStart) {
    elements.manualStart.value = settings.manualStart;
    parseCurrentKinomap(true);
  }
}

const zoneOption = (value) => `${value.replaceAll("_", " ")} (${offsetLabel(zoneOffsetMinutes(value))})`;

function renderZone() {
  const select = elements.timeZone;
  if (!select.options.length) {
    for (const value of new Set([systemZone(), ...allZones()])) select.add(new Option(zoneOption(value), value));
  }
  select.options[0].textContent = `${zoneOption(systemZone())} · ${t("systemZone")}`;
  select.value = zone;
  // The offset in force right now, e.g. UTC+2 in Prague summer time.
  elements.zoneBadge.textContent = offsetLabel(zoneOffsetMinutes(zone));
  elements.manualStartLabel.textContent = t("manualStart", { zone });
}

// The export zone follows the watch recording unless one was picked for this activity.
function syncZone() {
  const next = state.zoneChoice ?? defaultZoneFor(state.fit);
  if (next !== zone) {
    setZone(next);
    // Times without a zone are read again in the new one.
    parseCurrentKinomap();
  }
  const active = activeBatchItem();
  if (active) active.timeZone = zone;
  renderZone();
}

function changeZone(value) {
  state.zoneChoice = value === defaultZoneFor(state.fit) ? null : value;
  render();
  renderBatch();
}

function activeBatchItem() {
  return state.batch?.items.find((item) => item.id === state.batch.activeId) ?? null;
}

function renderBatch() {
  renderBatchTabs({
    onSelect: selectBatchItem,
    onToggle: (item, selected) => {
      item.selected = selected;
      renderBatch();
    },
    onToggleAll: (selected) => {
      for (const item of state.batch.items) if (!item.error) item.selected = selected;
      renderBatch();
    },
  });
}

async function selectBatchItem(item) {
  const active = activeBatchItem();
  if (active === item) return;
  if (active && state.kinomap) active.settings = currentSettings();
  state.batch.activeId = item.id;
  resetTrim();
  setMetricSources();
  setFeel();
  state.zoneChoice = null;
  elements.workoutKind.value = "";
  state.cadenceManual = null;
  state.fit = null;
  state.fitFile = null;
  state.estimate = null;
  state.mode = "convert";
  elements.offset.value = "0";
  elements.estimateNote.textContent = t("estimatePending");
  renderBatch();
  await loadKinomap(item.kinomapFile, item.directoryHandle, { keepBatch: true });
  if (item.fitFile) await loadFit(item.fitFile);
  const { overrides } = item;
  if (item.settings) applySettings(item.settings);
  // Settings applied from another tab show up here and become part of this tab's own settings.
  if (overrides) {
    applySharedSettings(overrides);
    delete item.overrides;
  }
  if (item.settings || overrides) render();
}

// Lap distance, data sources, feel and effort: what "Apply settings to selected" copies.
function sharedSettings() {
  const settings = currentSettings();
  return {
    lapPreset: settings.lapPreset, customLapDistance: settings.customLapDistance, lapDistanceMeters: settings.lapDistanceMeters,
    sources: settings.sources, workoutFeel: settings.workoutFeel, workoutRpe: settings.workoutRpe,
  };
}

function applySharedSettings(shared) {
  renderLapOptions(state.kinomap?.sport, shared.lapPreset);
  elements.lapDistance.value = shared.customLapDistance;
  elements.lapCustomField.hidden = elements.lapPreset.value !== "custom";
  setMetricSources(shared.sources);
  setFeel(shared);
}

function applyToSelected() {
  const shared = sharedSettings();
  const targets = state.batch.items.filter((item) => item.selected && item.id !== state.batch.activeId);
  for (const item of targets) {
    if (item.settings) Object.assign(item.settings, shared);
    else item.overrides = shared;
  }
  showToast(t("batchApplied", { count: targets.length }));
}

async function exportBatchToFolder() {
  try {
    await exportBatch(await window.showDirectoryPicker({ id: "kinomap-fit-output", mode: "readwrite" }));
  } catch (error) {
    if (error.name !== "AbortError") setNotice(error.message, "error");
  }
}

// Each FIT goes next to its source file, or into one folder when the user picked it.
async function exportBatch(targetDirectory = null) {
  const batch = state.batch;
  const active = activeBatchItem();
  if (active && state.kinomap) active.settings = currentSettings();
  const selected = batch.items.filter((item) => item.selected);
  const counts = { saved: 0, downloaded: 0, failed: 0 };
  batch.busy = true;
  for (const item of selected) {
    item.status = "saving";
    renderBatch();
    try {
      // A folder activity never opened goes out on its sport's usual trainer and resistance.
      const settings = item.settings ?? {};
      const trainer = trainerFor(settings.trainerId ?? lastTrainerId(item.sport));
      const resistance = Number(settings.resistance ?? trainer?.defaultLevel) || null;
      const options = {
        ...(item.settings ?? rememberedSettings(item.sport)), ...item.overrides, asWatch: elements.asWatch.checked, cadenceAsPower: settings.cadenceAsPower ?? false,
        resistance, resistanceLevels: trainer?.levels,
      };
      let workout = buildBatchWorkout(item, options);
      // Unless set by hand, cadence targets go as watts for intervals and races only.
      if (settings.cadenceAsPower == null && cadenceAsPowerFor(settings.workoutKind || detectedKind(entryFromWorkout(workout)))) {
        workout = buildBatchWorkout(item, { ...options, cadenceAsPower: true });
      }
      const { saved } = await saveFit(workout.fitBytes, fitFileName(workout.activityName, t("fallbackActivity"), workout.startMs), targetDirectory ?? item.directoryHandle);
      counts[saved ? "saved" : "downloaded"] += 1;
      rememberExport(kinomapExportKey(item.kinomapFile.name));
      await rememberWorkout(workout, settings.workoutKind, { trainer: trainer?.name, resistance, kinomapActivity: kinomapActivityId(item.kinomapFile.name) });
      Object.assign(item, { status: null, failure: null, exported: true, selected: false });
    } catch (error) {
      counts.failed += 1;
      Object.assign(item, { status: "failed", failure: translateMessage(error.message) });
    }
  }
  batch.busy = false;
  renderBatch();
  if (counts.failed) setNotice(t("batchDone", counts), "error");
  else showToast(t("batchDone", counts));
}

function dateInputValue(epochMs) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(epochMs)).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function resetSummary() {
  for (const id of ["summaryDuration", "summaryDistance", "summaryCalories", "summaryHeartRate", "summaryPower", "summaryCadence", "summarySpeed"]) {
    byId(id).textContent = "—";
  }
  elements.startStamp.textContent = "—";
  byId("summaryElevation").hidden = true;
  byId("lapsPanel").hidden = true;
}

function updateFileRows() {
  elements.kinomapName.textContent = state.kinomapFile?.name ?? (state.editingEntry ? t("fromLibrary", { name: state.editingEntry.name }) : t("dropKinomap"));
  elements.kinomapName.classList.toggle("has-file", Boolean(state.kinomapFile || state.editingEntry));
  elements.fitName.textContent = state.fitFile?.name ?? t("dropFit");
  elements.fitName.classList.toggle("has-file", Boolean(state.fitFile));
  elements.kinomapDetail.textContent = state.kinomap
    ? `${state.kinomap.records.length.toLocaleString(locale())} ${t("records")} · ${sportLabel(state.kinomap.sport)} · ${state.kinomap.calories == null ? t("noPowerEstimate") : `${state.kinomap.calories} kcal`}`
    : "";
  elements.fitDetail.textContent = state.fit
    ? [`${state.fit.records.length.toLocaleString(locale())} ${t("records")}`, state.fit.sessions[0]?.sportProfileName]
      .filter(Boolean).join(" · ")
    : "";
}

function updateEstimateNote() {
  if (!state.estimate) return;
  const method = state.estimate.method === "heart-rate" ? t("estimateHr")
    : state.estimate.method === "heart-rate-power" ? t("estimatePower") : t("estimateStarts");
  const confidence = state.estimate.confidence === "low"
    ? t("confidenceLow") : `r ${displayNumber(state.estimate.correlation, 2)}`;
  elements.estimateNote.textContent = `${method} · ${state.estimate.offsetSeconds > 0 ? "+" : ""}${state.estimate.offsetSeconds} s · ${confidence}`;
}

function offsetEstimate() {
  if (!state.kinomap || !state.fit) return;
  try {
    state.estimate = estimateOffset(state.kinomap, state.fit, { alignmentMode: elements.alignmentMode.value });
    elements.offset.value = String(state.estimate.offsetSeconds);
    updateEstimateNote();
    render();
  } catch (error) {
    elements.estimateNote.textContent = translateMessage(error.message);
  }
}

function parseCurrentKinomap(manual = false) {
  if (!state.kinomapText) return;
  const fileDate = state.kinomapFile?.lastModified || Date.now();
  const initial = parseKinomap(state.kinomapText, { fallbackStartMs: fileDate, timeZone: zone });
  if (initial.needsManualStart) {
    elements.manualPanel.hidden = false;
    if (!elements.manualStart.value) elements.manualStart.value = dateInputValue(fileDate);
    state.kinomap = parseKinomap(state.kinomapText, {
      fallbackStartMs: fileDate,
      manualStart: manual || elements.manualStart.value ? elements.manualStart.value : undefined,
      timeZone: zone,
    });
  } else {
    elements.manualPanel.hidden = true;
    elements.manualStart.value = "";
    state.kinomap = initial;
  }
}

async function loadKinomap(file, sourceDirectoryHandle = null, { keepBatch = false, fileHandle = null } = {}) {
  if (!file) return;
  if (!keepBatch && state.batch) {
    // Leaving the folder also drops the watch FIT paired with its open activity.
    Object.assign(state, { batch: null, fit: null, fitFile: null, estimate: null, mode: "convert", zoneChoice: null });
    renderBatch();
  }
  if (!keepBatch) {
    state.zoneChoice = null;
    elements.workoutKind.value = "";
    byId("heartRateBadToggle").checked = false;
    state.cadenceManual = null;
    resetTrim();
    setMetricSources();
    setFeel();
  }
  state.error = null;
  state.editingEntry = null;
  state.outputDirectoryHandle = sourceDirectoryHandle;
  state.kinomapFileHandle = fileHandle;
  try {
    state.kinomapFile = file;
    elements.activityName.value = `Kinomap - ${titleFromKinomapFileName(file.name) || t("fallbackActivity")}`;
    state.kinomapText = await file.text();
    elements.manualStart.value = "";
    parseCurrentKinomap();
    applySavedLapDistance(state.kinomap.sport);
    // One of the user's own Kinomap workouts with its steps saved: the laps follow them once the workout is built.
    state.planFrom = null;
    state.savedPlan = keepBatch ? null : kinomapPlanFor(state.kinomap.sport, elements.activityName.value);
    updateFileRows();
    if (state.fit) offsetEstimate();
    else render();
  } catch (error) {
    state.kinomap = null;
    state.error = { key: "fileReadKinomap", message: error.message };
    render();
  }
}

async function loadFit(file) {
  if (!file) return;
  state.error = null;
  try {
    state.fitFile = file;
    state.fit = decodeGarminFit(await file.arrayBuffer());
    state.mode = "merge";
    updateFileRows();
    updateModeButtons();
    if (state.kinomap) offsetEstimate();
    else render();
  } catch (error) {
    state.fit = null;
    state.error = { key: "fileReadFit", message: error.message };
    render();
  }
}

function updateModeButtons() {
  for (const button of document.querySelectorAll(".mode-button")) {
    const active = button.dataset.mode === state.mode;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
  }
  elements.alignmentPanel.hidden = state.mode !== "merge";
  elements.sourcesPanel.hidden = state.mode !== "merge";
}

// Lap types marked in the lap table; by interval laps the type belongs to the segment the lap comes from.
function intensitySelect(lap, index) {
  return intensitySelectElement(lap.intensity, `${t("lapType")} ${index + 1}`, (value) => {
    const segments = state.result?.segments;
    if (segments) {
      const owner = [...segments].reverse().find((segment) => segment.startMs <= lap.startMs) ?? segments[0];
      state.segments = segments.map((segment) => (segment === owner ? { ...segment, intensity: value } : { ...segment }));
    } else {
      const intensities = [...state.lapIntensities];
      intensities[index] = value;
      state.lapIntensities = intensities;
    }
    render();
  });
}

// The laps written to the FIT, as Garmin Connect will list them.
function renderLaps(laps, sport) {
  const panel = byId("lapsPanel");
  panel.hidden = !laps?.length;
  if (!laps?.length) return;
  const value = (number, unit = "", digits = 0) => (number == null ? "—" : `${displayNumber(number, digits)}${unit}`);
  const columns = [
    [t("lapColumn"), (lap, index) => String(index + 1)],
    [t("lapType"), (lap, index) => intensitySelect(lap, index)],
    ...(state.result?.segments ? [[t("segmentTarget"), (lap) => (lap.target ? `${lap.target} ${lap.targetType === "power" ? "W" : cadenceUnit(sport)}` : "—")]] : []),
    [t("lapTime"), (lap) => formatDuration(lap.timerSeconds)],
    [t("lapDistanceColumn"), (lap) => (lap.distance >= 1000 ? value(lap.distance / 1000, " km", 2) : value(lap.distance, " m"))],
    [sport === "cycling" ? t("lapSpeed") : t("lapPace"), (lap) => speedText(lap.avgSpeed, sport)],
    [t("lapHeartRate"), (lap) => value(lap.avgHeartRate, " bpm")],
    [t("lapPower"), (lap) => value(lap.avgPower, " W")],
    [t("lapCadence"), (lap) => value(lap.avgCadence, sport === "running" ? " spm" : " rpm")],
    ...(sport === "rowing" ? [
      [t("lapStrokes"), (lap) => value(lap.cycles)],
      [t("lapStrokeDistance"), (lap) => value(lap.avgStrokeDistance, "", 1)],
      [t("lapPowerPerStroke"), (lap) => value(powerPerStroke(lap.avgPower, lap.avgCadence), "", 1)],
    ] : []),
  ];
  const head = document.createElement("tr");
  head.append(...columns.map(([title]) => Object.assign(document.createElement("th"), { textContent: title })));
  const rows = laps.map((lap, index) => {
    const row = document.createElement("tr");
    row.className = `is-${lap.intensity}`;
    row.append(...columns.map(([title, cell]) => {
      const content = cell(lap, index);
      const td = document.createElement("td");
      td.dataset.label = title;
      if (content instanceof Node) td.append(content);
      else td.textContent = content;
      return td;
    }));
    return row;
  });
  byId("lapsTable").replaceChildren(head, ...rows);
}

// A new weight in the settings shows at once in the open workout's W/kg.
window.addEventListener("settings-change", () => {
  if (state.result) renderSummary(state.result.summary, state.result.startMs, state.result.endMs, state.result.sport);
});

function renderSummary(summary, startMs, endMs, sport) {
  byId("summaryDuration").textContent = formatDuration(summary.timerSeconds);
  byId("summaryDistance").textContent = `${displayNumber(summary.distance / 1000, 2)} km`;
  byId("summaryCalories").textContent = `${displayNumber(summary.calories)} kcal`;
  const elevation = byId("summaryElevation");
  elevation.hidden = summary.ascent == null;
  elevation.textContent = t("elevation", { ascent: displayNumber(summary.ascent), descent: displayNumber(summary.descent) });
  byId("summaryHeartRate").textContent = summary.avgHeartRate == null
    ? "—" : `${displayNumber(summary.avgHeartRate)} / ${displayNumber(summary.maxHeartRate)} bpm`;
  byId("summaryPower").textContent = summary.avgPower == null
    ? "—" : `${displayNumber(summary.avgPower)} / ${displayNumber(summary.maxPower)} W${perKgText(summary.avgPower, startMs) ? ` · ${perKgText(summary.avgPower, startMs)}` : ""}${sport === "rowing" && powerPerStroke(summary.avgPower, summary.avgCadence) != null ? ` · ${displayNumber(powerPerStroke(summary.avgPower, summary.avgCadence), 1)} ${t("lapPowerPerStroke")}` : ""}`;
  byId("summaryCadenceLabel").textContent = t("cadence");
  byId("summaryCadence").textContent = summary.avgCadence == null
    ? "—" : `${displayNumber(summary.avgCadence)} / ${displayNumber(summary.maxCadence)} ${cadenceUnit(sport)}`;
  const speedLabel = byId("summarySpeedLabel");
  const speedValue = byId("summarySpeed");
  if (summary.avgSpeed == null || summary.avgSpeed <= 0) {
    speedLabel.textContent = t("genericSpeed");
    speedValue.textContent = "—";
  } else if (sport === "cycling") {
    speedLabel.textContent = t("averageSpeed");
    speedValue.textContent = `${displayNumber(summary.avgSpeed * 3.6, 1)} km/h`;
  } else {
    speedLabel.textContent = t("averagePace");
    speedValue.textContent = speedText(summary.avgSpeed, sport);
  }
  elements.startStamp.textContent = timeRange(startMs, endMs);
}

// Step 1 shows only the inputs; once a recording is open the workspace replaces it until "Change files".
function showView(view) {
  const setup = view === "setup";
  byId("setupView").hidden = !setup;
  byId("workspaceView").hidden = setup;
  byId(setup ? "setupNoticeSlot" : "workspaceNoticeSlot").append(elements.notice);
  window.scrollTo({ top: 0 });
  drawChart();
}

function updateContext() {
  // A new activity or one opened from the library; the key keeps the heading translated on a language switch.
  const title = byId("summaryTitle");
  title.dataset.i18n = state.editingEntry ? "summaryEditing" : "summary";
  title.textContent = t(title.dataset.i18n);
  byId("continueButton").disabled = !state.kinomap;
  const files = [state.kinomapFile?.name ?? (state.editingEntry && t("fromLibrary", { name: state.editingEntry.name })), state.fitFile?.name].filter(Boolean).join(" + ");
  byId("contextSummary").textContent = state.batch
    ? `${t("contextFolder", { count: state.batch.items.length })} · ${files}`
    : files;
}

function renderChecks() {
  // The offset estimate only speaks for the alignment while the offset still holds its value.
  const estimate = state.estimate && Number(elements.offset.value) === state.estimate.offsetSeconds ? state.estimate : null;
  const trimmed = Number(elements.trimStart.value) > 0 || Number(elements.trimEnd.value) > 0;
  const issues = checkWorkout(state.result, { kinomap: state.kinomap, estimate, trimmed });
  const list = byId("checksList");
  list.replaceChildren(...issues.map((issue) => {
    const item = document.createElement("li");
    item.className = `check is-${issue.severity}`;
    item.textContent = t(issue.code, issue.values);
    return item;
  }));
  list.hidden = !issues.length;
  const active = activeBatchItem();
  if (active && JSON.stringify(active.issues) !== JSON.stringify(issues)) {
    active.issues = issues;
    renderBatch();
  }
}

// The converter's typed values checked and marked field by field; false when any is wrong.
function converterFieldsValid() {
  const records = state.kinomap?.records ?? [];
  const duration = records.length > 1 ? Math.floor((records.at(-1).timeMs - records[0].timeMs) / 1000) : null;
  const day = 86_400;
  const checks = [
    checkNumber(elements.offset, { min: -day, max: day }) !== undefined,
    checkNumber(elements.resistance, { min: 1, max: trainerFor(elements.trainer.value)?.levels ?? 100 }) !== undefined,
    checkText(elements.activityName, { maxLength: 255 }) !== undefined,
  ];
  if (elements.lapPreset.value === "custom") checks.push(checkNumber(elements.lapDistance, { min: 10, max: 100_000, required: true }) !== undefined);
  else markField(elements.lapDistance, null);
  const start = checkNumber(elements.trimStart, { min: 0, max: duration });
  const end = checkNumber(elements.trimEnd, { min: 0, max: duration });
  checks.push(start !== undefined, end !== undefined);
  // Together the two trims must leave something of the activity.
  if (start !== undefined && end !== undefined && duration != null && (start ?? 0) + (end ?? 0) >= duration) {
    markField(elements.trimEnd, t("trimTooLong", { duration: formatDuration(duration) }));
    checks.push(false);
  }
  return checks.every(Boolean);
}

function render() {
  syncZone();
  renderTrimStatus();
  updateModeButtons();
  updateFileRows();
  updateContext();
  state.result = null;
  state.saved = false;
  elements.export.disabled = true;
  byId("saveLibraryButton").disabled = true;
  elements.liveState.classList.remove("is-ready");
  elements.liveState.lastChild.textContent = t("waiting");
  resetSummary();
  byId("checksList").hidden = true;

  if (state.error) {
    setNotice(t(state.error.key, { message: translateMessage(state.error.message) }), "error");
  } else if (!state.kinomap) {
    setNotice(t("waitingForKinomap"));
  } else if (state.mode === "merge" && !state.fit) {
    setNotice(t("missingFit"));
  } else if (state.kinomap.needsManualStart && !elements.manualStart.value) {
    setNotice(t("confirmStart"), "error");
  } else if (!converterFieldsValid()) {
    setNotice(t("fieldsInvalid"), "error");
  } else {
    try {
      state.result = buildWorkout(
        state.kinomap,
        state.mode === "merge" ? state.fit : null,
        {
          timeZone: zone,
          alignmentMode: elements.alignmentMode.value,
          offsetSeconds: elements.offset.value,
          trimStartSeconds: elements.trimStart.value,
          trimEndSeconds: elements.trimEnd.value,
          lapDistanceMeters: lapDistanceValue(),
          sources: metricSources(),
          ...feelSettings(),
          lapIntensities: state.lapIntensities,
          segments: state.segments,
          activityName: elements.activityName.value,
          asWatch: elements.asWatch.checked,
          cadenceAsPower: elements.cadenceAsPower.checked,
          resistance: elements.resistance.value,
          resistanceLevels: trainerFor(elements.trainer.value)?.levels,
        },
      );
      if (applySavedPlan()) return;
      const { segments } = state.result;
      elements.lapNote.textContent = segments
        ? segments.length ? t("lapCount", { count: state.result.laps.length }) : t("intervalsNone")
        : state.result.lapDistance > 0 ? t("lapCount", { count: state.result.laps.length }) : "";
      if (state.planFrom && segments?.length) elements.lapNote.textContent += ` · ${t("planFromSaved", { name: state.planFrom })}`;
      renderSummary(state.result.summary, state.result.startMs, state.result.endMs, state.result.sport);
      renderLaps(state.result.laps, state.result.sport);
      // The automatic option shows the kind the library would give this workout.
      const detected = detectedKind(entryFromWorkout(state.result));
      renderKindOptions(elements.workoutKind, detected, elements.workoutKind.value, state.result.sport);
      // Unless set by hand for this activity, cadence targets go as watts for intervals and races only.
      const cadenceWanted = state.cadenceManual ?? cadenceAsPowerFor(elements.workoutKind.value || detected);
      if (elements.cadenceAsPower.checked !== cadenceWanted && !cadenceRerender) {
        elements.cadenceAsPower.checked = cadenceWanted;
        cadenceRerender = true;
        try {
          render();
        } finally {
          cadenceRerender = false;
        }
        return;
      }
      renderChecks();
      elements.export.disabled = false;
      byId("saveLibraryButton").disabled = false;
      elements.liveState.classList.add("is-ready");
      elements.liveState.lastChild.textContent = t("ready");
      const warnings = state.result.warnings.map(translateMessage);
      if (state.kinomap.needsManualStart) warnings.push(t("manualTimeNote"));
      setNotice(warnings.join(" "), warnings.length ? "" : "success");
    } catch (error) {
      setNotice(error.message, "error");
    }
  }
  drawChart();
}

// An activity from the library opens in the converter as a conversion of the records the library kept,
// with its name, type, trainer, feel and laps as saved; saving it replaces the library's activity.
async function openLibraryEntry(entry) {
  if (!(await confirmLeave())) return;
  const workout = workoutFromEntry(entry);
  if (workout.records.length < 2) return;
  Object.assign(state, {
    batch: null, fit: null, fitFile: null, estimate: null, mode: "convert", zoneChoice: null, error: null, cadenceManual: null,
    kinomapFile: null, kinomapText: null, kinomapFileHandle: null, outputDirectoryHandle: null, editingEntry: entry,
  });
  renderBatch();
  state.kinomap = {
    sport: entry.sport, subSport: workout.subSport, startMs: entry.startMs, records: workout.records,
    calories: entry.summary?.calories ?? null, warnings: [],
  };
  elements.manualPanel.hidden = true;
  elements.manualStart.value = "";
  elements.offset.value = "0";
  setMetricSources();
  setFeel({ ...defaultFeel, ...rememberedFeel(), ...Object.fromEntries(["workoutFeel", "workoutRpe"].filter((key) => entry.summary?.[key] != null).map((key) => [key, entry.summary[key]])) });
  applySavedLapDistance(entry.sport);
  const laps = entry.laps ?? [];
  // Interval laps come back as the intervals they were cut by; distance laps as their distance, with their types.
  const segments = entry.intervalLaps
    ? laps.map(({ startMs, intensity, targetType, target, resistance }) => ({ startMs, intensity: intensity ?? "active", targetType, target, resistance }))
    : null;
  const lapDistance = String(Math.round(laps[0]?.distance ?? 0));
  const byDistance = !segments && laps.length >= 2 && (lapDistancePresets[entry.sport] ?? []).map(String).includes(lapDistance);
  if (segments) renderLapOptions(entry.sport, "intervals");
  else if (byDistance) renderLapOptions(entry.sport, lapDistance);
  resetTrim({ segments, lapIntensities: byDistance ? laps.map((lap) => lap.intensity ?? "active") : [] });
  const trainer = trainers().find((candidate) => candidate.sport === entry.sport && candidate.name === entry.trainer);
  if (trainer) {
    renderTrainerOptions(entry.sport, trainer.id);
    useDefaultResistance();
  }
  if (entry.resistance) {
    elements.resistance.value = entry.resistance;
    delete elements.resistance.dataset.fromDefault;
  }
  elements.activityName.value = entry.name;
  elements.workoutKind.value = entry.kind ?? "";
  byId("heartRateBadToggle").checked = Boolean(entry.heartRateBad);
  render();
  // The converter's tab first, then its workspace over the file picking it may have shown.
  openConverter();
  showView("workspace");
  // As opened, so leaving it unchanged does not ask.
  state.openedAs = workoutFingerprint();
}

// An activity worked on and not saved yet asks before it is left; one opened from the library only once it was changed.
async function confirmLeave() {
  if (!state.result || state.saved || state.batch) return true;
  if (state.editingEntry && state.openedAs && workoutFingerprint() === state.openedAs) return true;
  return confirmDialog({ title: t("leaveUnsaved"), ok: t("settingsDiscard"), danger: true });
}

// Add starts over: no files, nothing opened from the library.
function resetConverter() {
  Object.assign(state, {
    batch: null, fit: null, fitFile: null, kinomap: null, kinomapFile: null, kinomapText: null, kinomapFileHandle: null,
    outputDirectoryHandle: null, editingEntry: null, openedAs: null, estimate: null, mode: "convert", zoneChoice: null, error: null, saved: false,
  });
  renderBatch();
  render();
}

async function loadFolder(files) {
  const items = await planBatch(files, { timeZone: systemZone(), fallbackTitle: t("fallbackActivity"), exportedKeys: exportedKeys() });
  const first = items.find((item) => !item.error);
  if (!first) {
    setNotice(t("noFolderKinomap"), "error");
    return;
  }
  // A single activity opens straight in the editor; several become preview tabs, opening the newest one.
  state.batch = items.length > 1 ? { items, activeId: null, busy: false } : null;
  if (state.batch) {
    await selectBatchItem(first);
  } else {
    state.fit = null;
    state.fitFile = null;
    await loadKinomap(first.kinomapFile, first.directoryHandle);
    if (first.fitFile) await loadFit(first.fitFile);
  }
  if (state.kinomap) showView("workspace");
}

async function chooseFolder() {
  if (typeof window.showDirectoryPicker !== "function") {
    elements.folderInput.click();
    return;
  }
  try {
    const directoryHandle = await window.showDirectoryPicker({ mode: "readwrite" });
    await loadFolder(await collectDirectoryFiles(directoryHandle));
  } catch (error) {
    if (error.name !== "AbortError") setNotice(error.message, "error");
  }
}

// Picking the Kinomap file through the file system API keeps its handle, so the export can be saved beside it.
byId("kinomapButton").addEventListener("click", async () => {
  if (typeof window.showOpenFilePicker !== "function") {
    elements.kinomapInput.click();
    return;
  }
  try {
    const [handle] = await window.showOpenFilePicker({
      id: "kinomap-source",
      types: [{ description: "Kinomap TCX / PWX", accept: { "application/xml": [".tcx", ".pwx"] } }],
    });
    await loadKinomap(await handle.getFile(), null, { fileHandle: handle });
  } catch (error) {
    if (error.name !== "AbortError") elements.kinomapInput.click();
  }
});
// iOS knows no file types for .tcx, .pwx or .fit, so an accept list greys them out in its picker; there every file can be picked and is checked after.
if (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) {
  for (const input of document.querySelectorAll("input[type=file][accept]")) input.removeAttribute("accept");
}
byId("continueButton").addEventListener("click", () => showView("workspace"));
byId("changeFilesButton").addEventListener("click", () => showView("setup"));
byId("fitButton").addEventListener("click", () => elements.fitInput.click());
byId("folderButton").addEventListener("click", chooseFolder);
elements.kinomapInput.addEventListener("change", (event) => loadKinomap(event.target.files[0]));
elements.fitInput.addEventListener("change", async (event) => {
  await loadFit(event.target.files[0]);
  // A watch FIT picked by hand replaces the paired one of the open folder activity.
  const active = activeBatchItem();
  if (active && state.fit) Object.assign(active, { fitFile: state.fitFile, fit: state.fit });
  renderBatch();
});
elements.folderInput.addEventListener("change", (event) => loadFolder(event.target.files));
elements.manualStart.addEventListener("input", () => {
  parseCurrentKinomap(true);
  updateFileRows();
  render();
});
elements.offset.addEventListener("input", render);
elements.alignmentMode.addEventListener("change", () => {
  elements.alignmentHint.textContent = elements.alignmentMode.value === "absolute" ? t("timeUTC") : t("elapsedAlignment");
  render();
});
byId("trimToggle").addEventListener("click", () => showTrim(!isTrimMode()));
elements.trainer.addEventListener("change", () => {
  const sport = state.kinomap?.sport;
  if (sport) rememberTrainer(sport, elements.trainer.value);
  renderTrainerOptions(sport);
  useDefaultResistance();
});
elements.resistance.addEventListener("input", () => {
  delete elements.resistance.dataset.fromDefault;
  render();
});
// The exercises' catalogue from the gear's menu, which closes as it opens.
const closeTopbarMore = () => {
  byId("topbarMore").classList.remove("is-open");
  byId("topbarMoreButton").setAttribute("aria-expanded", "false");
};
setupExercises(closeTopbarMore);
// The Exercises dialog's Set tab: sets built automatically or by hand, saved and planned.
setupRoutine();
setupSettings({ currentSport: () => state.kinomap?.sport, onTrainers: () => {
  const sport = state.kinomap?.sport;
  renderTrainerOptions(sport, elements.trainer.value || lastTrainerId(sport));
  if (elements.resistance.dataset.fromDefault) useDefaultResistance();
} });
byId("editIntervalsButton").addEventListener("click", () => {
  if (!state.result) return;
  openIntervalsDialog(state.result, state.result.segments, (segments) => {
    state.segments = segments;
    state.planFrom = null;
    render();
  }, { trainer: trainerFor(elements.trainer.value), resistance: Number(elements.resistance.value) || null });
});
byId("trimReset").addEventListener("click", () => {
  elements.trimStart.value = "0";
  elements.trimEnd.value = "0";
  render();
});
elements.trimStart.addEventListener("input", render);
elements.trimEnd.addEventListener("input", render);
elements.lapDistance.addEventListener("input", () => {
  saveLapDistance();
  render();
});
elements.lapPreset.addEventListener("change", () => {
  elements.lapCustomField.hidden = elements.lapPreset.value !== "custom";
  byId("editIntervalsButton").hidden = elements.lapPreset.value !== "intervals";
  // Another lap split drops the saved steps; intervals again estimate them from the data.
  state.segments = null;
  state.planFrom = null;
  saveLapDistance();
  render();
});
elements.activityName.addEventListener("input", render);
elements.timeZone.addEventListener("change", () => changeZone(elements.timeZone.value));
for (const select of Object.values(elements.sources)) select.addEventListener("change", render);
elements.workoutRpe.addEventListener("input", () => {
  renderRpeLabel();
  saveDefaults(feelSettings());
  render();
});
byId("autoOffsetButton").addEventListener("click", offsetEstimate);
// A saved activity goes back to the tab it was added or edited from.
const afterSave = (saved) => {
  if (!saved) return;
  state.saved = true;
  leaveConverter();
};
elements.export.addEventListener("click", async () => afterSave(await exportFit()));
byId("saveLibraryButton").addEventListener("click", async () => afterSave(await saveToLibrary()));
byId("addButton").addEventListener("click", async () => {
  if (!(await confirmLeave())) return;
  resetConverter();
  openConverter();
  showView("setup");
});
byId("batchExportButton").addEventListener("click", () => exportBatch());
byId("batchFolderExportButton").addEventListener("click", exportBatchToFolder);
byId("batchApplyButton").addEventListener("click", applyToSelected);
elements.lightThemeButton.addEventListener("click", () => setTheme("light"));
elements.darkThemeButton.addEventListener("click", () => setTheme("dark"));
elements.languageButton.addEventListener("click", () => setLanguageMenu(elements.languageMenu.hidden));
elements.languageButton.addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    setLanguageMenu(true);
    elements.languageMenu.querySelector(`[data-language="${state.language}"]`).focus();
  }
});
for (const option of elements.languageMenu.querySelectorAll("[data-language]")) {
  option.addEventListener("click", () => {
    setLanguage(option.dataset.language);
    setLanguageMenu(false);
    elements.languageButton.focus();
  });
  option.addEventListener("keydown", (event) => {
    const options = [...elements.languageMenu.querySelectorAll("[data-language]")];
    const index = options.indexOf(option);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      options[(index + (event.key === "ArrowDown" ? 1 : options.length - 1)) % options.length].focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setLanguageMenu(false);
      elements.languageButton.focus();
    }
  });
}
document.addEventListener("pointerdown", (event) => {
  if (!elements.languageControl.contains(event.target)) setLanguageMenu(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !elements.languageMenu.hidden) {
    setLanguageMenu(false);
    elements.languageButton.focus();
  }
});

for (const [tileId, input, accepts] of [
  ["kinomapDrop", elements.kinomapInput, /\.(tcx|pwx)$/i],
  ["fitDrop", elements.fitInput, /\.fit$/i],
]) {
  const tile = byId(tileId);
  tile.addEventListener("dragover", (event) => { event.preventDefault(); tile.classList.add("is-dragging"); });
  tile.addEventListener("dragleave", () => tile.classList.remove("is-dragging"));
  tile.addEventListener("drop", async (event) => {
    event.preventDefault();
    tile.classList.remove("is-dragging");
    const files = [...event.dataTransfer.files];
    const index = files.findIndex((item) => accepts.test(item.name));
    // The handle has to be asked for while the drop event is still running.
    const handle = event.dataTransfer.items[index]?.getAsFileSystemHandle?.();
    if (input === elements.kinomapInput) loadKinomap(files[index], null, { fileHandle: await handle?.catch(() => null) ?? null });
    else loadFit(files[index]);
  });
}

for (const button of document.querySelectorAll(".mode-button")) {
  button.addEventListener("click", () => {
    state.mode = button.dataset.mode;
    render();
  });
}

setupChartTrim(render);
setupChartLegend();
setupLibrary({ onEdit: openLibraryEntry, onRestore: () => {
  const sport = state.kinomap?.sport;
  renderTrainerOptions(sport, lastTrainerId(sport));
  if (elements.resistance.dataset.fromDefault) useDefaultResistance();
} });
setupCompare({ onConverter: drawChart, canLeave: confirmLeave });
setupActivity({ onCompare: openInCompare, onEdit: openLibraryEntry });
// Marking the heart rate as read wrong is a change to save.
byId("heartRateBadToggle").addEventListener("change", () => render());
// The version the page was built as, beside what the app does.
const appVersion = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "";
for (const element of document.querySelectorAll(".app-version")) element.textContent = appVersion ? `v ${appVersion}` : "";
setupCloud();
setupInfoNotes();
setupTips();
const observer = new ResizeObserver(drawChart);
observer.observe(elements.chart);
setTheme(savedTheme(), false);
setZone(systemZone());
setMetricSources();
setLanguage(savedLanguage(), false);
setFeel();
render();

// Installable and offline in the built app; the dev server stays uncached.
// A new release takes over the open page; offer a reload instead of switching under the user's hands.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController) byId("updateToast").hidden = false;
  });
  navigator.serviceWorker.register("./sw.js")
    .then((registration) => window.setInterval(() => registration.update().catch(() => {}), 60 * 60 * 1000))
    .catch(() => {});
  byId("updateReload").addEventListener("click", () => window.location.reload());
}
// Reporting the export as a Garmin watch is on unless turned off; the choice is remembered.
if (savedDefaults().asWatch === false) {
  elements.asWatch.checked = false;
  render();
}
elements.asWatch.addEventListener("change", () => {
  saveDefaults({ asWatch: elements.asWatch.checked });
  render();
});

// Writing cadence targets as watts follows the kind of workout (on for intervals and races); a click sets it
// by hand for this activity only, and picking another kind hands it back to the kind.
elements.cadenceAsPower.addEventListener("change", () => {
  state.cadenceManual = elements.cadenceAsPower.checked;
  render();
});
elements.workoutKind.addEventListener("change", () => {
  state.cadenceManual = null;
  render();
});
