import { v, ConvexError } from "convex/values";
import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { aisleOf, getCategory } from "./categories";
import { canReadRecipe, readableRecipeId } from "./access";
import { READ_BYTES_BUDGET } from "./feed";
import { Doc, Id } from "./_generated/dataModel";
import { getUserId, requireUserId } from "./lib/auth";
import { mergeLines, planChanges, WEEK_DAYS } from "../lib/shopping-lines";

export const MAX_ITEM_LENGTH = 300;
export const MAX_BATCH = 200;
export const MAX_LIST_ITEMS = 1000;

/** Trims an item and rejects empty or oversized ones. */
export function cleanItem(ingredient: string) {
  const cleaned = ingredient.trim();
  if (!cleaned) throw new ConvexError("Продуктът не може да е празен.");
  if (cleaned.length > MAX_ITEM_LENGTH) {
    throw new ConvexError(`Всеки продукт може да е най-много ${MAX_ITEM_LENGTH} знака.`);
  }
  return cleaned;
}

/** Keeps a list small enough that reading and clearing it stays within limits. */
export async function assertRoomFor(ctx: MutationCtx, userId: string, count: number) {
  if ((await countRows(ctx, userId)) + count > MAX_LIST_ITEMS) throw new ConvexError(LIST_FULL);
}

async function countRows(ctx: MutationCtx, userId: string) {
  const rows = await ctx.db
    .query("shoppingList")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(MAX_LIST_ITEMS);
  return rows.length;
}

const LIST_FULL = `Списъкът ти за пазаруване е пълен (${MAX_LIST_ITEMS} продукта). Първо махни някои.`;

// List all shopping list items for the authenticated user
export const list = query({
  handler: async (ctx) => {
    const userId = await getUserId(ctx);
    if (!userId) {
      return [];
    }
    return await ctx.db
      .query("shoppingList")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
  },
});

// What is still to buy, for the badge: products as the list shows them, so
// "3 яйца" for one recipe and "2 яйца" for another count once
export const getBadgeCount = query({
  handler: async (ctx) => {
    const userId = await getUserId(ctx);
    if (!userId) {
      return 0;
    }
    const items = await ctx.db
      .query("shoppingList")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return mergeLines(items.filter((item) => !item.isChecked)).length;
  },
});

// List all shopping list items with recipe details
export const listWithDetails = query({
  handler: async (ctx) => {
    const userId = await getUserId(ctx);
    if (!userId) {
      return [];
    }
    const items = await ctx.db
      .query("shoppingList")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();

    // One read per recipe, however many of its ingredients are listed
    const recipeIds = [...new Set(items.flatMap((item) => (item.recipeId ? [item.recipeId] : [])))];
    const titles = new Map(
      await Promise.all(
        recipeIds.map(async (id) => {
          const recipe = await ctx.db.get(id);
          return [id, canReadRecipe(recipe, userId) ? recipe.title : undefined] as const;
        })
      )
    );
    return items.map((item) => ({
      ...item,
      category: aisleOf(item.ingredient, item.category),
      recipeTitle: item.recipeId && titles.get(item.recipeId),
    }));
  },
});

// Add an item to the shopping list
export const add = mutation({
  args: {
    ingredient: v.string(),
    recipeId: v.optional(v.id("recipes")),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const ingredient = cleanItem(args.ingredient);
    await assertRoomFor(ctx, userId, 1);
    return await ctx.db.insert("shoppingList", {
      userId,
      ingredient,
      isChecked: false,
      recipeId: await readableRecipeId(ctx, args.recipeId, userId),
      category: getCategory(ingredient),
    });
  },
});

// Add multiple items (e.g., from a recipe)
export const addBatch = mutation({
  args: {
    ingredients: v.array(v.string()),
    recipeId: v.optional(v.id("recipes")),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    // Note: For now we don't do complex merging on the server side to keep it simple
    // We just insert new items. Complex merging requires more robust parsing logic.
    // Returns the inserted ids so the client can offer "Undo".
    if (args.ingredients.length > MAX_BATCH) {
      throw new ConvexError(`Добавяй най-много ${MAX_BATCH} продукта наведнъж.`);
    }
    const ingredients = args.ingredients.map(cleanItem);
    await assertRoomFor(ctx, userId, ingredients.length);
    const recipeId = await readableRecipeId(ctx, args.recipeId, userId);
    return await Promise.all(
      ingredients.map((ingredient) =>
        ctx.db.insert("shoppingList", {
          userId,
          ingredient,
          isChecked: false,
          recipeId,
          category: getCategory(ingredient),
        })
      )
    );
  },
});

// --- Shopping for the plan ------------------------------------------------------

type PlannedMealRow = {
  id: Id<"mealPlans">;
  day: string;
  mealType: string;
  recipeId: Id<"recipes">;
  title: string;
  ingredients: string[];
};

/**
 * The planned meals whose recipe the user can read, with their ingredients.
 * `complete` is false when the recipes are too much to read at once.
 */
async function readPlannedMeals(ctx: QueryCtx, userId: string) {
  const plans = await ctx.db
    .query("mealPlans")
    .withIndex("by_user_date", (q) => q.eq("userId", userId))
    .take(MAX_LIST_ITEMS);
  const recipes = new Map<Id<"recipes">, Doc<"recipes"> | null>();
  let bytes = 0;
  const meals: PlannedMealRow[] = [];
  for (const plan of plans) {
    if (!recipes.has(plan.recipeId)) {
      const recipe = await ctx.db.get(plan.recipeId);
      bytes += recipe ? JSON.stringify(recipe).length : 0;
      if (bytes > READ_BYTES_BUDGET) return { meals, complete: false };
      recipes.set(plan.recipeId, canReadRecipe(recipe, userId) ? recipe : null);
    }
    const recipe = recipes.get(plan.recipeId);
    if (!recipe) continue;
    meals.push({
      id: plan._id,
      day: plan.date,
      mealType: plan.mealType,
      recipeId: plan.recipeId,
      title: recipe.title,
      ingredients: recipe.ingredients.map((line) => line.trim().slice(0, MAX_ITEM_LENGTH)).filter(Boolean),
    });
  }
  const order = (day: string) => (WEEK_DAYS as readonly string[]).indexOf(day);
  const types = ["breakfast", "lunch", "dinner"];
  meals.sort((a, b) => order(a.day) - order(b.day) || types.indexOf(a.mealType) - types.indexOf(b.mealType));
  return { meals, complete: true };
}

/** For the preview; the page works out what would change with `previewPlan`. */
export const plannedMeals = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getUserId(ctx);
    if (!userId) return { meals: [], complete: true };
    return await readPlannedMeals(ctx, userId);
  },
});

/** The caller's date, unless it can't be today anywhere on Earth. */
function plausibleToday(today: string | undefined) {
  const server = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia" }).format(Date.now());
  if (!today || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return server;
  const apart = Math.abs(Date.parse(today) - Date.parse(server));
  return apart <= 2 * 24 * 60 * 60 * 1000 ? today : server;
}

const replacedRow = v.object({
  ingredient: v.string(),
  recipeId: v.optional(v.id("recipes")),
  category: v.optional(v.string()),
  planDate: v.string(),
});

async function shopForMeals(ctx: MutationCtx, userId: string, wanted: Set<string> | null, today: string) {
  const { meals, complete } = await readPlannedMeals(ctx, userId);
  if (!complete) {
    throw new ConvexError("Рецептите за седмицата са твърде много за наведнъж. Добави ги от всяка рецепта поотделно.");
  }
  const rows = await ctx.db
    .query("shoppingList")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  const { add, keep, remove, bought } = planChanges(
    meals.filter(({ id }) => !wanted || wanted.has(id)),
    rows,
    today
  );
  if (rows.length - remove.length + add.length > MAX_LIST_ITEMS) throw new ConvexError(LIST_FULL);

  for (const row of remove) await ctx.db.delete(row._id);
  const added: Id<"shoppingList">[] = [];
  for (const { ingredient, recipeId, planDate } of add) {
    added.push(
      await ctx.db.insert("shoppingList", {
        userId,
        ingredient,
        isChecked: false,
        recipeId: recipeId as Id<"recipes">,
        category: getCategory(ingredient),
        planDate,
      })
    );
  }
  return {
    added,
    kept: keep.length,
    bought: bought.length,
    replaced: remove.map(({ ingredient, recipeId, category, planDate }) => ({
      ingredient,
      recipeId,
      category,
      planDate: planDate!,
    })),
  };
}

/**
 * "Пазарувай за седмицата": puts what the chosen meals need on the list.
 * Running it again brings the plan's rows up to date instead of adding them
 * twice; rows typed by hand, added from a recipe or already ticked stay as
 * they are. The result goes to `undoPlan`.
 */
export const shopForPlan = mutation({
  args: { mealIds: v.array(v.id("mealPlans")), today: v.string() },
  returns: v.object({
    added: v.array(v.id("shoppingList")),
    kept: v.number(),
    bought: v.number(),
    replaced: v.array(replacedRow),
  }),
  handler: async (ctx, { mealIds, today }) => {
    const userId = await requireUserId(ctx);
    return await shopForMeals(ctx, userId, new Set(mealIds), plausibleToday(today));
  },
});

/** Takes back what `shopForPlan` did, apart from rows ticked since. */
export const undoPlan = mutation({
  args: { added: v.array(v.id("shoppingList")), replaced: v.array(replacedRow) },
  returns: v.null(),
  handler: async (ctx, { added, replaced }) => {
    const userId = await requireUserId(ctx);
    if (replaced.length > MAX_LIST_ITEMS) throw new ConvexError("Твърде много продукти за връщане.");
    for (const id of added) {
      const row = await ctx.db.get(id);
      if (row?.userId === userId && !row.isChecked) await ctx.db.delete(id);
    }
    await assertRoomFor(ctx, userId, replaced.length);
    for (const row of replaced) {
      await ctx.db.insert("shoppingList", {
        userId,
        isChecked: false,
        ingredient: cleanItem(row.ingredient),
        category: getCategory(row.ingredient),
        recipeId: await readableRecipeId(ctx, row.recipeId, userId),
        planDate: row.planDate.slice(0, 10),
      });
    }
    return null;
  },
});

/** The whole week at once, for pages opened before `shopForPlan` existed. */
export const addPlannedWeek = mutation({
  args: {},
  returns: v.array(v.id("shoppingList")),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    return (await shopForMeals(ctx, userId, null, plausibleToday(undefined))).added;
  },
});

// --- Changes made on the shopping list page ---------------------------------------

const listChange = v.union(
  v.object({
    kind: v.literal("add"),
    clientId: v.string(),
    ingredient: v.string(),
    at: v.number(),
    // Undoing a removal brings the item back as it was
    isChecked: v.optional(v.boolean()),
    recipeId: v.optional(v.id("recipes")),
    category: v.optional(v.string()),
    planDate: v.optional(v.string()),
  }),
  // Items by row id, or by the clientId of one added on this device
  v.object({ kind: v.literal("check"), items: v.array(v.string()), isChecked: v.boolean(), at: v.number() }),
  v.object({ kind: v.literal("remove"), items: v.array(v.string()), at: v.number() })
);

/**
 * Applies changes a device made, perhaps offline and perhaps hours ago, in
 * order. Safe to send twice. When another device was there first:
 *
 * - an item deleted meanwhile stays deleted
 * - the later tick wins, by the time it was made
 *
 * A change that can't be done (the list is full) comes back in `refused` with
 * the reason, and doesn't hold up the rest.
 */
export const sync = mutation({
  args: { changes: v.array(listChange) },
  returns: v.object({ refused: v.array(v.object({ index: v.number(), reason: v.string() })) }),
  handler: async (ctx, { changes }) => {
    const userId = await requireUserId(ctx);
    if (changes.length > MAX_BATCH) throw new ConvexError(`Най-много ${MAX_BATCH} промени наведнъж.`);
    const now = Date.now();

    const find = async (item: string) => {
      const id = ctx.db.normalizeId("shoppingList", item);
      const row = id
        ? await ctx.db.get(id)
        : await ctx.db
            .query("shoppingList")
            .withIndex("by_user_client", (q) => q.eq("userId", userId).eq("clientId", item))
            .first();
      return row?.userId === userId ? row : null;
    };

    // Counted once: a count per added item would read a long list a hundred times
    let count = changes.some(({ kind }) => kind === "add") ? await countRows(ctx, userId) : 0;
    const refused: { index: number; reason: string }[] = [];
    for (const [index, change] of changes.entries()) {
      // A phone's clock can be ahead; nothing was ticked in the future
      const at = Math.min(change.at, now);
      if (change.kind === "add") {
        const clientId = change.clientId.slice(0, 64);
        if (!clientId || (await find(clientId))) continue;
        try {
          const ingredient = cleanItem(change.ingredient);
          if (count >= MAX_LIST_ITEMS) throw new ConvexError(LIST_FULL);
          await ctx.db.insert("shoppingList", {
            userId,
            ingredient,
            clientId,
            isChecked: change.isChecked ?? false,
            checkedAt: at,
            recipeId: await readableRecipeId(ctx, change.recipeId, userId),
            category: aisleOf(ingredient, change.category),
            planDate: change.planDate?.slice(0, 10),
          });
          count++;
        } catch (error) {
          if (!(error instanceof ConvexError)) throw error;
          refused.push({ index, reason: String(error.data) });
        }
        continue;
      }
      if (change.items.length > MAX_LIST_ITEMS) {
        refused.push({ index, reason: "Твърде много продукти наведнъж." });
        continue;
      }
      for (const item of change.items) {
        const row = await find(item);
        if (!row) continue;
        if (change.kind === "remove") {
          await ctx.db.delete(row._id);
          count--;
        } else if ((row.checkedAt ?? 0) <= at && row.isChecked !== change.isChecked) {
          await ctx.db.patch(row._id, { isChecked: change.isChecked, checkedAt: at });
        }
      }
    }
    return { refused };
  },
});

// Toggle checked status
export const toggle = mutation({
  args: { id: v.id("shoppingList") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const item = await ctx.db.get(args.id);
    if (!item || item.userId !== userId) {
      throw new ConvexError("Това не е в твоя списък.");
    }
    await ctx.db.patch(args.id, { isChecked: !item.isChecked, checkedAt: Date.now() });
  },
});

// Check or uncheck multiple items. Pass `isChecked` to set the state, so two
// stale tabs (or two quick clicks) can't cancel each other out; without it,
// each item flips, as older clients expect.
export const toggleBatch = mutation({
  args: { ids: v.array(v.id("shoppingList")), isChecked: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    await Promise.all(
      args.ids.map(async (id) => {
        const item = await ctx.db.get(id);
        if (!item || item.userId !== userId) {
          return; // Skip unauthorized or missing items
        }
        await ctx.db.patch(id, { isChecked: args.isChecked ?? !item.isChecked, checkedAt: Date.now() });
      })
    );
  },
});

// Remove an item
export const remove = mutation({
  args: { id: v.id("shoppingList") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const item = await ctx.db.get(args.id);
    if (!item || item.userId !== userId) {
      throw new ConvexError("Това не е в твоя списък.");
    }
    await ctx.db.delete(args.id);
  },
});

// Remove multiple items
export const removeBatch = mutation({
  args: { ids: v.array(v.id("shoppingList")) },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    await Promise.all(
      args.ids.map(async (id) => {
        const item = await ctx.db.get(id);
        if (!item || item.userId !== userId) {
          return; // Skip unauthorized or missing items
        }
        await ctx.db.delete(id);
      })
    );
  },
});

// Remove all checked items
export const clearChecked = mutation({
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const items = (
      await ctx.db
        .query("shoppingList")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect()
    ).filter((item) => item.isChecked);

    await Promise.all(items.map((item) => ctx.db.delete(item._id)));
  },
});

// Remove all items for the user
export const clearAll = mutation({
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const items = await ctx.db
      .query("shoppingList")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    
    await Promise.all(items.map((item) => ctx.db.delete(item._id)));
  },
});
