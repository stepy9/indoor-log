import { steps } from "./fitness.js";

// Rowing technique: the distance each stroke carries the boat, speed × 60 / stroke rate, compared within one band of
// stroke rates, since a higher rate always gives a shorter stroke. The first ten minutes, the warm-up, are left out.

// The bands from 18 SPM up, two strokes wide, the last open: [from, to) each.
export const strokeBands = [[18, 20], [20, 22], [22, 24], [24, 26], [26, 28], [28, 30], [30, Infinity]];
export const techniqueSkipSeconds = 600;
// The fewest strokes in a band for a workout to count there, about a minute: a few strokes passing through do not.
export const techniqueMinimumStrokes = 25;

export const bandText = ([from, to]) => (Number.isFinite(to) ? `${from}–${to}` : `${from}+`);

// The metres per stroke of one workout in every band it rowed at least the fewest strokes in: the distance rowed in
// the band over the strokes taken in it. [{ band, metersPerStroke, seconds, strokes }], in the order of the bands.
export function strokeDistances(entry) {
  const { seconds = [], speed = [], cadence = [] } = entry.records ?? {};
  if (!seconds.length) return [];
  const start = seconds[0] + techniqueSkipSeconds;
  const dts = steps(seconds);
  const sums = strokeBands.map(() => ({ meters: 0, strokes: 0, time: 0 }));
  for (let index = 0; index < seconds.length; index += 1) {
    const rate = cadence[index];
    if (seconds[index] < start || !(speed[index] > 0) || !(rate > 0)) continue;
    const at = strokeBands.findIndex(([from, to]) => rate >= from && rate < to);
    if (at < 0) continue;
    sums[at].meters += speed[index] * dts[index];
    sums[at].strokes += (rate / 60) * dts[index];
    sums[at].time += dts[index];
  }
  return sums.flatMap(({ meters, strokes, time }, at) => (strokes >= techniqueMinimumStrokes
    ? [{ band: strokeBands[at], metersPerStroke: meters / strokes, seconds: time, strokes }] : []));
}

// How hard each stroke pushes: the average power over the stroke rate, W per stroke a minute. At one stroke rate
// more of it is a stronger drive, mostly from the legs. Null without both.
export const powerPerStroke = (power, rate) => (power > 0 && rate > 0 ? power / rate : null);
