// Text helpers for recipes, which store ingredients and steps as plain
// strings: finding timers in steps and matching steps to ingredients. They
// work heuristically. Scaling ingredient amounts lives in lib/quantities.ts.
import { foldText, foldWord, ingredientParts, isFiller } from "./bg-words";

// --- Timers -----------------------------------------------------------------

const TIME_PATTERN =
  /(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|to|до)\s*(\d+(?:[.,]\d+)?))?\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|секунди|секунда|сек|минути|минута|мин|часа|час|ч)(?!\p{L})/giu;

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

function secondsFor(amount: number, unit: string): number {
  const u = unit.toLowerCase();
  if (u.startsWith("h") || u.startsWith("ч")) return Math.round(amount * 3600);
  if (u.startsWith("s") || u.startsWith("с")) return Math.round(amount);
  return Math.round(amount * 60);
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
  for (const match of step.matchAll(TIME_PATTERN)) {
    const index = match.index ?? 0;
    const seconds = secondsFor(Number(match[1].replace(",", ".")), match[3]);
    if (seconds <= 0 || seconds > 24 * 3600) continue;
    if (index > last) segments.push({ type: "text", text: step.slice(last, index) });
    segments.push({
      type: "timer",
      text: match[0],
      seconds,
      label: labelFor(step.slice(0, index), fallbackLabel),
    });
    last = index + match[0].length;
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
