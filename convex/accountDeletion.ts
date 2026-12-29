// Erasing what Кухнята holds about one person: "Изтрий данните" on
// /profile/edit#danni, and Clerk's `user.deleted` webhook (only the hub's
// /akaunt deletes the Акаунт itself). One batched routine serves both.
import type { PaginationResult } from "convex/server";
import { getDocumentSize, v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { canReadRecipe } from "./access";
import { requireUserId } from "./lib/auth";
import { deleteImageIfUnused } from "./recipes";
import { MAX_LIST_ITEMS } from "./shoppingList";

// Small batches: a recipe can be 1 MiB
const RECIPE_BATCH = 10;
const ROW_BATCH = 200;

/**
 * Erases one person: their recipes a batch at a time (each with its photo,
 * and other people's favourites and plans of it), then their favourites,
 * shopping list, what was removed from it, meal plans and, unless `keepRateLimits`, their rate-limit
 * counters, and finally their `users` row. Reschedules itself until done.
 * Stray files are swept by the daily `storageCleanup.deleteOrphanUploads`.
 */
export const deleteUserData = internalMutation({
  args: { userId: v.string(), keepRateLimits: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { userId, keepRateLimits }) => {
    const again = () =>
      ctx.scheduler.runAfter(0, internal.accountDeletion.deleteUserData, { userId, keepRateLimits });

    const recipes = await ctx.db
      .query("recipes")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .take(RECIPE_BATCH);
    if (recipes.length > 0) {
      for (const recipe of recipes) {
        // Same steps as recipes.remove: a public recipe vanishes for everyone
        await ctx.scheduler.runAfter(0, internal.recipes.cleanupReferences, { recipeId: recipe._id });
        await deleteImageIfUnused(ctx, recipe.storageId, recipe._id);
        await ctx.db.delete(recipe._id);
      }
      await again();
      return null;
    }

    const batches = await Promise.all([
      ctx.db.query("favorites").withIndex("by_user", (q) => q.eq("userId", userId)).take(ROW_BATCH),
      ctx.db.query("shoppingList").withIndex("by_user", (q) => q.eq("userId", userId)).take(ROW_BATCH),
      ctx.db.query("mealPlans").withIndex("by_user_date", (q) => q.eq("userId", userId)).take(ROW_BATCH),
      ctx.db.query("removedItems").withIndex("by_user_client", (q) => q.eq("userId", userId)).take(ROW_BATCH),
      keepRateLimits
        ? Promise.resolve([])
        : ctx.db.query("rateLimits").withIndex("by_user_action", (q) => q.eq("userId", userId)).take(ROW_BATCH),
    ]);
    for (const rows of batches) {
      for (const row of rows) await ctx.db.delete(row._id);
    }
    if (batches.some((rows) => rows.length === ROW_BATCH)) {
      await again();
      return null;
    }

    const users = await ctx.db
      .query("users")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .collect();
    for (const user of users) {
      const photo = user.avatarStorageId;
      if (photo && (await ctx.db.system.get(photo))) await ctx.storage.delete(photo);
      await ctx.db.delete(user._id);
    }
    return null;
  },
});

/**
 * "Изтрий данните": wipes what Кухнята holds about you; you stay signed in
 * and `UserSync` starts you a fresh profile. Rate-limit counters are kept, so
 * wiping never resets the AI quotas. The typed ИЗТРИЙ check is client side.
 */
export const deleteMyData = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    await ctx.scheduler.runAfter(0, internal.accountDeletion.deleteUserData, {
      userId,
      keepRateLimits: true,
    });
    return null;
  },
});

/**
 * Clerk deleted the Акаунт (verified `user.deleted` webhook). Records the
 * delivery once and starts erasing everything, rate-limit counters included.
 * Returns false for a repeated delivery. Chef's `userId` is the Clerk user id.
 */
export const recordUserDeleted = internalMutation({
  args: { eventId: v.string(), userId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const seen = await ctx.db
      .query("processedWebhookEvents")
      .withIndex("by_eventId", (q) => q.eq("eventId", args.eventId))
      .first();
    if (seen) return false;

    await ctx.db.insert("processedWebhookEvents", {
      eventId: args.eventId,
      processedAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.accountDeletion.deleteUserData, {
      userId: args.userId,
      keepRateLimits: false,
    });
    return true;
  },
});

// --- "Изтегли данните си" ------------------------------------------------------------

const MiB = 1024 * 1024;

/** The parts of the export that can outgrow one read; the rest is always small. */
const exportPart = v.union(
  v.literal("recipes"),
  v.literal("favorites"),
  v.literal("removedItems"),
  v.literal("mealPlans")
);

/** Titles for recipes you saved or planned: yours, or others' while public. */
function titleReader(ctx: QueryCtx, userId: string) {
  const titles = new Map<string, string | null>();
  let bytes = 0;
  return {
    titleOf: async (recipeId: Id<"recipes">) => {
      if (!titles.has(recipeId)) {
        const recipe = await ctx.db.get(recipeId);
        bytes += recipe ? getDocumentSize(recipe) : 0;
        titles.set(recipeId, canReadRecipe(recipe, userId) ? recipe.title : null);
      }
      return titles.get(recipeId) ?? null;
    },
    bytesRead: () => bytes,
  };
}
type TitleOf = ReturnType<typeof titleReader>["titleOf"];

const exportedRecipe = async (ctx: QueryCtx, recipe: Doc<"recipes">) => ({
  id: recipe._id,
  createdAt: new Date(recipe._creationTime).toISOString(),
  title: recipe.title,
  description: recipe.description,
  ingredients: recipe.ingredients,
  steps: recipe.steps,
  format: recipe.format ?? null,
  tags: recipe.tags ?? [],
  isPublic: recipe.isPublic ?? false,
  cookingTime: recipe.cookingTime ?? null,
  difficulty: recipe.difficulty ?? null,
  calories: recipe.calories ?? null,
  servings: recipe.servings ?? null,
  sourceUrl: recipe.sourceUrl ?? null,
  imageUrl: recipe.storageId ? await ctx.storage.getUrl(recipe.storageId) : null,
});

const exportedFavorite = async (favorite: Doc<"favorites">, titleOf: TitleOf) => ({
  recipeId: favorite.recipeId,
  title: await titleOf(favorite.recipeId),
});

// Kept for a month; most rows are only a device's id for the item
const exportedRemovedItem = (item: Doc<"removedItems">) => ({
  removedAt: new Date(item.removedAt).toISOString(),
  clientId: item.clientId ?? null,
  ingredient: item.ingredient ?? null,
  recipeId: item.recipeId ?? null,
  planDate: item.planDate ?? null,
});

const exportedMeal = async (plan: Doc<"mealPlans">, titleOf: TitleOf) => ({
  date: plan.date,
  mealType: plan.mealType,
  recipeId: plan.recipeId,
  title: await titleOf(plan.recipeId),
  servings: plan.servings ?? null,
  scale: plan.scale ?? null,
});

/** Reads rows one after another; `isWhole` is false when it had to stop before the last. */
async function readPart<Row, Out>(rows: AsyncIterable<Row>, isFull: () => boolean, read: (row: Row) => Out | Promise<Out>) {
  const out: Out[] = [];
  for await (const row of rows) {
    if (isFull() || out.length >= EXPORT_ROWS) return { rows: out, isWhole: false };
    out.push(await read(row));
  }
  return { rows: out, isWhole: true };
}

/** Rows of one part that `exportMyData` reads at most. */
const EXPORT_ROWS = 1000;

/**
 * Your page, recipes (with photo links), favourites, shopping list with what
 * was taken off it, and meal plans, for the client to save as JSON.
 *
 * A part too big for one read comes cut short and is named in `more`. The page
 * then asks `exportMyDataPage` for the whole of it (lib/export-data.ts).
 */
export const exportMyData = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const user = await ctx.db.query("users").withIndex("by_userId", (q) => q.eq("userId", userId)).first();
    const shoppingList = await ctx.db
      .query("shoppingList")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(MAX_LIST_ITEMS);

    let recipeBytes = 0;
    const recipes = await readPart(
      ctx.db.query("recipes").withIndex("by_userId", (q) => q.eq("userId", userId)),
      () => recipeBytes > 5 * MiB,
      (recipe) => {
        recipeBytes += getDocumentSize(recipe);
        return exportedRecipe(ctx, recipe);
      }
    );
    const { titleOf, bytesRead } = titleReader(ctx, userId);
    const noRoomForTitles = () => bytesRead() > 5 * MiB;
    const mealPlans = await readPart(
      ctx.db.query("mealPlans").withIndex("by_user_date", (q) => q.eq("userId", userId)),
      noRoomForTitles,
      (plan) => exportedMeal(plan, titleOf)
    );
    const favorites = await readPart(
      ctx.db.query("favorites").withIndex("by_user", (q) => q.eq("userId", userId)),
      noRoomForTitles,
      (favorite) => exportedFavorite(favorite, titleOf)
    );
    const removedItems = await readPart(
      ctx.db.query("removedItems").withIndex("by_user_client", (q) => q.eq("userId", userId)),
      () => false,
      exportedRemovedItem
    );
    const cut = Object.entries({ recipes, favorites, removedItems, mealPlans }).flatMap(([part, { isWhole }]) =>
      isWhole ? [] : [part as Infer<typeof exportPart>]
    );

    return {
      exportedAt: new Date().toISOString(),
      // The note is for a page opened before `more` existed, which saves this as it is
      ...(cut.length > 0 && {
        more: { parts: cut, note: "Този файл не е пълен. Презареди страницата и изтегли данните си пак." },
      }),
      profile: user && {
        name: user.name,
        email: user.email ?? null,
        bio: user.bio ?? null,
        // The link as saved, also one from another site that the app no longer shows
        photoUrl: user.avatarStorageId ? await ctx.storage.getUrl(user.avatarStorageId) : (user.avatarUrl ?? null),
      },
      recipes: recipes.rows,
      favorites: favorites.rows,
      shoppingList: shoppingList.map((item) => ({
        ingredient: item.ingredient,
        isChecked: item.isChecked,
        category: item.category ?? null,
        recipeId: item.recipeId ?? null,
        planDate: item.planDate ?? null,
      })),
      removedItems: removedItems.rows,
      mealPlans: mealPlans.rows,
    };
  },
});

/** One part of the export from its beginning, a page at a time; `next` is null on the last page. */
export const exportMyDataPage = query({
  args: { part: exportPart, cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { part, cursor }): Promise<{ rows: unknown[]; next: string | null }> => {
    const userId = await requireUserId(ctx);
    const { titleOf } = titleReader(ctx, userId);
    // The cursor comes from outside, but Convex takes only one from this very query,
    // for this very person
    const answer = async <Row>(found: PaginationResult<Row>, read: (row: Row) => unknown) => ({
      rows: await Promise.all(found.page.map(read)),
      next: found.isDone ? null : found.continueCursor,
    });
    // A favourite or a planned meal reads its recipe for the title, up to 1 MiB each
    const withTitles = { numItems: 12, cursor };
    switch (part) {
      case "recipes":
        return await answer(
          await ctx.db
            .query("recipes")
            .withIndex("by_userId", (q) => q.eq("userId", userId))
            .paginate({ numItems: 200, cursor, maximumBytesRead: 5 * MiB }),
          (recipe) => exportedRecipe(ctx, recipe)
        );
      case "favorites":
        return await answer(
          await ctx.db.query("favorites").withIndex("by_user", (q) => q.eq("userId", userId)).paginate(withTitles),
          (favorite) => exportedFavorite(favorite, titleOf)
        );
      case "mealPlans":
        return await answer(
          await ctx.db.query("mealPlans").withIndex("by_user_date", (q) => q.eq("userId", userId)).paginate(withTitles),
          (plan) => exportedMeal(plan, titleOf)
        );
      case "removedItems":
        return await answer(
          await ctx.db
            .query("removedItems")
            .withIndex("by_user_client", (q) => q.eq("userId", userId))
            .paginate({ numItems: 1000, cursor }),
          exportedRemovedItem
        );
    }
  },
});
