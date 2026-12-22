import { addDays, mondayOf } from "./dates.js";
import { healthDays, healthWeekDays } from "./training.js";

// How regular the training has been over the last weeks, Monday to Sunday: the workouts, how many of them were
// stretched after, the strength sessions against their aim, and the run of weeks kept.
// A week is kept with at least one workout, most of its workouts stretched and the strength sessions aimed at.
// Stretching and strength count only from the first time each was done: the weeks before had no such feature, so
// they are judged by the workouts alone and show no stretching or strength at all.
// The sets from Exercises (mobility, yoga, stability…) are counted beside them, by week and by style, but have no
// aim and do not decide whether a week is kept: they are extra, done when and as often as wanted.


// workouts: [{ day: "YYYY-MM-DD", stretched: boolean }]; strengthDays: ["YYYY-MM-DD"]; today: "YYYY-MM-DD".
// The first stretch is the earliest workout stretched; the first strength the earliest day logged; without one, today.
// { weeks: [{ monday, workouts, stretched, strength, stretchTracked, strengthTracked, kept, running }] oldest first,
// streak, totals: { workouts, stretchable (workouts since stretching began), stretched, strength, strengthGoal, kept } }
// mat: [{ day, style, minutes }] the sets from Exercises; each week gets mat (sets) and matMinutes, the totals the
// same and matStyles: { style: sets } most first.
// excuses: { day: { reason } }; each week gets health, its days lost to illness and injury, and eased when they are most
// of it and it was not kept: the streak then passes over it, neither broken nor longer.
// Each week gets missing, what it lacked to be kept: [{ part: "workouts" | "stretched" | "strength", done, total }].
// broken is the week gone by that ended the run (the newest one neither kept nor eased), null while all eight hold.
export function regularity({ workouts, strengthDays, today, count = 8, strengthGoal = 2, mat = [], excuses = {} }) {
  const thisMonday = mondayOf(today);
  const past = workouts.filter((workout) => workout.day <= today);
  const stretchSince = past.filter((workout) => workout.stretched).map((workout) => workout.day).sort()[0] ?? today;
  const strengthSince = strengthDays.filter((day) => day <= today).sort()[0] ?? today;
  const weeks = Array.from({ length: count }, (_, index) => ({ monday: addDays(thisMonday, (index - count + 1) * 7), workouts: 0, stretchable: 0, stretched: 0, strength: 0, mat: 0, matMinutes: 0 }));
  const byMonday = new Map(weeks.map((week) => [week.monday, week]));
  for (const workout of workouts) {
    const week = byMonday.get(mondayOf(workout.day));
    if (!week || workout.day > today) continue;
    week.workouts += 1;
    if (workout.day >= stretchSince) week.stretchable += 1;
    if (workout.stretched) week.stretched += 1;
  }
  for (const day of new Set(strengthDays)) {
    const week = byMonday.get(mondayOf(day));
    if (week && day <= today) week.strength += 1;
  }
  const matStyles = {};
  for (const set of mat) {
    const week = byMonday.get(mondayOf(set.day));
    if (!week || set.day > today) continue;
    week.mat += 1;
    week.matMinutes += set.minutes ?? 0;
    matStyles[set.style] = (matStyles[set.style] ?? 0) + 1;
  }
  for (const week of weeks) {
    week.running = week.monday === thisMonday;
    week.stretchTracked = addDays(week.monday, 6) >= stretchSince;
    week.strengthTracked = addDays(week.monday, 6) >= strengthSince;
    week.missing = [
      ...(week.workouts > 0 ? [] : [{ part: "workouts", done: 0, total: 1 }]),
      ...(!week.stretchTracked || week.stretched * 2 >= week.stretchable ? [] : [{ part: "stretched", done: week.stretched, total: week.stretchable }]),
      ...(!week.strengthTracked || week.strength >= strengthGoal ? [] : [{ part: "strength", done: week.strength, total: strengthGoal }]),
    ];
    week.kept = !week.missing.length;
    week.health = healthDays(excuses, week.monday, today);
    week.eased = !week.kept && week.health.total >= healthWeekDays;
  }
  // The run back from the last week gone by, the running week added once it is kept.
  let streak = weeks.at(-1).kept ? 1 : 0;
  let index = weeks.length - 2;
  for (; index >= 0 && (weeks[index].kept || weeks[index].eased); index -= 1) streak += weeks[index].kept ? 1 : 0;
  const broken = index >= 0 ? weeks[index] : null;
  const sum = (key) => weeks.reduce((total, week) => total + week[key], 0);
  return { weeks, streak, broken, strengthGoal, totals: { workouts: sum("workouts"), stretchable: sum("stretchable"), strengthGoal: strengthGoal * weeks.filter((week) => week.strengthTracked).length, stretched: sum("stretched"), strength: sum("strength"), kept: weeks.filter((week) => week.kept).length, mat: sum("mat"), matMinutes: sum("matMinutes"), matStyles: Object.fromEntries(Object.entries(matStyles).sort((a, b) => b[1] - a[1])) } };
}
