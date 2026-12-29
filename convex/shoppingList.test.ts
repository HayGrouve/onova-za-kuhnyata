/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { lineKey, mergeLines } from "../lib/shopping-lines";
import schema from "./schema";
import { MAX_BATCH, MAX_ITEM_LENGTH, MAX_LIST_ITEMS } from "./shoppingList";

const modules = import.meta.glob("./**/*.ts");
const USER = { subject: "user_a", name: "A", tokenIdentifier: "test|user_a" };

test("items are trimmed and must be non-empty and reasonably short", async () => {
  const user = convexTest(schema, modules).withIdentity(USER);
  await expect(user.mutation(api.shoppingList.add, { ingredient: "   " })).rejects.toThrow();
  await expect(
    user.mutation(api.shoppingList.add, { ingredient: "x".repeat(MAX_ITEM_LENGTH + 1) })
  ).rejects.toThrow();
  await user.mutation(api.shoppingList.add, { ingredient: "  2 eggs  " });
  expect((await user.query(api.shoppingList.list, {})).map((i) => i.ingredient)).toEqual(["2 eggs"]);
});

test("batches and whole lists are capped so the list stays readable and clearable", async () => {
  const t = convexTest(schema, modules);
  const user = t.withIdentity(USER);
  await expect(
    user.mutation(api.shoppingList.addBatch, { ingredients: Array(MAX_BATCH + 1).fill("egg") })
  ).rejects.toThrow();

  await t.run(async (ctx) => {
    for (let i = 0; i < MAX_LIST_ITEMS; i++) {
      await ctx.db.insert("shoppingList", { userId: USER.subject, ingredient: "egg", isChecked: false });
    }
  });
  await expect(user.mutation(api.shoppingList.add, { ingredient: "milk" })).rejects.toThrow(/пълен/);
  await user.mutation(api.shoppingList.clearAll, {});
  expect(await user.query(api.shoppingList.list, {})).toHaveLength(0);
});

test("checking items sets their state, so repeated or stale requests don't undo each other", async () => {
  const t = convexTest(schema, modules);
  const user = t.withIdentity(USER);
  const ids = await user.mutation(api.shoppingList.addBatch, { ingredients: ["milk", "milk"] });

  await user.mutation(api.shoppingList.toggleBatch, { ids, isChecked: true });
  await user.mutation(api.shoppingList.toggleBatch, { ids, isChecked: true });
  let items = await user.query(api.shoppingList.list, {});
  expect(items.map((i) => i.isChecked)).toEqual([true, true]);

  await user.mutation(api.shoppingList.toggleBatch, { ids, isChecked: false });
  items = await user.query(api.shoppingList.list, {});
  expect(items.map((i) => i.isChecked)).toEqual([false, false]);

  // Older clients omit isChecked and get a flip
  await user.mutation(api.shoppingList.toggleBatch, { ids: [ids[0]] });
  items = await user.query(api.shoppingList.list, {});
  expect(items.map((i) => i.isChecked)).toEqual([true, false]);
});

test("undoing Organize brings back merged items only, not ones deleted afterwards", async () => {
  const t = convexTest(schema, modules);
  const user = t.withIdentity(USER);
  const [kept, merged, other] = await user.mutation(api.shoppingList.addBatch, {
    ingredients: ["1 egg", "2 eggs", "lemon"],
  });
  // What organize returns: "2 eggs" merged into "1 egg"; "lemon" kept
  const snapshot = [
    { id: kept, item: { ingredient: "1 egg", isChecked: false, mergedAway: false } },
    { id: merged, item: { ingredient: "2 eggs", isChecked: false, mergedAway: true } },
    { id: other, item: { ingredient: "lemon", isChecked: false, mergedAway: false, category: "x".repeat(500) } },
  ];
  await user.mutation(api.shoppingList.remove, { id: merged });
  await user.mutation(api.shoppingList.remove, { id: other }); // the user deletes "lemon" after organizing

  await user.mutation(api.ai.restoreShoppingListItems, { items: snapshot });
  const items = await user.query(api.shoppingList.list, {});
  expect(items.map((i) => i.ingredient).sort()).toEqual(["1 egg", "2 eggs"]);

  // Category sizes are capped like everywhere else
  await user.mutation(api.ai.restoreShoppingListItems, {
    items: [{ id: kept, item: { ingredient: "1 egg", isChecked: false, category: "y".repeat(500) } }],
  });
  const egg = (await user.query(api.shoppingList.list, {})).find((i) => i._id === kept);
  expect(egg?.category?.length).toBe(50);
});

// --- Shopping for the plan ---------------------------------------------------

async function planned() {
  const t = convexTest(schema, modules);
  const user = t.withIdentity(USER);
  const recipe = (title: string, ingredients: string[]) =>
    user.mutation(api.recipes.create, { title, description: "", ingredients, steps: ["Сготви."], storageId: "" });
  const omelette = await recipe("Омлет", ["3 яйца", "50 г сирене"]);
  const cake = await recipe("Кекс", ["2 яйца", "200 г брашно"]);
  const meals = {
    omelette: await user.mutation(api.mealPlans.add, { date: "Monday", mealType: "breakfast", recipeId: omelette }),
    cake: await user.mutation(api.mealPlans.add, { date: "Friday", mealType: "dinner", recipeId: cake }),
  };
  const today = new Date().toISOString().slice(0, 10);
  const shop = (...mealIds: Id<"mealPlans">[]) => user.mutation(api.shoppingList.shopForPlan, { mealIds, today });
  const list = async () =>
    (await user.query(api.shoppingList.list, {})).map((i) => `${i.isChecked ? "x " : ""}${i.ingredient}`).sort();
  return { t, user, omelette, cake, meals, shop, list };
}

describe("shopping for the plan", () => {
  test("adds the chosen meals, and running it again replaces only its own unticked rows", async () => {
    const { user, meals, omelette, shop, list } = await planned();
    await user.mutation(api.shoppingList.add, { ingredient: "2 яйца" });
    await user.mutation(api.shoppingList.addBatch, { ingredients: ["3 яйца"], recipeId: omelette });
    const own = ["2 яйца", "3 яйца"];

    expect(await shop(meals.omelette, meals.cake)).toMatchObject({ kept: 0, bought: 0, replaced: [] });
    expect(await list()).toEqual([...own, "2 яйца", "200 г брашно", "3 яйца", "50 г сирене"].sort());
    // One product, one number: 2 + 3 typed or from a recipe, 5 for the plan
    expect(await user.query(api.shoppingList.getBadgeCount, {})).toBe(3);

    const before = await user.query(api.shoppingList.list, {});
    expect(await shop(meals.omelette, meals.cake)).toMatchObject({ added: [], kept: 4, replaced: [] });
    expect(await user.query(api.shoppingList.list, {})).toEqual(before);

    // The flour is bought; the omelette is no longer wanted
    const flour = before.find((i) => i.ingredient === "200 г брашно")!._id;
    await user.mutation(api.shoppingList.toggleBatch, { ids: [flour], isChecked: true });
    const third = await shop(meals.cake);
    expect(third).toMatchObject({ added: [], kept: 1, bought: 1 });
    expect(await list()).toEqual([...own, "2 яйца", "x 200 г брашно"].sort());

    await user.mutation(api.shoppingList.undoPlan, { added: third.added, replaced: third.replaced });
    expect(await list()).toEqual([...own, "2 яйца", "3 яйца", "50 г сирене", "x 200 г брашно"].sort());
  });

  test("other people's meals and lists are out of reach", async () => {
    const { t, user, meals, shop } = await planned();
    const other = t.withIdentity({ subject: "user_b", tokenIdentifier: "test|user_b" });
    const today = new Date().toISOString().slice(0, 10);
    expect(await other.query(api.shoppingList.plannedMeals, {})).toEqual({ meals: [], complete: true, bought: [] });
    const theirs = await other.mutation(api.shoppingList.shopForPlan, { mealIds: [meals.cake], today });
    expect(theirs.added).toEqual([]);
    const { added } = await shop(meals.cake);
    await other.mutation(api.shoppingList.undoPlan, { added, replaced: [] });
    expect(await user.query(api.shoppingList.list, {})).toHaveLength(2);
  });

  test("what was bought isn't asked for again once it's cleared off the list", async () => {
    const { user, meals, cake, shop, list } = await planned();
    const all = [meals.omelette, meals.cake];
    const today = new Date().toISOString().slice(0, 10);
    await shop(...all);
    const rows = await user.query(api.shoppingList.listWithDetails, {});
    const flour = rows.find((i) => i.ingredient === "200 г брашно")!;
    await user.mutation(api.shoppingList.toggleBatch, { ids: [flour._id], isChecked: true });
    // "Махни отметнатите" on the page goes through sync
    await user.mutation(api.shoppingList.sync, {
      changes: [{ kind: "remove", items: [flour._id], at: Date.now() }],
    });
    const without = ["2 яйца", "3 яйца", "50 г сирене"];
    expect(await list()).toEqual(without);

    expect(await shop(...all)).toMatchObject({ added: [], kept: 3, bought: 1 });
    expect(await list()).toEqual(without);
    const { bought } = await user.query(api.shoppingList.plannedMeals, {});
    expect(bought).toEqual([{ ingredient: "200 г брашно", recipeId: cake, planDate: flour.planDate }]);

    // Asked for by name, it's added
    const again = [lineKey("200 г брашно")];
    const { added } = await user.mutation(api.shoppingList.shopForPlan, { mealIds: all, today, again });
    expect(added).toHaveLength(1);
    expect(await list()).toEqual([...without, "200 г брашно"].sort());
  });

  test("undoing the clean-up takes the bought line back from memory", async () => {
    const { user, meals, shop } = await planned();
    await shop(meals.cake);
    const [row] = await user.query(api.shoppingList.listWithDetails, {});
    await user.mutation(api.shoppingList.toggleBatch, { ids: [row._id], isChecked: true });
    await user.mutation(api.shoppingList.clearChecked, {});
    expect((await user.query(api.shoppingList.plannedMeals, {})).bought).toHaveLength(1);
    const { ingredient, recipeId, planDate } = row;
    await user.mutation(api.shoppingList.sync, {
      changes: [{ kind: "add", clientId: "undo", ingredient, recipeId, planDate, isChecked: true, at: Date.now() }],
    });
    // Remembered once, by the list; twice would cover two meals
    expect((await user.query(api.shoppingList.plannedMeals, {})).bought).toEqual([]);
    expect(await shop(meals.cake)).toMatchObject({ added: [], bought: 1 });
  });

  test("a meal for another number of people is shopped for that many", async () => {
    const t = convexTest(schema, modules);
    const user = t.withIdentity(USER);
    const recipeId = await user.mutation(api.recipes.create, {
      title: "Кекс", description: "", ingredients: ["4 яйца", "300 г брашно", "сол на вкус"], steps: ["Изпечи."],
      storageId: "", servings: 6,
    });
    const today = new Date().toISOString().slice(0, 10);
    const id = await user.mutation(api.mealPlans.add, { date: "Friday", mealType: "dinner", recipeId, servings: 9 });
    const { meals } = await user.query(api.shoppingList.plannedMeals, {});
    expect(meals).toMatchObject([{ servings: 9, ingredients: ["6 яйца", "450 г брашно", "сол на вкус"] }]);
    await user.mutation(api.shoppingList.shopForPlan, { mealIds: [id], today });
    expect((await user.query(api.shoppingList.list, {})).map((i) => i.ingredient)).toEqual(meals[0].ingredients);
  });

  test("a meal of a recipe without servings is shopped for as many times as planned", async () => {
    const t = convexTest(schema, modules);
    const user = t.withIdentity(USER);
    const recipeId = await user.mutation(api.recipes.create, {
      title: "Питка", description: "", ingredients: ["500 г брашно"], steps: ["Изпечи."], storageId: "",
    });
    const slot = { date: "Friday", mealType: "dinner", recipeId };
    await expect(user.mutation(api.mealPlans.add, { ...slot, scale: 1.7 })).rejects.toThrow("Избери ½×");
    await user.mutation(api.mealPlans.add, { ...slot, scale: 2 });
    expect(await user.query(api.mealPlans.getWeek, {})).toMatchObject([{ scale: 2 }]);
    expect((await user.query(api.shoppingList.plannedMeals, {})).meals).toMatchObject([
      { scale: 2, ingredients: ["1 кг брашно"] },
    ]);
  });

  test("a made-up date falls back to the server's", async () => {
    const { user, meals } = await planned();
    await user.mutation(api.shoppingList.shopForPlan, { mealIds: [meals.cake], today: "1999-01-01" });
    for (const row of await user.query(api.shoppingList.list, {})) {
      expect(Math.abs(Date.parse(row.planDate!) - Date.now())).toBeLessThan(9 * 24 * 60 * 60 * 1000);
    }
  });

  test("a full list refuses the plan and keeps every row it had", async () => {
    const { t, user, meals, shop } = await planned();
    await shop(meals.omelette);
    await t.run(async (ctx) => {
      for (let i = 0; i < MAX_LIST_ITEMS - 2; i++) {
        await ctx.db.insert("shoppingList", { userId: USER.subject, ingredient: `item ${i}`, isChecked: false });
      }
    });
    await expect(shop(meals.omelette, meals.cake)).rejects.toThrow(/пълен/);
    expect(await user.query(api.shoppingList.list, {})).toHaveLength(MAX_LIST_ITEMS);
  });
});

// --- Changes from a device that was offline -------------------------------------

describe("sync", () => {
  const add = (clientId: string, ingredient: string, at = Date.now()) => ({ kind: "add" as const, clientId, ingredient, at });

  test("sending the same changes twice adds and ticks once", async () => {
    const user = convexTest(schema, modules).withIdentity(USER);
    const changes = [
      add("a", "2 домата"),
      add("b", "хляб"),
      { kind: "check" as const, items: ["a"], isChecked: true, at: Date.now() },
      { kind: "remove" as const, items: ["b"], at: Date.now() },
      add("c", "мляко"),
    ];
    expect(await user.mutation(api.shoppingList.sync, { changes })).toEqual({ refused: [] });
    await user.mutation(api.shoppingList.sync, { changes: [changes[0], changes[2], changes[4]] });
    const items = await user.query(api.shoppingList.listWithDetails, {});
    expect(items.map((i) => [i.ingredient, i.isChecked, i.category])).toEqual([
      ["2 домата", true, "Produce"],
      ["мляко", false, "Dairy"],
    ]);
  });

  test("the later tick wins, and what another device deleted stays deleted", async () => {
    const user = convexTest(schema, modules).withIdentity(USER);
    const [milk, bread] = await user.mutation(api.shoppingList.addBatch, { ingredients: ["мляко", "хляб"] });
    const offline = Date.now() - 60_000; // made a minute ago, without a connection
    await user.mutation(api.shoppingList.toggleBatch, { ids: [milk], isChecked: true });
    await user.mutation(api.shoppingList.remove, { id: bread });
    await user.mutation(api.shoppingList.sync, {
      changes: [
        { kind: "check", items: [milk, bread], isChecked: false, at: offline },
        { kind: "remove", items: [bread], at: offline },
      ],
    });
    expect((await user.query(api.shoppingList.list, {})).map((i) => [i.ingredient, i.isChecked])).toEqual([["мляко", true]]);
    // A clock running ahead counts as now, so it can't block later ticks
    await user.mutation(api.shoppingList.sync, {
      changes: [{ kind: "check", items: [milk], isChecked: false, at: Date.now() + 10 ** 9 }],
    });
    await user.mutation(api.shoppingList.toggleBatch, { ids: [milk], isChecked: true });
    expect((await user.query(api.shoppingList.list, {}))[0].checkedAt).toBeLessThanOrEqual(Date.now());
  });

  test("a tick counts from when it was made, also when it changes nothing", async () => {
    const user = convexTest(schema, modules).withIdentity(USER);
    const [milk] = await user.mutation(api.shoppingList.addBatch, { ingredients: ["мляко"] });
    const check = (isChecked: boolean, at: number) =>
      user.mutation(api.shoppingList.sync, { changes: [{ kind: "check", items: [milk], isChecked, at }] });
    const now = Date.now();
    await check(true, now - 60_000); // the laptop
    await check(true, now - 10_000); // the phone, ticked already
    await check(false, now - 30_000); // the tablet, back online, from before the phone
    expect((await user.query(api.shoppingList.list, {}))[0]).toMatchObject({ isChecked: true, checkedAt: now - 10_000 });
    // Sent again after a lost answer, nothing changes
    await check(true, now - 10_000);
    await check(false, now - 5_000);
    expect((await user.query(api.shoppingList.list, {}))[0].isChecked).toBe(false);
  });

  test("an item deleted elsewhere doesn't come back when its lost answer is retried", async () => {
    const t = convexTest(schema, modules);
    const user = t.withIdentity(USER);
    const change = add("a", "2 домата");
    await user.mutation(api.shoppingList.sync, { changes: [change] }); // the phone never hears back
    const [row] = await user.query(api.shoppingList.list, {});
    await user.mutation(api.shoppingList.remove, { id: row._id }); // on the laptop
    expect(await user.mutation(api.shoppingList.sync, { changes: [change] })).toEqual({ refused: [] });
    expect(await user.query(api.shoppingList.list, {})).toEqual([]);

    // Every other way of deleting remembers it too
    for (const [clientId, clear] of [
      ["b", (id: Id<"shoppingList">) => user.mutation(api.shoppingList.removeBatch, { ids: [id] })],
      ["c", () => user.mutation(api.shoppingList.clearAll, {})],
      ["d", (id: Id<"shoppingList">) =>
        user.mutation(api.shoppingList.sync, { changes: [{ kind: "remove", items: [id], at: Date.now() }] })],
    ] as const) {
      await user.mutation(api.shoppingList.sync, { changes: [add(clientId, "хляб")] });
      await clear((await user.query(api.shoppingList.list, {}))[0]._id);
      await user.mutation(api.shoppingList.sync, { changes: [add(clientId, "хляб")] });
      expect(await user.query(api.shoppingList.list, {})).toEqual([]);
    }

    // Someone else's device id is no concern of theirs
    const other = t.withIdentity({ subject: "user_b", tokenIdentifier: "test|user_b" });
    await other.mutation(api.shoppingList.sync, { changes: [change] });
    expect(await other.query(api.shoppingList.list, {})).toHaveLength(1);
  });

  test("one refused item doesn't hold up the others", async () => {
    const user = convexTest(schema, modules).withIdentity(USER);
    const result = await user.mutation(api.shoppingList.sync, {
      changes: [add("a", "x".repeat(MAX_ITEM_LENGTH + 1)), add("b", "хляб")],
    });
    expect(result.refused).toEqual([{ index: 0, reason: expect.stringContaining("най-много") }]);
    expect((await user.query(api.shoppingList.list, {})).map((i) => i.ingredient)).toEqual(["хляб"]);
  });

  test("reaches only your own items", async () => {
    const t = convexTest(schema, modules);
    const user = t.withIdentity(USER);
    const other = t.withIdentity({ subject: "user_b", tokenIdentifier: "test|user_b" });
    const [id] = await user.mutation(api.shoppingList.addBatch, { ingredients: ["мляко"] });
    await user.mutation(api.shoppingList.sync, { changes: [add("same-id", "сол")] });
    await other.mutation(api.shoppingList.sync, {
      changes: [
        { kind: "check", items: [id, "same-id"], isChecked: true, at: Date.now() },
        { kind: "remove", items: [id, "same-id"], at: Date.now() },
        add("same-id", "захар"),
      ],
    });
    expect((await user.query(api.shoppingList.list, {})).map((i) => i.isChecked)).toEqual([false, false]);
    expect(await other.query(api.shoppingList.list, {})).toHaveLength(1);
    await expect(t.mutation(api.shoppingList.sync, { changes: [] })).rejects.toThrow("Влез");
  });
});

test("a full list is still summed quickly enough for every page's badge", async () => {
  const rows = Array.from({ length: MAX_LIST_ITEMS }, (_, i) => ({ ingredient: `${i} г продукт номер ${i}, нарязан на ситно` }));
  const start = performance.now();
  mergeLines(rows);
  expect(performance.now() - start).toBeLessThan(500);
});
