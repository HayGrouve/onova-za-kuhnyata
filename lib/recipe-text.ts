// Text helpers for recipes, which store ingredients and steps as plain
// strings: finding timers in steps and matching steps to ingredients. They
// work heuristically. Scaling ingredient amounts lives in lib/quantities.ts.
import { foldText, foldWord, ingredientParts, isFiller } from "./bg-words";
import { NUMBER as AMOUNT, parseNumber } from "./quantities";

// --- Timers -----------------------------------------------------------------

const UNIT =
  "seconds?|secs?|minutes?|mins?|hours?|hrs?|секунди|секунда|сек|минути|минута|мин|часове|часа|час|ч";
const SLASH = String.raw`\s{0,2}[/⁄]\s{0,2}`;
// Whole, decimal or with a fraction: "1/2", "1 / 2", "1 1/2", "1½"
const NUMBER = String.raw`(?:(?:\d+\s+)?\d+${SLASH}\d+|${AMOUNT})`;
const FRACTION = String.raw`\d${SLASH}\d|[⅛¼⅓½⅔¾]`;
// Hours and minutes (or minutes and seconds): "1:15"
const CLOCK = String.raw`\d{1,2}:[0-5]\d(?![\d:])`;

// One amount and its unit: "10 мин", "6-8 минути", "2 и половина часа", "1 и 1/2 час",
// "1:15 ч", "1-1:30 часа", "половин час", or the bare "час" that opens "час и половина"
const TIME_PATTERN = new RegExp(
  String.raw`(?:(?<!\d|\d:|\d${SLASH})(?<number>${CLOCK}|${NUMBER})(?:\s*(?:-|–|to|до)\s*(?<upTo>${CLOCK}|${NUMBER}))?(?:\s+и\s+(?<part>половина|${FRACTION}))?\s*` +
    String.raw`|(?<!\p{L})(?:(?<half>половин)\s+|(?:(?:един|една)\s+)?(?=(?:час|минута)\s+и\s)))` +
    // "1 ч.л. сол" and "2 ч. ч. мляко" are spoons and cups
    String.raw`(?<unit>${UNIT})(?!\p{L}|\.?\s?[лч](?!\p{L}))`,
  "giu"
);

// What may stand between "1 час" and "5 минути" of one time. A full stop only
// after a shortened unit: "Печи 1 час. 5 минути преди края…" is two times.
const JOINT = /^\s*(?:(?:и|and)\s+)?$/iu;
const JOINT_AFTER_SHORT = /^\.?\s*(?:(?:и|and)\s+)?$/iu;
const SHORT_UNIT = /(?<!\p{L})(?:ч|мин|сек|hrs?|mins?|secs?)$/iu;
const AND_MORE = new RegExp(String.raw`^\s+и\s+${NUMBER}(?:\s*(?:-|–|до)\s*${NUMBER})?\s*(?:мин|сек)`, "iu");
// "1 час и половина", "1 час и ½", but not "1 час и ½ чаша мляко" or "1 час и 1/2 час"
const AND_HALF = new RegExp(
  String.raw`^\s+и\s+(?:половина(?!\p{L})|(?<part>${FRACTION})(?=\s*(?:$|[.,;:!?)]|(?:на|в|във|до|при|под|с|със|и|или|за|после|докато|като|без)\s)))`,
  "iu"
);

const COOKING_VERBS = [
  "simmer", "bake", "boil", "cook", "fry", "sear", "roast", "rest", "marinate",
  "reduce", "chill", "refrigerate", "steam", "grill", "toast", "stir", "whisk",
  "knead", "proof", "rise", "soak", "cool", "brown", "sauté", "saute", "poach",
  "blanch", "microwave", "heat", "preheat", "caramelize", "braise", "stew", "fold",
  // Bulgarian recipes
  "вари", "свари", "печи", "изпечи", "запечи", "пържи", "запържи", "изпържи",
  "задуши", "задушавай", "къкри", "готви", "остави", "охлади", "мариновай", "разбъркай",
  "бъркай", "намали", "загрей", "препечи", "бланширай", "втаса", "накисни",
];

export type StepSegment =
  | { type: "text"; text: string }
  | { type: "timer"; text: string; seconds: number; label: string };

function secondsIn(unit: string): number {
  const u = unit.toLowerCase();
  if (u.startsWith("h") || u.startsWith("ч")) return 3600;
  if (u.startsWith("s") || u.startsWith("с")) return 1;
  return 60;
}

/** "1 / 2" -> "1/2" */
const tight = (number: string) => number.replace(/\s*([/⁄])\s*/, "$1");
const partOf = (text: string) => parseNumber(tight(text));

/** A slash is a fraction ("3/4 час") or, for some, a range ("10/12 минути", "3/4 мин"). */
function amountOf(number: string, unitSeconds: number): number {
  // "1:30 сек" makes no sense
  const clock = unitSeconds > 1 && /^(\d+):(\d+)$/.exec(number);
  if (clock) return Number(clock[1]) + Number(clock[2]) / 60;
  const slash = /^(\d+)[/⁄](\d+)$/.exec(tight(number));
  if (!slash) return parseNumber(tight(number));
  const [low, high] = [Number(slash[1]), Number(slash[2])];
  if (low >= high) return NaN; // "24/7"
  const isFraction = [2, 3, 4].includes(high) && (low === 1 || unitSeconds === 3600);
  return isFraction ? low / high : low;
}

/**
 * "Сервирай в 18:30 ч" and "до 19:00 ч" say when, not how long. With a colon and
 * no such word, 6 hours and up is a time of day too: no timer is better than one
 * of 18 hours. Without a colon only "в 18 ч" is: "в 2 часа" may be a duration.
 */
function isTimeOfDay(before: string, latest: number, colon: boolean) {
  // The word just before is enough, so long steps aren't read again for each time
  const word = /(?:^|[^\p{L}])(\p{L}{1,5})\s+$/u.exec(before.slice(-8))?.[1].toLowerCase() ?? "";
  if (!colon) return latest >= 13 && /^(?:в|във)$/.test(word);
  return latest >= 6 || /^(?:в|във|от|до|at|by|from|to|until|till)$/.test(word);
}

type Time = { start: number; end: number; seconds: number };

/** Every time in a step; "1 час и 5 минути" is one, two of the same unit are two. */
function findTimes(step: string): Time[] {
  const times: Time[] = [];
  // The unit of the last time, while a smaller one may still add to it
  let openUnit = 0;
  for (const match of step.matchAll(TIME_PATTERN)) {
    const { number, upTo, half, part, unit } = match.groups!;
    const size = secondsIn(unit);
    const start = match.index;
    let end = start + match[0].length;
    const bare = !number && !half;
    let amount = number ? amountOf(number, size) + (part ? partOf(part) : 0) : half ? 0.5 : 1;
    const latest = upTo ? amountOf(upTo, size) : amount;
    const colon = /:/.test(`${number}${upTo}`);
    // "22:00 до 8 ч" ends the next day
    if (colon && latest < amount) amount = NaN;
    if (number && size === 3600 && isTimeOfDay(step.slice(0, start), latest, colon)) amount = NaN;
    let seconds = Math.round(amount * size);

    const last = times.at(-1);
    if (last && number && size < openUnit) {
      const joint = SHORT_UNIT.test(step.slice(0, last.end)) ? JOINT_AFTER_SHORT : JOINT;
      if (joint.test(step.slice(last.end, start))) {
        last.end = end;
        last.seconds += seconds;
        openUnit = size;
        continue;
      }
    }

    const tail = AND_HALF.exec(step.slice(end));
    if (tail && !half && !part) {
      end += tail[0].length;
      seconds += Math.round(size * partOf(tail.groups?.part ?? "половина"));
      openUnit = 0;
    } else {
      // "час и 2 яйца" isn't a time: a bare unit needs minutes after it
      if (bare && !AND_MORE.test(step.slice(end))) {
        openUnit = 0;
        continue;
      }
      openUnit = half || part ? 0 : size;
    }
    times.push({ start, end, seconds });
  }
  return times;
}

/** Name a timer after the cooking verb just before the time, e.g. "Simmer". */
function labelFor(textBefore: string, fallback: string): string {
  const clause = textBefore.split(/[.;:!?]/).pop() ?? "";
  const words = clause.toLowerCase().match(/[\p{L}]+/gu) ?? [];
  for (let i = words.length - 1; i >= 0; i--) {
    if (COOKING_VERBS.includes(words[i])) {
      return words[i][0].toUpperCase() + words[i].slice(1);
    }
  }
  return fallback;
}

/**
 * Splits a step into text and tappable timer segments. Ranges ("6-8 minutes")
 * use the lower bound so the cook checks early rather than late.
 */
export function segmentStep(step: string, fallbackLabel = "Таймер"): StepSegment[] {
  const segments: StepSegment[] = [];
  let last = 0;
  for (const { start, end, seconds } of findTimes(step)) {
    // Also skips NaN
    if (!(seconds > 0 && seconds <= 24 * 3600)) continue;
    if (start > last) segments.push({ type: "text", text: step.slice(last, start) });
    segments.push({
      type: "timer",
      text: step.slice(start, end),
      seconds,
      label: labelFor(step.slice(0, start), fallbackLabel),
    });
    last = end;
  }
  if (last < step.length) segments.push({ type: "text", text: step.slice(last) });
  return segments;
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mmss = `${String(m).padStart(h ? 2 : 1, "0")}:${String(sec).padStart(2, "0")}`;
  return h ? `${h}:${mmss}` : mmss;
}

// --- Ingredients used in a step ---------------------------------------------

const foldAll = (words: string) => new Set(words.split(" ").map(foldWord));

// Words that describe a product and never stand for it on their own: "червения
// пипер" isn't about the red onion. Stems like "зелн" and "пилешк" are adjectives
// by their ending; these are the ones that aren't, and the nouns that look alike.
const ADJECTIVES = foldAll(
  "кисел сладък горчив лют бял краве козе овче червен черен зелен жълт " +
    "red green yellow white black brown sour sweet soy baking heavy dry vegetable bell cherry"
);
const NOUNS = foldAll("сирене брашно чесън морков корен праскова вино зърно праз");
const isAdjective = (stem: string) =>
  !NOUNS.has(stem) && (ADJECTIVES.has(stem) || /(ов|ев|ешк|ск|[^аеиоу]н)$/.test(stem));

// Too general to say which ingredient a step means
const VAGUE = foldAll("сос прах смес sauce powder mix");

// A step says these for the ingredient itself
const STEP_WORDS = new Map<string, string[]>(
  (
    [
      ["посоли", ["сол"]],
      ["посолете", ["сол"]],
      ["осоли", ["сол"]],
      ["намасли", ["масло"]],
      ["набрашни", ["брашно"]],
      ["мазнина", ["олио", "зехтин", "масло", "мас"]],
      ["oil", ["зехтин"]],
      ["маслиново", ["зехтин"]],
    ] as [string, string[]][]
  ).map(([said, meant]) => [foldWord(said), meant.map(foldWord)])
);

/**
 * How well an ingredient fits each word of the step: 1 or more when the step
 * names it in full (the number of words), 0.5 when only its noun is there
 * ("лука" for "1 глава червен лук").
 */
function fitPerWord(step: string[][], line: string): number[] {
  const fit = step.map(() => 0);
  const has = (i: number, word: string) => step[i].includes(word);
  for (const words of ingredientParts(line)) {
    for (let start = 0; start + words.length <= step.length; start++) {
      const span = words.map((_, k) => start + k);
      if (words.every((word) => span.some((i) => has(i, word)))) {
        for (const i of span) fit[i] = Math.max(fit[i], words.length);
      }
    }
    const nouns = words
      .filter((word, i) => !isAdjective(word) || (words.length === 1 && i === 0))
      // "кисело мляко" may be just "млякото"
      .map((word) => word.split("+").pop()!)
      .filter((word) => !VAGUE.has(word));
    step.forEach((_, i) => {
      if (nouns.some((noun) => has(i, noun))) fit[i] = Math.max(fit[i], 0.5);
    });
  }
  return fit;
}

/**
 * Indices of the ingredient lines a step mentions. Where several fit the same
 * word, the closest wins: "добави червения лук" is the red onion, not the
 * spring onion, and "лука" is both when nothing tells them apart.
 */
export function ingredientsForStep(step: string, ingredients: string[]): number[] {
  const words = foldText(step)
    .filter((word) => !isFiller(word))
    .map((word) => [word, ...(STEP_WORDS.get(word) ?? [])]);
  const fits = ingredients.map((line) => fitPerWord(words, line));
  const best = words.map((_, i) => Math.max(0, ...fits.map((fit) => fit[i])));
  return fits.flatMap((fit, line) => (fit.some((f, i) => f > 0 && f === best[i]) ? [line] : []));
}
