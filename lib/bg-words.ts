// Bulgarian (and simple English) ingredient words. Pure functions, shared by
// the app and Convex: product search, "Ще ти трябват" in cook mode, the
// shopping list and its aisles all compare words folded here.
//
//   foldWord("картофите")                      -> the same stem as "картоф"
//   ingredientWords("2 с.л. нарязан лук")      -> ["лук"]
//   phraseMatches("лук", "1 глава червен лук") -> true
//   sameIngredient("2 домата", "Домати")       -> true
//
// A stem is a key to compare with, not a word to show ("чесън" -> "чесн").

const VOWEL = "аеиоуъюя";

/** Lower case, one spelling per letter, no stress marks. */
function normalise(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFD")
      // Accents go, except the marks that make й and ё letters of their own
      .replace(/(?![\u0306\u0308])\p{M}/gu, "")
      .normalize("NFC")
      .replace(/кус[\s-]кус/g, "кускус")
  );
}

// --- One word ---------------------------------------------------------------

/** Forms the rules below can't reach, and words whose ending only looks like an article. */
const IRREGULAR: Record<string, string> = {
  семена: "семе", семената: "семе", кивита: "киви", кивитата: "киви",
  доматче: "домат", доматчета: "домат", доматчетата: "домат",
  солта: "сол", захарта: "захар", маста: "мас", сместа: "смес",
  лимонов: "лимон", лимонова: "лимон", лимоновия: "лимон", лимоновият: "лимон",
  портокалов: "портокал", портокалова: "портокал", портокаловия: "портокал",
};

// "домата" is "2 домата", not "дома" + "та"
const T_STEMS = /^(домат|салат|батат|томат|чиабат|гранат|мускат|ризот)(а|о|и|ът|ата|ото|ите)?$/;

function foldBulgarian(word: string): string {
  if (IRREGULAR[word]) word = IRREGULAR[word];
  const native = word.match(T_STEMS);
  if (native) return native[1];

  let w = word;
  // Definite article
  if (/.{2}[аяи]та$/.test(w) && !/ита$/.test(w)) w = w.slice(0, -2); // чушка|та, яйца|та
  else if (/.{2}[оеи]то$/.test(w)) w = w.slice(0, -2); // масло|то, пиле|то
  else if (/.{2}[иеа]те$/.test(w)) w = w.slice(0, -2); // картофи|те
  else if (/.{2}[ъя]т$/.test(w) && w !== "цвят") w = w.slice(0, -2); // лук|ът, зелени|ят

  // Plural
  if (/.{2}ове$/.test(w)) w = w.slice(0, -3); // сосове
  else if (/.{2}ета$/.test(w)) w = w.slice(0, -2); // филета -> филе
  else if (/[ауъ]ци$/.test(w)) w = w.slice(0, -2) + "к"; // белтъци -> белтък

  // Gender, number and the short article
  if (/.{2}и[яи]$/.test(w)) w = w.slice(0, -2); // ванилия, зеления
  else if (new RegExp(`.{2}[${VOWEL}йь]$`).test(w)) w = w.slice(0, -1);
  w = w.replace(/(.{2})ь$/, "$1"); // синьо

  // Vowels that come and go: черен/черна, сладък/сладка, чесън/чеснов
  if (new RegExp(`[${VOWEL}].*(ен|ъ[кнрл])$`).test(w)) w = w.slice(0, -2) + w.slice(-1);
  // мляко/млека, бял/бели
  return w.replace(/(.)я/g, "$1е");
}

/** Only has to be consistent: both sides of a comparison go through it. */
function foldEnglish(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith("ies")) return word.slice(0, -3) + "y"; // berries
  if (word.endsWith("oes")) return word.slice(0, -2); // tomatoes
  if (/(ches|shes|sses|xes)$/.test(word)) return word.slice(0, -2); // peaches
  if (word === "leaves" || word === "loaves") return word.slice(0, -3) + "f";
  if (word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1); // eggs
  return word;
}

/** Recipes repeat the same few hundred words, and folding one takes a dozen patterns. */
const folded = new Map<string, string>();
const MAX_FOLDED = 5000;

/** The stem all forms of a word share: "картофите", "картофи" and "картоф" fold alike. */
export function foldWord(word: string): string {
  const known = folded.get(word);
  if (known !== undefined) return known;
  const w = normalise(word.trim());
  const stem = /[а-я]/.test(w) ? foldBulgarian(w) : foldEnglish(w);
  if (folded.size >= MAX_FOLDED) folded.clear();
  folded.set(word, stem);
  return stem;
}

// --- Words that don't name the product ----------------------------------------

const stems = (words: string) => new Set(words.split(/\s+/).filter(Boolean).map(foldWord));

/** Units, counts, sizes, states and small words: never what the product is. */
const FILLER = stems(`
  гр грам грама кг килограм килограма кило мл милилитър милилитра литър литра дл сл чл чч кч
  бр брой броя броячка лъжица лъжици лъжичка лъжички супена супени чаена чаени кафена кафени
  чаша чаши чашка купа купичка щипка щипки шепа шепи стрък стръка стръкове връзка връзки
  връзчица скилидка скилидки глава глави главичка пакет пакета пакетче пакетчета плик пликче
  кутия кутии кутийка консерва консерви буркан бурканче бутилка бутилки кофичка опаковка
  парче парчета парченце филия филии резен резени зърно зърна лист листа листо листенца капка
  капки порция порции доза количество
  един една едно два две три четири пет шест седем осем девет десет половин половина половинка
  четвърт четвъртинка няколко малко много повече още около приблизително поне колкото може
  на от със във към или по до при като се да не си ти го ги тип вид степен
  вкус желание нужда необходимост избор украса поръсване сервиране намазване
  малък малка големи голям голяма среден средна средно едър едра едро ситен ситна ситно дребен
  дебел дебела тънък тънка тънко цял цяла цели хубав качествен домашен български любим
  пресен прясна прясно пресни зрял зряла зрели сух суха сухо сушен стар млад
  нарязан накълцан кълцан настърган счукан стрит смлян млян пресован обелен белен измит
  почистен изчистен отцеден накиснат сварен варен печен изпечен пържен запечен опечен
  замразен размразен охладен студен топъл топла хладък разтопен размекнат омекнал разбит пресят
  кубче кубчета ивица ивици кръгче кръгчета шайба шайби прах стайна температура
  a an the of to or and with for in on at from some few about
  g gr gram kg kilo kilogram ml l liter litre cup tsp teaspoon tbsp tbs tablespoon oz ounce lb
  pound pint quart can tin jar bottle pack packet package pkg bag box bunch head slice piece
  stalk sprig rib pinch dash handful fillet scoop
  small medium large big half whole extra virgin fresh ripe finely roughly thinly freshly
  chopped minced sliced diced grated crushed canned ground dried melted plain mixed softened
  peeled cooked frozen beaten packed cold warm hot boneless skinless all purpose optional taste
  serve serving garnish
`);

/** Whether a folded word never names a product: units, sizes, states, small words. */
export const isFiller = (stem: string) => FILLER.has(stem);

/** Dropped too, unless nothing else is left: "2 cloves garlic", but "ground cloves". */
const WEAK = stems("clove juice zest");

/**
 * Two words that name another product than the second one alone: "мляко" isn't
 * "кисело мляко". They fold to one key; a third value names it differently.
 */
const COMPOUNDS = new Map(
  (
    [
      ["праз", "лук", "праз"],
      ["чеснов", "лук", "чесън"],
      ["чесън", "лук", "чесън"],
      ["лук", "чесън", "чесън"],
      ["кромид", "лук", "лук"],
      ["сладък", "картоф", "батат"],
      ["маслинов", "масло", "зехтин"],
      ["маслиново", "олио", "зехтин"],
      ["olive", "oil", "зехтин"],
      ["слънчогледово", "олио", "олио"],
      ["слънчогледово", "масло", "олио"],
      ["кис", "мляко", "кисел+мляко"],
      ...["кисело", "кокосово", "бадемово", "соево", "овесено", "оризово", "кондензирано"].map(
        (m) => [m, "мляко"]
      ),
      ...["фъстъчено", "какаово", "кокосово", "сусамово"].map((m) => [m, "масло"]),
      ...["крема", "топено", "синьо"].map((m) => [m, "сирене"]),
      ...["царевично", "бадемово", "кокосово", "оризово", "нахутено"].map((m) => [m, "брашно"]),
      ["ванилова", "захар"],
      ["coconut", "milk"],
      ["almond", "milk"],
      ["peanut", "butter"],
      ["cream", "cheese"],
    ] as string[][]
  ).map(([first, second, as]) => [
    `${foldWord(first)} ${foldWord(second)}`,
    (as ?? `${first}+${second}`).split("+").map(foldWord).join("+"),
  ])
);

function joinCompounds(words: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const compound = COMPOUNDS.get(`${words[i]} ${words[i + 1]}`);
    out.push(compound ?? words[i]);
    if (compound) i++;
  }
  return out;
}

const letters = (text: string): string[] => text.match(/\p{L}+/gu) ?? [];

/**
 * Every word of a longer text (a step), folded, in order. Nothing is dropped
 * except single letters. Compounds are one key joined with "+", e.g. for
 * "кисело мляко".
 */
export function foldText(text: string): string[] {
  return joinCompounds(
    letters(normalise(text)).filter((w) => w.length > 1).map(foldWord)
  );
}

// --- Ingredient phrases ---------------------------------------------------------

/** What an ingredient isn't, or is only for: "без захар", "в саламура", "за намазване". */
function dropAsides(text: string): string {
  return text
    .replace(/(?<!\p{L})без\s+\p{L}+/gu, " ")
    .replace(/(?<!\p{L})в(?:ъв)?\s+\p{L}[^\d]*/gu, " ")
    .replace(/(?<!\p{L})за\s+\p{L}[^\d]*/gu, " ");
}

/**
 * The words that name the product, folded, one list per part of the phrase:
 * "сол и черен пипер на вкус" has two parts. Parts that name nothing are left out.
 */
export function ingredientParts(phrase: string): string[][] {
  return normalise(phrase)
    .split(/[,;:()[\]+/]|(?<!\p{L})(?:и|или|and|or)(?!\p{L})/u)
    .map((part) => {
      const all = joinCompounds(
        letters(dropAsides(part))
          .filter((w) => w.length > 1)
          .map(foldWord)
      ).filter((w) => !FILLER.has(w));
      const strong = all.filter((w) => !WEAK.has(w));
      return strong.length ? strong : all;
    })
    .filter((words) => words.length > 0);
}

/** All the words that name the product, folded: no amounts, units or filler. */
export function ingredientWords(phrase: string): string[] {
  return ingredientParts(phrase).flat();
}

/**
 * Whether an ingredient line contains the product: "лук" is in "2 глави червен
 * лук", but not in "праз лук" or "лукчета". Whole words only, in any order.
 * One way: "червен лук" is not in "лук". A product that names nothing
 * ("малко", "2 с.л.") matches nothing.
 */
export function phraseMatches(product: string, line: string): boolean {
  return partsMatch(ingredientParts(product), ingredientParts(line));
}

/** `phraseMatches` for phrases already read by `ingredientParts`, to compare many without reading each again. */
export function partsMatch(product: string[][], line: string[][]): boolean {
  return (
    product.length > 0 &&
    product.every((words) => line.some((part) => words.every((w) => part.includes(w))))
  );
}

/** Whether two phrases name the same product, whatever the amount and form. */
export function sameIngredient(a: string, b: string): boolean {
  const [x, y] = [a, b].map((phrase) => [...new Set(ingredientWords(phrase))].sort().join(" "));
  return x !== "" && x === y;
}
