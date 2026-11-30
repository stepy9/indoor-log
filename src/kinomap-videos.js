// The Kinomap videos of the routes ridden so far, by their title in Kinomap, read off each ride's page there
// (Kinomap's exports carry no video): a video's id, or a coaching video's or a workout's path ("coaching/906"). A route is found by its name with only its letters and digits, as the
// exports' names differ a little from the titles ("4/4" as "4_4", the emoji gone).
import { cleanTitle } from "./files.js";

// A route's name reduced to its letters and digits, lower-case, for comparing.
export const routeKey = (name) => cleanTitle(String(name ?? "")).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

const known = new Map([
  ["⏱10 Min 24spm Stroke Rate Stripes", "coaching/287"],
  ["⏱10 min Stroke Rate Fartlek #1", "coaching/322"],
  ["⏱10 Min Stroke Rate Fartlek #2", "coaching/324"],
  ["⏱10 Min Stroke Rate Fartlek #3", "coaching/328"],
  ["⏱10min stroke rate pyramid", "coaching/220"],
  ["☀️ Calm Lake Kayak Journey 🛶", "1075801"],
  ["☀️ Calm Sea through Swedish Islands 🛶", "1092524"],
  ["☀️ Exploring Sweden’s Beautiful Archipelago", "1098007"],
  ["☀️ Paddling Along Norway’s Coastal Villages 🛶", "1101686"],
  ["☀️ Paddling Calm Archipelago Waters, Sweden 🛶", "1089793"],
  ["☀️ Quiet Passages, Gentle Paddling 🛶", "1106718"],
  ["☀️ Quiet Waters of the Swedish Archipelago 🛶", "1100470"],
  ["☀️ Scenic Lake Escape by Kayak on Rore Lake 🛶", "1083638"],
  ["☀️ Sunlit Waters Through Lyngør’s Archipelago 🛶", "1105583"],
  ["☀️🚣‍♀️🌴Oarboarding Tambua sands P2", "1054189"],
  ["☀️🚣🌴Tahiti Ocean - North coast", "889418"],
  ["☀️🚣Narrabeen Lake", "943451"],
  ["☀️🛶🏙️Seoul Kayak 2/3", "1095569"],
  ["🇹🇭🛶 Kayak In Bang Kachao, Bangkok, Thailand 🇹🇭🛶", "1103268"],
  ["🌅🚣‍♀️🌴Sunset and Tahiti shores", "1103873"],
  ["🌅🚣🗻Fuji San - Rowing Lake Motosu", "970879"],
  ["🌊🚣‍♀️🌴Lagoon Waves in Arue - Tahiti", "214084"],
  ["🌬️🌊🚣Papara wind & waves", "1092263"],
  ["🤩🐬🚣‍♀️🌴Raiatea : way back from Teavapiti", "248392"],
  ["🤩🚣‍♀️🌴 Moorea - Ta'Ahiamanu to Intercontinental", "319387"],
  ["🤩🚣‍♀️🌴 Oarboarding Mataiva East Lagoon", "308373"],
  ["🤩🚣‍♂️🌳Le Gardon de Montfrin", "1105732"],
  ["🤩🚣🏜️ Oarboarding Antelope Canyon - Lake Powell", "885852"],
  ["🚣‍♀️🌴Welcome to Vanuatu", "1039758"],
  ["🚣‍♂️ Easy Comeback, Beautiful Scenery! 🌿🌊", "1098443"],
  ["🛶 Rakitje Lakes 🔈", "845393"],
  ["🛶🌴Tahiti Va'a Outrigger - Punaauia's Lagoon", "228511"],
  ["🟢 Stand-up paddleboarding in Santa Giulia Bay, Corsica", "1090788"],
  ["15 Minute Fun Rowing Machine Workout - Trapped in a phone!", "coaching/1955"],
  ["1x coastal in Port Vila", "1039394"],
  ["1xMer Sunset P2", "1067505"],
  ["20-Minute Row Along Workout ｜ Build Fitness and Use the RIGHT Muscles", "coaching/2157"],
  ["20-Minute Rowing Workout ｜ Build Intensity with Smart Recovery - Row Along", "coaching/2155"],
  ["20-Minute Rowing Workout ｜ Triple Pyramid Power - Push to the PEAK!", "coaching/2156"],
  ["2x mer Punaauia", "982167"],
  ["4x Beaucaire Partie 2", "992655"],
  ["Aschaffenburg 🛶 River Main 3/5 🔈", "1088763"],
  ["Beginner Build Me Up - 20 minute workout", "coaching/906"],
  ["Bizkaia: Lekeitio, rio Lea hasta isla de San Nicolas o isla de Garraitz", "1068223"],
  ["Bowl Chain - 🔇Row with me playing your own music", "coaching/3767"],
  ["Cold Spring Day Paddle to test my new Cruiser canoe.", "1100693"],
  ["Have FUN and GET FIT in this Story and Rowing Workout", "coaching/2051"],
  ["Hooksiel Binnentief", "917086"],
  ["Champion Spring", "1101717"],
  ["im Auwald von Leipzig", "1107216"],
  ["Isola d'Elba. Kayaking in Cavo🇮🇹🌊🌞🛶", "1107100"],
  ["kayak sur la Saone Poncey les athée", "749240"],
  ["Kayaking on the Augustów Canal from Białobrzegi (Poland)🚣🌲", "1036370"],
  ["Kayaking on the Belnianka River - downstream (Poland)🚣🌲", "1053529"],
  ["KayakPro Venice -Grand Canal - Rialto Bridge, Italy", "294947"],
  ["Lake Revelstoke Summer Evening", "1106736"],
  ["Mari Menuco Lake - Patagonia - Argentina", "1042655"],
  ["Matka Canyon 🛶 2/3 🔈", "948733"],
  ["Moqui Canyon at Lake Powell", "1074198"],
  ["Pyramide_rowing", "workout/56655"],
  ["Quiet evening paddle workout in Colorado foothills", "1106291"],
  ["Rame Avec Pascal 2K19 - Départ", "99938"],
  ["Row Up the Waneta Reservoir", "1039691"],
  ["Sheep Lake under the Ice Fog", "1035976"],
  ["Shoreacres Row", "1107747"],
  ["Short winter paddle on river Opava", "951387"],
  ["Snowy Jordanelle Reservoir", "1055548"],
  ["Still As A Mirror Stockholm Winter Paddling (4/4)", "484608"],
  ["Sunny Escape From Harbour to Archipelago Below the Peaks", "1013202"],
  ["Trakošćan 🛶 Lake 2/3 🔈", "1029007"],
  ["Upper Arrow Lake at the Blanket Creek Provincial Park", "1041620"],
  ["Vltava Holesovice, Prague riverside living 1:3", "1002632"],
  ["Walensee. Weesen towards Betlis🇨🇭🛶", "1082781"],
  ["Willis Point East", "1019937"],
].map(([title, id]) => [routeKey(title), id]));

// The video of a route: one kept for it by hand (saved: { name: id }), else the one known; null for none.
export function routeVideo(name, saved = {}) {
  if (saved[name]) return saved[name];
  const key = routeKey(name);
  const typed = Object.entries(saved).find(([other]) => routeKey(other) === key)?.[1];
  return typed ?? known.get(key) ?? null;
}
