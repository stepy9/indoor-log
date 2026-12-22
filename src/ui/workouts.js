// The user's own Kinomap workouts in the Training settings: one list, each workout with its steps, made and changed
// in a table like the intervals' (length, resistance, target, type), or read from Kinomap Creator's workout JSON or
// a plan pasted as text. An import of a workout of that name splits its laps by its steps.
import { node } from "./dom.js";
import { parseKinomapPlan } from "../core.js";
import { kinomapIdFrom, kinomapLink, noteFromCreator, stepsFromCreator, stepsFromSegments, workoutFromName } from "../training.js";
import { formatDuration, t } from "./context.js";
import { intensitySelectElement } from "./intervals.js";
import { confirmDialog } from "./confirm.js";
import { withTip } from "./info.js";
import { checkNumber, markField } from "./validate.js";


// "4:30" or "1:04:30" as seconds; null when it is not one.
function seconds(text) {
  const parts = String(text).trim().split(":").map(Number);
  if (!parts.length || parts.length > 3 || parts.some((part) => !Number.isFinite(part) || part < 0)) return null;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

const total = (steps) => steps.reduce((sum, item) => sum + (item.seconds || 0), 0);

// A workout's course at a glance: each step a piece as long as the step, in the colour of its type.
export function workoutProfile(steps) {
  const profile = node("span", { class: "workout-profile", "aria-hidden": "true" });
  profile.append(...steps.map((step) => Object.assign(node("span", { class: `is-${step.intensity ?? "active"}` }), { style: `flex-grow: ${step.seconds || 1}` })));
  return profile;
}

// The workout whose steps open as soon as the list shows it (asked for from elsewhere, as the training's tips).
let editOnShow = null;
export function editWorkoutOnShow(name) {
  editOnShow = name;
}

// Steps from what was pasted: Creator's JSON, or a plan as text (its last step a minute until changed).
function stepsFromPaste(text) {
  try {
    const read = stepsFromCreator(JSON.parse(text));
    if (read) return read;
  } catch { /* not JSON */ }
  const segments = parseKinomapPlan(text, 0);
  if (!segments.length) return null;
  return stepsFromSegments(segments, segments.at(-1).startMs / 1000 + 60);
}

// The dialog, made once; open() fills it for one workout and calls back with { name, steps, note } on Save.
let dialog = null;
function editor() {
  if (dialog) return dialog;
  dialog = node("dialog", { class: "intervals-dialog workout-dialog", "aria-labelledby": "workoutDialogTitle", tabindex: "-1" });
  dialog.innerHTML = `
    <div class="dialog-head"><h2 id="workoutDialogTitle"></h2><span class="estimate-note" data-role="count"></span></div>
    <label class="settings-field workout-name"><span></span><input type="text" data-role="name" /></label>
    <label class="settings-field workout-kinomap"><span></span><input type="text" inputmode="url" data-role="kinomap" placeholder="86983 / https://www.kinomap.com/…/workout/86983" /></label>
    <label class="settings-field workout-note"><span></span><textarea rows="6" data-role="note"></textarea></label>
    <details class="plan-paste"><summary data-role="paste-title"></summary>
      <textarea rows="4" data-role="paste" placeholder='{"data":{"intervals":[…]}}  /  00:00  37%  22rpm  WU'></textarea>
      <button class="accent-button" type="button" data-role="paste-apply"></button>
    </details>
    <div class="laps-scroll"><table class="laps-table intervals-table">
      <thead><tr><th></th><th>#</th><th data-role="h-start"></th><th data-role="h-length"></th><th data-role="h-resistance"></th><th data-role="h-target"></th><th data-role="h-type"></th><th></th></tr></thead>
      <tbody data-role="rows"></tbody>
    </table></div>
    <div class="dialog-actions">
      <button class="outline-button" type="button" data-role="add"></button>
      <span class="dialog-spacer"></span>
      <button class="outline-button" type="button" data-role="cancel"></button>
      <button class="export-button" type="button" data-role="save"></button>
    </div>`;
  document.body.append(dialog);
  return dialog;
}

function open({ name, steps, note, kinomapId, taken }, onSave) {
  const box = editor();
  const part = (role) => box.querySelector(`[data-role="${role}"]`);
  let draft = steps.map((item) => ({ ...item }));
  // The explanation behind an ⓘ by the title, as the settings' own.
  const title = box.querySelector("h2");
  title.textContent = name ? t("workoutEdit") : t("workoutNew");
  withTip(title, t("workoutHint"));
  box.querySelector(".workout-name span").textContent = t("workoutName");
  part("paste-title").textContent = t("workoutPaste");
  part("paste-apply").textContent = t("pastePlanApply");
  for (const [role, key] of [["h-start", "segmentStart"], ["h-length", "segmentDuration"], ["h-resistance", "workoutResistance"], ["h-target", "segmentTarget"], ["h-type", "lapType"], ["add", "workoutAddStep"], ["cancel", "cancel"], ["save", "save"]]) part(role).textContent = t(key);
  const nameInput = part("name");
  nameInput.value = name ?? "";
  part("paste").value = "";
  box.querySelector(".workout-note span").textContent = t("workoutNote");
  part("note").value = note ?? "";
  box.querySelector(".workout-kinomap span").textContent = t("workoutKinomapId");
  const idInput = part("kinomap");
  idInput.value = kinomapId ?? "";
  idInput.removeAttribute("aria-invalid");
  idInput.oninput = () => {
    if (kinomapIdFrom(idInput.value) === null) idInput.setAttribute("aria-invalid", "true");
    else idInput.removeAttribute("aria-invalid");
    update();
  };

  const wrong = () => box.querySelector('input[aria-invalid="true"]:not([hidden])');
  const update = () => {
    part("count").textContent = t("workoutSummary", { count: draft.length, total: formatDuration(total(draft)) });
    part("save").disabled = Boolean(wrong()) || !draft.length;
  };
  // The name is needed, and one no other workout has.
  const checkName = () => {
    const value = nameInput.value.trim();
    markField(nameInput, !value ? t("workoutNameMissing") : taken.includes(value.toLowerCase()) ? t("workoutNameTaken") : null);
    update();
  };
  nameInput.oninput = checkName;

  const render = () => {
    let at = 0;
    part("rows").replaceChildren(...draft.map((item, index) => {
      const row = node("tr", { class: `is-${item.intensity}` });
      const start = at;
      at += item.seconds || 0;
      const length = node("input", { type: "text", inputmode: "numeric", "aria-label": `${t("segmentDuration")} ${index + 1}` });
      length.value = formatDuration(item.seconds || 0);
      length.addEventListener("change", () => {
        const value = seconds(length.value);
        if (markField(length, value > 0 ? null : t("fieldNotNumber"))) {
          item.seconds = value;
          render();
        } else update();
      });
      const resistance = node("input", { type: "number", min: "0", max: "100", class: "level-input", placeholder: "—", "aria-label": `${t("workoutResistance")} ${index + 1}` });
      resistance.value = item.percent ?? "";
      resistance.addEventListener("input", () => {
        item.percent = resistance.value === "" ? (markField(resistance, null), null) : checkNumber(resistance, { min: 0, max: 100 }) ?? null;
        update();
      });
      // Target: none, cadence or power, with its value.
      const target = node("span", { class: "target-cell" });
      const targetType = node("select", { "aria-label": `${t("segmentTarget")} ${index + 1}` });
      targetType.append(new Option(t("targetNone"), ""), new Option("rpm", "cadence"), new Option("W", "power"));
      targetType.value = item.targetType ?? "";
      const targetValue = node("input", { type: "number", min: "1", "aria-label": `${t("segmentTarget")} ${index + 1}` });
      targetValue.value = item.target ?? "";
      targetValue.hidden = !targetType.value;
      const readTarget = () => {
        if (!targetType.value) {
          markField(targetValue, null);
          Object.assign(item, { targetType: null, target: null });
        } else {
          item.targetType = targetType.value;
          item.target = checkNumber(targetValue, { min: 1, max: targetType.value === "power" ? 2000 : 250 }) ?? null;
        }
        update();
      };
      targetType.addEventListener("change", () => {
        targetValue.hidden = !targetType.value;
        readTarget();
        if (!targetValue.hidden) targetValue.focus();
      });
      targetValue.addEventListener("input", readTarget);
      target.append(targetValue, targetType);
      const type = intensitySelectElement(item.intensity ?? "active", `${t("lapType")} ${index + 1}`, (value) => {
        item.intensity = value;
        row.className = `is-${value}`;
      });
      const remove = node("button", { type: "button", class: "link-button icon-x", "data-tip": t("removeSegment"), "aria-label": `${t("removeSegment")} ${index + 1}` });
      remove.addEventListener("click", () => {
        draft.splice(index, 1);
        render();
      });
      // Up and down by one, so a step put in the wrong place is moved rather than typed again; at the row's start,
      // away from the cross, and as large as the library's icons for a finger.
      const moves = node("span", { class: "step-moves" });
      for (const [by, path, key] of [[-1, "M6 15l6-6 6 6", "workoutStepUp"], [1, "M6 9l6 6 6-6", "workoutStepDown"]]) {
        const to = index + by;
        const button = node("button", { type: "button", class: "row-icon-button", "data-tip": t(key), "aria-label": `${t(key)} ${index + 1}` });
        button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
        button.disabled = to < 0 || to >= draft.length;
        button.addEventListener("click", () => {
          [draft[index], draft[to]] = [draft[to], draft[index]];
          render();
          part("rows").rows[to]?.querySelectorAll(".step-moves button")[by < 0 ? 0 : 1]?.focus();
        });
        moves.append(button);
      }
      const cells = [moves, String(index + 1), formatDuration(start), length, resistance, target, type, remove];
      // Each cell is named, so the phone's card can put the name above the field.
      const labels = ["", "", t("segmentStart"), t("segmentDuration"), t("workoutResistance"), t("segmentTarget"), t("lapType"), ""];
      row.append(...cells.map((content, column) => {
        const cell = node("td", { "data-label": labels[column] });
        if (content instanceof Node) cell.append(content);
        else cell.textContent = content;
        return cell;
      }));
      return row;
    }));
    update();
  };

  part("add").onclick = () => {
    // A new step like the last one, so a workout of repeats grows by a click each.
    const last = draft.at(-1);
    draft.push(last ? { ...last } : { seconds: 60, percent: null, targetType: null, target: null, intensity: "active" });
    render();
  };
  part("paste-apply").onclick = () => {
    const read = stepsFromPaste(part("paste").value);
    part("paste").classList.toggle("is-invalid", !read);
    if (!read) return;
    draft = read;
    // Creator's JSON brings its description too, which takes the place of the one typed.
    try {
      const pasted = noteFromCreator(JSON.parse(part("paste").value));
      if (pasted) part("note").value = pasted;
    } catch { /* a plan as text has none */ }
    part("paste").closest("details").open = false;
    render();
  };
  part("cancel").onclick = () => box.close();
  part("save").onclick = () => {
    checkName();
    if (wrong() || !draft.length) return;
    onSave({ name: nameInput.value.trim(), steps: draft, note: part("note").value.trim(), kinomapId: kinomapIdFrom(idInput.value) ?? "" });
    box.close();
  };
  render();
  checkName();
  box.showModal();
  // The browser would focus the first control, the ⓘ, and show its tooltip unasked: a new workout starts at its
  // name, one opened to change at the dialog itself (no keyboard popping up on a phone).
  if (!name) nameInput.focus();
  else box.focus();
}

// The list in the settings: each workout's name, its steps in short, and buttons to change or remove it; a button
// adds one. names: the workouts in order; plans: the steps by name; notes: the descriptions by name; ids: the
// Kinomap ids by name, a name a link to its workout; write({ names, plans, notes, ids }) saves them ("" for an
// id taken out, so one made for the plan stays out).
// The groups the workouts show in, by what their names tell the plan, in this order.
export const workoutGroups = ["tests", "intervals", "drive", "steady", "other"];
export function workoutGroup(name) {
  const { kind, extra } = workoutFromName(name);
  if (kind === "ftpTest" || kind === "ftpTestShort") return "tests";
  if (kind === "intervals" || extra === "pyramid") return "intervals";
  if (extra === "drive" || extra === "technique") return "drive";
  if (kind === "minimal" || extra === "progression") return "steady";
  return "other";
}

export function workoutList(names, plans, notes, ids, write) {
  const box = node("div", { class: "workout-list" });
  const save = (nextNames, nextPlans, nextNotes, nextIds = ids) => {
    names = nextNames;
    plans = nextPlans;
    notes = nextNotes;
    ids = nextIds;
    write({ names, plans, notes, ids });
    render();
  };
  // The ids with one workout's set (or taken out) under its name, the old name's gone.
  const withId = (oldName, newName, id) => {
    const next = { ...ids };
    if (oldName && oldName !== newName) next[oldName] = "";
    next[newName] = id;
    return next;
  };
  const render = () => {
    const rows = names.map((name) => {
      const steps = plans[name] ?? [];
      const row = node("div", { class: "workout-row" });
      const text = node("div", { class: "workout-row-text" });
      const title = ids[name] ? node("a", { href: kinomapLink(ids[name]), target: "_blank", rel: "noopener", class: "workout-link" }, name) : name;
      const strong = node("strong");
      strong.append(title);
      text.append(strong, node("span", { class: "field-note" }, steps.length ? t("workoutSummary", { count: steps.length, total: formatDuration(total(steps)) }) : t("workoutNoSteps")));
      if (steps.length) text.append(workoutProfile(steps));
      const edit = node("button", { type: "button", class: "outline-button" }, t(steps.length ? "edit" : "workoutAddSteps"));
      edit.addEventListener("click", () => open({ name, steps, note: notes[name], kinomapId: ids[name], taken: names.filter((other) => other !== name).map((other) => other.toLowerCase()) }, (result) => {
        const nextPlans = { ...plans };
        delete nextPlans[name];
        nextPlans[result.name] = result.steps;
        const nextNotes = { ...notes };
        delete nextNotes[name];
        if (result.note) nextNotes[result.name] = result.note;
        save(names.map((other) => (other === name ? result.name : other)), nextPlans, nextNotes, withId(name, result.name, result.kinomapId));
      }));
      const remove = node("button", { type: "button", class: "row-icon-button icon-x", "data-tip": t("workoutRemove"), "aria-label": `${t("workoutRemove")} ${name}` });
      remove.addEventListener("click", async () => {
        if (!(await confirmDialog({ title: t("workoutRemoveConfirm", { name }), ok: t("workoutRemove"), danger: true }))) return;
        const nextPlans = { ...plans };
        delete nextPlans[name];
        const nextNotes = { ...notes };
        delete nextNotes[name];
        save(names.filter((other) => other !== name), nextPlans, nextNotes, withId(null, name, ""));
      });
      row.append(text, edit, remove);
      if (editOnShow === name) {
        editOnShow = null;
        // Once the list is in the page, as its dialog opens over it.
        queueMicrotask(() => {
          row.scrollIntoView({ block: "nearest" });
          edit.click();
        });
      }
      return row;
    });
    const add = node("button", { type: "button", class: "outline-button workout-add" }, t("workoutAdd"));
    add.addEventListener("click", () => open({ name: "", steps: [], taken: names.map((other) => other.toLowerCase()) }, (result) => {
      save([...names, result.name], { ...plans, [result.name]: result.steps }, result.note ? { ...notes, [result.name]: result.note } : notes, withId(null, result.name, result.kinomapId));
    }));
    // In groups by kind, each under its heading, the list's own order kept within a group.
    const grouped = workoutGroups.flatMap((group) => {
      const inGroup = rows.filter((row, index) => workoutGroup(names[index]) === group);
      return inGroup.length ? [node("h5", { class: "workout-group" }, t(`workoutGroup_${group}`)), ...inGroup] : [];
    });
    box.replaceChildren(...grouped, add);
  };
  render();
  return box;
}
