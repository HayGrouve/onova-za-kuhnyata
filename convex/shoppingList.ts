import { v, ConvexError } from "convex/values";
import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { aisleOf, getCategory } from "./categories";
import { canReadRecipe, readableRecipeId } from "./access";
import { READ_BYTES_BUDGET } from "./feed";
import { Doc, Id } from "./_generated/dataModel";
import { getUserId, requireUserId } from "./lib/auth";
import { plannedAmount } from "../lib/portions";
import { resolveAmounts } from "../lib/quantities";
import { mergeLines, planChanges, scaleLine, WEEK_DAYS } from "../lib/shopping-lines";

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

// --- Rows that went away ------------------------------------------------------------

/**
 * Takes a row off the list. Remembers its device id, so a repeated `sync`
 * can't bring it back, and a line bought for the plan, so it isn't asked for
 * again before its meal.
 */
export async function deleteRow(ctx: MutationCtx, row: Doc<"shoppingList">) {
  const { userId, clientId, planDate, recipeId, ingredient } = row;
  const bought = row.isChecked && planDate && recipeId ? { planDate, recipeId, ingredient } : null;
  if (clientId || bought) {
    await ctx.db.insert("removedItems", { userId, removedAt: Date.now(), clientId, ...bought });
  }
  await ctx.db.delete(row._id);
}

async function wasRemoved(ctx: MutationCtx, userId: string, clientId: string) {
  const gone = await ctx.db
    .query("removedItems")
    .withIndex("by_user_client", (q) => q.eq("userId", userId).eq("clientId", clientId))
    .first();
  return gone !== null;
}

/** Lines bought for the plan and since taken off the list, also ones for days that have passed. */
async function boughtForPlan(ctx: QueryCtx, userId: string) {
  const gone = await ctx.db
    .query("removedItems")
    .withIndex("by_user_plan", (q) => q.eq("userId", userId).gt("planDate", ""))
    .order("desc")
    .take(MAX_LIST_ITEMS);
  return gone.flatMap(({ _id, planDate, recipeId, ingredient }) =>
    planDate && recipeId && ingredient ? [{ _id, planDate, recipeId, ingredient }] : []
  );
}

/** Forgets bought lines that are back on the list (Undo): the list itself remembers them again. */
function boughtMemory(ctx: MutationCtx, userId: string) {
  // Read once, however many come back
  let gone: ReturnType<typeof boughtForPlan> | undefined;
  return async (line: { planDate: string; recipeId: Id<"recipes">; ingredient: string }) => {
    const rows = await (gone ??= boughtForPlan(ctx, userId));
    const at = rows.findIndex(
      ({ planDate, recipeId, ingredient }) =>
        planDate === line.planDate && recipeId === line.recipeId && ingredient === line.ingredient
    );
    if (at === -1) return;
    const [same] = rows.splice(at, 1);
    // The row itself stays for its device id
    await ctx.db.patch(same._id, { planDate: undefined, recipeId: undefined, ingredient: undefined });
  };
}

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
  /** For how many people, when the recipe says how many it feeds and the meal is for others */
  servings?: number;
  /** How much of it, when the recipe doesn't say how many it feeds and it isn't as written */
  scale?: number;
  /** For that much */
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
    const amount = plannedAmount(plan, recipe.servings);
    const scale = amount.servings && recipe.servings ? amount.servings / recipe.servings : (amount.scale ?? 1);
    const amounts = scale === 1 ? [] : resolveAmounts(recipe.ingredients, recipe.ingredientAmounts);
    meals.push({
      id: plan._id,
      day: plan.date,
      mealType: plan.mealType,
      recipeId: plan.recipeId,
      title: recipe.title,
      ...amount,
      ingredients: recipe.ingredients
        .map((line, i) => scaleLine(line, amounts[i] ?? [], scale).trim().slice(0, MAX_ITEM_LENGTH))
        .filter(Boolean),
    });
  }
  const order = (day: string) => (WEEK_DAYS as readonly string[]).indexOf(day);
  const types = ["breakfast", "lunch", "dinner"];
  meals.sort((a, b) => order(a.day) - order(b.day) || types.indexOf(a.mealType) - types.indexOf(b.mealType));
  return { meals, complete: true };
}

/**
 * For the preview; the page works out what would change with `previewPlan`.
 * `bought` are the lines bought for the plan that are no longer on the list.
 */
export const plannedMeals = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getUserId(ctx);
    if (!userId) return { meals: [], complete: true, bought: [] };
    const bought = await boughtForPlan(ctx, userId);
    return {
      ...(await readPlannedMeals(ctx, userId)),
      bought: bought.map(({ planDate, recipeId, ingredient }) => ({ planDate, recipeId, ingredient })),
    };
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

async function shopForMeals(
  ctx: MutationCtx,
  userId: string,
  wanted: Set<string> | null,
  today: string,
  again: string[] = []
) {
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
    today,
    { remembered: await boughtForPlan(ctx, userId), again: new Set(again) }
  );
  if (rows.length - remove.length + add.length > MAX_LIST_ITEMS) throw new ConvexError(LIST_FULL);

  for (const row of remove) await deleteRow(ctx, row);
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
  args: {
    mealIds: v.array(v.id("mealPlans")),
    today: v.string(),
    /** Products already bought that they want once more, by `lineKey` */
    again: v.optional(v.array(v.string())),
  },
  returns: v.object({
    added: v.array(v.id("shoppingList")),
    kept: v.number(),
    bought: v.number(),
    replaced: v.array(replacedRow),
  }),
  handler: async (ctx, { mealIds, today, again }) => {
    const userId = await requireUserId(ctx);
    return await shopForMeals(ctx, userId, new Set(mealIds), plausibleToday(today), again);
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
      if (row?.userId === userId && !row.isChecked) await deleteRow(ctx, row);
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
 * - an item deleted meanwhile stays deleted, even when this device adds it
 *   again because the first answer got lost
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
    const forgetBought = boughtMemory(ctx, userId);
    const refused: { index: number; reason: string }[] = [];
    for (const [index, change] of changes.entries()) {
      // A phone's clock can be ahead; nothing was ticked in the future
      const at = Math.min(change.at, now);
      if (change.kind === "add") {
        const clientId = change.clientId.slice(0, 64);
        if (!clientId || (await find(clientId)) || (await wasRemoved(ctx, userId, clientId))) continue;
        try {
          const ingredient = cleanItem(change.ingredient);
          if (count >= MAX_LIST_ITEMS) throw new ConvexError(LIST_FULL);
          const recipeId = await readableRecipeId(ctx, change.recipeId, userId);
          const planDate = change.planDate?.slice(0, 10);
          await ctx.db.insert("shoppingList", {
            userId,
            ingredient,
            clientId,
            isChecked: change.isChecked ?? false,
            checkedAt: at,
            recipeId,
            category: aisleOf(ingredient, change.category),
            planDate,
          });
          if (change.isChecked && planDate && recipeId) {
            await forgetBought({ planDate, recipeId, ingredient });
          }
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
          await deleteRow(ctx, row);
          count--;
          continue;
        }
        const isLater = at > (row.checkedAt ?? 0);
        // The time is kept even when the tick is already so, or an older
        // change that arrives after this one would win
        if (isLater || (at === row.checkedAt && row.isChecked !== change.isChecked)) {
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
    await deleteRow(ctx, item);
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
        await deleteRow(ctx, item);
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

    await Promise.all(items.map((item) => deleteRow(ctx, item)));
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
    
    await Promise.all(items.map((item) => deleteRow(ctx, item)));
  },
});
