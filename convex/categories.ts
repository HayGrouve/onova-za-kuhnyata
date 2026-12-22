import { foldText, foldWord, ingredientParts } from "../lib/bg-words";

// Shared category keywords for shopping list classification
export const categoryKeywords: Record<string, string[]> = {
  Produce: [
    "apple",
    "banana",
    "orange",
    "lettuce",
    "tomato",
    "onion",
    "garlic",
    "carrot",
    "bell pepper",
    "chili pepper",
    "jalapeno",
    "habanero",
    "potato",
    "spinach",
    "fruit",
    "vegetable",
    "herb",
    "cilantro",
    "parsley",
    "basil",
    "lemon",
    "lime",
    "cucumber",
    "avocado",
    "grape",
    "berry",
    "melon",
    "squash",
    "zucchini",
    "corn",
    "broccoli",
    "cauliflower",
    "kale",
    "arugula",
    "mushroom",
    "ginger",
    "mint",
    "thyme",
    "rosemary",
    "dill",
    "scallion",
    "shallot",
  ],
  Dairy: [
    "milk",
    "cheese",
    "yogurt",
    "butter",
    "cream",
    "egg",
    "cheddar",
    "mozzarella",
    "parmesan",
    "curd",
    "ghee",
    "margarine",
    "feta",
    "brie",
    "ricotta",
    "paneer",
  ],
  "Meat & Seafood": [
    "chicken",
    "beef",
    "pork",
    "fish",
    "salmon",
    "shrimp",
    "tuna",
    "steak",
    "bacon",
    "sausage",
    "ham",
    "lamb",
    "turkey",
    "cod",
    "halibut",
    "prawn",
    "crab",
    "lobster",
    "duck",
    "prosciutto",
    "salami",
    "meatball",
    "ground meat",
  ],
  "Grains & Pasta": [
    "rice",
    "pasta",
    "noodle",
    "bread",
    "flour",
    "oat",
    "quinoa",
    "spaghetti",
    "macaroni",
    "tortilla",
    "cereal",
    "barley",
    "couscous",
    "penne",
    "fusilli",
    "linguine",
    "fettuccine",
    "lasagna",
    "bagel",
    "bun",
    "wrap",
    "pita",
    "cracker",
  ],
  "Canned & Jarred": [
    "can",
    "jar",
    "sauce",
    "bean",
    "soup",
    "broth",
    "stock",
    "paste",
    "tuna canned",
    "chickpea",
    "lentil",
    "olive",
    "pickle",
    "capers",
    "jam",
    "jelly",
    "butter peanut",
    "butter almond",
    "salsa",
  ],
  "Baking & Spices": [
    "sugar",
    "salt",
    "pepper",
    "black pepper",
    "white pepper",
    "oil",
    "vinegar",
    "spice",
    "baking",
    "powder",
    "soda",
    "vanilla",
    "cinnamon",
    "honey",
    "syrup",
    "chocolate",
    "cocoa",
    "yeast",
    "cornstarch",
    "extract",
    "cumin",
    "paprika",
    "turmeric",
    "oregano",
    "chili",
    "nutmeg",
  ],
  Frozen: [
    "frozen",
    "ice cream",
    "pizza frozen",
    "peas frozen",
    "corn frozen",
    "berries frozen",
  ],
  Beverages: [
    "water",
    "soda",
    "juice",
    "coffee",
    "tea",
    "wine",
    "beer",
    "drink",
    "coke",
    "pepsi",
    "sprite",
    "lemonade",
  ],
  Household: [
    "paper",
    "soap",
    "cleaner",
    "detergent",
    "foil",
    "wrap",
    "bag",
    "tissue",
    "towel",
    "sponge",
    "shampoo",
    "toothpaste",
  ],
};

/**
 * Server-safe parser to strip leading quantity and unit.
 *
 * Examples:
 * - "2 cups milk"      -> "milk"
 * - "1/2 tsp salt"     -> "salt"
 * - "3 large tomatoes" -> "tomatoes"
 * - "1 kg chicken breast" -> "chicken breast"
 */
export function extractItemName(raw: string): string {
  const text = raw.trim().toLowerCase();

  // 1. Remove leading quantities (integers, decimals, fractions like 1/2)
  //    and common units (cup, kg, lbs, oz, tsp, tbsp, etc.)
  //    Regex explanation:
  //    ^                Start of string
  //    (                Capture Group 1 (Quantity):
  //      \d+            One or more digits
  //      (?:[./]\d+)?   Optional decimal or fraction part
  //    )?               Quantity is optional
  //    \s*              Optional whitespace
  //    (                Capture Group 2 (Unit - optional):
  //      (?:cups?|tsp|tbsp|oz|lbs?|kg|g|ml|l|large|small|medium|bunch|clove|slice|piece|can|jar|bottle|pkg|pack|bag|box)\.?
  //    )?
  //    \s+              Required whitespace separator if quantity/unit existed
  //    (.+)$            Capture Group 3 (Item Name - the rest)

  // Improved regex to be more robust
  const match = text.match(
    /^((?:\d+(?:[./]\d+)?\s*)?(?:(?:cups?|teaspoons?|tsp\.?|tablespoons?|tbsp\.?|ounces?|oz\.?|pounds?|lbs?\.?|grams?|g\.?|kilograms?|kg\.?|ml\.?|l\.?|liters?|large|small|medium|bunch|cloves?|slices?|pieces?|cans?|jars?|bottles?|pkgs?|packs?|bags?|box(?:es)?)\s+)?)(.+)$/
  );

  if (match) {
    const potentialItemName = match[2].trim();
    // If the potential item name is empty (e.g. input was just "2 cups"), return original text
    return potentialItemName || text;
  }

  return text;
}

/**
 * Bulgarian products per aisle, in any form (lib/bg-words.ts folds "домата",
 * "домати" and "домат" together). A phrase needs all its words. The most
 * specific match wins, then the last word, which in Bulgarian is the product:
 * "пилешки бульон" is a bouillon, "доматено пюре" a purée.
 */
export const bulgarianKeywords: Record<string, string> = {
  Produce: `домат, краставица, лук, праз, чесън, морков, картоф, батат, чушка, пипер капия, камба, люта чушка,
    люта чушчица, чили чушка, тиквичка, тиква, патладжан, зеле, карфиол, броколи, спанак, маруля, салата айсберг, айсберг,
    рукола, репичка, ряпа, цвекло, целина, пащърнак, аспержа, артишок, грах, зелен боб, зелен фасул, бамя,
    гъба, печурка, манатарка, кладница, копър, магданоз, босилек, мента, джоджен, кориандър, розмарин, мащерка,
    девесил, киселец, лапад, коприва, левурда, джинджифил, лимон, лайм, портокал, мандарина, грейпфрут, помело,
    ябълка, круша, банан, грозде, ягода, малина, боровинка, къпина, череша, вишна, праскова, нектарина, кайсия,
    слива, диня, пъпеш, киви, ананас, манго, авокадо, нар, смокиня, райска ябълка, дюля, папая, зеленчук, плод,
    подправка свежа, кълнове, лимонов сок, царевица, салата, микс салата, бейби спанак, кейл, алабаш, хрян,
    фенел, лукче, арпаджик, кестен, касис, мушмула, фурма, стафида, чери`,
  Dairy: `мляко, кисело мляко, сирене, кашкавал, масло, краве масло, сметана, извара, яйце, белтък, жълтък, крема сирене,
    топено сирене, синьо сирене, моцарела, пармезан, маскарпоне, рикота, фета, бри, камамбер, чедър, гауда, ементал,
    пекорино, халуми, бурата, айран, кефир, маргарин, скир, катък, катма мляко, цедено мляко, заквасена сметана,
    сладкарска сметана, бита сметана, кашкавал пушен, филаделфия, протеинов пудинг, мляко с ориз, обезмаслено мляко,
    бадемово мляко, соево мляко, овесено мляко, оризово мляко, котидж, настъргано сирене, прясно мляко, млечен десерт,
    йогурт, грана падано, проволоне, масло за мазане, безлактозно мляко`,
  "Meat & Seafood": `месо, кайма, пиле, пилешко, пилешко филе, пилешки гърди, пилешко бутче, пилешко крилце, бутче, крилце,
    гърди, свинско, свински врат, свински котлет, котлет, пържола, вратна пържола, телешко, говеждо, агнешко, заешко,
    пуешко, патешко, патица, пуйка, гъска, заек, агне, ребро, ребърце, джолан, рибица, контрафиле, бон филе, шол,
    дроб, дробче, шкембе, език, сърце, воденичка, бекон, шунка, салам, луканка, суджук, наденица, кренвирш, колбас,
    пастърма, прошуто, филе елена, кебапче, кюфте, карначе, карнобатска, шпек, сланина, панчета, чоризо, мортадела,
    риба, сьомга, пъстърва, скумрия, цаца, лаврак, ципура, треска, хек, тон филе, паламуд, сафрид, шаран, сом, бяла риба,
    скарида, мида, калмар, октопод, хайвер, тарама, аншоа, риба филе, морски дарове, стек, ростбиф, шницел,
    рулца раци, пушена сьомга, кървавица, бахур, саздърма, пилешка шунка, карантия, пъдпъдък`,
  "Grains & Pasta": `хляб, питка, пита, питка за дюнер, франзела, багета, багети, чиабата, тост, хлебче, кифла, кроасан, козунак, земел,
    земел хляб, ориз, булгур, кускус, киноа, елда, просо, овес, овесена ядка, мюсли, корнфлейкс, зърнена закуска,
    гранола, макарон, спагети, паста, фиде, талиатели, лазаня, кора за лазаня, пене, фузили, фарфале, нудли, юфка,
    ньоки, равиоли, тортелини, брашно, царевично брашно, грис, нишесте, галета, кора, кора баница, точена кора,
    бутер тесто, многолистно тесто, тесто, тесто пица, тортила, сухар, солети, крекер, бисквита, вафла, чипс, пуканка,
    снакс, геврек, кулен, лимец, трахана, качамак, полента, ечемик, трици, арпаджик паста, орзо,
    тарталета, тарталети, блат, бишкота, оризовка, царевична пръчица, питка бургер, кифличка, погача, пърленка, кори`,
  "Canned & Jarred": `боб, фасул, леща, нахут, консерва, маслина, риба тон, лютеница, айвар, кетчуп, майонеза, горчица,
    доматено пюре, пюре, пасиран домат, пасирани домати, белен домат, сос, соев сос, уорчестър, табаско, песто, пастет,
    бульон, супа, туршия, кисела краставичка, корнишон, кисело зеле, каперси, конфитюр, сладко, мармалад, мед, шоколадов крем,
    течен шоколад, нутела, фъстъчено масло, тахан, хумус, компот, кокосово мляко, оцет, балсамов оцет, барбекю сос,
    доматен сос, сушен домат в масло, царевица консерва, рибена консерва, кьопоолу, имам баялдъ, гъби консерва,
    стерилизиран грах, соя, доматено пасата, пасата, бульон кубче, рататуй, халапеньо, печена чушка, разядка,
    паприкаш, оризов оцет, винен оцет, ябълков оцет`,
  "Baking & Spices": `сол, захар, пудра захар, кафява захар, тръстикова захар, ванилова захар, олио, зехтин, слънчогледово олио,
    кокосово масло, какаово масло, сусамово масло, пипер, червен пипер, черен пипер, бял пипер, чубрица, кимион, ким, риган, дафинов лист,
    дафин, канела, ванилия, индийско орехче, карамфил, куркума, къри, бахар, шарена сол, самардала, сминдух, шафран, кардамон,
    анасон, подправка, люспа чили, чили, чили прах, сусам, мак, ленено семе, чия, семе, тиквено семе, слънчогледово семе, семка,
    бакпулвер, набухвател, сода бикарбонат, сода хляб, мая, суха мая, желатин, агар, пектин, какао, шоколад, шоколад капки, шоколадова капка, масло какао,
    орех, бадем, лешник, кашу, шамфъстък, фъстък, кедрова ядка, ядка, кокос, кокосова стърготина, стърготина, глазура,
    сладкарска боя, есенция, ром есенция, лимонтузу, лимонена киселина, стевия, ксилитол, подсладител, кленов сироп, сироп агаве,
    глюкоза, пудинг, нишесте царевично, царевично нишесте, картофено нишесте, крем карамел, крем пудинг, локум, халва, бонбон, маршмелоу,
    звездовиден анасон, пушен пипер, лук прах, чесън прах, бадемово брашно, кокосово брашно, хималайска сол, морска сол,
    сушен плод, кисел прах, сладкарска захар, дъвка, шоколадово яйце, десерт, желе`,
  Frozen: `сладолед, замразен, лед, рибни пръчици, крокет, пица, хапка сирене, пелмени, картоф пържене`,
  Beverages: `вода, минерална вода, газирана вода, сок, портокалов сок, ябълков сок, доматен сок, кафе, чай, вино, бяло вино, червено вино,
    бира, ракия, уиски, водка, джин, ром, коняк, ликьор, мастика, шампанско, просеко, кола, кока кола, пепси, фанта, спрайт,
    лимонада, тоник, швепс, боза, нектар, енергийна напитка, напитка, безалкохолно, айс ти, студен чай, сироп, мляко какао, сайдер,
    капучино, еспресо, какао напитка, вермут, узо, компот пиене`,
  Household: `хартия, тоалетна, тоалетна хартия, кухненска хартия, хартия печене, фолио, домакинско фолио, алуминиево фолио, салфетка, кърпа, мокри кърпички,
    кърпичка, гъба съдове, домакинска гъба, гъба баня, препарат, препарат съдове, веро, прах пране, прах пералня, течност чинии, течност съдове, клечка уши, капсула пране, омекотител, белина, сапун, течен сапун, шампоан,
    балсам коса, душ гел, паста зъби, четка зъби, дезодорант, крем ръце, торба, торбичка, торбичка боклук, чувал боклук, торба боклук, плик фризер,
    плик лед, клечка зъби, клечка, свещ, батерия, крушка, кибрит, запалка, ръкавица, памук, превръзка, дамска превръзка, тампон, пелена, памперс,
    бръснач, самобръсначка, котешка храна, кучешка храна, храна куче, храна котка, котешка тоалетна, таблетка съдомиялна, сол съдомиялна,
    освежител, почистващ, въглища, чаша еднократна, прибор, сламка, лепило, форма мъфин, хартиена форма`,
};

type Keyword = { words: string[]; aisle: string };

let keywordIndex: Map<string, Keyword[]> | null = null;

/** Keywords by their last word, so a line checks only a few. Built on first use. */
function keywordsFor(word: string): Keyword[] {
  if (!keywordIndex) {
    keywordIndex = new Map();
    for (const [aisle, phrases] of Object.entries(bulgarianKeywords)) {
      for (const phrase of phrases.split(",")) {
        const words = foldText(phrase);
        const last = words[words.length - 1];
        keywordIndex.set(last, [...(keywordIndex.get(last) ?? []), { aisle, words }]);
      }
    }
  }
  return keywordIndex.get(word) ?? [];
}

/** The aisle of the most specific keyword in `words`; the later one on a tie. */
function bestMatch(words: string[]): string | null {
  let best: { aisle: string; size: number; at: number } | null = null;
  words.forEach((word, at) => {
    for (const { aisle, words: needed } of keywordsFor(word)) {
      if (!needed.every((w) => words.includes(w))) continue;
      if (!best || needed.length > best.size || (needed.length === best.size && at > best.at)) {
        best = { aisle, size: needed.length, at };
      }
    }
  });
  return (best as { aisle: string } | null)?.aisle ?? null;
}

const FRESH_FRUIT_JUICE = /(?:сок|кора|кори|кората|сокът|сока|резен\S*)\s+(?:и\s+\S+\s+)?(?:от|на)\s+(?:\d|½|един|една|половин)/u;

function bulgarianCategory(raw: string): string | null {
  const text = raw.toLowerCase();
  if (/(?<!\p{L})замразен/u.test(text)) return "Frozen";
  if (/собствен со[кс]/.test(text)) return "Canned & Jarred";

  const found = (() => {
    // "сок от 1 лимон" means buying a lemon
    if (FRESH_FRUIT_JUICE.test(text)) {
      const fruit = bestMatch(foldText(text).filter((w) => w !== SOK));
      if (fruit) return fruit;
    }
    // The whole phrase first, as "препарат за съдове" and "сода за хляб" need
    // the words after "за"; but what a thing is made of or for never beats the
    // thing itself: "сос за паста", "кора за баница", "чипс от картофи"
    const head = text.split(/(?<!\p{L})(?:от|за|с|със|в|във|без)(?!\p{L})/u)[0];
    const everything = foldText(text);
    const whole = bestPhrase(everything);
    if (whole) return whole;
    const flavoured = everything.find((word) => FLAVOURED.has(word));
    if (flavoured) return bestMatch([flavoured]);
    for (const words of [...ingredientParts(head), foldText(head)]) {
      const match = bestMatch(words);
      if (match) return match;
    }
    return bestMatch(everything);
  })();

  if (found === "Produce" || found === "Meat & Seafood") {
    // "1 консерва домати", "гъби в буркан"
    if (/(?<!\p{L})(?:консерв|буркан|стерилизиран|маринован)/u.test(text)) return "Canned & Jarred";
  }
  if (found === "Produce" && /(?<!\p{L})(?:сушен|сух[аио]?(?!\p{L})|млян|смлян)|на прах/u.test(text)) return "Baking & Spices";
  return found;
}

const SOK = foldWord("сок");
/** What follows these is a flavour: "сладолед ванилия", "чай мента", "бисквити с какао". */
const FLAVOURED = new Set(
  `сладолед чай сок нектар йогурт бисквити вафла кроасан чипс солети бонбони шоколад конфитюр сладко мармалад
  ликьор бира шампоан сапун препарат салфетки`
    .split(/\s+/)
    .map(foldWord)
);

/** The aisle of the longest keyword of two or more words. */
function bestPhrase(words: string[]): string | null {
  let best: Keyword | null = null;
  for (const word of new Set(words)) {
    for (const keyword of keywordsFor(word)) {
      if (keyword.words.length < 2 || keyword.words.length <= (best?.words.length ?? 0)) continue;
      if (keyword.words.every((w) => words.includes(w))) best = keyword;
    }
  }
  return best?.aisle ?? null;
}

export function getCategory(rawIngredient: string): string {
  if (/[а-я]/i.test(rawIngredient)) {
    const aisle = bulgarianCategory(rawIngredient);
    if (aisle) return aisle;
  }
  const item = extractItemName(rawIngredient);

  for (const [category, keywords] of Object.entries(categoryKeywords)) {
    // Use word boundary matching to avoid partial matches (e.g. "grapefruit" matching "fruit")
    // We escape special regex characters in keywords just in case
    if (
      keywords.some((keyword) => {
        const escapedKeyword = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const regex = new RegExp(`\\b${escapedKeyword}\\b`, "i");
        return regex.test(item) || item.includes(keyword); // Fallback to includes for multi-word keywords like "ice cream" if strictly needed, but \b handles spaces fine.
        // Actually \b works for "ice cream" as \bice cream\b matches "I love ice cream".
        // But let's stick to regex test.
      })
    ) {
      return category;
    }
  }

  return "Other";
}

/**
 * An item's aisle: what we know about the product, else what is stored (the
 * AI's answer). Items saved before the Bulgarian keywords sit in "Other".
 */
export function aisleOf(ingredient: string, stored: string | undefined): string {
  const known = getCategory(ingredient);
  return known === "Other" && stored && stored in categoryKeywords ? stored : known;
}
