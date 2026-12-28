/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test, vi, beforeEach, afterEach } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { tryOf } from "../lib/draft-id";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

const HOST = { subject: "user_host", name: "Host", tokenIdentifier: "test|user_host" };
const GUEST = { subject: "user_guest", name: "Guest", tokenIdentifier: "test|user_guest" };

const baseRecipe = {
  title: "Pancakes",
  description: "Fluffy weekend pancakes",
  ingredients: ["2 eggs", "200g flour"],
  steps: ["Mix", "Cook"],
  storageId: "",
  isPublic: true,
};

function setup() {
  const t = convexTest(schema, modules);
  return { t, host: t.withIdentity(HOST), guest: t.withIdentity(GUEST) };
}

async function storeFile(t: ReturnType<typeof convexTest>) {
  return await t.run((ctx) => ctx.storage.store(new Blob(["img"], { type: "image/png" })));
}

// recipes.create schedules background AI tagging; keep it from running
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("favorites never expose recipes the caller can't read", () => {
  test("a favorited recipe that becomes private disappears from the favorites list", async () => {
    const { host, guest } = setup();
    const id = await host.mutation(api.recipes.create, baseRecipe);
    await guest.mutation(api.recipes.toggleFavorite, { id });

    await host.mutation(api.recipes.update, { id, ...baseRecipe, storageId: undefined, isPublic: false });

    const favorites = await guest.query(api.recipes.list, {
      favoritesOnly: true,
      paginationOpts: { numItems: 20, cursor: null },
    });
    expect(favorites.page).toHaveLength(0);
  });

  test("another user's private recipe can't be favorited", async () => {
    const { host, guest } = setup();
    const id = await host.mutation(api.recipes.create, { ...baseRecipe, isPublic: false });
    await expect(guest.mutation(api.recipes.toggleFavorite, { id })).rejects.toThrow();
  });

  test("an existing favorite can still be removed after the recipe goes private", async () => {
    const { t, host, guest } = setup();
    const id = await host.mutation(api.recipes.create, baseRecipe);
    await guest.mutation(api.recipes.toggleFavorite, { id });
    await host.mutation(api.recipes.update, { id, ...baseRecipe, storageId: undefined, isPublic: false });

    await guest.mutation(api.recipes.toggleFavorite, { id });
    const rows = await t.run((ctx) => ctx.db.query("favorites").collect());
    expect(rows).toHaveLength(0);
  });
});

describe("recipe images belong to one recipe", () => {
  test("can't create a recipe with another recipe's image", async () => {
    const { t, host, guest } = setup();
    const storageId = await storeFile(t);
    await host.mutation(api.recipes.create, { ...baseRecipe, storageId });

    await expect(
      guest.mutation(api.recipes.create, { ...baseRecipe, storageId })
    ).rejects.toThrow();
  });

  test("can't point an existing recipe at another recipe's image", async () => {
    const { t, host, guest } = setup();
    const storageId = await storeFile(t);
    await host.mutation(api.recipes.create, { ...baseRecipe, storageId });
    const mine = await guest.mutation(api.recipes.create, baseRecipe);

    await expect(
      guest.mutation(api.recipes.update, { id: mine, ...baseRecipe, storageId })
    ).rejects.toThrow();
  });

  test("deleting your recipe never deletes someone else's image", async () => {
    const { t, host, guest } = setup();
    const storageId = await storeFile(t);
    const hostRecipe = await host.mutation(api.recipes.create, { ...baseRecipe, storageId });
    // Simulate a row that already shares the image (e.g. created before the check existed)
    const guestRecipe = await t.run((ctx) =>
      ctx.db.insert("recipes", { ...baseRecipe, storageId, userId: GUEST.subject })
    );

    await guest.mutation(api.recipes.remove, { id: guestRecipe });

    const recipe = await host.query(api.recipes.get, { id: hostRecipe });
    expect(recipe?.imageUrl).not.toBeNull();
  });

  test("replacing an image deletes the old file", async () => {
    const { t, host } = setup();
    const oldImage = await storeFile(t);
    const newImage = await storeFile(t);
    const id = await host.mutation(api.recipes.create, { ...baseRecipe, storageId: oldImage });

    await host.mutation(api.recipes.update, { id, ...baseRecipe, storageId: newImage });

    const oldFileExists = await t.run(async (ctx) => (await ctx.storage.get(oldImage)) !== null);
    expect(oldFileExists).toBe(false);
  });
});

describe("deleting a recipe cleans up references to it", () => {
  test("favorites, meal plans and shopping-list links are removed", async () => {
    const { t, host, guest } = setup();
    const id = await host.mutation(api.recipes.create, baseRecipe);
    await guest.mutation(api.recipes.toggleFavorite, { id });
    await guest.mutation(api.mealPlans.add, { date: "Monday", mealType: "dinner", recipeId: id });
    await guest.mutation(api.shoppingList.addBatch, { ingredients: ["2 eggs"], recipeId: id });

    await host.mutation(api.recipes.remove, { id });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const state = await t.run(async (ctx) => ({
      favorites: await ctx.db.query("favorites").collect(),
      plans: await ctx.db.query("mealPlans").collect(),
      items: await ctx.db.query("shoppingList").collect(),
    }));
    expect(state.favorites).toHaveLength(0);
    expect(state.plans).toHaveLength(0);
    // The ingredient stays on the list; it just no longer links to the recipe
    expect(state.items).toHaveLength(1);
    expect(state.items[0].recipeId).toBeUndefined();
  });
});

describe("deleting a heavily referenced recipe", () => {
  test("cleanup is batched, so many references can't block the delete", async () => {
    const { t, host } = setup();
    const id = await host.mutation(api.recipes.create, baseRecipe);
    // More rows than one cleanup batch, spread over several users
    await t.run(async (ctx) => {
      for (let i = 0; i < 450; i++) {
        await ctx.db.insert("shoppingList", {
          userId: `user_${i % 5}`, ingredient: "egg", isChecked: false, recipeId: id,
        });
      }
    });

    await host.mutation(api.recipes.remove, { id });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const linked = await t.run(async (ctx) =>
      (await ctx.db.query("shoppingList").collect()).filter((i) => i.recipeId !== undefined)
    );
    expect(linked).toHaveLength(0);
  });
});

describe("recipe lookups by URL id", () => {
  test("malformed or foreign-table ids read as not found instead of throwing", async () => {
    const { t, host } = setup();
    const userRow = await t.run((ctx) =>
      ctx.db.insert("users", { name: "x" })
    );
    for (const id of ["abc", "", userRow]) {
      expect(await host.query(api.recipes.get, { id })).toBeNull();
      expect(await host.query(api.recipes.getPublic, { id })).toBeNull();
    }
  });
});

describe("signed-out visitors", () => {
  test("favorites and my-recipes filters return nothing instead of every public recipe", async () => {
    const { t, host } = setup();
    await host.mutation(api.recipes.create, baseRecipe);
    const paginationOpts = { numItems: 20, cursor: null };
    const favorites = await t.query(api.recipes.list, { favoritesOnly: true, paginationOpts });
    const mine = await t.query(api.recipes.list, { myRecipesOnly: true, paginationOpts });
    expect(favorites.page).toHaveLength(0);
    expect(mine.page).toHaveLength(0);
    // The unfiltered list still shows public recipes
    expect((await t.query(api.recipes.list, { paginationOpts })).page).toHaveLength(1);
  });
});

describe("shopping list links", () => {
  test("items can't be linked to a recipe the user can't read", async () => {
    const { t, host, guest } = setup();
    const secret = await host.mutation(api.recipes.create, { ...baseRecipe, isPublic: false });
    await guest.mutation(api.shoppingList.add, { ingredient: "salt", recipeId: secret });
    await guest.mutation(api.shoppingList.addBatch, { ingredients: ["pepper"], recipeId: secret });
    const items = await t.run((ctx) => ctx.db.query("shoppingList").collect());
    expect(items.map((i) => i.recipeId)).toEqual([undefined, undefined]);
  });
});

describe("recipe feed and search", () => {
  const page = { numItems: 50, cursor: null };

  test("a signed-in search finds the caller's own private recipes", async () => {
    const { host, guest } = setup();
    await host.mutation(api.recipes.create, { ...baseRecipe, title: "Secret Shakshuka", isPublic: false });
    await host.mutation(api.recipes.create, { ...baseRecipe, title: "Public Shakshuka" });

    const mine = await host.query(api.recipes.list, { search: "shakshuka", paginationOpts: page });
    expect(mine.page.map((r) => r.title).sort()).toEqual(["Public Shakshuka", "Secret Shakshuka"]);

    const theirs = await guest.query(api.recipes.list, { search: "shakshuka", paginationOpts: page });
    expect(theirs.page.map((r) => r.title)).toEqual(["Public Shakshuka"]);
  });

  test("a Bulgarian tag label finds recipes with the English tag key", async () => {
    const { host, guest } = setup();
    const id = await host.mutation(api.recipes.create, { ...baseRecipe, title: "Oats", tags: ["Breakfast"] });
    await host.mutation(api.recipes.create, { ...baseRecipe, title: "Stew", tags: ["Dinner"] });

    const found = await guest.query(api.recipes.list, { search: "закуска", paginationOpts: page });
    expect(found.page.map((r) => r.title)).toEqual(["Oats"]);

    // Changing the tags rewrites what search finds
    await host.mutation(api.recipes.update, { id, ...baseRecipe, title: "Oats", storageId: undefined, tags: ["Snack"] });
    const after = await guest.query(api.recipes.list, { search: "закуска", paginationOpts: page });
    expect(after.page).toEqual([]);
    const stored = await host.query(api.recipes.get, { id });
    expect(stored?.tags).toEqual(["Snack"]);
  });

  test("the feed shows public recipes plus the caller's own, newest first, once each", async () => {
    const { host, guest } = setup();
    await host.mutation(api.recipes.create, { ...baseRecipe, title: "Host public 1" });
    await host.mutation(api.recipes.create, { ...baseRecipe, title: "Host private", isPublic: false });
    await guest.mutation(api.recipes.create, { ...baseRecipe, title: "Guest private", isPublic: false });
    await guest.mutation(api.recipes.create, { ...baseRecipe, title: "Guest public" });
    await host.mutation(api.recipes.create, { ...baseRecipe, title: "Host public 2" });

    const titles = async (who: typeof host, numItems: number) => {
      const seen: string[] = [];
      let cursor: string | null = null;
      for (;;) {
        const result: { page: { title: string }[]; isDone: boolean; continueCursor: string } =
          await who.query(api.recipes.list, { paginationOpts: { numItems, cursor } });
        seen.push(...result.page.map((r) => r.title));
        if (result.isDone) return seen;
        cursor = result.continueCursor;
      }
    };

    expect(await titles(host, 2)).toEqual(["Host public 2", "Guest public", "Host private", "Host public 1"]);
    expect(await titles(guest, 2)).toEqual(["Host public 2", "Guest public", "Guest private", "Host public 1"]);
  });

  test("signed-out visitors and filters only see matching public recipes", async () => {
    const { t, host } = setup();
    await host.mutation(api.recipes.create, { ...baseRecipe, title: "Quick", difficulty: "Easy", cookingTime: 10 });
    await host.mutation(api.recipes.create, { ...baseRecipe, title: "Slow", difficulty: "Hard", cookingTime: 240 });
    await host.mutation(api.recipes.create, { ...baseRecipe, title: "Hidden", isPublic: false });

    const all = await t.query(api.recipes.list, { paginationOpts: page });
    expect(all.page.map((r) => r.title).sort()).toEqual(["Quick", "Slow"]);
    const hard = await t.query(api.recipes.list, { difficulty: "Hard", paginationOpts: page });
    expect(hard.page.map((r) => r.title)).toEqual(["Slow"]);
    const quick = await host.query(api.recipes.list, { maxTime: 30, paginationOpts: page });
    // "Hidden" has no time, so it isn't promised to be quick
    expect(quick.page.map((r) => r.title)).toEqual(["Quick"]);
  });

  test("updating without isPublic or tags keeps them", async () => {
    const { host } = setup();
    const id = await host.mutation(api.recipes.create, { ...baseRecipe, tags: ["Dinner"] });
    const { isPublic: _isPublic, ...rest } = baseRecipe;
    await host.mutation(api.recipes.update, { id, ...rest, storageId: undefined });
    const recipe = await host.query(api.recipes.get, { id });
    expect(recipe?.isPublic).toBe(true);
    expect(recipe?.tags).toEqual(["Dinner"]);
  });
});

describe("photo import", () => {
  test("can't read another user's recipe photo", async () => {
    const { t, host, guest } = setup();
    const storageId = await storeFile(t);
    await host.mutation(api.recipes.create, { ...baseRecipe, storageId });
    await expect(guest.action(api.importRecipe.fromPhoto, { storageId })).rejects.toThrow(
      /Снимката не се качи/
    );
  });
});

describe("whole-catalogue reads", () => {
  test("pantry search works when the caller owns public and private recipes", async () => {
    const { host, guest } = setup();
    await host.mutation(api.recipes.create, { ...baseRecipe, title: "Host public eggs" });
    await host.mutation(api.recipes.create, { ...baseRecipe, title: "Host private eggs", isPublic: false });
    await guest.mutation(api.recipes.create, { ...baseRecipe, title: "Guest private eggs", isPublic: false });

    const pantry = await host.query(api.recipes.searchByIngredients, { ingredients: ["eggs"] });
    expect(pantry.map((r) => r.title).sort()).toEqual(["Host private eggs", "Host public eggs"]);
    const result = await host.mutation(api.mealPlans.autoGenerate, {});
    expect(result.count).toBeGreaterThan(0);
  });
});

describe("recipe text and author name", () => {
  test("titles and lines made only of invisible characters are rejected", async () => {
    const { host } = setup();
    await expect(
      host.mutation(api.recipes.create, { ...baseRecipe, title: "​​⁠" })
    ).rejects.toThrow(/заглавие/);
    await expect(
      host.mutation(api.recipes.create, { ...baseRecipe, ingredients: ["﻿"] })
    ).rejects.toThrow(/съставка/);
    // Emoji sequences use joiners and stay intact
    const id = await host.mutation(api.recipes.create, { ...baseRecipe, title: "Chef 👨‍🍳 soup" });
    expect((await host.query(api.recipes.get, { id }))?.title).toBe("Chef 👨‍🍳 soup");
  });

  test("renaming updates the author name stored on recipes, so search finds the new name", async () => {
    const t = convexTest(schema, modules);
    const before = t.withIdentity({ ...HOST, name: "Zorblax" });
    await before.mutation(api.users.store, {});
    await before.mutation(api.recipes.create, baseRecipe);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const after = t.withIdentity({ ...HOST, name: "Quuxwell" });
    await after.mutation(api.users.store, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const page = { numItems: 10, cursor: null };
    const found = await t.query(api.recipes.list, { search: "quuxwell", paginationOpts: page });
    expect(found.page.map((r) => r.title)).toEqual(["Pancakes"]);
    const stale = await t.query(api.recipes.list, { search: "zorblax", paginationOpts: page });
    expect(stale.page).toHaveLength(0);
  });

  test("a new profile without a name is Готвач, never named after the email, and no email is stored", async () => {
    const t = convexTest(schema, modules);
    const user = t.withIdentity({ subject: "user_x", tokenIdentifier: "test|user_x", email: "jane.doe@example.com" });
    await user.mutation(api.users.store, {});
    expect((await t.query(api.users.get, { userId: "user_x" }))?.name).toBe("Готвач");
    const row = await t.run((ctx) =>
      ctx.db.query("users").withIndex("by_userId", (q) => q.eq("userId", "user_x")).unique()
    );
    expect(row?.email).toBeUndefined();
  });

  test("a named profile keeps its name when a token has none", async () => {
    const t = convexTest(schema, modules);
    const named = t.withIdentity({ ...HOST, name: "Мария" });
    await named.mutation(api.users.store, {});
    await named.mutation(api.recipes.create, baseRecipe);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    for (const name of [undefined, "", "   "]) {
      await t.withIdentity({ ...HOST, name }).mutation(api.users.store, {});
      await t.finishAllScheduledFunctions(vi.runAllTimers);
    }

    expect((await t.query(api.users.get, { userId: HOST.subject }))?.name).toBe("Мария");
    const page = await t.query(api.recipes.list, { search: "мария", paginationOpts: { numItems: 10, cursor: null } });
    expect(page.page.map((r) => r.authorName)).toEqual(["Мария"]);
  });
});

describe("concurrent edits", () => {
  test("a save based on an outdated version is refused instead of overwriting", async () => {
    const { host } = setup();
    const id = await host.mutation(api.recipes.create, baseRecipe);
    const loaded = await host.query(api.recipes.get, { id });
    const version = loaded!.updatedAt ?? loaded!._creationTime;

    // Tab A saves first
    await host.mutation(api.recipes.update, { id, ...baseRecipe, storageId: undefined, title: "Tab A", baseVersion: version });
    // Tab B loaded the same version and saves later
    await expect(
      host.mutation(api.recipes.update, { id, ...baseRecipe, storageId: undefined, description: "Tab B edit", baseVersion: version })
    ).rejects.toThrow(/променена другаде/);
    expect((await host.query(api.recipes.get, { id }))?.title).toBe("Tab A");

    // Reloading picks up the new version, and saving works again
    const fresh = await host.query(api.recipes.get, { id });
    await host.mutation(api.recipes.update, {
      id, ...baseRecipe, storageId: undefined, title: "Tab A", description: "Tab B edit", baseVersion: fresh!.updatedAt,
    });
    expect((await host.query(api.recipes.get, { id }))?.description).toBe("Tab B edit");
  });
});

describe("recipes without a photo or description", () => {
  test("both can be left out, and a photo can be taken away later", async () => {
    const { t, host } = setup();
    const storageId = await storeFile(t);
    const id = await host.mutation(api.recipes.create, { ...baseRecipe, description: "", storageId });
    await host.mutation(api.recipes.update, { id, ...baseRecipe, description: "", storageId: "" });
    const recipe = await host.query(api.recipes.get, { id });
    expect(recipe).toMatchObject({ description: "", imageUrl: null });
    expect(await t.run(async (ctx) => (await ctx.storage.get(storageId)) === null)).toBe(true);
  });

  test("SVG and files without a type are refused as photos", async () => {
    const { t, host } = setup();
    const store = (blob: Blob) => t.run((ctx) => ctx.storage.store(blob));
    for (const blob of [new Blob(["<svg/>"], { type: "image/svg+xml" }), new Blob(["?"]), new Blob(["x"], { type: "text/html" })]) {
      const storageId = await store(blob);
      await expect(host.mutation(api.recipes.create, { ...baseRecipe, storageId })).rejects.toThrow(/JPG, PNG или WEBP/);
    }
  });
});

describe("servings and source", () => {
  test("are saved, kept by pages that don't know them, and cleared with null", async () => {
    const { host } = setup();
    const id = await host.mutation(api.recipes.create, {
      ...baseRecipe, servings: 4, sourceUrl: "https://example.bg/musaka#comments",
    });
    const read = async () => {
      const recipe = await host.query(api.recipes.get, { id });
      return [recipe?.servings, recipe?.sourceUrl];
    };
    expect(await read()).toEqual([4, "https://example.bg/musaka"]);
    await host.mutation(api.recipes.update, { id, ...baseRecipe, storageId: undefined });
    expect(await read()).toEqual([4, "https://example.bg/musaka"]);
    await host.mutation(api.recipes.update, { id, ...baseRecipe, storageId: undefined, servings: 6 });
    expect(await read()).toEqual([6, "https://example.bg/musaka"]);
    await host.mutation(api.recipes.update, { id, ...baseRecipe, storageId: undefined, servings: null, sourceUrl: null });
    expect(await read()).toEqual([undefined, undefined]);
  });

  test("impossible servings and unsafe links are refused", async () => {
    const { host } = setup();
    for (const servings of [0, 101, NaN]) {
      await expect(host.mutation(api.recipes.create, { ...baseRecipe, servings })).rejects.toThrow(/души/);
    }
    for (const sourceUrl of ["javascript:alert(1)", "example.bg", "ftp://example.bg/"]) {
      await expect(host.mutation(api.recipes.create, { ...baseRecipe, sourceUrl })).rejects.toThrow(/източника/);
    }
  });
});

describe("sending one draft more than once", () => {
  const count = (t: ReturnType<typeof setup>["t"]) => t.run(async (ctx) => (await ctx.db.query("recipes").collect()).length);

  test("makes one recipe", async () => {
    const { t, host, guest } = setup();
    const similar = await host.mutation(api.recipes.create, { ...baseRecipe, draftId: "draft-10" });
    const first = await host.mutation(api.recipes.create, { ...baseRecipe, draftId: "draft-1" });
    expect(first).not.toBe(similar);
    // The app names every try of a draft; pages from before that send the same name
    for (const draftId of ["draft-1", "draft-1~a", "draft-1~b"]) {
      expect(await host.mutation(api.recipes.create, { ...baseRecipe, title: ` ${baseRecipe.title} `, draftId })).toBe(first);
    }
    expect((await host.query(api.recipes.get, { id: first }))?.updatedAt).toBeUndefined();
    // Someone else's draft with the same id is their own
    const other = await guest.mutation(api.recipes.create, { ...baseRecipe, draftId: "draft-1" });
    expect(other).not.toBe(first);
    expect(await count(t)).toBe(3);
  });

  // The answer to the first save got lost, so the page still has the draft
  test.each([["the app", tryOf], ["a page from before", (draftId: string) => draftId]])(
    "never writes over a recipe that is there: %s",
    async (_, nameOfTry) => {
      const { t, host } = setup();
      const send = (title: string) => host.mutation(api.recipes.create, { ...baseRecipe, title, draftId: nameOfTry("draft-1") });
      const titleOf = async (id: Id<"recipes">) => (await host.query(api.recipes.get, { id }))?.title;
      const first = await send("Pancakes");

      // Not even one nobody touched since
      const second = await send("Waffles");
      expect(second).not.toBe(first);
      expect(await titleOf(first)).toBe("Pancakes");

      await host.mutation(api.recipes.update, { id: first, ...baseRecipe, storageId: undefined, title: "Pancakes, better" });
      const third = await send("Crepes");
      expect(await titleOf(first)).toBe("Pancakes, better");
      expect(await titleOf(second)).toBe("Waffles");
      expect(await titleOf(third)).toBe("Crepes");

      // The old words don't bring the old version back either
      await send("Pancakes");
      expect(await titleOf(first)).toBe("Pancakes, better");
      // And each of them sent again is still one recipe
      expect(await send("Crepes")).toBe(third);
      expect(await count(t)).toBe(4);
    }
  );

  test("a photo added again finds the same recipe, another photo makes another one", async () => {
    const { t, host } = setup();
    const photo = (content: string) => t.run((ctx) => ctx.storage.store(new Blob([content], { type: "image/png" })));
    const send = (storageId: string) => host.mutation(api.recipes.create, { ...baseRecipe, storageId, draftId: tryOf("draft-1") });
    const storedPhoto = (id: Id<"recipes">) => t.run(async (ctx) => (await ctx.db.get(id))?.storageId);
    const one = await photo("мусака");
    const first = await send(one);
    expect(await send("")).toBe(first);
    expect(await send(await photo("мусака"))).toBe(first);
    const second = await send(await photo("баница"));
    expect(second).not.toBe(first);
    expect(await storedPhoto(first)).toBe(one);
    // Also when the first one went without a photo
    const bare = await host.mutation(api.recipes.create, { ...baseRecipe, draftId: "draft-2" });
    expect(await host.mutation(api.recipes.create, { ...baseRecipe, storageId: await photo("мусака"), draftId: "draft-2" })).not.toBe(bare);
    expect(await storedPhoto(bare)).toBe("");
  });

  test("an import changed after a lost answer is a new recipe with the photo too", async () => {
    const { t, host } = setup();
    const { title, description, ingredients, steps } = baseRecipe;
    const imageStorageId = await t.run((ctx) => ctx.storage.store(new Blob(["x"], { type: "image/png" })));
    const send = (title: string) => host.action(api.importRecipe.save, {
      title, description, ingredients, steps, tags: [], isPublic: true, draftId: tryOf("import-1"), imageStorageId,
    });
    const first = await send(title);
    expect(await send(title)).toEqual(first);
    const second = await send("Waffles");
    expect(second).toMatchObject({ imageSaved: true });
    expect(second.recipeId).not.toBe(first.recipeId);
    const [a, b] = await t.run((ctx) => Promise.all([ctx.db.get(first.recipeId), ctx.db.get(second.recipeId)]));
    expect([a?.title, b?.title]).toEqual([title, "Waffles"]);
    expect(a?.storageId).toBe(imageStorageId);
    expect(b?.storageId).not.toBe(imageStorageId);
  });

  test("an import retry too, and the draft id stays private", async () => {
    const { t, host } = setup();
    const { title, description, ingredients, steps } = baseRecipe;
    const draft = { title, description, ingredients, steps, tags: [], isPublic: true, draftId: "import-1", servings: 2, sourceUrl: "https://example.bg/a" };
    const first = await host.action(api.importRecipe.save, draft);
    const again = await host.action(api.importRecipe.save, draft);
    expect(again.recipeId).toBe(first.recipeId);
    const shown = await t.query(api.recipes.getPublic, { id: first.recipeId });
    expect(shown).toMatchObject({ servings: 2, sourceUrl: "https://example.bg/a" });
    expect(shown?.draftId).toBeUndefined();
  });

  test("a bad source address doesn't stop an import", async () => {
    const { host } = setup();
    const { title, description, ingredients, steps } = baseRecipe;
    const { recipeId } = await host.action(api.importRecipe.save, {
      title, description, ingredients, steps, tags: [], isPublic: true, sourceUrl: "javascript:alert(1)",
    });
    expect((await host.query(api.recipes.get, { id: recipeId }))?.sourceUrl).toBeUndefined();
  });
});

describe("limits per person", () => {
  test("new recipes stop at a day's worth, and start again the next day", async () => {
    const { t, host, guest } = setup();
    await t.run((ctx) =>
      ctx.db.insert("rateLimits", { userId: HOST.subject, action: "newRecipes", lastCalledAt: Date.now(), count: 100 })
    );
    await expect(host.mutation(api.recipes.create, baseRecipe)).rejects.toThrow(/Продължи утре/);
    await guest.mutation(api.recipes.create, baseRecipe);
    vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
    await host.mutation(api.recipes.create, baseRecipe);
  });

  test("upload links stop too", async () => {
    const { t, host } = setup();
    await t.run((ctx) =>
      ctx.db.insert("rateLimits", { userId: HOST.subject, action: "uploads", lastCalledAt: Date.now(), count: 200 })
    );
    await expect(host.mutation(api.recipes.generateUploadUrl, {})).rejects.toThrow(/Продължи утре/);
  });

  test("one person's huge recipes don't push everyone else's out of product search", async () => {
    const { t, host, guest } = setup();
    await guest.mutation(api.recipes.create, { ...baseRecipe, title: "Small", ingredients: ["2 домата"] });
    await t.run(async (ctx) => {
      for (let i = 0; i < 19; i++) {
        await ctx.db.insert("recipes", {
          ...baseRecipe, title: `Huge ${i}`, userId: "user_spam", ingredients: ["2 домата"],
          steps: Array.from({ length: 100 }, () => "я".repeat(1200)),
        });
      }
    });
    const found = await host.query(api.recipes.searchByIngredients, { ingredients: ["домати"] });
    expect(found.map((r) => r.title)).toContain("Small");
  });
});

describe("lists", () => {
  const page = { numItems: 50, cursor: null };

  test("hold what a card shows and leave the recipe itself out", async () => {
    const { t, host } = setup();
    await host.mutation(api.recipes.create, { ...baseRecipe, tags: ["Dinner"] });
    const lists = [
      (await t.query(api.recipes.list, { paginationOpts: page })).page,
      (await t.query(api.recipes.list, { search: "pancakes", paginationOpts: page })).page,
      await t.query(api.recipes.listPublic, { userId: HOST.subject }),
    ];
    for (const [card] of lists) {
      expect(card).toMatchObject({ title: "Pancakes", tags: ["Dinner"], imageUrl: null, isFavorite: false });
      expect(Object.keys(card)).not.toEqual(expect.arrayContaining(["steps"]));
      for (const field of ["steps", "ingredients", "ingredientAmounts", "searchText", "draftId"]) {
        expect(card).not.toHaveProperty(field);
      }
    }
    // Deployed pages count the ingredients in product search
    const [match] = await host.query(api.recipes.searchByIngredients, { ingredients: ["eggs"] });
    expect(match).toMatchObject({ matchCount: 1, ingredients: baseRecipe.ingredients, missingIngredients: ["200g flour"] });
  });

  test("tags are filtered on the server, on every path", async () => {
    const { host } = setup();
    const both = await host.mutation(api.recipes.create, { ...baseRecipe, tags: ["Dinner", "Vegan"] });
    await host.mutation(api.recipes.create, { ...baseRecipe, tags: ["Dinner"] });
    await host.mutation(api.recipes.toggleFavorite, { id: both });
    for (const extra of [{}, { search: "pancakes" }, { favoritesOnly: true }, { myRecipesOnly: true }]) {
      const result = await host.query(api.recipes.list, { ...extra, tags: ["Dinner", "Vegan"], paginationOpts: page });
      expect(result.page.map((r) => r._id), JSON.stringify(extra)).toEqual([both]);
    }
  });

  test("a page the filters emptied says there is more", async () => {
    const { t, host } = setup();
    const wanted = await host.mutation(api.recipes.create, { ...baseRecipe, title: "Oldest", tags: ["Keto"] });
    await t.run(async (ctx) => {
      for (let i = 0; i < 60; i++) await ctx.db.insert("recipes", { ...baseRecipe, userId: "user_other" });
    });
    const first = await t.query(api.recipes.list, { tags: ["Keto"], paginationOpts: { numItems: 24, cursor: null } });
    expect(first.page).toEqual([]);
    expect(first.isDone).toBe(false);
    const second = await t.query(api.recipes.list, {
      tags: ["Keto"], paginationOpts: { numItems: 24, cursor: first.continueCursor },
    });
    expect(second.page.map((r) => r._id)).toEqual([wanted]);
  });

  test("another person's page cursor never shows their private recipes", async () => {
    const { host, guest } = setup();
    for (let i = 0; i < 3; i++) {
      await host.mutation(api.recipes.create, { ...baseRecipe, title: `Private ${i}`, isPublic: false });
      await host.mutation(api.recipes.create, { ...baseRecipe, title: `Public ${i}` });
    }
    const mine = await host.query(api.recipes.list, { paginationOpts: { numItems: 2, cursor: null } });
    const theirs = await guest.query(api.recipes.list, { paginationOpts: { numItems: 50, cursor: mine.continueCursor } });
    expect(theirs.page.length).toBeGreaterThan(0);
    expect(theirs.page.every((r) => r.title.startsWith("Public"))).toBe(true);
  });

  test("products typed without commas are searched one by one", async () => {
    const { host } = setup();
    await host.mutation(api.recipes.create, { ...baseRecipe, title: "Омлет", ingredients: ["3 яйца", "100 г сирене"] });
    const search = (split?: boolean) =>
      host.query(api.recipes.searchByIngredients, { ingredients: ["яйце сирене"], split });
    expect(await search()).toEqual([]);
    expect((await search(true)).map((r) => r.matchCount)).toEqual([2]);
  });
});
