// The Exercises dialog's Set tab: a set built automatically (a style, an area and a length, or a style's own
// choices) or by hand (the exercises picked, ordered and dosed), shown with its figures and run in the same player
// as the warm-up and the stretching. A set can be saved to run again as it is, and put on weekdays in the plan.
// The choices are remembered; a set done is logged by day.
import { allEntries } from "./entries.js";
import { element } from "./dom.js";
import { dayKey, dayMs, mondayOf, todayKey } from "../dates.js";
import { confirmDialog } from "./confirm.js";
import { areasOf, gearStyleTools, gearTools, balanceReps, balanceWeak, pilatesLevels, breathTechniques, breathMinutes, buildRoutine, byLength, defaultDose, exerciseGroups, logRoutine, plannedRoutines, planItems, planHasSaved, togglePlanDay, withoutSaved, morningSet, morningSetId, weekCount, nextLevel, recordFeel, stabilityFeels, routineAims, routineAreas, routineMinutes, routineStyles, stabilityChains, stabilityLevels, weakerExtra, trainingStyles, warmupKinds, stretchKinds } from "../routines.js";
import { exercises, strengthLevel } from "../recovery.js";
import { askStrengthFeel, dose, figures, minutesText, nameLine, openExercises, playSteps, strengthFeel, strengthLog, warmupLog } from "./recovery.js";
import { videoButton } from "./video.js";
import { hoverTip, richTip } from "./info.js";
import { saveDefaults, savedDefaults, settingsChanged } from "./preferences.js";
import { saveEntries } from "../library.js";
import { byId, locale, t, zone } from "./context.js";
import { showToast } from "./toast.js";

const button = (className, text, onClick, label = null) => {
  const item = element("button", className, text);
  item.type = "button";
  if (label) item.setAttribute("aria-label", label);
  item.addEventListener("click", onClick);
  return item;
};
// The day's last rowing workout not yet stretched after, which a stretching done here ticks as the Today card's does.
const unstretched = async (day) => (await allEntries()).filter((entry) => entry.sport === "rowing" && !entry.stretched && dayKey(entry.startMs, zone) === day).sort((a, b) => a.startMs - b.startMs).at(-1) ?? null;

export const routineLog = () => savedDefaults().routineLog ?? {};
export const routinePlan = () => savedDefaults().routinePlan ?? {};
// Saved sets, each as it was when saved: [{ id, name, set: { style, minutes, exercises, seconds, reps, steps } }].
// One per id: a set added twice (the morning offer tapped twice) shows and plays once.
export const routineSaved = () => (savedDefaults().routineSaved ?? []).filter((entry, index, list) => list.findIndex((item) => item.id === entry.id) === index);
export const stabilityLog = () => savedDefaults().stabilityLog ?? {};
// A weekday's short name in the app's language, 0 Monday (1 January 2024 was one).
const weekdayName = (weekday, form = "short") => new Intl.DateTimeFormat(locale(), { weekday: form, timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + weekday)));
// A set's short description: its name when it has one, else "Yin yoga 15 min".
const setText = (set) => set.name ? `${set.name} · ${set.minutes} min` : t("routineWhat", { style: t(`routineStyle_${set.style}`), minutes: set.minutes });
// mode: "auto" or "custom"; levels: each stabilization chain's level; ball: the pelvis's ball moves; weak, reps:
// the balance's; custom: the hand-made set, [{ id, seconds | reps }].
const choice = () => ({ mode: "auto", tool: "band", style: "mobility", area: "all", minutes: 10, aim: "keep", levels: { front: 1, back: 1, side: 1 }, ball: true, weak: "none", reps: 10, level: "basic", technique: "resonant", breathMinutes: 5, custom: [], ...(savedDefaults().routine ?? {}) });
const saveChoice = (change) => saveDefaults({ routine: { ...choice(), ...change } });
// What the set is built from: the hand-made list, or the automatic choice, without the ball where there is none
// and with a tool that is there.
// Every piece of equipment is offered; each exercise's card names what it takes.
const owned = () => gearTools;
const ownTools = () => gearStyleTools;
const current = (picked = choice()) => {
  if (picked.mode === "custom") return { style: "custom", custom: picked.custom ?? [] };
  const tools = ownTools();
  // The sets around rowing: the short warm-up's and the stretching's turn by today, strength at the level reached.
  const around = { day: todayKey(zone), strengthSteps: strengthLevel(strengthLog(), todayKey(zone), strengthFeel()).steps };
  return { ...picked, ...around, ball: picked.ball !== false, tool: tools.includes(picked.tool) ? picked.tool : tools[0] ?? null };
};

// A row of buttons, one pressed, its value saved on a click.
function segmented(holder, values, label, now, onPick) {
  holder.replaceChildren(...values.map((value) => {
    const item = button("", label(value), () => onPick(value));
    item.setAttribute("aria-pressed", String(value === now));
    return item;
  }));
}

// The hand-made set: the exercises in their order, each with its time or repeats, moved up or down or taken out.
function renderCustom(picked) {
  const list = picked.custom ?? [];
  const update = (next) => { saveChoice({ custom: next }); render(); };
  byId("routineCustomList").replaceChildren(...(list.length ? list.map((item, index) => {
    const row = element("li", "routine-custom-item");
    const name = element("span", "routine-custom-name", t(`recovery_${item.id}`));
    const counted = Boolean(item.reps);
    const amount = Object.assign(document.createElement("input"), { type: "number", min: "1", max: counted ? "50" : "600", step: counted ? "1" : "5", value: String(counted ? item.reps : item.seconds ?? exercises[item.id].seconds), className: "routine-custom-amount" });
    amount.setAttribute("aria-label", t(`recovery_${item.id}`));
    amount.addEventListener("change", () => {
      const value = Math.max(1, Math.round(Number(amount.value) || 0));
      update(list.map((entry, at) => (at === index ? { id: entry.id, ...(entry.side ? { side: entry.side } : {}), ...(counted ? { reps: value } : { seconds: value }) } : entry)));
    });
    const sided = exercises[item.id].sides > 1;
    const unit = element("span", "routine-custom-unit", `${t(counted ? "routineUnitReps" : "routineUnitSeconds")}`);
    // Left and right, both on by default (the unit then says no "per side": the toggles do, and it does not jump); one can be turned off (not both), to do that side alone, the other
    // maybe later in the set.
    const sides = element("div", "segmented routine-custom-sides");
    if (sided) {
      sides.setAttribute("role", "group");
      sides.setAttribute("aria-label", t("routineSidesLabel"));
      sides.append(...[1, 2].map((side) => {
        const on = !item.side || item.side === side;
        const toggle = button("", t(`routineSideShort_${side}`), () => {
          const other = side === 1 ? 2 : 1;
          const otherOn = !item.side || item.side === other;
          if (on && !otherOn) return;
          const next = on ? other : null;
          update(list.map((entry, at) => (at === index ? (({ side: _, ...rest }) => (next ? { ...rest, side: next } : rest))(entry) : entry)));
        }, t(`recoverySide_${side}`));
        toggle.setAttribute("aria-pressed", String(on));
        return toggle;
      }));
    }
    const move = (by) => {
      const next = [...list];
      const [taken] = next.splice(index, 1);
      next.splice(index + by, 0, taken);
      update(next);
    };
    const up = button("link-button routine-custom-first", "↑", () => move(-1), t("routineUp"));
    up.disabled = index === 0;
    const down = button("link-button", "↓", () => move(1), t("routineDown"));
    down.disabled = index === list.length - 1;
    row.append(name, amount, unit, ...(sided ? [sides] : []), up, down, button("link-button icon-x", "", () => update(list.filter((_, at) => at !== index)), t("routineRemove")));
    return row;
  }) : [element("li", "field-note", t("routineCustomEmpty"))]));
}

// An exercise's card: its figures, name and mode, dose, how-to and the book's video; more: anything added under it.
function card(id, doseText, more = []) {
  const item = element("li", "recovery-item");
  const pictures = element("div", "recovery-views");
  pictures.append(...figures(id));
  const text = element("div", "recovery-text");
  text.append(nameLine(id), element("span", "recovery-dose", doseText), element("p", "", t(`recoveryHow_${id}`)));
  // Short labels, so all three fit in a card's row; the video's number in its tooltip.
  const video = exercises[id].book ? videoButton(exercises[id].book) : null;
  if (video) {
    video.textContent = `▶ ${t("videoShort")}`;
    hoverTip(video, t("videoPlay", { video: exercises[id].book }));
  }
  if (exercises[id].book && !video) text.append(element("span", "field-note exercises-sets", t("routineBook", { video: exercises[id].book })));
  // The buttons in one row at the card's foot, so cards side by side line them up.
  const actions = element("div", "recovery-actions");
  actions.append(...(video ? [video] : []), button("outline-button routine-try", `▶ ${t("routineTry")}`, () => tryExercise(id)), ...more);
  item.append(pictures, text, actions);
  return item;
}

// One exercise tried in the player, to see and hear it before a set: a short pause with its spoken cue, then a
// short go of it, one side only; two breaths of a breathing exercise. Nothing is logged.
const trySeconds = 30;
const tryReps = 5;
function tryExercise(id) {
  const exercise = exercises[id];
  const length = exercise.pattern ? 2 * exercise.pattern.reduce((sum, [, seconds]) => sum + seconds, 0) : Math.min(exercise.seconds ?? trySeconds, trySeconds);
  const work = { type: "work", id, side: exercise.sides > 1 ? 1 : null, ...(exercise.reps && !exercise.pattern ? { reps: Math.min(exercise.reps, tryReps) } : { seconds: length }) };
  playSteps([{ type: "rest", seconds: 5, next: id }, work], { doneKey: "routineTryDone" });
}

// Every exercise of a group to add to the hand-made set, the group picked by its buttons; one added says how often.
function renderCatalog(picked) {
  const groups = exerciseGroups(owned());
  const group = groups.some((item) => item.group === picked.group) ? picked.group : groups[0].group;
  segmented(byId("routineGroups"), groups.map((item) => item.group), (value) => t(`routineGroup_${value}`), group, (value) => { saveChoice({ group: value }); render(); });
  const list = picked.custom ?? [];
  byId("routineCatalog").replaceChildren(...groups.find((item) => item.group === group).ids.map((id) => {
    const count = list.filter((item) => item.id === id).length;
    const add = button("outline-button routine-add-button", `+ ${t("routineAdd")}${count ? ` · ${count}×` : ""}`, () => {
      saveChoice({ custom: [...(choice().custom ?? []), { id, ...defaultDose(id) }] });
      render();
    });
    return card(id, dose(id), [add]);
  }));
}

// A planned day's set: a saved one as it was saved (null when it has since been taken out), else built from its choice.
// day: the day it is for, so a set by area takes that day's turn.
function plannedSet(item, day = null) {
  // Stabilization in the plan goes at the levels reached since, not those it was planned at.
  if (item?.style === "stability") return buildRoutine({ ...item, levels: choice().levels });
  if (item?.style !== "saved") return item ? buildRoutine({ ...item, day }) : null;
  const entry = routineSaved().find((saved) => saved.id === item.saved);
  return entry ? { ...entry.set, name: entry.name } : null;
}

// The Set tab in two: My sets (the saved ones, each with its exercises) and New set (the editor). The tab last
// open comes back; without one, My sets when there is a saved set, else New set.
const tabKey = "routineTab";
let tab = null;
function showTab(name) {
  tab = name;
  try { localStorage.setItem(tabKey, name); } catch { /* remembered only where storage works */ }
  for (const item of document.querySelectorAll("[data-routine-tab]")) item.setAttribute("aria-selected", String(item.dataset.routineTab === name));
  byId("routineMine").hidden = name !== "mine";
  byId("routineNew").hidden = name !== "new";
}
function initialTab() {
  let stored = null;
  try { stored = localStorage.getItem(tabKey); } catch { /* none */ }
  return stored === "mine" || stored === "new" ? stored : routineSaved().length ? "mine" : "new";
}

// The saved set open in the editor: Save then rewrites it under its id.
let editing = null;
// The weekdays marked in the editor, put in the plan only with Save (an edited set's own days to begin with), so a
// stray tap changes nothing until saved.
let draftDays = new Set();
const savedDays = (id) => [0, 1, 2, 3, 4, 5, 6].filter((weekday) => planHasSaved(routinePlan(), weekday, id));
// The edit as it opened, to tell a change not saved; and the editor's own hand-made list from before, put back when
// the edit is left without saving.
let editStart = null;
let beforeEdit = null;
const editState = () => JSON.stringify({ custom: choice().custom ?? [], name: byId("routineName").value.trim(), days: [...draftDays].sort() });
const unsaved = () => Boolean(editedEntry()) && editStart !== null && editState() !== editStart;
// The edit left: nothing of it kept, the editor as it was before.
function dropEdit() {
  if (editing && beforeEdit) saveChoice(beforeEdit);
  editing = null;
  editStart = null;
  beforeEdit = null;
  draftDays = new Set();
  byId("routineName").value = "";
}
const editedEntry = () => (editing ? routineSaved().find((entry) => entry.id === editing) ?? null : null);

// A saved set back in the editor as a hand-made list, with its name.
function editSaved(entry) {
  if (!editing) beforeEdit = { mode: choice().mode, custom: choice().custom ?? [] };
  saveChoice({ mode: "custom", custom: savedItems(entry) });
  editing = entry.id;
  draftDays = new Set(savedDays(entry.id));
  byId("routineName").value = entry.name;
  editStart = editState();
  showTab("new");
  render();
  byId("exercisesRoutine").scrollIntoView({ block: "start", behavior: "smooth" });
}

// The saved set whose exercises show beside the list on a wide screen; on a narrower one each set unfolds its own.
let selected = null;
const unfolded = new Set();

// A saved set's exercises in order, each with its dose and side: as kept since sets keep them, else once each
// from the list and its doses.
function savedItems(entry) {
  const { items, exercises: ids = [], seconds = {}, reps = {} } = entry.set;
  const list = items ?? [...new Set(ids)].map((id) => (reps[id] ? { id, reps: reps[id] } : seconds[id] ? { id, seconds: seconds[id] } : { id }));
  return list.filter((item) => exercises[item.id]);
}
const itemDose = (item) => dose(item.id, item.seconds ?? exercises[item.id].seconds, item.reps ?? null, item.side ?? null);

// The saved sets, each to start, edit, put on weekdays in the plan or take out (its days in the plan with it).
function renderSaved() {
  if (!tab) showTab(initialTab());
  const saved = routineSaved();
  if (!saved.some((entry) => entry.id === selected)) selected = saved[0]?.id ?? null;
  // The morning mobility offered until it is saved (and again once taken out).
  const offer = saved.some((entry) => entry.id === morningSetId) ? [] : [button("link-button", t("routineMorningAdd"), () => {
    if (routineSaved().some((entry) => entry.id === morningSetId)) return renderSaved();
    const { style, minutes, exercises: ids, seconds, reps, steps } = morningSet();
    saveDefaults({ routineSaved: [...routineSaved(), { id: morningSetId, name: t("routineMorningName"), set: { style, minutes, exercises: ids, seconds, reps, steps } }] });
    selected = morningSetId;
    settingsChanged();
    renderSaved();
    showToast(t("routineSavedNote", { name: t("routineMorningName") }));
  })];
  byId("routineSavedEmpty").hidden = saved.length > 0;
  byId("routineSaved").replaceChildren(...saved.map((entry) => {
    const row = element("li", "routine-saved-item");
    row.classList.toggle("is-selected", entry.id === selected);
    const items = savedItems(entry);
    // The name with its style, length and count under it, then its buttons on the same line. A click on the name
    // shows its exercises beside the list.
    const text = element("button", "routine-saved-name", entry.name);
    text.type = "button";
    text.addEventListener("click", () => { selected = entry.id; renderSaved(); });
    text.append(element("span", "field-note", `${t(`routineStyle_${entry.set.style}`)} · ${entry.set.minutes} min · ${t("routineSavedCount", { count: items.length })}`));
    row.append(text, button("outline-button", t("routineSavedEdit"), () => editSaved(entry)), button("accent-button routine-saved-start", t("routineSavedStart"), () => {
      playSet({ ...entry.set, name: entry.name }, todayKey(zone));
    }));
    // Its weekdays in the plan, as text: they change under Edit, with Save, not by a tap here.
    const onDays = savedDays(entry.id);
    const days = element("span", "field-note routine-saved-plan", onDays.length ? t("routineCardPlan", { days: dayRuns(onDays) }) : t("routineCardNoPlan"));
    // Its exercises in a fold under it, for a screen without the column beside the list.
    const fold = element("details", "routine-saved-fold");
    fold.open = unfolded.has(entry.id);
    fold.addEventListener("toggle", () => { if (fold.open) unfolded.add(entry.id); else unfolded.delete(entry.id); });
    fold.append(element("summary", "", t("routineSavedShow", { count: items.length })));
    const list = element("ol", "routine-saved-exercises");
    list.append(...items.map((item) => {
      const row = element("li", "");
      row.append(element("span", "routine-saved-exercise", t(`recovery_${item.id}`)), element("span", "field-note", itemDose(item)));
      return row;
    }));
    fold.append(list);
    row.append(days, fold);
    return row;
  }), ...offer.map((item) => { const row = element("li", "routine-saved-offer"); row.append(item); return row; }));
  // Automatic sets put in the plan before only saved ones could be (each built anew on its days): listed with their
  // days, each to take out.
  const plan = routinePlan();
  const others = new Map();
  for (const weekday of Object.keys(plan).sort((x, y) => x - y)) {
    for (const item of planItems(plan, weekday)) {
      if (item.style === "saved") continue;
      const key = JSON.stringify(item);
      others.set(key, { item, days: [...(others.get(key)?.days ?? []), Number(weekday)] });
    }
  }
  const otherBox = byId("routineOtherPlan");
  otherBox.hidden = !others.size;
  otherBox.replaceChildren(...(others.size ? [element("span", "field-label", t("routineOtherPlan"))] : []), ...[...others.values()].map(({ item, days }) => {
    const set = plannedSet(item);
    const row = element("p", "field-note routine-other-item", `${dayRuns(days)} ${set ? setText(set) : t(`routineStyle_${item.style}`)}`);
    row.append(button("link-button icon-x", "", () => {
      let next = routinePlan();
      for (const weekday of days) next = togglePlanDay(next, weekday, item);
      saveDefaults({ routinePlan: next });
      settingsChanged();
      render();
      showToast(t("savedRoutinePlan"));
    }, t("routineRemove")));
    return row;
  }));
  // Beside the list: the chosen set's exercises as cards, each with its figures, how-to and video.
  const entry = saved.find((item) => item.id === selected);
  byId("routineSavedHead").textContent = entry ? `${entry.name} · ${entry.set.minutes} min` : "";
  byId("routineSavedCards").replaceChildren(...(entry ? savedItems(entry).map((item) => card(item.id, itemDose(item))) : []));
}

// Weekdays (0 Monday) as runs: [0, 1, 2, 4] is "po–st, pá"; two days in a row stay apart ("po, út").
function dayRuns(days) {
  const runs = [];
  for (const day of days) {
    const last = runs.at(-1);
    if (last && day === last[1] + 1) last[1] = day;
    else runs.push([day, day]);
  }
  return runs.flatMap(([from, to]) => (to - from >= 2 ? [`${weekdayName(from)}–${weekdayName(to)}`] : from === to ? [weekdayName(from)] : [weekdayName(from), weekdayName(to)])).join(", ");
}

function render() {
  const picked = choice();
  const pick = (key) => (value) => { saveChoice({ [key]: value }); render(); };
  const custom = picked.mode === "custom";
  segmented(byId("routineTool"), ownTools(), (value) => t(`routineGear_${value}`), current(picked).tool, pick("tool"));
  segmented(byId("routineMode"), ["auto", "custom"], (value) => t(`routineMode_${value}`), picked.mode, pick("mode"));
  byId("routineAuto").hidden = custom;
  byId("routineCustom").hidden = !custom;
  segmented(byId("routineStyle"), routineStyles, (value) => t(`routineStyle_${value}`), picked.style, pick("style"));
  segmented(byId("routineTraining"), trainingStyles, (value) => t(`routineStyle_${value}`), picked.style, pick("style"));
  segmented(byId("routineWarmupKind"), warmupKinds, (value) => t(`routineWarmupKind_${value}`), picked.warmupKind ?? "short", pick("warmupKind"));
  segmented(byId("routineStretchKind"), stretchKinds, (value) => t(`routineStretchKind_${value}`), picked.stretchKind ?? "easy", pick("stretchKind"));
  segmented(byId("routineArea"), routineAreas, (value) => t(`routineArea_${value}`), picked.area, pick("area"));
  segmented(byId("routineMinutes"), routineMinutes, (value) => t("routineMinutesValue", { minutes: value }), picked.minutes, pick("minutes"));
  segmented(byId("routineAim"), routineAims, (value) => t(`routineAim_${value}`), picked.aim, pick("aim"));
  for (const chain of stabilityChains) {
    segmented(byId(`routineLevel_${chain}`), stabilityLevels, (value) => t("routineLevel", { level: value }), picked.levels?.[chain] ?? 1, (value) => pick("levels")({ ...picked.levels, [chain]: value }));
  }
  segmented(byId("routineBall"), [true, false], (value) => t(value ? "routineBallOn" : "routineBallOff"), picked.ball !== false, pick("ball"));
  segmented(byId("routineWeak"), balanceWeak, (value) => t(`routineWeak_${value}`), picked.weak, pick("weak"));
  segmented(byId("routineTechnique"), breathTechniques, (value) => t(`recovery_${value}`), picked.technique ?? "resonant", pick("technique"));
  segmented(byId("routineBreathMinutes"), breathMinutes, (value) => t("routineMinutesValue", { minutes: value }), picked.breathMinutes ?? 5, pick("breathMinutes"));
  segmented(byId("routinePilatesLevel"), pilatesLevels, (value) => t(`routinePilatesLevel_${value}`), picked.level ?? "basic", pick("level"));
  segmented(byId("routineReps"), balanceReps, String, picked.reps, pick("reps"));
  // The rows that belong to the style chosen; the ball's only with a ball at home.
  for (const row of byId("exercisesRoutine").querySelectorAll("[data-routine-for]")) row.hidden = !row.dataset.routineFor.split(" ").includes(picked.style);
  if (custom) {
    renderCustom(picked);
    renderCatalog(picked);
  }
  byId("routineCatalogBox").hidden = !custom;
  byId("routineList").hidden = custom;
  const set = buildRoutine(current(picked));
  const hold = Object.values(set.seconds)[0];
  // Yin has nothing of its own for some areas: the set says it is for the whole body then.
  const noArea = !custom && byLength(picked.style) && picked.area !== "all" && !set.exercises.some((id) => areasOf(id).includes(picked.area));
  const training = !custom && trainingStyles.includes(picked.style);
  // What the set around rowing is for; these go by the day's workout on the Today card, so they are not planned here.
  byId("routinePlanDays").closest(".routine-plan").hidden = byId("routinePlanNote").hidden = training;
  byId("routineNote").textContent = custom ? "" : training ? (
    set.style === "warmup" ? t(`exercisesWarmupSet_${set.kind}`)
      : set.style === "stretch" ? t(`exercisesStretchSet_${set.kind}`)
        : set.style === "drills" ? t("drillsNote")
        : t("routineNote_strengthLevel", { rounds: set.rounds })
  ) : [
    ...(set.style === "gear" && !set.steps.length ? [] : [t(`routineNote_${set.style === "stability" && !current(picked).ball ? "stabilityNoBall" : set.style}`, { time: hold >= 120 ? `${minutesText(hold)} min` : `${hold} s`, extra: weakerExtra, tool: t(`routineGear_${set.tool}`) })]),
    ...(set.rounds > 1 ? [t("routineRounds", { rounds: set.rounds })] : []),
    ...(noArea ? [t("routineNoArea")] : []),
    // What the equipment at home leaves out.
    ...(picked.style === "balance" ? [t("routineNeedsDumbbell")] : []),
  ].join(" ");
  byId("routineStart").textContent = t("routineStart", { minutes: set.minutes });
  byId("routineStart").disabled = byId("save").disabled = !set.steps.length;
  // Editing holds only for a hand-made list; switched to automatic, Save makes a new set again.
  if (!custom) editing = null;
  const edited = editedEntry();
  byId("save").textContent = t(edited ? "routineSaveChanges" : "save");
  byId("routineEditing").hidden = !edited;
  byId("routineEditingText").textContent = edited ? t("routineEditing", { name: edited.name }) : "";
  // While a saved set is edited the tab says so, and what does not belong to it is hidden: the switch to an automatic
  // set (which would drop the edit).
  byId("routineTabNew").textContent = t(edited ? "routineTabEdit" : "routineTabNew");
  byId("routineMode").hidden = Boolean(edited);
  byId("routineName").placeholder = t("routineNamePlaceholder", { name: defaultName(picked, set) });
  // The days the set is to be planned on, marked here and put in the plan with Save.
  byId("routinePlanDays").replaceChildren(...[0, 1, 2, 3, 4, 5, 6].map((weekday) => {
    const day = button("", weekdayName(weekday), () => {
      if (draftDays.has(weekday)) draftDays.delete(weekday);
      else draftDays.add(weekday);
      day.setAttribute("aria-pressed", String(draftDays.has(weekday)));
    });
    day.setAttribute("aria-pressed", String(draftDays.has(weekday)));
    return day;
  }));
  byId("routinePlanNote").textContent = t("routinePlanEmpty");
  renderSaved();
  summarize(custom);
  const extra = set.weak && set.weak !== "none" ? ` · ${t(`routineWeakMore_${set.weak}`, { extra: weakerExtra })}` : "";
  if (!custom) byId("routineList").replaceChildren(...[...new Set(set.exercises)].map((id) => card(id, dose(id, set.seconds[id], set.reps?.[id]) + extra)));
  return set;
}

// The choices in one line, the head of their fold on a phone: "Ball, Dumbbells · Mobility · Whole body · 10 min".
function summarize(custom) {
  const pressed = (holder) => [...holder.querySelectorAll('[aria-pressed="true"]')].map((item) => item.textContent.replace(/^✓s*/, ""));
  const groups = custom ? [] : [...byId("routineAuto").querySelectorAll(".segmented")].filter((group) => !group.hidden && !group.closest("[hidden]"));
  // A custom set has only the switch under the fold, so on a phone it shows open, without the fold's head.
  const setup = byId("routineSetup");
  setup.classList.toggle("is-custom", custom);
  if (custom) setup.open = true;
  byId("routineSummary").textContent = [...(custom ? [t("routineMode_custom")] : []), ...groups.flatMap(pressed)].filter(Boolean).join(" · ");
}

// A name the set would be saved under when none is typed: "Yin yoga · Hips", "Stability".
function defaultName(picked, set) {
  if (picked.mode === "custom") return t("routineStyle_custom");
  const style = t(`routineStyle_${set.style}`);
  return byLength(picked.style) && picked.area !== "all" ? `${style} · ${t(`routineArea_${picked.area}`)}` : style;
}

// At the end of a set with stabilization chains: how each chain's minute went. An answer is kept by day and moves
// the chain's level by nextLevel (two easy in a row up, two hard down); changing one's mind recounts from the level
// the set began at. A chain done at another level than its current one (an old saved set) is kept but moves nothing.
function askFeel(set, day) {
  const chains = [...new Set(set.exercises)].filter((id) => exercises[id].chain && exercises[id].level).map((id) => ({ chain: exercises[id].chain, level: exercises[id].level }));
  if (!chains.length) return null;
  return (holder) => {
    holder.append(element("p", "stability-feel-title", t("feelTitle")));
    for (const { chain, level } of chains) {
      const base = choice().levels?.[chain] ?? 1;
      const row = element("div", "stability-feel-row");
      const buttons = element("div", "segmented");
      buttons.setAttribute("role", "group");
      const result = element("span", "stability-feel-result");
      const answer = (feel) => {
        const log = recordFeel(stabilityLog(), chain, day, level, feel);
        const next = level === base ? nextLevel(log[chain], base) : { level: base, change: 0 };
        saveDefaults({ stabilityLog: log, routine: { ...choice(), levels: { ...choice().levels, [chain]: next.level } } });
        for (const item of buttons.children) item.setAttribute("aria-pressed", String(item.dataset.feel === feel));
        result.textContent = next.change > 0 ? t("feelUp", { level: next.level }) : next.change < 0 ? t("feelDown", { level: next.level }) : t(`feelSame_${feel}`, { level: base });
        settingsChanged();
      };
      buttons.append(...stabilityFeels.map((feel) => {
        const item = button("", t(`feel_${feel}`), () => answer(feel));
        item.dataset.feel = feel;
        item.setAttribute("aria-pressed", "false");
        return item;
      }));
      buttons.setAttribute("aria-label", t(`routineChain_${chain}`));
      row.append(element("span", "field-label", t("feelChain", { chain: t(`routineChain_${chain}`), level })), buttons, result);
      holder.append(row);
    }
  };
}

// A set in the player; done, the day is logged. intro: its list shown first (from the plan or the saved ones).
function playSet(set, day, { intro = true } = {}) {
  playSteps(set.steps, {
    doneKey: set.style === "warmup" ? "warmupDone" : set.style === "strength" ? "strengthDone" : "routineDone",
    doneNote: t(set.style === "stability" ? "routineDoneNoteStability" : "routineDoneNote"),
    ...(intro ? { intro: { title: setText(set), note: "", exercises: [...new Set(set.exercises)].map((id) => ({ id, seconds: set.seconds[id], reps: set.reps?.[id] })) } } : {}),
    after: set.style === "strength" ? askStrengthFeel(day) : askFeel(set, day),
    onDone: async () => {
      // A stretching on a day rowed ticks that workout, as after it on the Today card; on another day it is a set.
      const rowed = set.style === "stretch" ? await unstretched(day) : null;
      if (rowed) {
        rowed.stretched = Date.now();
        rowed.stretchedExercises = set.exercises;
        await saveEntries([rowed]).catch(() => {});
        settingsChanged();
        showToast(t("savedSession"));
        return;
      }
      // The warm-up and strength count where the Today card's do: by day in their own logs.
      if (set.style === "warmup" || set.style === "strength") {
        const since = new Date(Date.now() - 28 * dayMs).toISOString().slice(0, 10);
        if (set.style === "warmup") saveDefaults({ warmupLog: { ...Object.fromEntries(Object.entries(warmupLog()).filter(([key]) => key >= since)), [day]: set.exercises } });
        else saveDefaults({ strengthLog: { ...strengthLog(), [day]: set.exercises } });
        settingsChanged();
        showToast(t("savedSession"));
        return;
      }
      saveDefaults({ routineLog: logRoutine(routineLog(), day, { style: set.style, minutes: set.minutes, exercises: set.exercises, seconds: set.seconds ?? {}, reps: set.reps ?? {}, ...(set.name ? { name: set.name } : {}) }) });
      settingsChanged();
      showToast(t("savedSession"));
    },
  });
}

// The Exercises dialog opened on its Set tab.
export function openRoutine() {
  render();
  openExercises();
}

let wired = false;
export function setupRoutine() {
  if (wired) return;
  wired = true;
  // To My sets from an edit with nothing changed leaves the edit (one with changes asks first, below).
  for (const item of document.querySelectorAll("[data-routine-tab]")) item.addEventListener("click", () => {
    if (item.dataset.routineTab === "mine" && editing) { dropEdit(); render(); }
    showTab(item.dataset.routineTab);
  });
  byId("routineNewLink").addEventListener("click", () => { dropEdit(); showTab("new"); render(); });
  byId("routineEditCancel").addEventListener("click", () => { dropEdit(); showTab("mine"); render(); });
  // Deleting is inside the edit, so a stray tap on a card cannot do it; it always asks, naming its days in the plan.
  byId("routineEditDelete").addEventListener("click", async () => {
    const entry = editedEntry();
    if (!entry) return;
    const days = savedDays(entry.id).map((weekday) => weekdayName(weekday, "long"));
    const title = days.length ? t("routineSavedRemoveConfirm", { name: entry.name, days: days.join(", ") }) : t("routineSavedRemoveAsk", { name: entry.name });
    if (!(await confirmDialog({ title, ok: t("delete"), danger: true }))) return;
    dropEdit();
    saveDefaults({ routineSaved: routineSaved().filter((item) => item.id !== entry.id), routinePlan: withoutSaved(routinePlan(), entry.id) });
    settingsChanged();
    showTab("mine");
    render();
    showToast(t("savedSetRemoved"));
  });
  // Leaving an edit with changes not saved asks first: to My sets, to another tab of the app, closing the page. The
  // click is held, and made again once the changes are let go. A reload or the window closed gets the browser's ask.
  const leaving = '[data-routine-tab="mine"], [data-app-view], #addButton, #exercisesClose';
  document.addEventListener("click", async (event) => {
    const target = event.target.closest?.(leaving);
    if (!target || !byId("exercisesDialog").open || !unsaved()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!(await confirmDialog({ title: t("routineLeaveConfirm", { name: editedEntry().name }), ok: t("routineLeaveDrop"), danger: true }))) return;
    dropEdit();
    render();
    target.click();
  }, true);
  window.addEventListener("beforeunload", (event) => {
    if (!unsaved()) return;
    event.preventDefault();
    event.returnValue = "";
  });
  // Folded on a phone, so the cards come first; open on a wider screen, where the fold's head is not shown.
  const narrow = window.matchMedia("(max-width: 640px)");
  const fold = () => { const setup = byId("routineSetup"); setup.open = !narrow.matches || setup.classList.contains("is-custom"); };
  fold();
  narrow.addEventListener("change", fold);
  // The dialog opened from the menu shows the set as now chosen. A set started here runs over it, so the page is
  // still there when it ends.
  byId("exercisesButton").addEventListener("click", render);
  byId("routineStart").addEventListener("click", () => {
    const set = render();
    playSet(set, todayKey(zone), { intro: false });
  });
  // Saved as it is now, so it runs the same however the automatic sets change later.
  byId("save").addEventListener("click", () => {
    const picked = choice();
    const set = buildRoutine(current(picked));
    if (!set.steps.length) return;
    const name = byId("routineName").value.trim() || defaultName(picked, set);
    const { style, minutes, exercises: ids, seconds, reps, steps, items } = set;
    const saved = { name, set: { style, minutes, exercises: ids, seconds, reps: reps ?? {}, steps, ...(items ? { items } : {}) } };
    // An edited set keeps its id (and so its days in the plan); one taken out meanwhile is saved anew.
    const list = routineSaved();
    const edited = Boolean(editedEntry());
    const id = edited ? editing : Date.now().toString(36);
    // Its days in the plan as marked: out of every day, then onto those, beside the other sets there.
    let plan = withoutSaved(routinePlan(), id);
    for (const weekday of [...draftDays].sort()) plan = togglePlanDay(plan, weekday, { style: "saved", saved: id });
    saveDefaults({ routineSaved: edited ? list.map((entry) => (entry.id === editing ? { id, ...saved } : entry)) : [...list, { id, ...saved }], routinePlan: plan });
    // Saved, it is shown in My sets, chosen there.
    editing = null;
    editStart = null;
    beforeEdit = null;
    draftDays = new Set();
    selected = id;
    byId("routineName").value = "";
    settingsChanged();
    showTab("mine");
    render();
    showToast(t("routineSavedNote", { name }));
  });
}

// For the Training tab's day: the set planned for it with a button running it (until one of its style is done),
// what was done, and a button choosing any set. recovery: { reason, minutes } from the load, offering a yin set
// until a yin one is done that day.
// Technique on the rower before today's row, for the Training tab's day: a button running the drills, counted in
// strokes and ticked off with Done, or a tick once done today. Voluntary and up to twice a week: once the week has
// two, it is not offered (null).
export const drillsPerWeek = 2;
export function drillsBlock(day = todayKey(zone)) {
  if ((routineLog()[day] ?? []).some((item) => item.style === "drills")) return element("p", "training-today-done strength-done", t("drillsDoneToday"));
  const monday = mondayOf(day);
  const done = Object.entries(routineLog()).filter(([key, sets]) => key >= monday && key < day && (sets ?? []).some((item) => item.style === "drills")).length;
  if (done >= drillsPerWeek) return null;
  const set = buildRoutine({ style: "drills" });
  const block = element("div", "warmup-block");
  const head = element("div", "warmup-head");
  head.append(button("outline-button warmup-button", t("startMinutes", { minutes: set.minutes }), () => playSet(set, day)), element("span", "field-note warmup-note", t("drillsNote")));
  block.append(head);
  return block;
}

export function routineBlock(day = todayKey(zone), { recovery = null } = {}) {
  const block = element("div", "warmup-block");
  const done = routineLog()[day] ?? [];
  if (recovery && !done.some((item) => item.style === "yin")) {
    const set = buildRoutine({ style: "yin", area: "all", minutes: recovery.minutes, day });
    block.append(element("p", "field-note", t({ lowForm: "routineRecoveryLowForm", lowFeel: "routineRecoveryLowFeel", ill: "routineRecoveryIll" }[recovery.reason] ?? "routineRecoveryHardDay")));
    const head = element("div", "warmup-head");
    head.append(button("outline-button warmup-button", t("routineRecovery", { what: setText(set) }), () => playSet(set, day)));
    block.append(head);
  }
  // Each set planned for the day, a button running it, until one of its style (a saved one: of its name) is logged.
  for (const planned of plannedRoutines(routinePlan(), day)) {
    const set = plannedSet(planned, day);
    if (!set || done.some((item) => item.style === set.style && (set.name == null || item.name === set.name))) continue;
    const head = element("div", "warmup-head");
    head.append(button("outline-button warmup-button", t("routinePlanned", { what: setText(set) }), () => playSet(set, day)));
    block.append(head);
  }
  // What was done, each set with a cross taking it out of the log (one tried by mistake, say), after asking.
  if (done.length) {
    const line = element("p", "training-today-done strength-done", t("routineDoneToday", { what: "" }).trim());
    done.forEach((item, index) => {
      line.append(richTip(element("span", "routine-done-item", setText(item)), setRich(item)), button("link-button icon-x routine-done-remove", "", async () => {
        if (!(await confirmDialog({ title: t("routineDoneRemoveConfirm", { what: setText(item) }), ok: t("delete"), danger: true }))) return;
        // The day kept, empty at the last: syncing joins the days of both devices, so one dropped would come back.
        const log = routineLog();
        saveDefaults({ routineLog: { ...log, [day]: (log[day] ?? []).filter((_, at) => at !== index) } });
        settingsChanged();
        showToast(t("routineDoneRemoved"));
      }, t("routineRemove")));
    });
    block.append(line);
  }
  // Each saved set in the plan, counted for the week: green once its planned days are reached, never a streak lost.
  // Beside the last button, as the other parts of the day put their note, with the way to pick another set.
  const side = element("div", "warmup-side");
  for (const entry of routineSaved()) {
    const { done: count, target } = weekCount(routineLog(), routinePlan(), entry, day);
    if (!target) continue;
    side.append(element("p", `field-note routine-week${count >= target ? " is-reached" : ""}`, t("routineWeek", { name: entry.name, done: count, target })));
  }
  side.append(button("link-button routine-open", t("routineOpen"), openRoutine));
  const heads = block.querySelectorAll(":scope > .warmup-head");
  (heads.length ? heads[heads.length - 1] : block).append(side);
  return block;
}

// A day's sets for a tooltip: the title, then each set one a line. "" when none.
// The breathing apart, under its own mark (🌬️), so a day breathed shows at a glance; the other sets under 🧎.
// A set is breathing when it is the breathing style, or a hand-made or saved set of breathing exercises only.
const isBreath = (item) => item.style === "breath" || (item.exercises?.length > 0 && item.exercises.every((id) => exercises[id]?.pattern));
// A logged set's exercises, one a line as the warm-up's tooltip has them: "· Kočka–kráva · 45 s", per side where it
// has two. A set logged before the doses were kept shows the names only.
// A set's exercises as { label, value }, the value its dose; empty for older records, which kept only the names.
function setParts(item) {
  return [...new Set(item.exercises ?? [])].filter((id) => exercises[id]).map((id) => {
    const seconds = item.seconds?.[id];
    const amount = item.reps?.[id] ? `${item.reps[id]}×` : seconds ? (seconds >= 120 ? `${minutesText(seconds)} min` : `${seconds} s`) : "";
    const side = amount && exercises[id].sides > 1 ? ` ${t("sessionPerSide")}` : "";
    return { label: t(`recovery_${id}`), value: amount && amount + side };
  });
}
// A set for richTip, as the diary's card shows it: what and how long, its name, its exercises in its kind's colour.
export function setRich(item) {
  const breath = isBreath(item);
  return {
    when: `${t(breath ? "routineStyle_breath" : "routineTitle")} · ${item.minutes} min`,
    total: item.name ?? t(`routineStyle_${item.style}`),
    parts: setParts(item).map((part) => ({ ...part, color: `var(--session-${breath ? "breath" : "mat"})` })),
  };
}
// The day's sets on the mat, or of breathing, for richTip: a block each.
export const dayRich = (day, breath) => (routineLog()[day] ?? []).filter((item) => isBreath(item) === breath).map(setRich);

// A day's sets done for the diary's cards: each { breath, title, minutes, parts }, the title its name or its style,
// the parts its exercises as setParts gives them.
export function doneCards(day) {
  return (routineLog()[day] ?? []).map((item) => ({
    breath: isBreath(item),
    title: item.name ?? t(`routineStyle_${item.style}`),
    minutes: item.minutes,
    parts: setParts(item),
  }));
}
