/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test, vi, beforeEach, afterEach } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const USER = { subject: "user_a", name: "A", tokenIdentifier: "test|user_a" };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

async function setup() {
  const t = convexTest(schema, modules);
  const user = t.withIdentity(USER);
  const recipeId = await user.mutation(api.recipes.create, {
    title: "Soup",
    description: "Warm soup",
    ingredients: ["water"],
    steps: ["Boil"],
    storageId: "",
  });
  return { t, user, recipeId };
}

test("meals can only be planned into slots the planner shows", async () => {
  const { user, recipeId } = await setup();
  await expect(
    user.mutation(api.mealPlans.add, { date: "Funday", mealType: "dinner", recipeId })
  ).rejects.toThrow("Няма такова място в плана.");
  await expect(
    user.mutation(api.mealPlans.add, { date: "Monday", mealType: "brunch", recipeId })
  ).rejects.toThrow("Няма такова място в плана.");

  const id = await user.mutation(api.mealPlans.add, { date: "Monday", mealType: "Dinner", recipeId });
  await expect(
    user.mutation(api.mealPlans.move, { id, date: "2026-01-01", mealType: "dinner" })
  ).rejects.toThrow("Няма такова място в плана.");

  const week = await user.query(api.mealPlans.getWeek, {});
  expect(week.map((m) => [m.date, m.mealType])).toEqual([["Monday", "dinner"]]);
});

test("Shop week adds every planned meal's ingredients, beyond one client batch", async () => {
  const { t, user, recipeId } = await setup();
  expect(await user.mutation(api.shoppingList.addPlannedWeek, {})).toEqual([]);

  const other = t.withIdentity({ subject: "user_b", name: "B", tokenIdentifier: "test|user_b" });
  const big = await other.mutation(api.recipes.create, {
    title: "Feast",
    description: "",
    ingredients: Array.from({ length: 60 }, (_, i) => `item ${i}`),
    steps: ["Cook"],
    storageId: "",
    isPublic: true,
  });
  for (const date of ["Monday", "Tuesday", "Wednesday", "Thursday"]) {
    await user.mutation(api.mealPlans.add, { date, mealType: "dinner", recipeId: big });
  }
  await user.mutation(api.mealPlans.add, { date: "Friday", mealType: "lunch", recipeId });
  const ids = await user.mutation(api.shoppingList.addPlannedWeek, {});
  expect(ids).toHaveLength(4 * 60 + 1);

  // Tapping again adds nothing (it used to double the list)
  expect(await user.mutation(api.shoppingList.addPlannedWeek, {})).toEqual([]);
  expect(await user.query(api.shoppingList.list, {})).toHaveLength(4 * 60 + 1);

  // Once private, another user's recipe is no longer shopped for
  await other.mutation(api.recipes.update, {
    id: big,
    title: "Feast",
    description: "",
    ingredients: ["secret"],
    steps: ["Cook"],
    isPublic: false,
  });
  await user.mutation(api.shoppingList.clearAll, {});
  const after = await user.mutation(api.shoppingList.addPlannedWeek, {});
  expect(after).toHaveLength(1);
  const items = await user.query(api.shoppingList.list, {});
  expect(items.map((i) => i.ingredient)).toEqual(["water"]);
});

test("auto-fill and AI suggestions respect the meal cap and never double-book a slot", async () => {
  const { t, user, recipeId } = await setup();
  // 99 meals, all in Monday dinner, leaves 20 empty slots but room for 1
  await t.run(async (ctx) => {
    for (let i = 0; i < 99; i++) {
      await ctx.db.insert("mealPlans", { userId: USER.subject, date: "Monday", mealType: "dinner", recipeId });
    }
  });
  const result = await user.mutation(api.mealPlans.autoGenerate, {});
  expect(result.count).toBe(1);
  const full = await user.mutation(api.mealPlans.autoGenerate, {});
  expect(full.count).toBe(0);

  const t2 = (await setup());
  const inserted = await t2.t.mutation(internal.ai.insertGeneratedMeals, {
    userId: USER.subject,
    newMeals: [
      { date: "Tuesday", mealType: "lunch", recipeId: t2.recipeId },
      { date: "Tuesday", mealType: "lunch", recipeId: t2.recipeId },
      { date: "Wednesday", mealType: "dinner", recipeId: t2.recipeId },
    ],
  });
  expect(inserted).toBe(2);
});

test("AI suggestions are mapped by recipe id, never by title", async () => {
  const { t, recipeId } = await setup();
  const title = (await t.run((ctx) => ctx.db.get(recipeId)))!.title;
  const inserted = await t.mutation(internal.ai.insertGeneratedMeals, {
    userId: USER.subject,
    newMeals: [
      { date: "Monday", mealType: "dinner", recipeId: title },
      { date: "Tuesday", mealType: "Dinner", recipeId: "not-an-id" },
      { date: "Friday", mealType: "Lunch", recipeId },
    ],
  });
  expect(inserted).toBe(1);
  const plans = await t.run((ctx) => ctx.db.query("mealPlans").collect());
  expect(plans.map((p) => [p.date, p.mealType, p.recipeId])).toEqual([["Friday", "lunch", recipeId]]);
});

test("a meal keeps for how many people it's planned", async () => {
  const { t, user, recipeId } = await setup();
  const stew = await user.mutation(api.recipes.create, {
    title: "Яхния", description: "", ingredients: ["1 кг картофи"], steps: ["Свари."], storageId: "", servings: 6,
  });
  const add = (id: typeof stew, servings?: number) =>
    user.mutation(api.mealPlans.add, { date: "Monday", mealType: "dinner", recipeId: id, servings });
  for (const wrong of [0, -1, 2.5, 101, NaN]) await expect(add(stew, wrong)).rejects.toThrow("от 1 до 100 души");
  const meal = await add(stew, 9);
  await add(stew);
  // A recipe that doesn't say how many it feeds has nothing to scale by
  await add(recipeId, 9);
  const servings = async () => (await user.query(api.mealPlans.getWeek, {})).map((entry) => entry.servings);
  expect(await servings()).toEqual([9, undefined, undefined]);

  // Moving keeps it
  await user.mutation(api.mealPlans.move, { id: meal, date: "Friday", mealType: "lunch" });
  expect((await t.run((ctx) => ctx.db.get(meal)))?.servings).toBe(9);
});
