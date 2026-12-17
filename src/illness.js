import { median } from "./stats.js";
import { addDays } from "./diary.js";
import { start } from "./history.js";

// Signs that an illness may be coming before it is felt: the skin's temperature over the night well above the usual
// (Garmin gives its change from the person's own baseline, in °C) together with a resting heart rate above the usual,
// or the temperature alone far above it. The breathing rate asleep well above the usual counts as the temperature
// does, only together with the heart rate: it stays up for days after. The plan then holds the build and the intervals, as when unwell.
export const feverish = 0.5;
export const feverishAlone = 1;
export const restRise = 3;
export const breathRise = 1.5;
// The usual resting heart rate or breathing rate: the median of the days entered in the four weeks before, seven at least.
const usualDays = 28;
const usualMin = 7;

const dated = (history) => (history ?? []).filter((record) => !record.deleted && record.from && record.from !== start && Number.isFinite(record.value));


// How far the day's value is above the usual; null without a value or a usual to tell it by.
function riseOn(history, day) {
  const days = dated(history);
  const today = days.find((record) => record.from === day)?.value;
  const usual = days.filter((record) => record.from < day && record.from >= addDays(day, -usualDays)).map((record) => record.value);
  return Number.isFinite(today) && usual.length >= usualMin ? today - median(usual) : null;
}

// The signs on the day: { temperature, restRise, breathRise } (each null when not known), or null without them.
export function illnessSigns(history, day) {
  const temperature = dated(history?.skinTemp).find((record) => record.from === day)?.value ?? null;
  const rest = riseOn(history?.restHeartRate, day);
  const breath = riseOn(history?.respiration, day);
  const raised = temperature >= feverish || breath >= breathRise;
  if (temperature >= feverishAlone || (raised && rest >= restRise)) return { temperature, restRise: rest, breathRise: breath };
  return null;
}
