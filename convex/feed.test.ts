/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const ME = { subject: "user_me", name: "Аз", tokenIdentifier: "test|user_me" };

/** With Convex's real limits. */
const setup = () => convexTest({ schema, modules, transactionLimits: true });
type Test = ReturnType<typeof setup>;

const ordinary = {
  title: "Обикновена",
  description: "",
  ingredients: ["2 домата", "200 г сирене", "1 глава лук"],
  steps: Array.from({ length: 6 }, () => "Нарежи и разбъркай. ".repeat(10)),
  storageId: "",
  isPublic: true,
};
/** As long as a recipe may be. */
const large = {
  ...ordinary,
  title: "Огромна",
  ingredients: Array.from({ length: 100 }, () => `2 домата ${"я".repeat(290)}`),
  steps: Array.from({ length: 100 }, () => "я".repeat(2000)),
};

async function insert(t: Test, count: number, recipe: Omit<typeof ordinary, "isPublic"> & { isPublic?: boolean; tags?: string[]; searchText?: string }, userId: (i: number) => string) {
  const batch = recipe.steps.length === 100 ? 10 : 250;
  for (let from = 0; from < count; from += batch) {
    await t.run(async (ctx) => {
      for (let i = from; i < Math.min(count, from + batch); i++) {
        await ctx.db.insert("recipes", { ...recipe, title: `${recipe.title} ${i}`, userId: userId(i) });
      }
    });
  }
}
const mark = async (t: Test) => {
  await t.mutation(internal.recipes.markLargeRecipes, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
};
const kinds = (rows: { title: string }[]) => new Set(rows.map(({ title }) => title.split(" ")[0]));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a catalogue of recipes of all sizes", () => {
  test("product search and the plan have the ordinary ones too", async () => {
    const t = setup();
    await insert(t, 300, ordinary, (i) => `user_${i % 30}`);
    await insert(t, 60, large, (i) => `big_${i % 4}`);
    const me = t.withIdentity(ME);
    const search = () => me.query(api.recipes.searchByIngredients, { ingredients: ["домати"] });

    // It works before the backfill too
    expect((await search()).length).toBeGreaterThan(0);
    await me.mutation(api.mealPlans.autoGenerate, {});
    await me.mutation(api.mealPlans.clearAll, {});

    await mark(t);
    expect(await search()).toHaveLength(100);
    expect(kinds(await search())).toEqual(new Set(["Огромна", "Обикновена"]));
    const { recipes } = await t.query(internal.ai.getMealPlannerData, { userId: ME.subject });
    expect(recipes).toHaveLength(100);
    expect(kinds(recipes)).toContain("Обикновена");
    expect(await me.mutation(api.mealPlans.autoGenerate, {})).toMatchObject({ count: 21 });
  }, 60_000);

  test("browsing with a filter", async () => {
    const t = setup();
    await insert(t, 1, { ...ordinary, title: "Търсена", tags: ["Keto"] }, () => "user_a");
    await insert(t, 50, large, () => "user_big");

    const titles: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 10; i++) {
      const page: { page: { title: string }[]; isDone: boolean; continueCursor: string } = await t.query(api.recipes.list, {
        tags: ["Keto"],
        paginationOpts: { numItems: 24, cursor },
      });
      titles.push(...page.page.map((r) => r.title));
      if (page.isDone) break;
      cursor = page.continueCursor;
    }
    expect(titles).toEqual(["Търсена 0"]);
  }, 60_000);

  test("a profile", async () => {
    const t = setup();
    await insert(t, 50, large, () => "user_big");
    const profile = await t.query(api.recipes.listPublic, { userId: "user_big" });
    expect(profile[0].title).toBe("Огромна 49");
    expect(profile.length).toBeGreaterThan(15);
  }, 60_000);

  test("your own recipes are always among them", async () => {
    const t = setup();
    await insert(t, 1, { ...ordinary, title: "Моя", isPublic: false }, () => ME.subject);
    await insert(t, 1100, ordinary, (i) => `user_${i % 100}`);
    const { recipes } = await t.run(async (ctx) => {
      const { recipesToChooseFrom } = await import("./feed");
      return { recipes: await recipesToChooseFrom(ctx, ME.subject) };
    });
    expect(recipes).toHaveLength(1000);
    expect(recipes.map((r) => r.title)).toContain("Моя 0");
    // Newest first, each once
    expect(recipes[0].title).toBe("Обикновена 1099");
    expect(new Set(recipes.map((r) => r._id)).size).toBe(1000);
  }, 60_000);
});

describe("a fair share for every author", () => {
  const authorsOf = async (t: Test) => {
    const { recipesToChooseFrom } = await import("./feed");
    const rows = await t.run((ctx) => recipesToChooseFrom(ctx, ME.subject));
    const count = (prefix: string) => rows.filter((r) => r.userId.startsWith(prefix)).length;
    return { others: count("other"), one: count("single"), mine: count(ME.subject), rows };
  };
  /** Just under what counts as large. */
  const middling = { ...ordinary, title: "Средна", steps: Array.from({ length: 5 }, () => "я".repeat(1900)) };

  for (const [when, first] of [["older", true], ["newer", false]] as const) {
    for (const people of [1, 20]) {
      test(`large recipes, ${when} ones by ${people}`, async () => {
        const t = setup();
        const others = () => insert(t, 20, large, (i) => `other_${i % people}`);
        if (first) await others();
        await insert(t, 5, large, () => "single");
        if (!first) await others();
        // Whether or not the backfill has run
        expect((await authorsOf(t)).others).toBeGreaterThanOrEqual(10);
        await mark(t);
        expect((await authorsOf(t)).others).toBeGreaterThanOrEqual(10);
      }, 60_000);

      test(`recipes of different sizes, ${when} ones by ${people}`, async () => {
        const t = setup();
        const others = () => insert(t, 200, ordinary, (i) => `other_${i % people}`);
        if (first) await others();
        await insert(t, 480, middling, () => "single");
        if (!first) await others();
        const { others: found, one } = await authorsOf(t);
        expect(found).toBe(200);
        // What the others leave isn't wasted
        expect(one).toBeGreaterThan(200);

        // All of them match equally well, and the search shows a hundred
        const shown = await t.withIdentity(ME).query(api.recipes.searchByIngredients, { ingredients: ["домати"] });
        expect(shown.filter((r) => r.userId.startsWith("other")).length).toBeGreaterThanOrEqual(people === 1 ? 50 : 95);
      }, 60_000);
    }
  }

  test("ordinary, large and your own ones together", async () => {
    const t = setup();
    await insert(t, 6, large, () => ME.subject);
    await insert(t, 1000, ordinary, (i) => `other_${i % 40}`);
    await insert(t, 40, { ...large, title: "Огромна" }, (i) => `single_${i % 8}`);
    await mark(t);
    const { others, one, mine } = await authorsOf(t);
    expect(mine).toBeGreaterThan(3);
    expect(others).toBeGreaterThan(900);
    expect(one).toBeGreaterThanOrEqual(8);
  }, 60_000);

  test("each recipe comes once, and only public ones of other people", async () => {
    const t = setup();
    await insert(t, 30, ordinary, (i) => `other_${i % 4}`);
    await insert(t, 5, { ...ordinary, title: "Тайна", isPublic: false }, () => "single");
    await insert(t, 5, ordinary, () => ME.subject);
    await insert(t, 3, large, () => ME.subject);
    await mark(t);
    const { others, one, mine, rows } = await authorsOf(t);
    expect({ others, one, mine }).toEqual({ others: 30, one: 0, mine: 8 });
    expect(new Set(rows.map((r) => r._id)).size).toBe(rows.length);
    expect(rows.map((r) => r._creationTime)).toEqual(rows.map((r) => r._creationTime).sort((a, b) => b - a));
  }, 60_000);
});

describe("isLarge", () => {
  const flag = (t: Test, id: string) =>
    t.run(async (ctx) => (await ctx.db.get(ctx.db.normalizeId("recipes", id)!))?.isLarge ?? false);

  test("follows the recipe through saves", async () => {
    const t = setup();
    const me = t.withIdentity(ME);
    const id = await me.mutation(api.recipes.create, large);
    expect(await flag(t, id)).toBe(true);
    expect(await me.query(api.recipes.get, { id })).not.toHaveProperty("isLarge", true);
    await me.mutation(api.recipes.update, { id, ...ordinary, storageId: undefined });
    expect(await flag(t, id)).toBe(false);
    await me.mutation(api.recipes.update, { id, ...large, storageId: undefined });
    expect(await flag(t, id)).toBe(true);
  });

  test("counts what tagging adds", async () => {
    const t = setup();
    const long = { ...ordinary, ingredients: Array.from({ length: 100 }, (_, i) => `${i} домати`) };
    const id = await t.withIdentity(ME).mutation(api.recipes.create, long);
    expect(await flag(t, id)).toBe(false);
    const tag = (keys: string[]) =>
      t.mutation(internal.ai.saveIngredientAnalysis, {
        recipeId: id,
        ingredients: long.ingredients,
        ingredientKeys: long.ingredients.map(() => keys),
        ingredientAmounts: long.ingredients.map(() => null),
      });
    await tag(Array.from({ length: 10 }, () => "tomato, fresh and ripe"));
    expect(await flag(t, id)).toBe(true);
    await tag(["tomato"]);
    expect(await flag(t, id)).toBe(false);
  });

  test("the backfill marks old recipes, can stop halfway, and changes nothing the second time", async () => {
    const t = setup();
    await insert(t, 12, large, () => "user_big");
    await insert(t, 5, ordinary, () => "user_a");
    const marked = () =>
      t.run(async (ctx) => {
        const rows = await ctx.db.query("recipes").withIndex("by_isPublic_isLarge_userId", (q) => q.eq("isPublic", true).eq("isLarge", true)).collect();
        return rows.map((r) => r.title);
      });

    const first = await t.mutation(internal.recipes.markLargeRecipes, {});
    expect(first.next).not.toBeNull();
    expect((await marked()).length).toBe(first.changed);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await marked()).toEqual(Array.from({ length: 12 }, (_, i) => `Огромна ${i}`));

    vi.mocked(console.log).mockClear();
    await mark(t);
    expect(vi.mocked(console.log).mock.lastCall?.[0]).toBe("markLargeRecipes: checked 17, changed 0, done");
  }, 20_000);
});

describe("search", () => {
  test("finds your private recipe behind any number of your public ones", async () => {
    const t = setup();
    const me = t.withIdentity(ME);
    const searchText = "баница";
    await t.run(async (ctx) => {
      for (let i = 0; i < 25; i++) {
        await ctx.db.insert("recipes", { ...ordinary, title: `Баница ${i}`, userId: ME.subject, searchText });
      }
      await ctx.db.insert("recipes", { ...ordinary, title: "Тайна", userId: ME.subject, isPublic: false, searchText });
      // From before `isPublic` existed
      await ctx.db.insert("recipes", { ...ordinary, title: "Стара", userId: ME.subject, isPublic: undefined, searchText });
      await ctx.db.insert("recipes", { ...ordinary, title: "Чужда тайна", userId: "user_other", isPublic: false, searchText });
    });
    const { page } = await me.query(api.recipes.list, { search: "баница", paginationOpts: { numItems: 24, cursor: null } });
    expect(page.slice(0, 2).map((r) => r.title)).toEqual(["Тайна", "Стара"]);
    expect(page.map((r) => r.title)).not.toContain("Чужда тайна");
    const signedOut = await t.query(api.recipes.list, { search: "баница", paginationOpts: { numItems: 24, cursor: null } });
    expect(signedOut.page.every((r) => r.title.startsWith("Баница"))).toBe(true);
  });

  /** All pages of a search, the way the app asks for them. */
  async function allPages(t: Pick<Test, "query">, args: { difficulty?: string; myRecipesOnly?: boolean } = {}, numItems = 24) {
    const titles: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 60; i++) {
      const page: { page: { title: string }[]; isDone: boolean; continueCursor: string } = await t.query(api.recipes.list, {
        search: "баница", ...args, paginationOpts: { numItems, cursor },
      });
      titles.push(...page.page.map((r) => r.title));
      if (page.isDone) return titles;
      // A page asked for again with its end, as the app does once there is a next one
      const again: typeof page = await t.query(api.recipes.list, {
        search: "баница", ...args, paginationOpts: { numItems, cursor, endCursor: page.continueCursor },
      });
      expect(again.page.map((r) => r.title)).toEqual(page.page.map((r) => r.title));
      expect(again.isDone).toBe(false);
      cursor = page.continueCursor;
    }
    throw new Error("never done");
  }

  test("reaches all of your private recipes, however many, and then the public ones", async () => {
    const t = setup();
    const me = t.withIdentity(ME);
    const found = { ...ordinary, searchText: "баница" };
    await insert(t, 83, { ...found, title: "Тайна", isPublic: false }, () => ME.subject);
    await insert(t, 60, { ...found, title: "Стара", isPublic: undefined }, () => ME.subject);
    await insert(t, 30, { ...found, title: "Обща" }, (i) => (i % 2 ? ME.subject : "user_other"));
    await insert(t, 5, { ...found, title: "Чужда", isPublic: false }, () => "user_other");

    const titles = await allPages(me);
    expect(new Set(titles).size).toBe(titles.length);
    const count = (kind: string) => titles.filter((title) => title.startsWith(kind)).length;
    expect([count("Тайна"), count("Стара"), count("Обща"), count("Чужда")]).toEqual([83, 60, 30, 0]);
    expect(titles.slice(-30).every((title) => title.startsWith("Обща"))).toBe(true);
    // Signed out, the same addresses lead to nothing private
    for (const cursor of ["private:0:", "older:0:"]) {
      expect(await t.query(api.recipes.list, { search: "баница", paginationOpts: { numItems: 24, cursor } })).toMatchObject({ page: [] });
    }
  }, 60_000);

  test("a few private ones and many from before", async () => {
    const t = setup();
    const found = { ...ordinary, searchText: "баница" };
    await insert(t, 5, { ...found, title: "Тайна", isPublic: false }, () => ME.subject);
    await insert(t, 60, { ...found, title: "Стара", isPublic: undefined }, () => ME.subject);
    await insert(t, 3, { ...found, title: "Обща" }, () => "user_other");
    for (const numItems of [8, 24, 100]) {
      const titles = await allPages(t.withIdentity(ME), {}, numItems);
      expect([titles.length, new Set(titles).size], String(numItems)).toEqual([68, 68]);
    }
  }, 60_000);

  test("long private recipes too", async () => {
    const t = setup();
    await insert(t, 40, { ...large, title: "Тайна", isPublic: false, searchText: "баница" }, () => ME.subject);
    expect(await allPages(t.withIdentity(ME))).toHaveLength(40);
  }, 60_000);

  test("recipes as long as they can be, by name and among the favourites", async () => {
    const t = setup();
    const me = t.withIdentity(ME);
    // Three bytes a character, and all that tagging may add
    const word = "ⴰ".repeat(40);
    const amount = { text: "1", value: 1, unit: word, one: word, other: word };
    const longest = {
      ...ordinary,
      description: "ⴰ".repeat(2000),
      ingredients: Array.from({ length: 100 }, () => "ⴰ".repeat(300)),
      steps: Array.from({ length: 100 }, () => "ⴰ".repeat(2000)),
      ingredientKeys: Array.from({ length: 100 }, () => Array.from({ length: 5 }, () => word)),
      ingredientAmounts: Array.from({ length: 100 }, () => Array.from({ length: 4 }, () => amount)),
      searchText: "баница",
    };
    await insert(t, 40, { ...longest, title: "Обща" }, () => "user_other");
    await insert(t, 3, { ...longest, title: "Тайна", isPublic: false }, () => ME.subject);
    expect(await allPages(me)).toHaveLength(43);
    expect(await allPages(t)).toHaveLength(40);
    await insert(t, 60, { ...ordinary, title: "Стара", isPublic: undefined, searchText: "баница" }, () => ME.subject);
    expect(await allPages(me)).toHaveLength(103);

    await t.run(async (ctx) => {
      const recipes = ctx.db.query("recipes").withIndex("by_isPublic", (q) => q.eq("isPublic", true));
      let count = 0;
      for await (const { _id } of recipes) {
        await ctx.db.insert("favorites", { userId: ME.subject, recipeId: _id });
        if (++count === 15) return;
      }
    });
    const first = await me.query(api.recipes.list, { favoritesOnly: true, paginationOpts: { numItems: 24, cursor: null } });
    expect(first).toMatchObject({ page: { length: 12 }, isDone: false });
  }, 60_000);
});
