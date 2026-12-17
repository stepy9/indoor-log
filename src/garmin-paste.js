import { addDays } from "./diary.js";

// The answers of Garmin's Personal API as an iOS shortcut leaves them in the clipboard: JSON objects one after
// another, with anything between them (an empty answer is a day without data). Read for the same values as the
// CSV files: { hrv, sleep, sleepNeed, restHeartRate, respiration }, each { "YYYY-MM-DD": value }.

// A file may come as rich text, its own braces bare and those of the content escaped, or in UTF-16, read here
// with a zero after each letter.
function plainText(text) {
  const plain = text.replace(/\0/g, "");
  if (!/^\s*\{\\rtf/.test(plain)) return plain;
  return plain.replace(/\\([{}\\])|\\\r?\n|[{}]/g, (match, escaped) => escaped ?? "");
}

// The whole JSON objects in a text, braces inside strings not counted. What does not parse or never ends is
// left out, looking on right after its opening brace.
function jsonObjects(text) {
  const objects = [];
  let depth = 0;
  let from = 0;
  let quoted = false;
  for (let index = 0; index <= text.length; index++) {
    if (index === text.length) {
      if (!depth) break;
      index = from;
      depth = 0;
      quoted = false;
      continue;
    }
    const char = text[index];
    if (quoted) {
      if (char === "\\") index++;
      else if (char === "\"") quoted = false;
    } else if (char === "\"") quoted = depth > 0;
    else if (char === "{") {
      if (!depth) from = index;
      depth++;
    } else if (char === "}" && depth) {
      depth--;
      if (depth) continue;
      try {
        objects.push(JSON.parse(text.slice(from, index + 1)));
      } catch {
        index = from;
      }
    }
  }
  return objects;
}

export function parseGarminPaste(text, today) {
  const result = { hrv: {}, sleep: {}, sleepNeed: {}, restHeartRate: {}, respiration: {} };
  const put = (key, day, value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? "") || day > today || day < addDays(today, -3660)) return;
    if (Number.isFinite(value) && value > 0) result[key][day] = value;
  };
  for (const item of jsonObjects(plainText(String(text ?? "")))) {
    put("hrv", item.hrvSummary?.calendarDate, item.hrvSummary?.lastNightAvg);
    put("sleep", item.calendarDate, Math.round(item.sleepTimeSeconds / 36) / 100);
    // The night's need comes in minutes.
    put("sleepNeed", item.calendarDate, Math.round((item.sleepNeed?.actual / 60) * 100) / 100);
    put("respiration", item.calendarDate, Math.round(item.averageRespirationValue * 100) / 100);
    put("restHeartRate", item.calendarDate, item.restingHeartRate);
  }
  return result;
}

// The activities among the answers (Garmin's list of them, an array), as [{ id, start: ms, seconds, hr, name, type }];
// those without a heart rate or a time are left out, as no load can be told from them.
export function parseGarminActivities(text, nowMs = Date.now()) {
  return jsonObjects(plainText(String(text ?? ""))).flatMap((item) => {
    if (!item.activityId || !item.startTimeGMT) return [];
    const start = Date.parse(`${String(item.startTimeGMT).replace(" ", "T").replace(/Z$/, "")}Z`);
    const seconds = Math.round(item.duration);
    const hr = Math.round(item.averageHR);
    if (!(start <= nowMs) || !(seconds >= 60) || !(hr > 30)) return [];
    return [{ id: String(item.activityId), start, seconds, hr, name: String(item.activityName ?? ""), type: String(item.activityType?.typeKey ?? item.activityType ?? "") }];
  });
}

// Only the days a history has no value for: what was entered by hand or from a file stays.
export function missingDays(found, history) {
  return Object.fromEntries(Object.entries(found).map(([key, days]) => {
    const taken = new Set((history?.[key] ?? []).filter((record) => !record.deleted && record.value != null).map((record) => record.from));
    return [key, Object.fromEntries(Object.entries(days).filter(([day]) => !taken.has(day)))];
  }));
}
