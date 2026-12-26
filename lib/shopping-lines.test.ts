import { describe, expect, test } from "vitest";
import { parseAmounts } from "./quantities";
import {
  lineKey,
  mergeLines,
  nextDate,
  planChanges,
  previewPlan,
  productKey,
  scaleLine,
  weekdayOf,
  type ListRow,
  type PlannedMeal,
  type PlanRow,
} from "./shopping-lines";

const merged = (...lines: string[]) => mergeLines(lines.map((ingredient) => ({ ingredient }))).map((l) => l.text);

describe("the same product in compatible units is summed", () => {
  test.each([
    [["3 яйца", "2 яйца"], "5 яйца"],
    [["1 яйце", "1 яйце"], "2 яйца"],
    [["яйца - 2 бр.", "3 яйца"], null], // wording varies, see below
    [["500 г брашно", "1 кг брашно"], "1,5 кг брашно"],
    [["1 кг брашно", "500 г брашно", "500 г брашно"], "2 кг брашно"],
    [["200 мл прясно мляко", "1 л прясно мляко"], "1,2 л прясно мляко"],
    [["200 мл мляко", "300 мл прясно мляко"], "500 мл мляко"],
    [["2 домата", "3 домата"], "5 домата"],
    [["1 домат", "1 домат"], "2 домата"],
    [["1 домат", "3 домата"], "4 домата"],
    [["1 лимон", "½ лимон"], "1½ лимона"],
    [["1/2 лимон", "1/2 лимон"], "1 лимон"],
    [["1 чушка", "1 чушка", "1 чушка"], "3 чушки"],
    [["1 авокадо", "1 авокадо"], "2 авокадо"],
    [["1 червен лук", "1 червен лук"], "2 бр. червен лук"],
    [["2 с.л. олио", "1 супена лъжица олио"], "3 с.л. олио"],
    [["1 ч.л. сол", "½ ч.л. сол"], "1½ ч.л. сол"],
    [["3 скилидки чесън", "1 скилидка чесън"], "4 скилидки чесън"],
    [["2-3 скилидки чесън", "2 скилидки чесън"], "4-5 скилидки чесън"],
    [["1 връзка магданоз", "½ връзка магданоз"], "1½ връзки магданоз"],
    [["1 консерва домати (400 г)", "2 консерви домати (400 г)"], "3 консерви домати (400 г)"],
    [["2 глави лук, нарязани на ситно", "1 глава лук"], "3 глави лук"],
    [["1 голяма глава лук", "2 глави лук"], "3 глави лук"],
    [["една глава лук", "две глави лук"], "3 глави лук"],
    [["2 дл мляко", "3 дл мляко"], "5 дл мляко"],
    [["1 кофичка кисело мляко", "2 кофички кисело мляко"], "3 кофички кисело мляко"],
    [["1 кг брашно тип 500", "500 г брашно тип 500"], "1,5 кг брашно тип 500"],
    [["3 Eggs", "2 eggs"], "5 Eggs"],
    [["1 lemon", "1 lemon"], "2 lemons"],
    [["2 tbsp olive oil", "1 tbsp olive oil"], "3 tbsp olive oil"],
    [["600g chicken thighs", "600g chicken thighs"], "1.2kg chicken thighs"],
    [["1 lb ground beef", "2 lbs ground beef"], "3 lb ground beef"],
    [["100 мл олио за пържене", "200 мл олио"], "300 мл олио"],
    [["250 г масло, меко", "250 г масло, разтопено"], "500 г масло, меко"],
    [["1/3 чаша зехтин", "1/3 чаша зехтин", "1/3 чаша зехтин"], "1 чаша зехтин"],
    [["1 ч.ч. (200 мл) мляко", "2 ч.ч. (400 мл) мляко"], "3 ч.ч. (600 мл) мляко"],
    [["12 яйца", "½ яйце"], "13 яйца"],
    [["моркови - 1 голям", "моркови - 1 голям"], "моркови - 2 големи"],
    [["моркови - 2 големи", "моркови - 3 големи"], "моркови - 5 големи"],
    [["3 големи яйца", "2 големи яйца"], "5 големи яйца"],
    [["2 големи домата", "1 малък домат"], "3 домата"],
  ])("%j", (lines, text) => {
    const result = merged(...lines);
    expect(result).toHaveLength(1);
    if (text) expect(result[0]).toBe(text);
  });

  test("a week of identical lines, whatever the order and case", () => {
    expect(merged(...Array(7).fill("2 яйца"))).toEqual(["14 яйца"]);
    expect(merged("Яйца - 3 бр.", "яйца - 3 бр.")).toEqual(["Яйца - 6 бр."]);
    expect(merged("кайма - 250 г", "500 г кайма")).toEqual(["750 г кайма"]);
  });
});

describe("amounts that don't add up stay side by side", () => {
  test.each([
    [["50 г масло", "2 с.л. масло"], "50 г масло + 2 с.л."],
    [["50 г масло", "2 с.л. масло", "100 г масло", "1 с.л. масло"], "150 г масло + 3 с.л."],
    [["2 с.л. брашно", "1 кг брашно", "250 г брашно"], "1,25 кг брашно + 2 с.л."],
    [["1 кг домати", "2 домата"], "1 кг домати + 2 бр."],
    [["1 глава чесън", "3 скилидки чесън"], "1 глава чесън + 3 скилидки"],
    [["1 консерва домати (400 г)", "1 консерва домати (800 г)"], "1 консерва домати (400 г) + 1 консерва (800 г)"],
  ])("%j", (lines, text) => {
    expect(merged(...lines)).toEqual([text]);
  });

  test("a line without an amount adds nothing to one with", () => {
    expect(merged("сол на вкус", "1 ч.л. сол", "сол")).toEqual(["1 ч.л. сол"]);
    expect(merged("сол на вкус", "сол")).toEqual(["сол"]);
  });

  test("lines that can't be read are never summed, only counted when identical", () => {
    expect(merged("2 х 400 г домати", "2 х 400 г домати")).toEqual(["2 х 400 г домати ×2"]);
    expect(merged("1 кг + 200 г брашно", "500 г брашно")).toEqual(["1 кг + 200 г брашно", "500 г брашно"]);
    expect(merged("2 с.л.", "2 с.л.")).toEqual(["2 с.л. ×2"]);
  });
});

describe("different products are never summed", () => {
  test.each([
    ["2 домата", "5 сушени домата"],
    ["500 г домати", "400 г домати в собствен сок"],
    ["1 л мляко", "1 л мляко без лактоза"],
    ["1 л прясно мляко 3,6%", "1 л прясно мляко 1,5%"],
    ["400 г кисело мляко", "400 г мляко"],
    ["200 г сирене", "200 г крема сирене"],
    ["1 глава лук", "1 глава червен лук"],
    ["1 връзка пресен лук", "1 връзка лук"],
    ["7 г суха мая", "20 г прясна мая"],
    ["1 кг брашно тип 500", "1 кг брашно тип 1850"],
    ["1 ч.л. млян джинджифил", "1 ч.л. джинджифил"],
    ["300 г ягоди", "300 г замразени ягоди"],
    ["1 буркан сос за паста", "1 буркан сос за салата"],
    ["200 г маслини", "200 г маслини без костилки"],
    ["500 г ground beef", "500 г beef"],
    ["3 яйца", "3 белтъка"],
    ["100 г захар", "100 г пудра захар"],
  ])("%s | %s", (a, b) => {
    expect(merged(a, b)).toEqual([a, b]);
  });

  // Dried, canned, smoked, ground, cooked, a part of it, a colour or a cut: you
  // can't cook with one instead of the other, so nobody may lose a line to a sum
  test.each([
    ["2 скилидки чесън", "1 ч.л. чесън на прах"],
    ["1 глава лук", "1 ч.л. лук на прах"],
    ["2 домата", "5 сушени домата"],
    ["400 г домати", "1 консерва домати"],
    ["400 г домати", "400 г консервирани домати"],
    ["200 г скумрия", "200 г пушена скумрия"],
    ["2 домата", "2 с.л. доматено пюре"],
    ["2 домата", "500 мл доматен сок"],
    ["400 мл мляко", "400 мл кокосово мляко"],
    ["1 л прясно мляко", "400 г кисело мляко"],
    ["500 г брашно", "100 г царевично брашно"],
    ["500 г брашно", "500 г пшенично брашно"],
    ["500 г брашно", "1 кг пълнозърнесто брашно"],
    ["1 глава лук", "1 червен лук"],
    ["1 глава лук", "1 връзка зелен лук"],
    ["1 глава лук", "1 стрък пресен лук"],
    ["1 глава лук", "1 стрък праз лук"],
    ["1 ч.л. черен пипер", "1 ч.л. червен пипер"],
    ["1 ч.л. черен пипер", "5 зърна черен пипер"],
    ["1 ч.л. черен пипер", "1 ч.л. смлян черен пипер"],
    ["1 ч.л. сол", "1 ч.л. едра сол"],
    ["1 ч.л. сол", "1 ч.л. морска сол"],
    ["1 пакет кори", "1 пакет тънки кори"],
    ["1 връзка босилек", "1 ч.л. сух босилек"],
    ["1 ч.л. босилек", "1 връзка пресен босилек"],
    ["1 ч.л. джинджифил", "20 г пресен джинджифил"],
    ["200 г гъби", "20 г сушени гъби"],
    ["200 г гъби", "200 г мариновани гъби"],
    ["200 г краставици", "200 г кисели краставички"],
    ["300 г зеле", "300 г кисело зеле"],
    ["500 г пиле", "500 г пилешко филе"],
    ["1 пиле", "500 г пилешки гърди"],
    ["500 г кайма", "500 г телешка кайма"],
    ["500 г телешко", "500 г телешка кайма"],
    ["100 г масло", "100 г фъстъчено масло"],
    ["100 г масло", "100 г краве масло"],
    ["100 мл олио", "100 мл зехтин"],
    ["100 г захар", "100 г кафява захар"],
    ["100 г захар", "1 пакет ванилова захар"],
    ["1 ч.л. канела", "1 пръчка канела"],
    ["100 г бадеми", "100 г белени бадеми"],
    ["100 г бадеми", "100 г млени бадеми"],
    ["100 г орехи", "100 г печени орехи"],
    ["2 лимона", "100 мл лимонов сок"],
    ["2 лимона", "1 ч.л. лимонова кора"],
    ["2 lemons", "2 tbsp lemon juice"],
    ["2 lemons", "1 tsp lemon zest"],
    ["1 orange", "1 cup orange juice"],
    ["1 tomato", "1 can tomatoes"],
    ["2 cloves garlic", "1 tsp garlic powder"],
    ["1 tsp cloves", "2 cloves garlic"],
    ["1 onion", "1 tsp onion powder"],
    ["1 cup milk", "1 cup whole milk"],
    ["1 cup milk", "1 can coconut milk"],
    ["1 tbsp olive oil", "1 tbsp extra virgin olive oil"],
    ["500 g chicken", "500 g boneless chicken"],
    ["1 cup rice", "1 cup cooked rice"],
    ["200 г ориз", "200 г сварен ориз"],
    ["200 г боб", "1 консерва боб"],
    ["200 г боб", "200 г зелен боб"],
    ["200 г грах", "200 г замразен грах"],
    ["200 г ягоди", "100 г сладко от ягоди"],
    ["200 г царевица", "1 буркан царевица"],
    ["3 яйца", "3 жълтъка"],
    ["3 яйца", "6 пъдпъдъчи яйца"],
    ["200 г сирене", "200 г козе сирене"],
    ["200 г сирене", "200 г синьо сирене"],
    ["200 г сирене", "200 г топено сирене"],
    ["100 г шоколад", "100 г черен шоколад"],
    ["200 мл сметана", "200 мл заквасена сметана"],
    ["200 мл сметана", "200 мл сладкарска сметана"],
    ["1 куб мая", "7 г суха мая"],
    ["1 ч.л. какао", "100 г какаово масло"],
    ["10 г мента", "1 чай от мента"],
    ["500 мл бульон", "1 кубче бульон"],
    ["100 г тиква", "100 г тиквички"],
    ["1 тиква", "2 тиквички"],
    ["1 краставица", "3 краставички"],
    ["1 чушка", "1 люта чушка"],
    ["2 чушки", "2 печени чушки"],
    ["1 кг картофи", "1 кг сладки картофи"],
    ["1 кг картофи", "1 кг пресни картофи"],
    ["1 кг картофи", "1 кг обелени картофи"],
    ["100 мл вино", "100 мл бяло вино"],
    ["100 мл оцет", "100 мл балсамов оцет"],
    ["1 рак", "50 мл ракия"],
    ["100 г маслини", "100 мл масло"],
    ["100 г нахут", "100 г нахутено брашно"],
    ["1 ябълка", "100 мл ябълков оцет"],
    ["200 г риба", "200 г риба тон"],
    ["100 г паста", "100 г паста за зъби"],
    ["1 пакет чай", "1 студен чай"],
    ["100 г мед", "1 ч.л. мед и масло"],
    ["1 глава целина", "1 корен целина"],
    ["2 листа желатин", "1 пакет желатин"],
    ["100 г ядки", "100 г сурови ядки"],
    ["100 г кокос", "100 г кокосови стърготини"],
    ["1 банан", "100 г бананов чипс"],
  ])("%s | %s", (a, b) => {
    expect(merged(a, b)).toHaveLength(2);
  });

  test.each([
    ["200 г сирене", "150 г сирене за мазане"],
    ["200 г сирене", "150 г сирене за намазване"],
    ["200 г крема сирене", "200 г крема сирене за мазане"],
    ["200 мл сметана", "200 мл сметана за готвене"],
    ["200 мл сметана", "200 мл сметана за разбиване"],
    ["200 мл сметана за готвене", "200 мл сметана за разбиване"],
    ["200 мл сметана", "200 мл сметана за мазане"],
    ["200 г маргарин", "200 г маргарин за мазане"],
    ["200 г сирене с масло", "200 г сирене с масло за мазане"],
    ["100 мл вино", "100 мл вино за готвене"],
    ["100 г шоколад", "100 г шоколад за глазура"],
    ["100 г шоколад", "100 г шоколад за печене"],
    ["100 г пудра захар", "50 г пудра захар за глазура"],
    ["1 кг картофи", "1 кг картофи за печене"],
    ["4 яйца", "2 яйца за варене"],
    ["400 г кисело мляко", "400 г отцедено кисело мляко"],
    ["200 г извара", "200 г отцедена извара"],
    ["200 мл сметана", "200 мл разбита сметана"],
    ["200 г сирене", "200 г меко сирене"],
    ["200 г сирене", "200 г разтопено сирене"],
    ["200 г кашкавал", "200 г зрял кашкавал"],
    ["20 г мая", "20 г пресована мая"],
  ])("sold for a use or in another form: %s | %s", (a, b) => {
    expect(merged(a, b)).toHaveLength(2);
  });

  test("an egg for the crust is still an egg", () => {
    expect(merged("2 яйца", "1 яйце за мазане")).toEqual(["3 яйца"]);
    expect(merged("100 мл олио", "50 мл олио за готвене")).toEqual(["150 мл олио"]);
  });

  test("what you do to it at home doesn't make it another product", () => {
    const apart = [
      ["2 домата", "3 едри домата"],
      ["2 домата", "2 домата, нарязани на едро"],
      ["1 глава лук", "1 голяма глава лук, нарязана на ситно"],
      ["1 глава лук", "1 глава лук (ситно нарязан)"],
      ["50 г масло", "50 г разтопено масло"],
      ["3 яйца", "2 яйца, разбити"],
      ["1 връзка магданоз", "½ връзка пресен магданоз"],
      ["200 г сирене", "100 г сирене, натрошено"],
      ["200 г сирене", "100 г настъргано сирене"],
      ["2 картофа", "3 картофа, обелени и нарязани на ситни кубчета"],
      ["500 мл вода", "200 мл топла вода"],
      ["2 моркова", "1 голям морков"],
      ["1 ч.л. сол", "сол на вкус"],
      ["1 стрък целина", "2 стръка целина"],
      ["2 tomatoes", "1 large tomato, chopped"],
      ["2 cloves garlic", "1 clove garlic, minced"],
      ["500 г брашно", "2 с.л. брашно за поръсване"],
      ["1 консерва боб", "1 консерва боб, отцеден"],
      ["2 домата", "3 зрели домата"],
      ["2 скилидки чесън", "1 скилидка пресован чесън"],
      ["1 яйце", "1 яйце за намазване"],
      ["2 яйца", "1 яйце за мазане"],
      ["2 жълтъка", "1 жълтък за мазане"],
      ["100 г масло", "20 г масло за мазане"],
      ["100 г краве масло", "20 г краве масло за намазване"],
      ["100 мл зехтин", "2 с.л. зехтин за мазане"],
      ["100 мл олио", "2 с.л. олио за готвене"],
      ["100 мл зехтин", "50 мл зехтин за готвене"],
    ].filter((lines) => merged(...lines).length > 1);
    expect(apart).toEqual([]);
  });

  test("how it's used doesn't make it another product", () => {
    expect(productKey("20 г масло за намазване")).toBe(productKey("масло"));
    expect(productKey("2 с.л. брашно за поръсване")).toBe(productKey("500 г брашно"));
    expect(productKey("масло за тавата")).toBe(productKey("масло"));
  });
});

test("one row is shown exactly as written, and rows keep their order", () => {
  expect(merged("  2 големи домата, на кубчета ")).toEqual(["2 големи домата, на кубчета"]);
  const rows = [
    { id: 1, ingredient: "2 яйца" },
    { id: 2, ingredient: "хляб" },
    { id: 3, ingredient: "1 яйце" },
  ];
  expect(mergeLines(rows).map((l) => [l.text, l.rows.map((r) => r.id)])).toEqual([
    ["3 яйца", [1, 3]],
    ["хляб", [2]],
  ]);
});

test("a line for another number of people", () => {
  const scaled = (line: string, scale: number) => scaleLine(line, parseAmounts(line), scale);
  expect(scaled("4 яйца", 1.5)).toBe("6 яйца");
  expect(scaled("500 г брашно", 1.5)).toBe("750 г брашно");
  expect(scaled("1 голям домат", 3)).toBe("3 големи домата");
  expect(scaled("сол на вкус", 3)).toBe("сол на вкус");
  expect(scaled("  2 яйца ", 1)).toBe("  2 яйца ");
});

describe("a pack in a line for more people is counted as a pack", () => {
  const scaled = (line: string, scale: number) => scaleLine(line, parseAmounts(line), scale);
  test.each([
    ["1 кофичка сметана", 2, "2 кофички сметана"],
    ["½ кофичка кисело мляко", 3, "1½ кофички кисело мляко"],
    ["1 и 1/2 кофичка сметана", 2, "3 кофички сметана"],
    ["1½ кофички сметана", 2, "3 кофички сметана"],
    ["1½ плика суха мая", 2, "3 плика суха мая"],
    ["1 дл мляко", 2, "2 дл мляко"],
    ["1 дл прясно мляко 3,6%", 2, "2 дл прясно мляко 3,6%"],
    ["1 опаковка бутер тесто", 2, "2 опаковки бутер тесто"],
    ["1 голяма опаковка бутер тесто", 2, "2 големи опаковки бутер тесто"],
    ["1 опаковка бутер тесто (500 г)", 2, "2 опаковки бутер тесто (500 г)"],
    ["1 плик суха мая", 2, "2 плика суха мая"],
    ["½ плика суха мая", 4, "2 плика суха мая"],
    ["1 пликче суха мая", 3, "3 пликчета суха мая"],
    ["1 парченце джинджифил", 2, "2 парченца джинджифил"],
    ["1 bag frozen peas", 2, "2 bags frozen peas"],
    ["1 box pasta", 2, "2 boxes pasta"],
    // Things that are counted, not packed
    ["1 червен лук", 2, "2 бр. червен лук"],
    ["1 домат", 2, "2 домата"],
    ["1 и 1/2 ч.ч. брашно", 2, "3 ч.ч. брашно"],
    ["1 000 г брашно", 1.5, "1,5 кг брашно"],
    ["1 000 000 г", 2, "2 000 000 г"],
  ])("%s × %s", (line, scale, expected) => {
    expect(scaled(line, scale)).toBe(expected);
  });

  test("the AI's own forms are kept", () => {
    const ai = (line: string, text: string, one: string, other: string) =>
      scaleLine(line, [{ text, value: 1, unit: one, one, other, split: "half" }], 2);
    expect(ai("1 кофичка сметана", "1 кофичка", "кофичка", "кофички")).toBe("2 кофички сметана");
    expect(ai("1 плик суха мая", "1 плик", "плик", "плика")).toBe("2 плика суха мая");
    expect(ai("1 червен лук", "1 червен лук", "червен лук", "червени лука")).toBe("2 червени лука");
  });
});

test("numbers with a space, a word or a percentage add up", () => {
  expect(merged("1 000 г брашно", "500 г брашно")).toEqual(["1,5 кг брашно"]);
  expect(merged("1\u00a0000 г брашно", "500 г брашно")).toEqual(["1,5 кг брашно"]);
  expect(merged("1 000 г брашно", "1 000 г брашно")).toEqual(["2 кг брашно"]);
  expect(merged("1 и 1/2 кофичка сметана", "1 кофичка сметана")).toEqual(["2½ кофички сметана"]);
  expect(merged("1 и 1/2 ч.ч. брашно", "1 ч.ч. брашно")).toEqual(["2½ ч.ч. брашно"]);
  expect(merged("една и половина ч.ч. брашно", "1 ч.ч. брашно")).toEqual(["2½ ч.ч. брашно"]);
  expect(merged("1 л прясно мляко 3,6%", "500 мл прясно мляко 3,6%")).toEqual(["1,5 л прясно мляко 3,6%"]);
  expect(merged("1 кофичка сметана", "1 кофичка сметана")).toEqual(["2 кофички сметана"]);
  expect(merged("200 г сметана", "1 кофичка сметана", "1 кофичка сметана")).toEqual(["200 г сметана + 2 кофички"]);
});

test.each(["1 400 г", "1 500 г", "2 500 г", "2 200 г", "500 - 1 500 г", "1 ч.ч. (1 200 г)"])("%s may be a count and a size, so it's never summed", (amount) => {
  const lines = [`${amount} кисело мляко`, "400 г кисело мляко"];
  expect(merged(...lines)).toEqual(lines);
});

// --- The plan --------------------------------------------------------------------

const TUESDAY = "2026-12-22";

test("planned weekdays become the next such date, today included", () => {
  expect(weekdayOf(TUESDAY)).toBe(1);
  expect(nextDate("Tuesday", TUESDAY)).toBe("2026-12-22");
  expect(nextDate("Sunday", TUESDAY)).toBe("2026-12-27");
  expect(nextDate("Monday", TUESDAY)).toBe("2026-12-28");
  expect(nextDate("Friday", "2026-12-31")).toBe("2027-01-01");
});

const omelette = (day: string): PlannedMeal => ({ day, recipeId: "omelette", ingredients: ["3 яйца", "50 г сирене"] });
const cake = (day: string): PlannedMeal => ({ day, recipeId: "cake", ingredients: ["2 яйца", "200 г брашно", "  "] });

/** Applies the changes the way convex/shoppingList.ts does. */
let nextId = 0;
function apply(rows: ListRow[], meals: PlannedMeal[], today = TUESDAY): ListRow[] {
  const { add, remove } = planChanges(meals, rows, today);
  return [
    ...rows.filter((row) => !remove.includes(row)),
    ...add.map((row) => ({ ...row, _id: `new${nextId++}`, isChecked: false })),
  ];
}
const shown = (rows: ListRow[]) => mergeLines(rows.filter((r) => !r.isChecked)).map((l) => l.text);
const tick = (rows: ListRow[], text: string) =>
  rows.map((row) => (row.ingredient === text ? { ...row, isChecked: true } : row));

describe("shopping for the plan", () => {
  test("adds every meal's lines once and sums them", () => {
    const list = apply([], [omelette("Tuesday"), cake("Friday")]);
    expect(list).toHaveLength(4);
    expect(shown(list)).toEqual(["5 яйца", "50 г сирене", "200 г брашно"]);
  });

  test("adding again changes nothing, and keeps the same rows", () => {
    const meals = [omelette("Tuesday"), cake("Friday")];
    const once = apply([], meals);
    const { add, remove, keep } = planChanges(meals, once, TUESDAY);
    expect([add, remove]).toEqual([[], []]);
    expect(keep).toHaveLength(4);
    expect(apply(apply(once, meals), meals)).toEqual(once);
  });

  test("a changed plan replaces its own rows", () => {
    const list = apply([], [omelette("Tuesday"), cake("Friday")]);
    expect(shown(apply(list, [cake("Friday")]))).toEqual(["2 яйца", "200 г брашно"]);
    expect(apply(list, [])).toEqual([]);
  });

  test("the same recipe twice counts twice", () => {
    expect(shown(apply([], [omelette("Tuesday"), omelette("Thursday")]))).toEqual(["6 яйца", "100 г сирене"]);
  });

  test("typed rows and rows added from a recipe are never touched", () => {
    const own: ListRow[] = [
      { _id: "typed", ingredient: "2 яйца", isChecked: false },
      { _id: "recipe", ingredient: "3 яйца", isChecked: false, recipeId: "omelette" },
    ];
    const list = apply(own, [omelette("Tuesday")]);
    expect(list.slice(0, 2)).toEqual(own);
    expect(shown(list)[0]).toBe("8 яйца");
    expect(apply(list, [])).toEqual(own);
  });

  test("ticked rows stay ticked and aren't bought again", () => {
    const meals = [omelette("Tuesday"), cake("Friday")];
    const list = tick(apply([], meals), "3 яйца");
    const again = planChanges(meals, list, TUESDAY);
    expect(again.add).toEqual([]);
    expect(again.remove).toEqual([]);
    expect(again.bought.map((r) => r.ingredient)).toEqual(["3 яйца"]);
    // Not even when the plan is emptied
    expect(apply(list, []).map((r) => r.ingredient)).toEqual(["3 яйца"]);
  });

  test("moving a meal after buying for it buys nothing twice", () => {
    const list = tick(apply([], [omelette("Wednesday")]), "3 яйца");
    const moved = apply(list, [omelette("Thursday")]);
    expect(shown(moved)).toEqual(["50 г сирене"]);
    // but a second helping does need its own eggs
    expect(shown(apply(list, [omelette("Wednesday"), omelette("Thursday")]))).toEqual(["100 г сирене", "3 яйца"]);
  });

  test("what was bought for a meal that has passed doesn't cover next week's", () => {
    const bought = tick(apply([], [omelette("Tuesday")]), "3 яйца");
    expect(shown(apply(bought, [omelette("Tuesday")], "2026-12-23"))).toContain("3 яйца");
  });

  test("the preview sums, and says what is on the list already", () => {
    const rows: ListRow[] = [
      { _id: "a", ingredient: "1 яйце", isChecked: false },
      { _id: "b", ingredient: "сирене", isChecked: true },
    ];
    const { products } = previewPlan([omelette("Tuesday"), cake("Friday")], rows, TUESDAY);
    expect(products).toEqual([
      { text: "5 яйца", onList: "1 яйце", spare: null },
      { text: "50 г сирене", onList: null, spare: null },
      { text: "200 г брашно", onList: null, spare: null },
    ]);
  });

  describe("what was bought and taken off the list", () => {
    const meals = [omelette("Wednesday"), cake("Friday")];
    const eggs: PlanRow = { ingredient: "3 яйца", recipeId: "omelette", planDate: "2026-12-23" };

    test("isn't bought again, but is offered", () => {
      const { products, had, add } = previewPlan(meals, [], TUESDAY, { remembered: [eggs] });
      expect(products.map((p) => p.text)).toEqual(["50 г сирене", "2 яйца", "200 г брашно"]);
      expect(had).toEqual([{ key: lineKey("яйца"), text: "3 яйца" }]);
      expect(add).not.toContainEqual(eggs);
    });

    test("is added when they ask for it, and stays offered", () => {
      const again = new Set([lineKey("3 яйца")]);
      const { products, had, add } = previewPlan(meals, [], TUESDAY, { remembered: [eggs], again });
      expect(products[0].text).toBe("5 яйца");
      expect(had).toHaveLength(1);
      // Once on the list, going round again changes nothing
      const rows = add.map((row, i) => ({ ...row, _id: `${i}`, isChecked: false }));
      const second = planChanges(meals, rows, TUESDAY, { remembered: [eggs] });
      expect([second.add, second.remove]).toEqual([[], []]);
    });

    test("counts until its meal has passed", () => {
      const { add } = planChanges(meals, [], "2026-12-24", { remembered: [eggs] });
      expect(add.map((row) => row.ingredient)).toContain("3 яйца");
    });

    test("is mentioned when the meal is now for more people", () => {
      const { products, had } = previewPlan([{ ...omelette("Wednesday"), ingredients: ["6 яйца"] }], [], TUESDAY, {
        remembered: [eggs],
      });
      expect(products).toEqual([{ text: "6 яйца", onList: null, spare: "3 яйца" }]);
      expect(had).toEqual([]);
    });
  });
});
