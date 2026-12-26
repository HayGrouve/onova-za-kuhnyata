// The shopping list's arithmetic. The database keeps one row per thing added,
// so every row still knows where it came from (typed, a recipe, the plan) and
// can be ticked, replaced or undone alone. What people read is the sum:
//
//   mergeLines(["3 яйца", "2 яйца"])        -> "5 яйца"
//   mergeLines(["500 г брашно", "1 кг брашно"]) -> "1,5 кг брашно"
//   mergeLines(["50 г масло", "2 с.л. масло"])  -> "50 г масло + 2 с.л."
//
// When in doubt two lines stay apart: two rows are clear, a wrong sum isn't.
import { foldText, foldWord, ingredientWords, isFiller } from "./bg-words";
import { parseAmounts, renderLine, type Amount } from "./quantities";

// --- Which product a line names -------------------------------------------------

const stems = (words: string) => new Set(words.split(/\s+/).filter(Boolean).map(foldWord));

/**
 * Filler that never changes what you buy: units, counts, sizes, small words and
 * what you do to it at home. Any other word `ingredientWords` drops ("прах",
 * "сушен", "консерва", "замразен") makes it another product, also one added to
 * that list later: when in doubt, lines stay apart.
 */
const HARMLESS = stems(`
  гр грам грама кг килограм килограма кило мл милилитър милилитра литър литра дл сл чл чч кч
  бр брой броя броячка лъжица лъжици лъжичка лъжички супена супени чаена чаени кафена кафени
  чаша чаши чашка купа купичка щипка щипки шепа шепи стрък стръка стръкове връзка връзки
  връзчица скилидка скилидки глава глави главичка пакет пакета пакетче пакетчета плик пликче
  кутия кутии кутийка бутилка бутилки кофичка опаковка парче парчета парченце филия филии резен
  резени лист листа листо листенца капка капки порция порции доза количество кубче кубчета
  ивица ивици кръгче кръгчета шайба шайби
  един една едно два две три четири пет шест седем осем девет десет половин половина половинка
  четвърт четвъртинка няколко малко много повече още около приблизително поне колкото може
  на от със към или по до при като се да не си ти го ги тип вид степен
  вкус желание нужда необходимост избор украса поръсване сервиране намазване
  малък малка малки големи голям голяма среден средна средно хубав качествен български любим
  зрял зряла зрели нарязан накълцан кълцан настърган счукан пресован измит почистен изчистен
  отцеден накиснат охладен студен топъл топла хладък разтопен размекнат омекнал разбит пресят
  стайна температура
  a an the of to or and with for in on at from some few about
  g gr gram kg kilo kilogram ml l liter litre cup tsp teaspoon tbsp tbs tablespoon oz ounce lb
  pound pint quart bottle pack packet package pkg bag box bunch head slice piece stalk sprig rib
  pinch dash handful scoop small medium large big half ripe finely roughly thinly freshly
  melted softened beaten packed cold warm hot all purpose optional taste serve serving garnish
`);
/** Only a note after the product ("2 картофа, обелени"); before it, how it's sold ("белени бадеми"). */
const NOTES = stems("обелен белен цял цели peeled chopped minced sliced diced grated crushed");
/** Kept by `ingredientWords` only when nothing else names the product, but juice isn't the fruit. */
const PARTS_OF_IT = stems("juice zest");
/** Harmless words that aren't next to these: iced tea, stock cubes, strained yoghurt, whipped cream. */
const KINDS_OF: [string, Set<string>][] = [
  ["студен", stems("чай кафе")],
  ["кубче", stems("бульон")],
  ["капка", stems("шоколад")],
  ["лист", stems("желатин")],
  ["отцеден", new Set([...stems("извара йогурт"), ...foldText("кисело мляко")])],
  ["разбит", stems("сметана")],
  ["мек", stems("сирене")],
  ["разтопен", stems("сирене")],
  ["зрял", stems("сирене кашкавал")],
  ["пресован", stems("мая")],
  ["cold", stems("tea coffee")],
].map(([word, products]) => [foldWord(word as string), products as Set<string>]);
const FRESH = stems("пресен fresh");
/** Sold fresh anyway, so saying it changes nothing. "Пресен лук" and "пресен босилек" do. */
const ALWAYS_FRESH = stems(`
  мляко яйце магданоз домат краставица маруля айсберг спанак чушка морков ягода лимон месо кайма
  eggs milk parsley tomatoes lettuce spinach carrots lemons
`);
/** Coarse salt, thin pastry sheets, small onions; not "2 едри домата" or "на ситни кубчета". */
const GRADE =
  /(?<!\p{L})(едър|едра|едри|ситен|ситна|ситни|дребен|дребна|дребни|тънък|тънка|тънки|дебел|дебела|дебели)(?!\p{L})(?!\s+(?:кубч|ивиц|кръгч|парч|шайб|фили|резен|лент|пръч|кол[еа]))/gu;

/** Left over from a preparation note ("масло, меко") or a unit. */
const LEFTOVERS = stems("меко мек мека натрошен отделно допълнително lbs");
const SIZES = stems("едър ситен дребен тънък дебел");

/**
 * "за поръсване" says what you do with it; "сос за паста", "сирене за мазане"
 * and "сметана за готвене" say which one to buy.
 */
const USES = stems(`
  поръсване украса украсяване сервиране поднасяне пържене запържване гарниране гарнитура
  тава тавата тесто плънка заливка марината панировка паниране форма формата вкус аромат
`);

/** You butter a tin and fry in oil with the ordinary ones; "сирене за мазане" is a spread. */
const PLAIN_FOR: [Set<string>, Set<string>][] = [
  [stems("намазване мазане"), stems("масло олио зехтин мас яйце жълтък белтък")],
  [stems("готвене"), stems("олио зехтин мас")],
];
/** Never plain, also when it says "с масло". */
const SPREADS = stems("сирене сметана крем крема маргарин майонеза шоколад");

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
  const bare = text.replace(/(?<!\p{L})за\s+\p{L}+/gu, " ");
  const main = new Set(foldText(bare.split(",")[0]));
  for (const word of foldText(bare)) {
    if (PARTS_OF_IT.has(word)) words.add(word);
    if (!isFiller(word) || HARMLESS.has(word) || SIZES.has(word)) continue;
    if (NOTES.has(word) && !main.has(word)) continue;
    if (FRESH.has(word) && named.some((w) => ALWAYS_FRESH.has(w))) continue;
    words.add(`~${word}`);
  }
  for (const [word, products] of KINDS_OF) {
    if (main.has(word) && named.some((w) => products.has(w))) words.add(`~${word}`);
  }
  // Folds like "филия", a slice
  if (/(?<!\p{L})филе/u.test(text)) words.add("филе");
  // Folds like "рак"
  if (/(?<!\p{L})ракия/u.test(text)) words.add("ракия");
  // A size right after the number counts pieces, anywhere else it's a kind
  for (const { 1: grade, index } of bare.matchAll(GRADE)) {
    if (!/[\d⅛¼⅓½⅔¾]\s*$/.test(bare.slice(0, index))) words.add(`~${foldWord(grade)}`);
  }
  // "домати в собствен сок", "мляко без лактоза", "сос за паста"
  for (const [, how, what] of text.matchAll(/(?<!\p{L})(в|във|без|за)\s+(\p{L}[\p{L}\s]*)/gu)) {
    const aside = foldText(what);
    if (how === "за" && aside.some((word) => USES.has(word))) continue;
    const isPlain = PLAIN_FOR.some(
      ([uses, products]) => aside.some((word) => uses.has(word)) && named.some((word) => products.has(word))
    );
    if (how === "за" && isPlain && !named.some((word) => SPREADS.has(word))) continue;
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
const OTHER_UNIT_WORDS = `
  дл кофичка кофа плик пликче опаковка тубичка туба стек кора резен връзчица парченце кубче
  кутийка главичка стръкче чувал мрежа каса ролка кесия bag box
`;
const OTHER_UNITS = stems(OTHER_UNIT_WORDS);

const NUMBER_WORDS: Record<string, string> = {
  един: "1", една: "1", едно: "1", два: "2", две: "2", три: "3", четири: "4", пет: "5",
  шест: "6", седем: "7", осем: "8", девет: "9", десет: "10", половин: "½", половинка: "½",
};
const NUMBER_WORD = new RegExp(`^(${Object.keys(NUMBER_WORDS).join("|")})(?!\\p{L})`, "iu");
const SIZE =
  /(?<=[\d⅛¼⅓½⅔¾])(?:\s+(?:голям(?:а|о)?|големи|малък|малка|малко|малки|сред(?:ен|на|но|ни)|ед(?:ър|ра|ро|ри)|дреб(?:ен|на|но|ни)|large|medium|small|big)(?!\p{L}))+/giu;
/** The form every size takes after more than one, by its fold. */
const PLURAL_SIZES = new Map(
  ["големи", "малки", "средни", "едри", "дребни", "large", "medium", "small", "big"].map((w) => [foldWord(w), w])
);

/**
 * "една голяма глава лук" -> "1 глава лук", so the amount parser sees the unit.
 * The size goes back in when the sum is written.
 */
function tidy(line: string) {
  let size: string | undefined;
  const tidied = line
    .replace(/\s+/g, " ")
    .trim()
    .replace(NUMBER_WORD, (word) => NUMBER_WORDS[word.toLowerCase()])
    // "1 000 г"
    .replace(/(?<![\p{L}\d.,/]|\d )(\d{1,3}) (000)(?! ?\d)/gu, "$1$2")
    .replace(SIZE, (words) => {
      size = words.trim().toLowerCase();
      return "";
    });
  return { line: tidied, size };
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
  /** "голяма", as written after the number */
  size?: string;
};

/**
 * How much a line asks for: null when it doesn't say ("сол на вкус"), "unclear"
 * when it says it in a way that can't be added up ("1 кг + 200 г", "2 х 400 г").
 */
function readQuantity(raw: string): Reading | null | "unclear" {
  const { line, size } = tidy(raw);
  let from = 0;
  const placed = parseAmounts(line).flatMap((amount) => {
    const index = line.indexOf(amount.text, from);
    from = index + amount.text.length;
    const before = line.slice(0, index);
    // Part of the name: "тип 500"
    if (/(?:тип|№|type)\s*$/i.test(before)) return [];
    return [{ amount, index }];
  });
  const free = placed.filter(({ amount }) => !amount.fixed && !amount.restates);
  if (placed.length === 0) return null;
  if (free.length !== 1) return "unclear";
  // "2 х 400 г": the parser doesn't see the second number, glued to the "х"
  if (/\d\s*[xх×]\s*\d/iu.test(line)) return "unclear";
  // "1 400 г кисело мляко" may well be one pot of 400 g
  if (placed.some(({ amount: a }) => !a.fixed && /(?<!\d)\d{1,2} \d{3}(?!\d)/.test(a.text))) return "unclear";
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
  for (const { amount: content } of placed.filter(({ amount: a }) => a.fixed)) {
    unit += `|${content.text.replace(/[\s()]/g, "").toLowerCase()}`;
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
    size,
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
  if (/нце$/.test(w)) return word.slice(0, -1) + "а";
  if (/е$/.test(w)) return word + "та";
  if (/й$/.test(w)) return word.slice(0, -1) + "я";
  return /[бвгджзклмнпрстфхцчшщ]$/.test(w) ? word + "а" : null;
}

/** The rows that share a unit, as one line. */
function sumText(readings: Reading[], originals: string[]) {
  if (readings.length === 1) return originals[0].trim();
  const text = sumWithoutSize(readings);
  // "2 големи моркова" only when every line asked for big ones
  const sizes = new Set(readings.map((r) => r.size && foldWord(r.size)));
  if (sizes.size > 1) return text;
  return withSize(text, readings[0].size, readings.reduce((sum, r) => sum + r.high, 0) > 1);
}

/** Puts a size back after the number, in the form the number needs. */
function withSize(text: string, size: string | undefined, many: boolean) {
  const word = size && many ? PLURAL_SIZES.get(foldWord(size)) : size;
  if (!word) return text;
  return text.replace(/[\d⅛¼⅓½⅔¾]\S*/, (number) => `${number} ${word}`);
}

function sumWithoutSize(readings: Reading[]) {
  const low = readings.reduce((sum, r) => sum + r.low, 0);
  const high = readings.reduce((sum, r) => sum + r.high, 0);
  const many = high / readings[0].factor > 1;
  const bare = (r: Reading) => !r.amount.unit;
  // The plainest wording wins, but "2 домата" lends its form to a sum, "1 домат" can't
  const plural = readings.filter((r) => !bare(r) || r.high > 1);
  const usable = many && plural.length ? plural : readings;
  const base = usable.reduce((best, r) => (r.line.length < best.line.length ? r : best));
  const text = withAmount(base, low, high);
  if (!many || !bare(base) || base.index > 0) return text;
  if (base.high > 1) return withPacks(text) ?? text;
  // Only "1 домат" to go on: work the form out
  return counted(text);
}

/** "кофичка" -> "кофички" and "кофички" -> "кофички", for every unit in OTHER_UNIT_WORDS. */
const PACKS = new Map(
  OTHER_UNIT_WORDS.trim().split(/\s+/).flatMap((word) => {
    const many = { дл: "дл", bag: "bags", box: "boxes" }[word] ?? countForm(word) ?? word;
    return [[word, many], [many, many]] as const;
  })
);

/** "3 кофичка сметана" -> "3 кофички сметана"; null when it doesn't start with a pack. */
function withPacks(text: string) {
  const [start, number, word = ""] = text.match(/^(\S+\s+)(\p{L}+)/u) ?? [""];
  const packs = PACKS.get(word.toLowerCase());
  return packs ? number + packs + text.slice(start.length) : null;
}

/** "2 домат" -> "2 домата", for a name written for one. */
function counted(text: string) {
  const packed = withPacks(text);
  if (packed) return packed;
  const [, number, name, rest] = text.match(/^(\S+)\s+([\p{L} -]+?)(\s*(?:[,(].*)?)$/u) ?? [];
  if (!name) return text;
  if (!isCyrillic(name)) return /s$/i.test(name) ? text : `${number} ${name}s${rest}`;
  const form = /[ -]/.test(name) ? null : countForm(name);
  return form ? `${number} ${form}${rest}` : `${number} бр. ${name}${rest}`;
}

/**
 * An ingredient line for more or fewer people. `amounts` are the recipe's own
 * for that line, so the numbers match the recipe page.
 */
export function scaleLine(line: string, amounts: Amount[], scale: number): string {
  if (scale === 1) return line;
  const text = renderLine(line, amounts, { scale, system: "original" });
  const [before, after] = [readQuantity(line), readQuantity(text)];
  if (!before || !after || before === "unclear" || after === "unclear") return text;
  // "1 голям домат" for one is "3 големи домата" for three
  if (before.amount.unit || after.high <= 1) return text;
  if (before.high > 1) return withPacks(text) ?? text;
  // The recipe's own forms ("2 червени лука") are in the line already
  const name = (r: Reading) => r.line.slice(r.index + r.amount.text.length);
  const plain = after.index === 0 && name(after) === name(before);
  return withSize(plain ? counted(after.line) : after.line, after.size, true);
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
  if (word) return `${number} ${(high > 1 && PACKS.get(word.toLowerCase())) || word}${sizes}`;
  return `${number}${isCyrillic(base.line) ? " бр." : ""}${sizes}`;
}

export type MergedLine<T> = {
  /** What to show for all the rows together */
  text: string;
  rows: T[];
};

/** What `mergeLines` puts lines together by. */
export function lineKey(line: string, reading = readQuantity(line)) {
  const product = reading === "unclear" ? "" : productKey(line);
  // Nothing to compare by: only an identical line is the same thing
  return product || `=${normal(line)}`;
}

/**
 * Rows that name the same product, summed into one line each, in the order the
 * products first appear. Amounts that don't add up stay side by side.
 */
export function mergeLines<T extends { ingredient: string }>(rows: T[]): MergedLine<T>[] {
  type Group = { key: string; rows: T[]; units: Map<string, { readings: Reading[]; originals: string[] }> };
  const groups = new Map<string, Group>();
  for (const row of rows) {
    const reading = readQuantity(row.ingredient);
    const key = lineKey(row.ingredient, reading);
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

type PlanOptions = {
  /** Bought for the plan and since taken off the list ("Махни отметнатите") */
  remembered?: PlanRow[];
  /** Bought products to buy all the same, by `lineKey` */
  again?: ReadonlySet<string>;
};

/**
 * What shopping for `meals` changes on the list. The plan only ever owns the
 * rows it added itself and nobody has ticked:
 *
 * - `add`: lines not on the list yet
 * - `keep`: its rows that are still right (so their ids survive)
 * - `remove`: its rows for meals no longer planned or chosen
 * - `bought`: lines already bought for a meal still ahead, not added again
 * - `spare`: bought for the plan too, but not one of today's lines: the meal
 *   went away or is for another number of people now
 */
export function planChanges<R extends ListRow>(
  meals: PlannedMeal[],
  rows: R[],
  today: string,
  { remembered = [], again = new Set() }: PlanOptions = {}
) {
  const needKey = (recipeId: string | undefined, ingredient: string) => `${recipeId}\n${normal(ingredient)}`;

  const open = new Map<string, R[]>();
  const done = new Map<string, PlanRow[]>();
  // Bought for a meal that has passed covers nothing new. The date isn't
  // compared further, so moving a meal to another day buys nothing twice.
  const fileBought = ({ ingredient, recipeId, planDate }: PlanRow) => {
    if (planDate < today) return;
    const key = needKey(recipeId, ingredient);
    done.set(key, [...(done.get(key) ?? []), { ingredient, recipeId, planDate }]);
  };
  for (const row of rows) {
    if (row.planDate === undefined) continue;
    if (row.isChecked) {
      if (row.recipeId) fileBought({ ingredient: row.ingredient, recipeId: row.recipeId, planDate: row.planDate });
      continue;
    }
    const key = `${row.planDate}\n${needKey(row.recipeId, row.ingredient)}`;
    open.set(key, [...(open.get(key) ?? []), row]);
  }
  remembered.forEach(fileBought);

  const add: PlanRow[] = [];
  const keep: R[] = [];
  const bought: PlanRow[] = [];
  const dated = meals
    .map((meal) => ({ ...meal, planDate: nextDate(meal.day, today) }))
    .sort((a, b) => a.planDate.localeCompare(b.planDate));
  for (const { recipeId, ingredients, planDate } of dated) {
    for (const line of ingredients) {
      const ingredient = line.trim();
      if (!ingredient) continue;
      const key = needKey(recipeId, ingredient);
      // On the list first: it may be there to be bought once more
      const same = open.get(`${planDate}\n${key}`)?.shift();
      const had = same ? undefined : done.get(key)?.shift();
      if (same) keep.push(same);
      else if (had && !again.has(lineKey(ingredient))) bought.push(had);
      else add.push({ ingredient, recipeId, planDate });
    }
  }
  return { add, keep, remove: [...open.values()].flat(), bought, spare: [...done.values()].flat() };
}

/**
 * The products `meals` need, summed, each with what is already on the list for
 * it from elsewhere (typed, or added from a recipe) and what was bought for
 * the plan before it changed. `had` are the bought ones, to offer again.
 */
export function previewPlan<R extends ListRow>(
  meals: PlannedMeal[],
  rows: R[],
  today: string,
  options: PlanOptions = {}
) {
  const changes = planChanges(meals, rows, today, options);
  const others = rows.filter((row) => !row.isChecked && row.planDate === undefined);
  const byKey = (lines: { ingredient: string }[]) =>
    new Map(mergeLines(lines).map(({ text, rows }) => [lineKey(rows[0].ingredient), text]));
  const listed = byKey(others);
  const spare = byKey(changes.spare);
  const products = mergeLines<{ ingredient: string }>([...changes.keep, ...changes.add]).map(({ text, rows: lines }) => {
    const key = lineKey(lines[0].ingredient);
    return { text, onList: listed.get(key) ?? null, spare: spare.get(key) ?? null };
  });
  const { bought } = planChanges(meals, rows, today, { ...options, again: undefined });
  const had = mergeLines(bought).map(({ text, rows: lines }) => ({ key: lineKey(lines[0].ingredient), text }));
  return { ...changes, products, had };
}
