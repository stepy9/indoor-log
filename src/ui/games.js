// The sports played outside the app on usual weekdays (see ../games.js): their setting lives with the fitness ones,
// the answers for single days in a log of their own, synced answer by answer.
import { answerGames, countedGames, gameKey, gameOfActivity, withPlayed } from "../games.js";
import { dayKey } from "../dates.js";
import { averageHeartRateLoad, forSport } from "../fitness.js";
import { saveDefaults, savedDefaults, settingsChanged } from "./preferences.js";
import { t, zone } from "./context.js";

// As typed in the settings, unfinished ones too. Kept as { list } there, as emptied it still says something to a sync.
export const gameList = () => savedDefaults().fitness?.games?.list ?? [];
// Those with a day, each with a name to show.
export const gameSettings = () => gameList().filter((game) => game.days?.length).map((game) => ({ ...game, name: game.name || t("gameUnnamed") }));
export const gameLog = () => savedDefaults().gameLog ?? {};
export const gameAnswer = (day, id) => gameLog()[gameKey(day, id)] ?? null;

// Answers for the games' days from to; ids null for all of them.
export function answerGame(from, to, answer, ids = null) {
  saveDefaults({ gameLog: answerGames(gameSettings().filter((game) => !ids || ids.includes(game.id)), gameLog(), from, to, answer) });
  settingsChanged();
}

// What Garmin has of them: { activity id: { start, seconds, hr, name, sport, off } }, off for one taken out of the load.
export const otherLog = () => savedDefaults().otherLog ?? {};

// The activities of the sports set up, from Garmin's list, kept once each; returns those new here. The others of the
// list (walks, the workouts the app has) are not kept at all.
export function takeActivities(activities) {
  const log = otherLog();
  const games = gameList();
  const fresh = activities.flatMap(({ id, start, seconds, hr, name, type }) => {
    const sport = log[id] ? null : gameOfActivity(games, { name, type }, dayKey(start, zone));
    return sport ? [{ id, start, seconds, hr, name: games.find((game) => game.id === sport).name || name, sport }] : [];
  });
  if (fresh.length) saveDefaults({ otherLog: { ...log, ...Object.fromEntries(fresh.map(({ id, ...item }) => [id, item])) } });
  return fresh;
}

export function setOtherOff(id, off) {
  const log = otherLog();
  saveDefaults({ otherLog: { ...log, [id]: { ...log[id], off } } });
  settingsChanged();
}

// Each with its day and load, by the heart rates in force then: [{ id, day, load, start, seconds, hr, name, sport }].
export function otherLoads(entries, settings) {
  return countedGames(otherLog(), entries).flatMap((item) => {
    const load = averageHeartRateLoad(item.seconds, item.hr, forSport(settings, null, item.start));
    return load == null ? [] : [{ ...item, day: dayKey(item.start, zone), load }];
  });
}

// The answers for single days, a game recorded counting as gone to.
export const gameAnswers = (entries) => withPlayed(gameLog(), countedGames(otherLog(), entries), (start) => dayKey(start, zone));
