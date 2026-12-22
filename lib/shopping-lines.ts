// The shopping list's arithmetic. The database keeps one row per thing added,
// so every row still knows where it came from (typed, a recipe, the plan) and
// can be ticked, replaced or undone alone. What people read is the sum:
//
//   mergeLines(["3 яйца", "2 яйца"])        -> "5 яйца"
//   mergeLines(["500 г брашно", "1 кг брашно"]) -> "1,5 кг брашно"
//   mergeLines(["50 г масло", "2 с.л. масло"])  -> "50 г масло + 2 с.л."
//
// When in doubt two lines stay apart: two rows are clear, a wrong sum isn't.
import { foldText, foldWord, ingredientWords } from "./bg-words";
import { parseAmounts, renderLine, type Amount } from "./quantities";

// --- Which product a line names -------------------------------------------------

const stems = (words: string) => new Set(words.split(/\s+/).filter(Boolean).map(foldWord));

/** Words `ingredientWords` drops as filler, but that change what you buy. */
const STATES = stems(`
  замразен сушен сух млян смлян стрит варен сварен печен изпечен запечен пържен млад
  консервиран frozen dried canned ground crushed cooked
`);
/** "пресен лук" is spring onion and "прясна мая" isn't dry yeast; "прясно мляко" is just milk. */
const FRESH = foldWord("пресен");
const FRESH_MATTERS = stems("лук чесън мая картоф");

/** Left over from a preparation note ("масло, меко") or a unit. */
const LEFTOVERS = stems("меко мек мека отделно допълнително lbs");

/** "за поръсване" says how it's used; "сос за паста" says which one to buy. */
const USES = stems(`
  поръсване украса украсяване сервиране поднасяне намазване мазане пържене запържване гарниране
  гарнитура тава тавата тесто плънка глазура заливка марината панировка паниране готвене варене
  форма формата вкус аромат
`);

function normal(line: string) {
  return line.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Lines with the same key are the same thing to buy. Empty when a line names nothing. */
export function productKey(line: string): string {
  const named = ingredientWords(line);
  const words = new Set(named.filter((word) => !LEFTOVERS.has(word)));
  if (words.size === 0) return "";
  const text = normal(line);
  // "олио за пържене" isn't fried
  for (const word of foldText(text.replace(/(?<!\p{L})за\s+\p{L}+/gu, " "))) {
    if (STATES.has(word)) words.add(`~${word}`);
    if (word === FRESH && [...words].some((w) => FRESH_MATTERS.has(w))) words.add(`~${word}`);
  }
  // "домати в собствен сок", "мляко без лактоза", "сос за паста"
  for (const [, how, what] of text.matchAll(/(?<!\p{L})(в|във|без|за)\s+(\p{L}[\p{L}\s]*)/gu)) {
    const aside = foldText(what);
    if (how === "за" && aside.some((word) => USES.has(word))) continue;
    if (aside.length) words.add(`${how === "във" ? "в" : how}:${aside.join(" ")}`);
  }
  // "мляко 3,6%", "брашно тип 500"
  for (const [percent] of text.matchAll(/\d+(?:[.,]\d+)?\s*%/g)) words.add(percent.replace(/\s/g, "").replace(",", "."));
  for (const [, type] of text.matchAll(/(?:тип|№|type)\s*(\d+)/g)) words.add(`№${type}`);
  return [...words].sort().join(" ");
}

// --- How much of it ---------------------------------------------------------------

const BASE_UNITS: [RegExp, string, number][] = [
  [/^(г|гр|грам|грама|g|gr|grams?)$/, "g", 1],
  [/^(кг|килограма?|kgs?|kilos?|kilograms?)$/, "g", 1000],
  [/^(мл|милилитър|милилитра|ml|millilit(?:er|re)s?)$/, "ml", 1],
  [/^(л|литър|литра|l|lit(?:er|re)s?)$/, "ml", 1000],
];
const SAME_UNITS: [RegExp, string][] = [
  [/^(с\. ?л\.?|супен.*|tbsps?|tbs|tablespoons?)$/, "с.л."],
  [/^(ч\. ?л\.?|чаен[аи] лъж.*|кафен.*|tsps?|teaspoons?)$/, "ч.л."],
  [/^(ч\. ?ч\.?|чаен[аи] чаш[аи]|чаш[аи])$/, "ч.ч."],
  [/^(lbs?|pounds?)$/, "lb"],
  [/^(oz|ounces?)$/, "oz"],
  [/^(бр\.?|брой|броя|pieces?)$/, "count"],
];
/** Units the amount parser reads as part of the name ("2 дл мляко", "1 кофичка сметана"). */
const OTHER_UNITS = stems(`
  дл кофичка кофа плик пликче опаковка тубичка туба стек кора резен връзчица парченце кубче
  кутийка главичка стръкче чувал мрежа каса ролка кесия bag box
`);

const NUMBER_WORDS: Record<string, string> = {
  един: "1", една: "1", едно: "1", два: "2", две: "2", три: "3", четири: "4", пет: "5",
  шест: "6", седем: "7", осем: "8", девет: "9", десет: "10", половин: "½", половинка: "½",
};
const NUMBER_WORD = new RegExp(`^(${Object.keys(NUMBER_WORDS).join("|")})(?!\\p{L})`, "iu");
const SIZE =
  /(?<=[\d⅛¼⅓½⅔¾])\s+(?:(?:голям(?:а|о)?|големи|малък|малка|малко|малки|сред(?:ен|на|но|ни)|ед(?:ър|ра|ро|ри)|дреб(?:ен|на|но|ни)|large|medium|small|big)\s+)+/giu;

/** "една голяма глава лук" -> "1 глава лук", so the amount parser sees the unit. */
function tidy(line: string) {
  return line
    .replace(/\s+/g, " ")
    .trim()
    .replace(NUMBER_WORD, (word) => NUMBER_WORDS[word.toLowerCase()])
    .replace(SIZE, " ");
}

type Reading = {
  /** The line to rescale */
  line: string;
  amounts: Amount[];
  /** The one amount that says how much to buy, and the unit it adds up in */
  amount: Amount;
  unit: string;
  /** How many of the shared unit one of `amount`'s is: 1000 for kg */
  factor: number;
  low: number;
  high: number;
  /** Where the number starts */
  index: number;
};

/**
 * How much a line asks for: null when it doesn't say ("сол на вкус"), "unclear"
 * when it says it in a way that can't be added up ("1 кг + 200 г", "2 х 400 г").
 */
function readQuantity(raw: string): Reading | null | "unclear" {
  const line = tidy(raw);
  let from = 0;
  const placed = parseAmounts(line).flatMap((amount) => {
    const index = line.indexOf(amount.text, from);
    from = index + amount.text.length;
    const before = line.slice(0, index);
    // Part of the name: "3,6%", "тип 500"
    if (/^(?:[.,]\d+)?\s*%/.test(line.slice(from)) || /(?:тип|№|type)\s*$/i.test(before)) return [];
    return [{ amount, index }];
  });
  const free = placed.filter(({ amount }) => !amount.fixed && !amount.restates);
  if (placed.length === 0) return null;
  if (free.length !== 1) return "unclear";
  // "2 х 400 г": the parser doesn't see the second number, glued to the "х"
  if (/\d\s*[xх×]\s*\d/iu.test(line)) return "unclear";
  const { amount, index } = free[0];

  let unit = "count";
  let factor = 1;
  if (amount.unit) {
    const written = amount.unit.toLowerCase();
    const base = BASE_UNITS.find(([pattern]) => pattern.test(written));
    const same = SAME_UNITS.find(([pattern]) => pattern.test(written));
    const own = foldWord(amount.one ?? written);
    if (base) [, unit, factor] = base;
    else if (same) unit = same[1];
    // "3 яйца": the "unit" is the product itself
    else if (!ingredientWords(line).includes(own)) unit = own;
  } else {
    const next = line.slice(index + amount.text.length).match(/^\s*(\p{L}+)/u)?.[1];
    if (next && OTHER_UNITS.has(foldWord(next))) unit = foldWord(next);
  }
  // A 400 g can isn't an 800 g can
  for (const { amount: size } of placed.filter(({ amount: a }) => a.fixed)) {
    unit += `|${size.text.replace(/[\s()]/g, "").toLowerCase()}`;
  }
  return {
    line,
    amounts: placed.map(({ amount: a }) => a),
    amount,
    unit,
    factor,
    low: amount.value * factor,
    high: (amount.max ?? amount.value) * factor,
    index,
  };
}

// --- Writing the sum -----------------------------------------------------------------

const isCyrillic = (text: string) => /[а-я]/i.test(text);

/** `line` with its amount changed to `low`-`high` (in the shared unit). */
function withAmount({ line, amounts, amount, factor }: Reading, low: number, high: number) {
  // renderLine multiplies, so hand it half and ask for double
  const half = (n: number) => n / factor / 2;
  const ratio = low / factor / amount.value;
  const changed = amounts.map((a): Amount => {
    if (a === amount) return { ...a, value: half(low), max: high > low ? half(high) : undefined };
    if (a.restates && !a.fixed) {
      return { ...a, value: (a.value * ratio) / 2, max: a.max === undefined ? undefined : (a.max * ratio) / 2 };
    }
    return { ...a, fixed: true };
  });
  return renderLine(line, changed, { scale: 2, system: "original" });
}

/** "домат" -> "домата", as after a number; null when no rule fits. */
function countForm(word: string): string | null {
  const w = word.toLowerCase();
  if (/^(авокадо|манго|какао|сирене|масло|мляко)$/.test(w)) return w === "авокадо" || w === "манго" ? word : null;
  if (/[иую]$/.test(w)) return word;
  if (/[ая]$/.test(w)) return word.slice(0, -1) + "и";
  if (/о$/.test(w)) return word.slice(0, -1) + "а";
  if (/е$/.test(w)) return word + "та";
  if (/й$/.test(w)) return word.slice(0, -1) + "я";
  return /[бвгджзклмнпрстфхцчшщ]$/.test(w) ? word + "а" : null;
}

/** The rows that share a unit, as one line. */
function sumText(readings: Reading[], originals: string[]) {
  if (readings.length === 1) return originals[0].trim();
  const low = readings.reduce((sum, r) => sum + r.low, 0);
  const high = readings.reduce((sum, r) => sum + r.high, 0);
  const many = high / readings[0].factor > 1;
  const bare = (r: Reading) => !r.amount.unit;
  // The plainest wording wins, but "2 домата" lends its form to a sum, "1 домат" can't
  const plural = readings.filter((r) => !bare(r) || r.high > 1);
  const usable = many && plural.length ? plural : readings;
  const base = usable.reduce((best, r) => (r.line.length < best.line.length ? r : best));
  const text = withAmount(base, low, high);
  if (!many || !bare(base) || base.high > 1 || base.index > 0) return text;

  // Only "1 домат" to go on: work the form out
  const [, number, name, rest] = text.match(/^(\S+)\s+([\p{L} -]+?)(\s*(?:[,(].*)?)$/u) ?? [];
  if (!name) return text;
  if (!isCyrillic(name)) return /s$/i.test(name) ? text : `${number} ${name}s${rest}`;
  const form = /[ -]/.test(name) ? null : countForm(name);
  return form ? `${number} ${form}${rest}` : `${number} бр. ${name}${rest}`;
}

/** Just the amount, for the second and later units: "+ 2 с.л." */
function amountText(readings: Reading[]) {
  const low = readings.reduce((sum, r) => sum + r.low, 0);
  const high = readings.reduce((sum, r) => sum + r.high, 0);
  const base = readings[0];
  const sizes = base.amounts.filter((a) => a.fixed).map((a) => ` (${a.text.replace(/[()]/g, "")})`).join("");
  const own = base.unit.startsWith("count");
  const word = own ? null : base.line.slice(base.index + base.amount.text.length).match(/^\s*(\p{L}+)/u)?.[1];
  const number = withAmount(
    { ...base, line: base.amount.text, amounts: [base.amount] },
    low,
    high
  );
  if (base.amount.unit) return number + sizes;
  if (word) return `${number} ${word}${sizes}`;
  return `${number}${isCyrillic(base.line) ? " бр." : ""}${sizes}`;
}

export type MergedLine<T> = {
  /** What to show for all the rows together */
  text: string;
  rows: T[];
};

/**
 * Rows that name the same product, summed into one line each, in the order the
 * products first appear. Amounts that don't add up stay side by side.
 */
export function mergeLines<T extends { ingredient: string }>(rows: T[]): MergedLine<T>[] {
  type Group = { key: string; rows: T[]; units: Map<string, { readings: Reading[]; originals: string[] }> };
  const groups = new Map<string, Group>();
  for (const row of rows) {
    const reading = readQuantity(row.ingredient);
    const product = reading === "unclear" ? "" : productKey(row.ingredient);
    // Nothing to compare by: only an identical line is the same thing
    const key = product || `=${normal(row.ingredient)}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { key, rows: [], units: new Map() }));
    group.rows.push(row);
    if (reading && reading !== "unclear") {
      const unit = group.units.get(reading.unit) ?? { readings: [], originals: [] };
      unit.readings.push(reading);
      unit.originals.push(row.ingredient);
      group.units.set(reading.unit, unit);
    }
  }

  return [...groups.values()].map(({ key, rows, units }) => {
    const shortest = rows.reduce(
      (best, { ingredient }) => (ingredient.trim().length < best.length ? ingredient.trim() : best),
      rows[0].ingredient.trim()
    );
    if (rows.length === 1) return { rows, text: shortest };
    if (key.startsWith("=")) return { rows, text: `${shortest} ×${rows.length}` };
    // "сол на вкус" adds nothing to "1 ч.л. сол"
    if (units.size === 0) return { rows, text: shortest };
    // Weights and volumes first: "1 кг брашно + 2 с.л.", whichever came first
    const [first, ...others] = [...units]
      .sort(([a], [b]) => Number(b === "g" || b === "ml") - Number(a === "g" || a === "ml"))
      .map(([, amounts]) => amounts);
    return {
      rows,
      text: [sumText(first.readings, first.originals), ...others.map((o) => amountText(o.readings))].join(" + "),
    };
  });
}

// --- The week's plan ------------------------------------------------------------------

export const WEEK_DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

/** A date as "2026-12-22", in the caller's own time zone. */
export function isoDate(date: Date) {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

const asUtc = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** 0 for Monday to 6 for Sunday. */
export function weekdayOf(iso: string) {
  return (asUtc(iso).getUTCDay() + 6) % 7;
}

/**
 * The next time a planned weekday comes round, today included. The plan is one
 * repeating week, so on a Thursday "Monday" is next Monday.
 */
export function nextDate(day: string, today: string) {
  const ahead = (WEEK_DAYS.indexOf(day as (typeof WEEK_DAYS)[number]) - weekdayOf(today) + 7) % 7;
  const date = asUtc(today);
  date.setUTCDate(date.getUTCDate() + ahead);
  return date.toISOString().slice(0, 10);
}

export type PlannedMeal = { day: string; recipeId: string; ingredients: string[] };
export type ListRow = {
  _id: string;
  ingredient: string;
  isChecked: boolean;
  recipeId?: string;
  /** Set on rows the plan added: the date of the meal they're for */
  planDate?: string;
};
export type PlanRow = { ingredient: string; recipeId: string; planDate: string };

/**
 * What shopping for `meals` changes on the list. The plan only ever owns the
 * rows it added itself and nobody has ticked:
 *
 * - `add`: lines not on the list yet
 * - `keep`: its rows that are still right (so their ids survive)
 * - `remove`: its rows for meals no longer planned or chosen
 * - `bought`: lines already ticked for a meal still ahead, not added again
 */
export function planChanges<R extends ListRow>(meals: PlannedMeal[], rows: R[], today: string) {
  const owned = rows.filter((row) => row.planDate !== undefined);
  const lineKey = (recipeId: string | undefined, ingredient: string) => `${recipeId}\n${normal(ingredient)}`;

  const open = new Map<string, R[]>();
  const ticked = new Map<string, R[]>();
  const file = (map: Map<string, R[]>, key: string, row: R) => map.set(key, [...(map.get(key) ?? []), row]);
  for (const row of owned) {
    const key = lineKey(row.recipeId, row.ingredient);
    if (!row.isChecked) file(open, `${row.planDate}\n${key}`, row);
    // Bought for a meal that has passed covers nothing new. The date isn't
    // compared further, so moving a meal to another day buys nothing twice.
    else if (row.planDate! >= today) file(ticked, key, row);
  }

  const add: PlanRow[] = [];
  const keep: R[] = [];
  const bought: R[] = [];
  const dated = meals
    .map((meal) => ({ ...meal, planDate: nextDate(meal.day, today) }))
    .sort((a, b) => a.planDate.localeCompare(b.planDate));
  for (const { recipeId, ingredients, planDate } of dated) {
    for (const line of ingredients) {
      const ingredient = line.trim();
      if (!ingredient) continue;
      const key = lineKey(recipeId, ingredient);
      const done = ticked.get(key)?.shift();
      if (done) {
        bought.push(done);
        continue;
      }
      const same = open.get(`${planDate}\n${key}`)?.shift();
      if (same) keep.push(same);
      else add.push({ ingredient, recipeId, planDate });
    }
  }
  return { add, keep, remove: [...open.values()].flat(), bought };
}

/**
 * The products `meals` need, summed, each with what is already on the list for
 * it from elsewhere (typed, or added from a recipe).
 */
export function previewPlan<R extends ListRow>(meals: PlannedMeal[], rows: R[], today: string) {
  const changes = planChanges(meals, rows, today);
  const others = new Map<string, R[]>();
  for (const row of rows) {
    if (row.isChecked || row.planDate !== undefined) continue;
    const key = productKey(row.ingredient);
    if (key) others.set(key, [...(others.get(key) ?? []), row]);
  }
  const products = mergeLines<{ ingredient: string }>([...changes.keep, ...changes.add]).map(({ text, rows: lines }) => {
    const listed = others.get(productKey(lines[0].ingredient));
    return { text, onList: listed ? mergeLines(listed)[0].text : null };
  });
  return { ...changes, products };
}
