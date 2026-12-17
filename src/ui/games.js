// The sports played outside the app on usual weekdays (see ../games.js): their setting lives with the fitness ones,
// the answers for single days in a log of their own, synced answer by answer.
import { answerGames, gameKey } from "../games.js";
import { saveDefaults, savedDefaults, settingsChanged } from "./preferences.js";
import { t } from "./context.js";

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
