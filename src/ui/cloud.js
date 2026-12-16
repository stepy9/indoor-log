import { readJson, writeJson } from "./storage.js";
import { applySynced, backupFitName, deletedIds, entryFromFit, findWorkout, fitCoverage, listEntries, saveEntries, workoutFromEntry } from "../library.js";
import { decodeGarminFit, encodeFit } from "../fit.js";
import { fitFileName } from "../files.js";
import { changesFor, mergeStates, NewerSyncError, normalizeSettings, parseSettingsFile, parseSync, settingsText, syncSummary, syncText } from "../sync.js";
import { t } from "./context.js";
import { applySyncedSettings, syncedSettings } from "./preferences.js";

// Keeping the library and the settings in one file in the user's Dropbox, in the app's own folder, so every
// browser that signs in shows the same. Signing in is OAuth with PKCE, as the app has no server: the browser
// asks Dropbox for a code, trades it for a long-lived refresh token kept here, and gets short access tokens
// from it. Each sync reads the file, merges it with what is here (sync.js), writes back what changed on
// either side. Nothing goes anywhere but between this browser and the user's Dropbox.

// The app's key from the Dropbox App Console; not a secret, as PKCE needs none.
export const dropboxAppKey = "yp3m2oa7u1h8qww";

const tokenKey = "kinomap-dropbox";
const verifierKey = "kinomap-dropbox-verifier";
const syncedKey = "kinomap-dropbox-synced";
// What the last sync left the same everywhere, listed in the settings.
const summaryKey = "kinomap-dropbox-summary";
const fitBackupKey = "kinomap-dropbox-fit";
const libraryPath = "/library.json";
const settingsPath = "/settings.json";
// The one file the library and the settings shared before; read until the two exist, never written again.
const legacyPath = "/indoor-log.json";
const redirectUri = () => `${location.origin}${location.pathname}`;


export const cloudAvailable = () => Boolean(dropboxAppKey);
export const cloudConnected = () => Boolean(readJson(tokenKey)?.refresh);
export const lastSynced = () => readJson(syncedKey);

const status = { state: "idle", error: null };
const listeners = new Set();
export const cloudStatus = () => ({ ...status, connected: cloudConnected(), at: lastSynced(), summary: readJson(summaryKey) });
export function onCloudStatus(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function setStatus(state, error = null) {
  Object.assign(status, { state, error });
  for (const listener of listeners) listener(cloudStatus());
}

const base64Url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// Sends the browser to Dropbox to sign in; it comes back to this page with a code.
export async function connectCloud() {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = base64Url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  writeJson(verifierKey, verifier);
  const params = new URLSearchParams({
    client_id: dropboxAppKey,
    response_type: "code",
    code_challenge: challenge,
    code_challenge_method: "S256",
    redirect_uri: redirectUri(),
    token_access_type: "offline",
    // Asked for by name, so a token never comes without them (Dropbox refuses here if the app lacks them).
    scope: "files.metadata.read files.content.read files.content.write",
  });
  location.assign(`https://www.dropbox.com/oauth2/authorize?${params}`);
}

export function disconnectCloud() {
  const token = readJson(tokenKey);
  writeJson(tokenKey, null);
  writeJson(syncedKey, null);
  writeJson(summaryKey, null);
  setStatus("idle");
  // Revoking is a courtesy; signing out here holds either way.
  if (token?.access) fetch("https://api.dropboxapi.com/2/auth/token/revoke", { method: "POST", headers: { Authorization: `Bearer ${token.access}` } }).catch(() => {});
}

// Dropbox says what went wrong in the body: a summary in JSON, or plain text for a missing permission.
async function dropboxError(response) {
  const text = await response.text().catch(() => "");
  let reason = text;
  try {
    const data = JSON.parse(text);
    reason = data.error_summary ?? data.error_description ?? data.error ?? text;
  } catch {}
  return new Error(`Dropbox ${response.status}${reason ? `: ${String(reason).slice(0, 160)}` : ""}`);
}

async function tokenRequest(body) {
  const response = await fetch("https://api.dropboxapi.com/oauth2/token", { method: "POST", body: new URLSearchParams({ client_id: dropboxAppKey, ...body }) });
  if (!response.ok) throw await dropboxError(response);
  return response.json();
}

// Back from Dropbox with a code: trades it for tokens and takes the code out of the address.
async function finishSignIn() {
  const params = new URLSearchParams(location.search);
  const code = params.get("code");
  const verifier = readJson(verifierKey);
  if (!code || !verifier) return false;
  writeJson(verifierKey, null);
  history.replaceState(null, "", redirectUri() + location.hash);
  const data = await tokenRequest({ code, grant_type: "authorization_code", code_verifier: verifier, redirect_uri: redirectUri() });
  writeJson(tokenKey, { refresh: data.refresh_token, access: data.access_token, expires: Date.now() + (data.expires_in - 60) * 1000 });
  return true;
}

async function accessToken() {
  const token = readJson(tokenKey);
  if (!token?.refresh) throw new Error("not connected");
  if (token.access && token.expires > Date.now()) return token.access;
  const data = await tokenRequest({ grant_type: "refresh_token", refresh_token: token.refresh });
  writeJson(tokenKey, { ...token, access: data.access_token, expires: Date.now() + (data.expires_in - 60) * 1000 });
  return data.access_token;
}

// A file's text, or null when there is none yet (the first sync writes it).
async function downloadText(path) {
  const response = await fetch("https://content.dropboxapi.com/2/files/download", {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken()}`, "Dropbox-API-Arg": asciiJson({ path }) },
  });
  if (response.status === 409) return null;
  if (!response.ok) throw await dropboxError(response);
  return response.text();
}

// What is in Dropbox: the library and the settings from their own files; until they exist, from the one file
// both used to share, which stays there untouched.
async function download() {
  const [libraryText, settingsFileText] = await Promise.all([downloadText(libraryPath), downloadText(settingsPath)]);
  const legacyText = libraryText == null || settingsFileText == null ? await downloadText(legacyPath) : null;
  const legacy = legacyText == null ? null : parseSync(legacyText);
  const library = libraryText == null ? legacy : parseSync(libraryText);
  const settings = settingsFileText == null ? normalizeSettings(legacy?.settings) : parseSettingsFile(settingsFileText);
  if (!library && !settings) return { state: null, has: { library: false, settings: false } };
  return {
    state: { entries: library?.entries ?? [], deleted: library?.deleted ?? {}, settings },
    has: { library: libraryText != null, settings: settingsFileText != null },
  };
}

async function upload(path, body) {
  const response = await fetch("https://content.dropboxapi.com/2/files/upload", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await accessToken()}`,
      "Content-Type": "application/octet-stream",
      "Dropbox-API-Arg": JSON.stringify({ path, mode: "overwrite", mute: true }),
    },
    body,
  });
  if (!response.ok) throw await dropboxError(response);
}

// Exported FIT files copied into /FIT in the app's Dropbox folder, beside the local download. Set per device,
// as connecting is. One that fails to go up waits here (in memory) and goes with the next sync.
export const fitBackupOn = () => readJson(fitBackupKey) === true;
export const setFitBackup = (on) => writeJson(fitBackupKey, on ? true : null);
const fitWaiting = new Map();

const asciiJson = (value) => [...JSON.stringify(value)]
  .map((c) => (c.charCodeAt(0) > 126 ? String.fromCharCode(92) + "u" + c.charCodeAt(0).toString(16).padStart(4, "0") : c))
  .join("");

async function uploadFit(filename, bytes) {
  const response = await fetch("https://content.dropboxapi.com/2/files/upload", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await accessToken()}`,
      "Content-Type": "application/octet-stream",
      // Dropbox-API-Arg must be ASCII: a name with diacritics goes escaped.
      "Dropbox-API-Arg": asciiJson({ path: `/FIT/${filename}`, mode: "overwrite", mute: true }),
    },
    body: bytes,
  });
  if (!response.ok) throw await dropboxError(response);
}

// Activities whose FIT went up, marked in the library (and so synced) once the library has them: an export's
// activity is saved a moment after its FIT. A mark waits two minutes for it, then gives up.
const marks = [];
let marking = null;
async function applyMarks() {
  if (marking) return marking.then(applyMarks);
  if (!marks.length) return;
  marking = (async () => {
    const entries = await listEntries();
    const save = [];
    for (const mark of [...marks]) {
      const entry = findWorkout(entries, mark.probe);
      const settled = entry && (entry.fitBackup === "export" || entry.fitBackup === mark.kind);
      if (entry && !settled) save.push({ ...entry, fitBackup: mark.kind });
      if (settled || Date.now() - mark.at > 120_000) marks.splice(marks.indexOf(mark), 1);
    }
    if (save.length) await saveEntries(save);
  })().finally(() => (marking = null));
  return marking;
}
const markFit = (probe, kind) => {
  marks.push({ probe, kind, at: Date.now() });
  return applyMarks();
};

// A FIT goes up under a name starting with its date, and its activity is marked. One that is not a readable FIT
// goes up under its own name, unmarked.
async function backupFitBytes(bytes, filename, kind = "export") {
  let probe = null;
  try {
    probe = entryFromFit(decodeGarminFit(bytes), { name: filename });
  } catch {}
  await uploadFit(probe ? backupFitName(probe.startMs, filename) : filename, bytes);
  if (probe) await markFit(probe, kind);
  rememberChecked(probe ? backupFitName(probe.startMs, filename) : filename);
}

function rememberChecked(name) {
  const checked = new Set(readJson(checkedKey) ?? []);
  checked.add(name);
  writeJson(checkedKey, [...checked]);
}

async function sendWaitingFits() {
  for (const [filename, bytes] of fitWaiting) {
    await backupFitBytes(bytes, filename);
    fitWaiting.delete(filename);
  }
}

// The FIT files already in Dropbox (some put there before activities were marked): each one not seen before
// is downloaded, read and its activity marked; an old name without the date gets it. Seen files are kept by name.
const checkedKey = "kinomap-dropbox-fit-checked";

async function api(endpoint, body) {
  const response = await fetch(`https://api.dropboxapi.com/2/${endpoint}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw await dropboxError(response);
  return response.json();
}

async function listFits() {
  let page;
  try {
    page = await api("files/list_folder", { path: "/FIT" });
  } catch (error) {
    if (/not_found/.test(error.message)) return [];
    throw error;
  }
  const files = [...page.entries];
  while (page.has_more) {
    page = await api("files/list_folder/continue", { cursor: page.cursor });
    files.push(...page.entries);
  }
  return files.filter((file) => file[".tag"] === "file" && /\.fit$/i.test(file.name));
}

async function downloadFit(path) {
  const response = await fetch("https://content.dropboxapi.com/2/files/download", {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken()}`, "Dropbox-API-Arg": asciiJson({ path }) },
  });
  if (!response.ok) throw await dropboxError(response);
  return response.arrayBuffer();
}

let checking = null;
export function checkDropboxFits() {
  if (!cloudConnected()) return Promise.resolve(0);
  checking ??= (async () => {
    const checked = new Set(readJson(checkedKey) ?? []);
    let found = 0;
    for (const file of await listFits()) {
      if (checked.has(file.name)) continue;
      let name = file.name;
      try {
        const probe = entryFromFit(decodeGarminFit(await downloadFit(file.path_lower)), { name: file.name });
        await markFit(probe, "export");
        found += 1;
        const dated = backupFitName(probe.startMs, file.name);
        if (dated !== file.name) {
          try {
            await api("files/move_v2", { from_path: file.path_lower, to_path: `/FIT/${dated}` });
            name = dated;
          } catch {}
        }
      } catch {}
      checked.add(name);
      writeJson(checkedKey, [...checked]);
    }
    return found;
  })().finally(() => (checking = null));
  return checking;
}

export async function fitBackupCoverage() {
  return fitCoverage(await listEntries());
}

// The activities without a FIT in Dropbox get one put together from what the library keeps.
export async function rebuildMissingFits(onProgress = () => {}) {
  const { missing } = await fitBackupCoverage();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let done = 0;
  onProgress(done, missing.length);
  for (const entry of missing) {
    const workout = workoutFromEntry(entry);
    if (workout.records.length >= 2) {
      const bytes = encodeFit(workout.records, workout.summary, workout.laps, workout.startMs, workout.endMs, zone, workout.activityName, workout.sport, workout.subSport);
      await uploadFit(backupFitName(entry.startMs, fitFileName(entry.name, "Activity")), bytes);
      await markFit(entry, "rebuilt");
      rememberChecked(backupFitName(entry.startMs, fitFileName(entry.name, "Activity")));
    }
    onProgress(++done, missing.length);
  }
  return done;
}

// FIT files exported before, picked from the disk, go up one by one; the count gone up so far is reported.
export async function uploadFitFiles(files, onProgress = () => {}) {
  const fits = [...files].filter((file) => /\.fit$/i.test(file.name));
  let done = 0;
  onProgress(done, fits.length);
  for (const file of fits) {
    await backupFitBytes(await file.arrayBuffer(), file.name);
    onProgress(++done, fits.length);
  }
  return done;
}

// Called on every export; does nothing unless connected and switched on. Never holds up or fails the export.
export function backupFit(bytes, filename) {
  if (!cloudConnected() || !fitBackupOn()) return;
  fitWaiting.set(filename, bytes);
  sendWaitingFits().catch((error) => setStatus("error", error.message));
}

// What the iOS shortcut saved from Garmin into the app's folder, under any name, as a shortcut cannot always
// choose it (the app's own files are JSON and FIT, so those are passed over): handed over to the settings, which fill the days without a value, then deleted. Read after the sync, so a value entered on
// another device is already here and stays. A file with nothing of Garmin's in it is left where it is.
let takeGarmin = null;
// The files not understood, by their version: each is reported once, not at every sync.
const unreadGarmin = new Set();
export function setGarminImport(take) {
  takeGarmin = take;
}
async function importGarminFiles() {
  const { entries } = await api("files/list_folder", { path: "" });
  let filled = false;
  let failed = null;
  for (const file of entries.filter((item) => item[".tag"] === "file" && !/\.(json|fit)$/i.test(item.name) && item.size < 5_000_000 && !unreadGarmin.has(item.rev))) {
    const text = await downloadText(file.path_lower);
    // Edits begun in the settings meanwhile: the file waits for the next sync.
    if (text == null || holdSync()) continue;
    const { read, wrote } = takeGarmin(text);
    filled ||= wrote;
    // Only the version read is deleted: one saved meanwhile stays for the next sync.
    if (read) await api("files/delete_v2", { path: file.path_lower, parent_rev: file.rev }).catch((error) => (failed = error));
    else unreadGarmin.add(file.rev);
  }
  if (filled) window.dispatchEvent(new Event("library-synced"));
  if (failed) throw failed;
}

// One sync: read the file, merge, write here what came from there and there what is new here.
let running = null;
export function syncNow() {
  if (!cloudConnected()) return Promise.resolve(false);
  if (holding()) return Promise.resolve(false);
  running ??= (async () => {
    setStatus("syncing");
    try {
      const local = { entries: await listEntries(), deleted: deletedIds(), settings: syncedSettings() };
      const { state: remote, has } = await download();
      const merged = mergeStates(local, remote);
      const here = changesFor(local, merged);
      const there = changesFor(remote, merged);
      const changedHere = here.write.length > 0 || here.remove.length > 0 || here.settings;
      if (here.write.length || here.remove.length || Object.keys(merged.deleted).length) await applySynced({ write: here.write, remove: here.remove, deleted: merged.deleted });
      if (here.settings) applySyncedSettings(merged.settings);
      const deletedChanged = JSON.stringify(Object.keys(merged.deleted).sort()) !== JSON.stringify(Object.keys(remote?.deleted ?? {}).sort());
      if (fitWaiting.size) await sendWaitingFits();
      // Each file goes up only when its own part changed (or it is not there yet).
      if (!has.library || there.write.length || there.remove.length || deletedChanged) await upload(libraryPath, syncText(merged));
      if (merged.settings && (!has.settings || there.settings)) await upload(settingsPath, settingsText(merged.settings));
      writeJson(syncedKey, Date.now());
      writeJson(summaryKey, syncSummary(merged));
      setStatus("idle");
      // The pages showing the library or the settings draw again with what came in.
      if (changedHere) window.dispatchEvent(new Event("library-synced"));
      if (takeGarmin) await importGarminFiles();
      return changedHere;
    } catch (error) {
      setStatus("error", error instanceof NewerSyncError ? t("cloudNewerVersion") : error.message);
      return false;
    } finally {
      running = null;
    }
  })();
  return running;
}

// What holds syncing back meanwhile (the settings with unsaved edits): those must not go up, nor what comes in
// land under them. A sync held back runs once released.
let holdSync = () => false;
let held = false;
export function setSyncHold(hold) {
  holdSync = hold;
}
export function releaseSync() {
  if (!held) return;
  held = false;
  syncSoon();
}
const holding = () => {
  if (holdSync()) held = true;
  return held;
};

// A change here syncs a moment later, so a run of edits goes up once.
let pending = null;
function syncSoon() {
  if (!cloudConnected()) return;
  if (holding()) return;
  clearTimeout(pending);
  pending = setTimeout(syncNow, 3000);
}

export async function setupCloud() {
  if (!cloudAvailable()) return;
  try {
    await finishSignIn();
  } catch (error) {
    setStatus("error", error.message);
  }
  window.addEventListener("library-change", syncSoon);
  window.addEventListener("library-change", () => applyMarks());
  window.addEventListener("synced-settings-change", syncSoon);
  // Coming back to the window picks up what another device did meanwhile.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") syncNow();
  });
  syncNow();
}
