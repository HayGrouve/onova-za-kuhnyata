import { describe, expect, test } from "vitest";
import {
  mergeLines,
  nextDate,
  planChanges,
  previewPlan,
  productKey,
  weekdayOf,
  type ListRow,
  type PlannedMeal,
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
    [["2 домата", "1 консерва домати (400 г)"], "2 домата + 1 консерва (400 г)"],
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
      { text: "5 яйца", onList: "1 яйце" },
      { text: "50 г сирене", onList: null },
      { text: "200 г брашно", onList: null },
    ]);
  });
});
