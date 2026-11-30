// How the day feels, 1 (poorly) to 5 (great), entered in the diary: { day: value }, synced day by day; 0 taken off.
import { saveDefaults, savedDefaults, settingsChanged } from "./preferences.js";

export const feelValues = [1, 2, 3, 4, 5];
export const feelLog = () => savedDefaults().feelLog ?? {};

// The day's feel set, or taken off when the same one is picked again (kept as 0, so syncing does not bring it back).
export function setFeel(day, value) {
  const log = feelLog();
  const next = { ...log, [day]: log[day] === value ? 0 : value };
  saveDefaults({ feelLog: next });
  settingsChanged();
  return next[day] || null;
}
