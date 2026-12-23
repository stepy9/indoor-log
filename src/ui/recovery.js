// The players of the Training tab's day: the warm-up before a rowing workout, the stretching after it and the strength
// work, each exercise with its dose, how-to and, where it has one, a figure moving between its two poses in time with
// the breath. A button runs the set step by step, full screen on a phone: a countdown per exercise and side, a short
// rest between, and at the end the set is marked done.
import { dayMs, noon } from "../dates.js";
import { element } from "./dom.js";
import { afterWorkout, sessionDetail, exerciseViews, exercises, paceAt, repLength, steps, strengthLevel, strengthSession, strengthToday, warmupBefore, warmupRest } from "../recovery.js";
import { saveDefaults, savedDefaults, settingsChanged } from "./preferences.js";
import { breathCue, figureMarkup } from "../figure-svg.js";
import { breathKind } from "../breathing.js";
import { videoButton } from "./video.js";
import { primaryBenefit } from "../fitness.js";
import { saveEntries } from "../library.js";
import { byId, formatDuration, locale, state, t } from "./context.js";
import { showToast } from "./toast.js";



// One view drawn: the markup of figure-svg.js, made an element; cue: with the breath under it (the first view only).
function drawView(id, view, cue = true, mirror = false) {
  const holder = document.createElement("div");
  const { hold, breathing, tempo } = exercises[id];
  const pace = paceOn() ? exercises[id].pace : null;
  // Less motion asked for: the poses take turns without moving between them.
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  holder.innerHTML = figureMarkup(view, { hold: Boolean(hold), tempo, pace, reduced, mirror, className: `recovery-figure is-${view.key}` });
  const svg = holder.firstElementChild;
  const breath = cue ? breathCue(view, { hold, breathing, tempo, pace }) : null;
  // Where the figure tells its left limbs from its right by colour, a key to it under the figure.
  const legend = view.left ? element("div", "figure-legend") : null;
  if (legend) legend.innerHTML = `<span><i class="left"></i>${t("figureLeft")}</span><span><i></i>${t("figureRight")}</span>`;
  if (!breath) {
    if (!legend) return svg;
    const box = element("div", "recovery-figure-box");
    box.append(svg, legend);
    return box;
  }
  // The figure with its breath under it as text, which keeps a readable size however small the figure is drawn;
  // two words taking turns by a CSS animation of the figure's own length, started with it.
  const box = element("div", "recovery-figure-box");
  const line = element("div", `breath-line is-${breath.split}`);
  line.style.setProperty("--breath-dur", breath.dur);
  for (const [phase, part] of [[breath.first, "first"], [breath.second, "second"]]) line.append(element("span", `breath-cue is-${phase} is-${part}`, `${phase === "in" ? "↑" : "↓"} ${t(phase === "in" ? "breathIn" : "breathOut")}`));
  box.append(svg, line, ...(legend ? [legend] : []));
  return box;
}

const views = exerciseViews;

// The side view alone, for the small lists.
export function figure(id) {
  const [side] = views(id);
  return side ? drawView(id, side) : null;
}

// Every view, each captioned when there is more than one ("from the side", "from above", "close up"). mirror: the
// figure turned left for right, for a move's second side.
export function figures(id, { mirror = false } = {}) {
  const all = views(id);
  if (all.length < 2) return all.map((view) => drawView(id, view, true, mirror));
  return all.map((view, index) => {
    const box = Object.assign(document.createElement("figure"), { className: "recovery-view" });
    box.append(drawView(id, view, index === 0, mirror), Object.assign(document.createElement("figcaption"), { textContent: t(`recoveryView_${view.key}`) }));
    return box;
  });
}

// The time, said as a hold or as a move to repeat, and per side where it has two; side: one side only, named.
export function dose(id, seconds = exercises[id].seconds, reps = null, side = null) {
  const { sides, hold } = exercises[id];
  // A breathing exercise: just its length.
  if (exercises[id].pattern) return `${minutesText(seconds)} min`;
  // A long hold (yin's) in minutes.
  const pace = reps && paceOn() ? exercises[id].pace : null;
  const time = pace ? `${t("strengthReps", { reps })} · ${t("paceDose", { tempo: [pace.out, pace.hold, pace.back].map((value) => String(value).replace(".", locale().startsWith("cs") ? "," : ".")).join("–") })}` : reps ? t(exercises[id].strokes ? "drillStrokes" : "strengthReps", { reps }) : hold && seconds >= 120 ? t("recoveryHoldForMinutes", { minutes: minutesText(seconds) }) : t(hold ? "recoveryHoldFor" : "recoveryMoveFor", { seconds });
  if (side && sides > 1) return `${time} · ${t(`recoverySide_${side}`).toLocaleLowerCase()}`;
  return sides > 1 ? `${time} ${t("recoveryEachSide")}` : time;
}

// Minutes as the app's language writes them, a half as ",5" in Czech.
export const minutesText = (seconds) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 }).format(seconds / 60);

// A tag saying whether to hold still or to move, beside the name.
export const nameLine = (id) => {
  const line = element("strong", "exercise-name", t(`recovery_${id}`));
  // How it is done, and the equipment it takes, as tags under the name.
  const tags = element("span", "exercise-tags");
  tags.append(modeTag(id));
  if (exercises[id].gear) tags.append(element("span", "exercise-mode is-gear", t(`routineGear_${exercises[id].gear}`)));
  line.append(" ", tags);
  return line;
};
const modeKind = (id) => (exercises[id].pattern ? "breath" : exercises[id].strokes ? "rower" : exercises[id].hold ? "hold" : "move");
const modeTag = (id) => element("span", `exercise-mode is-${modeKind(id)}`, t(`recoveryMode_${modeKind(id)}`));


// The player: one step at a time, counted down by the clock, so a phone put aside keeps its place.
const player = { list: [], index: 0, endsAt: 0, left: 0, paused: false, timer: null, doneKey: "recoveryDone", onDone: null, wakeLock: null };

// Sounds to follow the set without looking: three short ticks before a change, one long high tone as an exercise
// starts, two short low ones as it ends, a rising three at the end of the set. One audio context, opened by the
// tap that starts the set (iOS plays nothing from one opened later), muted by the player's bell.
const soundOn = () => savedDefaults().playerSound !== false;
// Repeats paced by their tempo (on unless turned off by the player's clock button): counted by the player, each
// phase said; off, they wait for Done as before.
const paceOn = () => savedDefaults().repPace !== false;
const paced = (step) => Boolean(step?.type === "work" && step.reps && exercises[step.id].pace && paceOn());
let audio = null;
function openAudio() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
  } catch { audio = null; }
}
function tones(list) {
  if (!soundOn() || !audio) return;
  try {
    // iOS leaves the context interrupted after speech: wake it before each sound.
    if (audio.state !== "running") audio.resume();
    let at = audio.currentTime + 0.02;
    for (const [frequency, seconds, gap = 0.08] of list) {
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.25, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
      tone.connect(gain).connect(audio.destination);
      tone.start(at);
      tone.stop(at + seconds + 0.02);
      at += seconds + gap;
    }
  } catch { /* no sound */ }
}
const buzz = (pattern) => { try { if (soundOn()) navigator.vibrate?.(pattern); } catch { /* no vibration */ } };
const sounds = {
  tick: () => tones([[660, 0.12]]),
  start: () => { tones([[990, 0.45]]); buzz(250); },
  stop: () => { tones([[520, 0.15], [520, 0.15]]); buzz([120, 80, 120]); },
  done: () => { tones([[660, 0.18], [880, 0.18], [1100, 0.4]]); buzz([200, 100, 200, 100, 300]); },
};
// The next exercise said aloud in the app's language as a pause starts, or "Right side" before the switch; muted by
// the same bell. Spoken a moment after the tones, so the two do not overlap.
// The line waiting to be said, cleared by a newer one or by the player stopping, so nothing is said after it closes.
let pendingSpeech = null;
let speechQueued = false;
let speaking = null;
// Whether a line is still being said or waits to be: a paced exercise starts once it is through.
const speechBusy = () => { try { return soundOn() && (speechQueued || Boolean(window.speechSynthesis?.speaking)); } catch { return false; } };
function speak(text, delay = 500, { queue = false } = {}) {
  try {
    const synth = window.speechSynthesis;
    if (!soundOn() || !synth || !text) return;
    // A tempo's word is queued after the one being said, not cut in on: a browser given a line straight after
    // cancel() at times drops it. Only a word still waiting its turn is dropped, so they do not pile up.
    if (!queue) synth.cancel();
    else if (synth.pending) synth.cancel();
    const lang = locale();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    const voice = synth.getVoices().find((item) => item.lang?.replace("_", "-") === lang) ?? synth.getVoices().find((item) => item.lang?.startsWith(lang.slice(0, 2)));
    if (voice) utterance.voice = voice;
    clearTimeout(pendingSpeech);
    speechQueued = true;
    // Kept while it is said: Chrome may drop a line whose utterance nothing holds any more.
    pendingSpeech = setTimeout(() => { speechQueued = false; speaking = utterance; synth.speak(utterance); }, delay);
  } catch { /* no speech */ }
}
const quiet = () => {
  clearTimeout(pendingSpeech);
  speechQueued = false;
  try { window.speechSynthesis?.cancel(); } catch { /* no speech */ }
};
function announce(coming) {
  if (!coming || coming.type !== "work") return;
  // The right side straight after the left says only so; a side alone is announced in full, naming it.
  if (coming.side === 2 && !coming.alone) return speak(t("speakRight"));
  const { hold } = exercises[coming.id];
  // Two short sentences, as a coach would say them: "Next exercise: push-ups. 8 repeats." The name in lower case
  // inside the sentence, the side after it.
  const name = t(`recovery_${coming.id}`).toLocaleLowerCase();
  const side = coming.side === 1 || coming.alone ? `, ${t(`recoverySide_${coming.side}`).toLocaleLowerCase()}` : "";
  const amount = coming.reps ? t(exercises[coming.id].strokes ? "speakStrokes" : "speakReps", { reps: coming.reps }) : hold && coming.seconds >= 120 ? spokenMinutes(coming.seconds) : t(hold ? "speakHold" : "speakMove", { seconds: coming.seconds });
  // The first exercise of the last of several rounds says so first.
  const rounds = Math.max(1, ...player.list.map((item) => item.round ?? 1));
  const lastRound = rounds > 1 && coming.round === rounds && !player.list.slice(0, player.list.indexOf(coming)).some((item) => item.type === "work" && item.round === rounds);
  // How to breathe with it: its own cue, else one for its kind (none for the breathing exercises).
  const kind = breathKind(coming.id, exercises[coming.id]);
  const breath = exercises[coming.id].breath ? ` ${t(`recoveryBreath_${coming.id}`)}` : kind ? ` ${t(`breathKind_${kind}`)}` : "";
  const text = `${lastRound ? `${t("speakLastRound")} ` : ""}${t("speakNext", { name })}${side}. ${amount}.${breath}`;
  speak(text);
  return text;
}
// The pause a line needs to be said whole before the last three seconds' ticks: the half second before it starts,
// about 12 characters a second, two seconds after it to get into position, and the ticks.
const sayingSeconds = (text) => (text && soundOn() ? Math.ceil(0.5 + text.length / 12 + 2 + 3) : 0);

// A long hold (yin's) said in minutes, as the screen shows it: "Výdrž dvě a půl minuty", "Hold for 3 minutes".
// Czech says the number as a word, so it agrees with "minuty" (2–4) or "minut" (5 on); a half reads "a půl minuty".
const czechNumbers = ["nula", "jedna", "dvě", "tři", "čtyři", "pět", "šest", "sedm", "osm", "devět", "deset"];
export function spokenMinutes(seconds, language = state.language) {
  const whole = Math.floor(seconds / 60);
  const half = seconds % 60 >= 30;
  const number = language === "en" ? String(whole) : (czechNumbers[whole] ?? String(whole));
  if (half) return t("speakHoldMinutesHalf", { minutes: number });
  return t(language !== "en" && whole >= 5 ? "speakHoldMinutesMany" : "speakHoldMinutesFew", { minutes: number });
}

// The change into the step now showing: a start into work, a stop out of it.
function cue(into) {
  if (into === "done") sounds.done();
  else if (into === "work") sounds.start();
  else sounds.stop();
}

function showStep() {
  const step = player.list[player.index];
  const work = step.type === "work";
  const id = work ? step.id : step.next;
  const dialog = byId("recoveryPlayer");
  dialog.classList.toggle("is-rest", !work);
  const position = [...new Set(player.list.filter((item) => item.type === "work").map((item) => item.id))];
  const rounds = Math.max(1, ...player.list.map((item) => item.round ?? 1));
  const progress = t("recoveryProgress", { current: position.indexOf(id) + 1, total: position.length });
  byId("recoveryPlayerProgress").textContent = rounds > 1 ? `${t("strengthRound", { round: step.round, rounds })} · ${progress}` : progress;
  const coming = player.list[player.index + 1];
  // In work the side, if any, and whether to hold or move.
  const mode = t(`recoveryMode_${modeKind(id)}`);
  const what = work && step.reps ? t(exercises[id].strokes ? "drillStrokes" : "strengthReps", { reps: step.reps }) : mode;
  byId("recoveryPlayerPhase").textContent = work ? (step.side ? `${t(`recoverySide_${step.side}`)} · ${what}` : what) : coming?.alone ? t(`recoveryReadyOnly_${coming.side}`) : coming?.side === 2 ? t("recoverySwitch") : coming?.side === 1 ? t("recoveryReadySide") : t("recoveryNext");
  byId("recoveryPlayerName").textContent = t(`recovery_${id}`);
  byId("recoveryPlayerHow").textContent = t(`recoveryHow_${id}`);
  // The book's video for the exercise, played in the app; the set pauses while it plays.
  const video = videoButton(exercises[id].book, () => { if (!player.paused) byId("recoveryPlayerPause").click(); });
  byId("recoveryPlayerVideo").replaceChildren(...(video ? [video] : []));
  byId("recoveryPlayerVideo").hidden = !video;
  const pacer = exercises[id].pattern ? [Object.assign(element("div", "breath-pacer"), { innerHTML: '<div class="breath-circle"></div>' })] : [];
  // The second side drawn mirrored, from the pause before it on.
  const side = work ? step.side : coming?.id === id ? coming.side : null;
  const art = pacer.length ? pacer : figures(id, { mirror: side === 2 });
  player.breath = null;
  byId("recoveryPlayerFigure").replaceChildren(...art);
  byId("recoveryPlayerFigure").classList.toggle("has-views", art.length > 1);
  byId("recoveryPlayerFigure").hidden = !art.length;
  // Repeats have no clock: their count shows and "done" ends them; the pause has nothing to stop then.
  const counted = work && step.reps && !paced(step);
  player.paced = paced(step) ? { seconds: step.reps * repLength(step.id), key: null, waitUntil: Date.now() + 6000 } : null;
  dialog.classList.toggle("is-reps", Boolean(counted));
  byId("recoveryPlayerSkip").textContent = t(counted ? "strengthDoneStep" : "recoverySkip");
  if (counted) {
    player.endsAt = Infinity;
    byId("recoveryPlayerClock").textContent = `${step.reps}×`;
    return;
  }
  // The pause between rounds says so first and names the next exercise in its last fourteen seconds, time for the longest line and a moment before the ticks; any other pause
  // names it at once.
  player.roundPause = !work && step.seconds > 20;
  if (player.roundPause) {
    speak(t("speakRoundPause", { seconds: step.seconds }));
    byId("recoveryPlayerPhase").textContent = t("strengthRoundPause", { round: coming?.round ?? step.round });
  }
  // A pause before an exercise is made long enough for its announcement to be said whole.
  const said = !work && !player.roundPause ? announce(coming) : null;
  const length = player.paced?.seconds ?? Math.max(step.seconds, sayingSeconds(said));
  player.left = length;
  player.endsAt = Date.now() + length * 1000;
  player.ticked = null;
  player.said = null;
  tick();
}

// On to the next step, or the end.
function advance() {
  player.index += 1;
  if (player.index >= player.list.length) return finish();
  // Out of a rest into the next one (a side switched) is no stop: only work's ends are said.
  const from = player.list[player.index - 1]?.type;
  const into = player.list[player.index].type;
  if (into === "work") cue("work");
  else if (from === "work") cue("rest");
  showStep();
}

function tick() {
  if (player.paused || !player.list.length || (player.list[player.index]?.reps && !player.paced)) return;
  const left = Math.max(0, Math.ceil((player.endsAt - Date.now()) / 1000));
  const step = player.list[player.index];
  if (player.paced) return paceTick(step);
  byId("recoveryPlayerClock").textContent = formatDuration(left);
  if (step.type === "work" && exercises[step.id].pattern) breathe(step);
  // During a timed exercise of 30 s or more the voice says the half; once.
  if (player.said !== left) {
    // A circling move (turn) is told to change direction there.
    if (step.type === "work" && step.seconds >= 30 && left === Math.ceil(step.seconds / 2)) speak(t(exercises[step.id].turn ? "speakTurn" : "speakHalf"), 0);
    if (player.roundPause && left === 14) announce(player.list[player.index + 1]);
    player.said = left;
  }
  // The last three seconds of a pause or a timed exercise tick, once each; the change then sounds as the next step starts.
  if (left > 0 && left <= 3 && player.ticked !== left) {
    player.ticked = left;
    sounds.tick();
  }
  if (left > 0) return;
  advance();
}

// A paced repeat's moment: the count on the clock ("3/12"), the phase above the name, each phase said as it starts
// (a short hold too, so the stop is felt), the next step once the last repeat is through.
const paceLead = 0.4;
function paceTick(step) {
  // The next exercise's name may still be being said as the pause ends: the repeats wait for it (6 s at most), so
  // the first word of the tempo does not cut it off. The figure starts again with them.
  if (player.paced.waitUntil) {
    if (speechBusy() && Date.now() < player.paced.waitUntil) {
      player.endsAt = Date.now() + player.paced.seconds * 1000;
      byId("recoveryPlayerClock").textContent = `0/${step.reps}`;
      return;
    }
    player.paced.waitUntil = null;
    player.endsAt = Date.now() + player.paced.seconds * 1000;
    for (const svg of byId("recoveryPlayerFigure").querySelectorAll("svg.recovery-figure")) svg.setCurrentTime?.(0);
  }
  const gone = Math.max(0, player.paced.seconds - (player.endsAt - Date.now()) / 1000);
  if (gone >= player.paced.seconds) return advance();
  const pace = exercises[step.id].pace;
  const wordOf = (phase) => ({ out: pace.outWord, back: pace.backWord, hold: "hold", rest: null }[phase]);
  const { rep, phase } = paceAt(step.id, gone);
  const word = wordOf(phase);
  byId("recoveryPlayerClock").textContent = `${rep}/${step.reps}`;
  if (word) byId("recoveryPlayerPhase").textContent = `${step.side ? `${t(`recoverySide_${step.side}`)} · ` : ""}${t(`paceShow_${word}`)}`;
  // Said a little ahead, as speech takes a moment to start, so the word comes as the figure starts the move; the
  // first word as the exercise starts.
  const ahead = paceAt(step.id, Math.min(player.paced.seconds - 0.01, gone + paceLead));
  if (player.paced.key === ahead.key) return;
  player.paced.key = ahead.key;
  const say = wordOf(ahead.phase);
  // A short hold is only shown: three words do not fit a repeat of a few seconds, so "hold" is said from 2 s on.
  if (!say || (ahead.phase === "hold" && pace.hold < 2)) return;
  speak(t(`paceSay_${say}`), 0, { queue: true });
}

// The breath's phase now: [phase, seconds] of the pattern, by the time gone in the step. A new phase sets the circle
// going to its size over the phase's time left (all of it, or what is left after a pause) and says it.
function breathe(step) {
  const { pattern } = exercises[step.id];
  const cycle = pattern.reduce((sum, [, seconds]) => sum + seconds, 0);
  const gone = Math.max(0, step.seconds - (player.endsAt - Date.now()) / 1000);
  let at = gone % cycle;
  let index = 0;
  while (index < pattern.length - 1 && at >= pattern[index][1]) at -= pattern[index++][1];
  const [phase, seconds] = pattern[index];
  byId("recoveryPlayerPhase").textContent = `${t(`breathPhase_${phase}`)} · ${Math.max(1, Math.ceil(seconds - at))}`;
  const key = `${Math.floor(gone / cycle)}:${index}`;
  if (player.breath === key) return;
  player.breath = key;
  const circle = byId("recoveryPlayerFigure").querySelector(".breath-circle");
  const size = { in: pattern.some(([name]) => name === "top") ? 0.82 : 1, top: 1, out: 0.4 }[phase];
  if (circle && size != null) {
    // A circle just put in has no size worked out yet, so the browser would jump it straight to the end; reading
    // its style first makes the first breath in grow from small as the others do.
    void getComputedStyle(circle).transform;
    circle.style.transitionDuration = `${Math.max(0.2, seconds - at)}s`;
    circle.style.transform = `scale(${size})`;
  }
  circle?.setAttribute("data-phase", phase);
  // Each phase said as it starts, one short word, so it can be followed lying down with the eyes closed.
  if (at < 0.5) speak(t(`breathSay_${phase}`), 0);
}

async function finish() {
  stop();
  cue("done");
  const dialog = byId("recoveryPlayer");
  dialog.classList.add("is-done");
  dialog.classList.remove("is-rest");
  byId("recoveryPlayerFigure").hidden = true;
  byId("recoveryPlayerProgress").textContent = "";
  byId("recoveryPlayerPhase").textContent = "";
  byId("recoveryPlayerName").textContent = t(player.doneKey);
  byId("recoveryPlayerHow").textContent = player.doneNote ?? "";
  byId("recoveryPlayerVideo").hidden = true;
  byId("recoveryPlayerClock").textContent = "✓";
  byId("recoveryPlayerFinish").focus();
  // Anything the set asks at its end (how the stabilization went), under the tick.
  const after = byId("recoveryPlayerAfter");
  after.replaceChildren();
  player.after?.(after);
  after.hidden = !after.children.length;
  await player.onDone?.();
}

function stop() {
  quiet();
  clearInterval(player.timer);
  player.timer = null;
  player.wakeLock?.release?.().catch?.(() => {});
  player.wakeLock = null;
}

// list: the steps to run; doneKey and doneNote what the end says; onDone what a set finished does.
// intro, when given ({ title, note, exercises: [{ id, seconds }] }), shows the set first, the steps starting on its button.
// after, when given, fills a box on the end screen (holder) with whatever the set asks then.
async function start(list, { doneKey = "recoveryDone", doneNote = "", onDone = null, intro = null, after = null } = {}) {
  Object.assign(player, { list, index: 0, paused: false, doneKey, doneNote, onDone, after });
  byId("recoveryPlayerAfter").replaceChildren();
  byId("recoveryPlayerAfter").hidden = true;
  const dialog = byId("recoveryPlayer");
  dialog.classList.remove("is-done", "is-paused");
  byId("recoveryPlayerPause").textContent = t("recoveryPause");
  dialog.classList.toggle("is-intro", Boolean(intro));
  byId("recoveryPlayerIntro").hidden = !intro;
  if (intro) {
    byId("recoveryPlayerProgress").textContent = "";
    byId("recoveryPlayerIntroTitle").textContent = intro.title;
    byId("recoveryPlayerIntroNote").textContent = intro.note ?? "";
    byId("recoveryPlayerIntroList").replaceChildren(...intro.exercises.map(({ id, seconds, reps }) => {
      const item = element("li", "recovery-intro-item");
      const art = figure(id);
      const text = element("div", "recovery-text");
      text.append(nameLine(id), element("span", "recovery-dose", dose(id, seconds, reps)));
      item.append(...(art ? [art] : []), text);
      return item;
    }));
    dialog.showModal();
    byId("recoveryPlayerStart").focus();
    return;
  }
  dialog.showModal();
  run();
}

// From the intro's button, or straight away: the steps and their clock.
async function run() {
  openAudio();
  // iOS speaks only once speech has started from a tap: an empty line now opens it for the set.
  try { if (soundOn()) window.speechSynthesis?.speak(new SpeechSynthesisUtterance("")); } catch { /* no speech */ }
  const dialog = byId("recoveryPlayer");
  dialog.classList.remove("is-intro");
  byId("recoveryPlayerIntro").hidden = true;
  showStep();
  player.timer = setInterval(tick, 100);
  // The screen stays on while the set runs, where the browser allows it.
  try { player.wakeLock = await navigator.wakeLock?.request("screen"); } catch { /* stays as it is */ }
}

let wired = false;
function wirePlayer() {
  if (wired) return;
  wired = true;
  const dialog = byId("recoveryPlayer");
  byId("recoveryPlayerPause").addEventListener("click", () => {
    if (dialog.classList.contains("is-done")) return;
    player.paused = !player.paused;
    if (player.paused) player.left = Math.max(0, (player.endsAt - Date.now()) / 1000);
    else player.endsAt = Date.now() + player.left * 1000;
    const circle = byId("recoveryPlayerFigure").querySelector(".breath-circle");
    if (circle && player.paused) Object.assign(circle.style, { transform: getComputedStyle(circle).transform, transitionDuration: "0s" });
    player.breath = null;
    // The figures stop with the set and go on from where they stood (the breath under them by CSS).
    for (const svg of byId("recoveryPlayerFigure").querySelectorAll("svg.recovery-figure")) svg[player.paused ? "pauseAnimations" : "unpauseAnimations"]();
    dialog.classList.toggle("is-paused", player.paused);
    byId("recoveryPlayerPause").textContent = t(player.paused ? "recoveryResume" : "recoveryPause");
  });
  byId("recoveryPlayerSkip").addEventListener("click", () => {
    if (dialog.classList.contains("is-done")) return;
    player.paused = false;
    dialog.classList.remove("is-paused");
    byId("recoveryPlayerPause").textContent = t("recoveryPause");
    advance();
  });
  byId("recoveryPlayerClose").addEventListener("click", () => dialog.close());
  // The bell: sounds and vibration on or off, remembered.
  const bell = byId("recoveryPlayerSound");
  const showBell = () => {
    bell.setAttribute("aria-pressed", String(soundOn()));
    bell.textContent = soundOn() ? "🔔" : "🔕";
    bell.dataset.tip = t(soundOn() ? "playerSoundOn" : "playerSoundOff");
    bell.setAttribute("aria-label", bell.dataset.tip);
  };
  showBell();
  // The tempo of the repeats, on or off; switched during a set the step showing starts again in the new way.
  const paceButton = byId("recoveryPlayerPace");
  const showPace = () => {
    paceButton.setAttribute("aria-pressed", String(paceOn()));
    paceButton.classList.toggle("is-off", !paceOn());
    paceButton.dataset.tip = t(paceOn() ? "playerPaceOn" : "playerPaceOff");
    paceButton.setAttribute("aria-label", paceButton.dataset.tip);
  };
  showPace();
  paceButton.addEventListener("click", () => {
    saveDefaults({ repPace: !paceOn() });
    showPace();
    const step = player.list[player.index];
    if (dialog.open && !dialog.classList.contains("is-intro") && step?.type === "work" && step.reps && exercises[step.id].pace) showStep();
  });
  bell.addEventListener("click", () => {
    saveDefaults({ playerSound: !soundOn() });
    if (!soundOn()) quiet();
    openAudio();
    showBell();
    if (soundOn()) sounds.tick();
  });
  byId("recoveryPlayerStart").addEventListener("click", run);
  byId("recoveryPlayerFinish").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", stop);
}

// Any set of steps in the player, straight away (the set already shown by whoever asks): for the sets put
// together on demand.
export function playSteps(list, options = {}) {
  wirePlayer();
  return start(list, options);
}

// The stretching after today's rowing workout, for the Training tab's day: the set picked by the workout's benefit
// and length behind a button, or, once done, a tick. entry: the last rowing workout of today.
export function stretchBlock(entry, settings) {
  wirePlayer();
  if (entry.stretched) return element("p", "training-today-done strength-done", t("recoveryDoneToday"));
  const plan = afterWorkout({ benefit: primaryBenefit(entry, settings)?.benefit ?? null, seconds: entry.summary.timerSeconds, day: new Date(entry.startMs).toISOString().slice(0, 10) });
  const note = t(plan.cooldown ? "recoveryCooldown" : `recoveryNote_${plan.set}`);
  const block = element("div", "warmup-block");
  const head = element("div", "warmup-head");
  const button = element("button", "outline-button warmup-button", t("stretchStart", { minutes: plan.minutes }));
  button.type = "button";
  // The button opens the set first, what is coming and for how long, and runs it from there.
  button.addEventListener("click", () => start(steps(plan.exercises), {
    intro: { title: t("recoveryTitle", { minutes: plan.minutes }), note, exercises: plan.exercises.map((id) => ({ id })) },
    onDone: async () => {
      entry.stretched = Date.now();
      // The exercises done, so the activity's detail lists the very set.
      entry.stretchedExercises = plan.exercises;
      await saveEntries([entry]).catch(() => {});
      settingsChanged();
      showToast(t("savedSession"));
    },
  }));
  head.append(button, element("span", "field-note warmup-note", note));
  block.append(head, element("p", "field-note", t("recoveryCaution")));
  return block;
}

// The warm-up before a rowing workout planned, for the Training tab's day: a button that opens the set in the same
// player and runs it from there, and what follows on the rower beside it.
export const warmupLog = () => savedDefaults().warmupLog ?? {};
export function warmupBlock(type, day = null, today = null) {
  wirePlayer();
  const plan = warmupBefore(type, day);
  // Today's warm-up done: a tick in place of the button.
  if (today && day === today && warmupLog()[today]) return element("p", "training-today-done strength-done", t("warmupDoneToday"));
  const block = element("div", "warmup-block");
  const head = element("div", "warmup-head");
  const button = element("button", "outline-button warmup-button", t("warmupStart", { minutes: plan.minutes }));
  button.type = "button";
  const after = plan.onRower ? t("warmupRower", { minutes: plan.onRower }) : t("warmupRowerEasy");
  // The button opens the set first, what is coming and for how long, and runs it from there.
  button.addEventListener("click", () => start(steps(plan.exercises, { rest: warmupRest, seconds: plan.seconds }), {
    doneKey: "warmupDone",
    doneNote: after,
    // Only today's warm-up is kept; one for a day ahead is a try.
    onDone: () => {
      if (!today || day !== today) return;
      // Kept to the last few weeks, so the synced settings do not grow.
      const since = new Date(Date.now() - 28 * dayMs).toISOString().slice(0, 10);
      // The day keeps the exercises done (true in logs from before), for the activity's detail.
      saveDefaults({ warmupLog: { ...Object.fromEntries(Object.entries(warmupLog()).filter(([key]) => key >= since)), [today]: plan.exercises } });
      settingsChanged();
      showToast(t("savedSession"));
    },
    intro: { title: t("warmupStart", { minutes: plan.minutes }), note: after, exercises: plan.exercises.map((id) => ({ id, seconds: plan.seconds[id] })) },
  }));
  head.append(button, element("span", "field-note warmup-note", after));
  block.append(head);
  return block;
}

// The catalogue is a tab of its own, as the others: the dialog opened without a backdrop and laid in the page's
// flow, the tab in the bar marked, a phone's header naming it.
let pageTitle = null;
export function openExercises() {
  const dialog = byId("exercisesDialog");
  if (dialog.open) { dialog.scrollTop = 0; window.scrollTo({ top: 0 }); return; }
  {
    const title = byId("topbarTitle");
    pageTitle = title.dataset.i18n;
    title.dataset.i18n = "exercisesTitle";
    title.textContent = t("exercisesTitle");
    byId("navExercisesButton")?.setAttribute("aria-pressed", "true");
    document.body.classList.add("is-exercises-page");
    dialog.show();
    window.scrollTo({ top: 0 });
    if (location.hash !== "#exercises") history.pushState({ tab: "exercises" }, "", "#exercises");
  }
}

// The Exercises page: its sets and every exercise live in the Set panel (ui/routine.js); this opens and closes it.
export function setupExercises(beforeOpen = () => {}) {
  const dialog = byId("exercisesDialog");
  // On a phone the bottom bar's button opens it the same way.
  byId("navExercisesButton")?.addEventListener("click", () => byId("exercisesButton").click());
  byId("exercisesButton").addEventListener("click", () => {
    beforeOpen();
    openExercises();
  });
  // Its close button goes a step back, as the browser's would; without one to go back to, the tab under it is named.
  let byButton = false;
  byId("exercisesClose").addEventListener("click", () => {
    byButton = true;
    dialog.close();
    if (location.hash !== "#exercises") return;
    if (history.state?.tab === "exercises") history.back();
    else history.replaceState(null, "", `#${savedDefaults().appView ?? "diary"}`);
  });
  // Leaving the page for another tab closes it; the page's marks go with it. The tab under it, clicked, becomes the
  // address's step (another tab puts its own).
  for (const button of document.querySelectorAll("[data-app-view], #addButton")) {
    button.addEventListener("click", () => {
      if (!dialog.open || dialog.matches(":modal")) return;
      dialog.close();
      const name = button.dataset.appView;
      if (name && location.hash === "#exercises" && name === savedDefaults().appView) history.pushState({ tab: name }, "", `#${name}`);
    });
  }
  // Back and forward open and close it as its address comes and goes.
  window.addEventListener("popstate", () => {
    if (location.hash === "#exercises" && !dialog.open) openExercises();
    else if (location.hash !== "#exercises" && dialog.open && !dialog.matches(":modal")) dialog.close();
  });
  dialog.addEventListener("close", () => {
    // Closed another way (a set started from it): the address names the tab under it again, in the same step.
    if (!byButton && location.hash === "#exercises") history.replaceState({ tab: savedDefaults().appView ?? "diary" }, "", `#${savedDefaults().appView ?? "diary"}`);
    byButton = false;
    if (!document.body.classList.contains("is-exercises-page")) return;
    document.body.classList.remove("is-exercises-page");
    byId("navExercisesButton")?.setAttribute("aria-pressed", "false");
    if (pageTitle) {
      const title = byId("topbarTitle");
      title.dataset.i18n = pageTitle;
      title.textContent = t(pageTitle);
    }
  });
}

// The days strength work was done, kept with the synced settings: { "YYYY-MM-DD": true }.
export const strengthLog = () => savedDefaults().strengthLog ?? {};
export const strengthFeel = () => savedDefaults().strengthFeel ?? {};

// At the end of a strength session: how it went. The answer, kept by day, is what moves the level (two easy in a
// row up, two hard back); the line under it says what comes of it next time. Changing one's mind recounts.
export function askStrengthFeel(day) {
  return (holder) => {
    holder.append(element("p", "stability-feel-title", t("strengthFeelTitle")));
    const row = element("div", "stability-feel-row");
    const buttons = element("div", "segmented");
    buttons.setAttribute("role", "group");
    buttons.setAttribute("aria-label", t("strengthFeelTitle"));
    const result = element("span", "stability-feel-result");
    const answer = (feel) => {
      const without = Object.fromEntries(Object.entries(strengthFeel()).filter(([key]) => key !== day));
      const feels = { ...without, [day]: feel };
      saveDefaults({ strengthFeel: feels });
      const after = new Date(noon(day) + dayMs).toISOString().slice(0, 10);
      const before = strengthLevel(strengthLog(), after, without).steps;
      const next = strengthLevel(strengthLog(), after, feels).steps;
      for (const item of buttons.children) item.setAttribute("aria-pressed", String(item.dataset.feel === feel));
      result.textContent = t(next > before ? "strengthFeelUp" : next < before ? "strengthFeelDown" : `strengthFeelSame_${feel}`);
      settingsChanged();
    };
    buttons.append(...["easy", "ok", "hard"].map((feel) => {
      const item = element("button", "", t(`feel_${feel}`));
      item.type = "button";
      item.dataset.feel = feel;
      item.setAttribute("aria-pressed", String(strengthFeel()[day] === feel));
      item.addEventListener("click", () => answer(feel));
      return item;
    }));
    row.append(buttons, result);
    holder.append(row);
  };
}

// A day's strength session or warm-up as lines: each exercise with its repeats or time (per side where it has two).
// { rounds, lines } or null when not done that day.
export function sessionLines(kind, day) {
  const session = sessionParts(kind, day);
  if (!session) return null;
  return { rounds: session.rounds, lines: session.parts.map(({ label, value }) => [label, value].filter(Boolean).join(" · ")) };
}

// The same as rows for a rich tooltip: { rounds, parts: [{ label, value }] }, the value the dose ("8× na stranu").
export function sessionParts(kind, day) {
  const detail = sessionDetail(kind, (kind === "strength" ? strengthLog() : warmupLog())[day], day, strengthLog(), strengthFeel());
  if (!detail) return null;
  const dose = (item) => item.reps ? `${item.reps}×` : item.seconds ? `${item.seconds} s` : "";
  const parts = detail.items.map((item) => ({ label: t(`recovery_${item.id}`), value: [dose(item), item.sides > 1 && dose(item) ? t("sessionPerSide") : ""].filter(Boolean).join(" ") }));
  return { rounds: detail.rounds, parts };
}

// The same for richTip, as the diary's card shows it: what and the rounds when more than one, its name, the
// exercises with a dot of color. null when nothing was logged that day.
export function sessionRich(kind, day, color) {
  const session = sessionParts(kind, day);
  if (!session) return null;
  const title = t(kind === "strength" ? "exercisesStrength" : "warmupDone");
  return {
    when: [title, session.rounds > 1 ? t("sessionRounds", { rounds: session.rounds }) : ""].filter(Boolean).join(" · "),
    total: title,
    parts: session.parts.map((part) => ({ ...part, color })),
  };
}

// The strength session for the Training tab's day, when today asks for one (twice a week, an easy day, not the
// goal's week): a button opening it in the player, how many this week; or that today's is done. null otherwise.
export function strengthBlock(today, { type = null, taper = null } = {}) {
  wirePlayer();
  const log = strengthLog();
  const state = strengthToday(log, today, { type, taper });
  if (state.rest === "today") return element("p", "training-today-done strength-done", t("strengthDoneToday"));
  if (!state.due) return null;
  const level = strengthLevel(log, today, strengthFeel());
  const session = strengthSession(level.steps);
  const block = element("div", "warmup-block strength-block");
  const head = element("div", "warmup-head");
  // Under its heading, the button says only what it does, not the name again.
  const button = element("button", "outline-button warmup-button", t("startMinutes", { minutes: session.minutes }));
  button.type = "button";
  // After a break the dose comes down, and says so.
  const note = [t("strengthNote", { done: state.done, of: 2 }), ...(level.eased ? [t("strengthEased", { steps: level.eased })] : [])].join(" ");
  button.addEventListener("click", () => start(session.steps, {
    doneKey: "strengthDone",
    doneNote: t("strengthDoneNote"),
    intro: { title: t("strengthStart", { minutes: session.minutes }), note: t("strengthIntro", { rounds: session.rounds }), exercises: session.doses },
    after: askStrengthFeel(today),
    onDone: () => {
      saveDefaults({ strengthLog: { ...strengthLog(), [today]: session.doses.map((dose) => dose.id) } });
      settingsChanged();
      showToast(t("savedSession"));
    },
  }));
  head.append(button, element("span", "field-note warmup-note", note));
  block.append(head);
  return block;
}
