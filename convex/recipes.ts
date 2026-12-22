import { v, ConvexError } from "convex/values";
import { mutation, query, internalMutation, internalQuery, MutationCtx, QueryCtx } from "./_generated/server";
import { paginationOptsValidator } from "convex/server";
import { Doc, Id } from "./_generated/dataModel";
import { PREDEFINED_TAGS, RECIPE_LIMITS } from "../lib/constants";
import { tagLabel } from "../lib/labels";
import { internal } from "./_generated/api";
import { cleanSourceUrl } from "../lib/source-url";
import { pantryTermMatches, splitUnmatchedTerms } from "./ingredientMatch";
import { canReadRecipe } from "./access";
import { NEW_RECIPES_QUOTA, TAGGING_QUOTA, takeQuota, UPLOADS_QUOTA } from "./rateLimit";
import { FEED_MAX_ROWS_READ, ownRecipes, readableRecipes, takeWithinBudget } from "./feed";
import { getUserId, requireUserId } from "./lib/auth";

// Own private matches that lead the first page of a signed-in search
const OWN_PRIVATE_SEARCH_LIMIT = 20;

type RecipeInput = {
  title: string;
  format?: string;
  description: string;
  ingredients: string[];
  steps: string[];
  tags?: string[];
  cookingTime?: number;
  difficulty?: string;
  calories?: number;
  servings?: number | null;
  sourceUrl?: string | null;
};

/** Trims and validates recipe fields; the client validates too, but can be bypassed. */
function cleanRecipeInput<T extends RecipeInput>(args: T): T {
  const fail = (message: string): never => {
    throw new ConvexError(message);
  };
  const L = RECIPE_LIMITS;
  // Zero-width and other format characters don't count as content (they're
  // kept, since emoji sequences rely on some of them)
  const isBlank = (text: string) => !text.replace(/\p{Cf}/gu, "").trim();
  const title = args.title.trim();
  if (isBlank(title)) fail("Дай заглавие на рецептата.");
  if (title.length > L.title) fail(`Заглавието може да е най-много ${L.title} знака.`);
  const description = args.description.trim();
  if (description.length > L.description) {
    fail(`Описанието може да е най-много ${L.description} знака.`);
  }
  type Words = { one: string; many: string };
  const lines = (list: string[], what: Words, max: number, maxLength: number) => {
    const cleaned = list.map((line) => line.trim()).filter((line) => !isBlank(line));
    if (cleaned.length === 0) fail(`Добави поне една ${what.one}.`);
    if (cleaned.length > max) fail(`Рецептата може да има най-много ${max} ${what.many}.`);
    if (cleaned.some((line) => line.length > maxLength)) {
      fail(`Всяка ${what.one} може да е най-много ${maxLength} знака.`);
    }
    return cleaned;
  };
  const ingredients = lines(args.ingredients, { one: "съставка", many: "съставки" }, L.ingredients, L.ingredientLength);
  const steps = lines(args.steps, { one: "стъпка", many: "стъпки" }, L.steps, L.stepLength);
  const inRange = (value: number | undefined, min: number, max: number) =>
    value === undefined || (Number.isFinite(value) && value >= min && value <= max);
  if (!inRange(args.cookingTime, 1, L.cookingTime)) {
    fail(`Времето трябва да е между 1 и ${L.cookingTime} минути.`);
  }
  if (!inRange(args.calories, 0, L.calories)) {
    fail(`Калориите трябва да са между 0 и ${L.calories}.`);
  }
  if (!inRange(args.servings ?? undefined, 1, L.servings)) {
    fail(`Рецептата може да е за 1 до ${L.servings} души.`);
  }
  const sourceUrl = args.sourceUrl ? cleanSourceUrl(args.sourceUrl) : args.sourceUrl;
  if (args.sourceUrl && !sourceUrl) fail("Линкът към източника не е наред.");
  if (args.difficulty !== undefined && !["Easy", "Medium", "Hard"].includes(args.difficulty)) {
    fail("Трудността трябва да е лесно, средно или трудно.");
  }
  if (args.format !== undefined && args.format.length > 50) fail("Непознат формат на снимката.");
  if (args.tags && !args.tags.every((tag) => (PREDEFINED_TAGS as readonly string[]).includes(tag))) {
    fail("Има непознат етикет.");
  }
  return {
    ...args,
    title,
    description,
    ingredients,
    steps,
    tags: args.tags && Array.from(new Set(args.tags)),
    cookingTime: args.cookingTime === undefined ? undefined : Math.round(args.cookingTime),
    calories: args.calories === undefined ? undefined : Math.round(args.calories),
    servings: args.servings == null ? args.servings : Math.round(args.servings),
    sourceUrl,
  };
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/**
 * Photo formats browsers show. SVG can carry scripts, and a file without a
 * type could be anything, so both are refused.
 */
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];

export function isPhotoType(contentType: string | null | undefined) {
  return PHOTO_TYPES.includes((contentType ?? "").split(";")[0].trim().toLowerCase());
}

/**
 * Storage ids aren't tied to an uploader, and every recipe query returns its
 * storageId, so an image may only ever belong to one recipe. Otherwise anyone
 * could attach someone else's photo and then delete it with their own recipe.
 */
async function assertImageAvailable(
  ctx: MutationCtx,
  storageId: string,
  recipeId?: Id<"recipes">
) {
  if (!storageId) return;
  const fileId = ctx.db.system.normalizeId("_storage", storageId);
  const file = fileId && (await ctx.db.system.get(fileId));
  if (!file) {
    throw new ConvexError("Снимката не се качи както трябва. Добави я пак.");
  }
  // Upload URLs accept any file; only photos may be attached to a recipe
  if (!isPhotoType(file.contentType) || file.size > MAX_IMAGE_BYTES) {
    throw new ConvexError("Снимката трябва да е JPG, PNG или WEBP, до 10 MB.");
  }
  const users = await ctx.db
    .query("recipes")
    .withIndex("by_storageId", (q) => q.eq("storageId", storageId))
    .take(2);
  if (users.some((recipe) => recipe._id !== recipeId)) {
    throw new ConvexError("Тази снимка е на друга рецепта.");
  }
}

/**
 * Tags ingredients with canonical names for pantry matching, in the background.
 * Each run is a Gemini call, so it's metered per user; past the quota the
 * recipe is saved untagged and pantry search falls back to plain text matching
 * (`ai:backfillIngredientKeys` can tag it later).
 */
async function scheduleTagging(ctx: MutationCtx, userId: string, recipeId: Id<"recipes">) {
  const quota = await takeQuota(ctx, userId, "tagIngredients", TAGGING_QUOTA);
  if (!quota.ok) {
    console.warn(`Tagging quota reached for ${userId}; ${recipeId} saved untagged`);
    return;
  }
  await ctx.scheduler.runAfter(0, internal.ai.tagRecipeIngredients, { recipeId });
}

/** Deletes a recipe image unless another recipe still uses it. */
export async function deleteImageIfUnused(
  ctx: MutationCtx,
  storageId: string,
  recipeId: Id<"recipes">
) {
  const fileId = storageId ? ctx.db.system.normalizeId("_storage", storageId) : null;
  if (!fileId) return;
  const users = await ctx.db
    .query("recipes")
    .withIndex("by_storageId", (q) => q.eq("storageId", storageId))
    .take(2);
  if (users.some((recipe) => recipe._id !== recipeId)) return;
  if (await ctx.db.system.get(fileId)) {
    await ctx.storage.delete(fileId);
  }
}

/**
 * What the search index holds for a recipe: its title, its author's name and
 * its tags by their Bulgarian labels, so "закуска" finds a "Breakfast" recipe.
 */
export function recipeSearchText(title: string, authorName: string, tags: readonly string[] = []) {
  return [title, authorName, ...tags.map(tagLabel)].join(" ").toLowerCase();
}

/**
 * The author fields a recipe keeps for `name`, or null when they're already
 * current. Recipes keep a copy of the author's name (shown in lists and
 * searchable), so a rename rewrites it on all their recipes.
 */
export function authorNamePatch(recipe: Doc<"recipes">, name: string) {
  if (recipe.authorName === name) return null;
  return { authorName: name, searchText: recipeSearchText(recipe.title, name, recipe.tags) };
}

/** Rewrites the author's name on all their recipes, a batch at a time. */
export const refreshAuthorName = internalMutation({
  args: { userId: v.string(), name: v.string(), cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.null(),
  handler: async (ctx, { userId, name, cursor }) => {
    const page = await ctx.db
      .query("recipes")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      // Small batches: a maximum-size recipe is ~250 KB
      .paginate({ numItems: 20, cursor: cursor ?? null });
    for (const recipe of page.page) {
      const patch = authorNamePatch(recipe, name);
      if (patch) await ctx.db.patch(recipe._id, patch);
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.recipes.refreshAuthorName, {
        userId,
        name,
        cursor: page.continueCursor,
      });
    }
    return null;
  },
});

/** Whether a stored image is another user's recipe photo (imports may not read those). */
export const isImageOfOtherUser = internalQuery({
  args: { storageId: v.string(), userId: v.string() },
  handler: async (ctx, { storageId, userId }) => {
    const owners = await ctx.db
      .query("recipes")
      .withIndex("by_storageId", (q) => q.eq("storageId", storageId))
      .take(2);
    return owners.some((recipe) => recipe.userId !== userId);
  },
});

// Generate an upload URL for storing recipe images
export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const quota = await takeQuota(ctx, userId, "uploads", UPLOADS_QUOTA);
    if (!quota.ok) {
      throw new ConvexError("Качи много снимки за един ден. Продължи утре или запази рецептата без снимка.");
    }
    return await ctx.storage.generateUploadUrl();
  },
});

/** The caller's recipe saved from this form or import draft, if it already was. */
async function findDraft(ctx: QueryCtx, userId: string, draftId: string | undefined) {
  if (!draftId) return null;
  return await ctx.db
    .query("recipes")
    .withIndex("by_userId_draftId", (q) => q.eq("userId", userId).eq("draftId", draftId))
    .first();
}

/** `findDraft` for the import action, which copies a photo before it saves. */
export const savedDraft = internalQuery({
  args: { userId: v.string(), draftId: v.string() },
  handler: async (ctx, { userId, draftId }) => {
    const recipe = await findDraft(ctx, userId, draftId);
    return recipe && { storageId: recipe.storageId };
  },
});

const recipeFields = {
  title: v.string(),
  description: v.string(),
  ingredients: v.array(v.string()),
  steps: v.array(v.string()),
  format: v.optional(v.string()),
  tags: v.optional(v.array(v.string())),
  isPublic: v.optional(v.boolean()),
  cookingTime: v.optional(v.number()),
  difficulty: v.optional(v.string()),
  calories: v.optional(v.number()),
  // null clears these; leaving them out keeps what's saved, because pages
  // opened before they existed don't send them
  servings: v.optional(v.union(v.number(), v.null())),
  sourceUrl: v.optional(v.union(v.string(), v.null())),
};

// Create a new recipe
export const create = mutation({
  args: {
    ...recipeFields,
    /** Empty for a recipe without a photo */
    storageId: v.string(),
    /** One per form or draft; saving the same one again updates the recipe. */
    draftId: v.optional(v.string()),
  },
  handler: async (ctx, { draftId, ...rawArgs }) => {
    const userId = await requireUserId(ctx);
    if (draftId !== undefined && draftId.length > 64) {
      throw new ConvexError("Рецептата не се запази. Презареди страницата и опитай пак.");
    }
    const saved = await findDraft(ctx, userId, draftId);
    if (saved) {
      await saveChanges(ctx, saved, rawArgs);
      return saved._id;
    }

    const args = cleanRecipeInput(rawArgs);
    await assertImageAvailable(ctx, args.storageId);
    const quota = await takeQuota(ctx, userId, "newRecipes", NEW_RECIPES_QUOTA);
    if (!quota.ok) {
      throw new ConvexError(`Днес добави ${NEW_RECIPES_QUOTA.limit} рецепти, а повече на ден не може. Продължи утре.`);
    }

    const authorName = await nameOf(ctx, userId);
    const recipeId = await ctx.db.insert("recipes", {
      ...args,
      servings: args.servings ?? undefined,
      sourceUrl: args.sourceUrl ?? undefined,
      draftId,
      userId,
      isPublic: args.isPublic ?? false,
      tags: args.tags ?? [],
      authorName,
      searchText: recipeSearchText(args.title, authorName, args.tags),
    });
    await scheduleTagging(ctx, userId, recipeId);
    return recipeId;
  },
});

async function nameOf(ctx: QueryCtx, userId: string) {
  const user = await ctx.db
    .query("users")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();
  return user?.name || "";
}

// Update an existing recipe
export const update = mutation({
  args: {
    ...recipeFields,
    id: v.id("recipes"),
    /** Left out when the photo stays; empty to remove it. */
    storageId: v.optional(v.string()),
    /** The recipe version the form loaded (`updatedAt`, else `_creationTime`). */
    baseVersion: v.optional(v.number()),
  },
  handler: async (ctx, { id, baseVersion, ...rawArgs }) => {
    const userId = await requireUserId(ctx);
    const recipe = await ctx.db.get(id);
    if (!recipe) {
      throw new ConvexError("Няма такава рецепта.");
    }

    if (recipe.userId !== userId) {
      throw new ConvexError("Тази рецепта не е твоя.");
    }
    if (baseVersion !== undefined && baseVersion !== (recipe.updatedAt ?? recipe._creationTime)) {
      throw new ConvexError(
        "Рецептата е променена другаде, откакто я отвори. Презареди за последната версия и направи промените пак."
      );
    }
    await saveChanges(ctx, recipe, rawArgs);
  },
});

/** Writes the form's fields over a recipe the caller owns. */
async function saveChanges(
  ctx: MutationCtx,
  recipe: Doc<"recipes">,
  rawArgs: RecipeInput & { storageId?: string; isPublic?: boolean }
) {
  const args = cleanRecipeInput(rawArgs);
  const imageChanged = args.storageId !== undefined && args.storageId !== recipe.storageId;
  if (imageChanged) {
    await assertImageAvailable(ctx, args.storageId!, recipe._id);
  }

  const authorName = await nameOf(ctx, recipe.userId);
  const keepOrClear = <T,>(value: T | null | undefined, saved: T | undefined) =>
    value === undefined ? saved : (value ?? undefined);

  const updates: Partial<Doc<"recipes">> = {
    title: args.title,
    description: args.description,
    ingredients: args.ingredients,
    steps: args.steps,
    // Visibility and tags keep their value when omitted; the optional
    // details below are cleared when omitted, which is how the form removes them.
    tags: args.tags ?? recipe.tags,
    isPublic: args.isPublic ?? recipe.isPublic,
    cookingTime: args.cookingTime,
    difficulty: args.difficulty,
    calories: args.calories,
    servings: keepOrClear(args.servings, recipe.servings),
    sourceUrl: keepOrClear(args.sourceUrl, recipe.sourceUrl),
    authorName,
    searchText: recipeSearchText(args.title, authorName, args.tags ?? recipe.tags),
    updatedAt: Math.max(Date.now(), (recipe.updatedAt ?? recipe._creationTime) + 1),
  };

  if (imageChanged) {
    updates.storageId = args.storageId;
    updates.format = args.storageId ? args.format : undefined;
  }

  const ingredientsChanged =
    recipe.ingredients.length !== args.ingredients.length ||
    recipe.ingredients.some((line, i) => line !== args.ingredients[i]);
  if (ingredientsChanged) {
    // Old keys and amounts no longer line up with the ingredient lines;
    // re-tag in the background
    updates.ingredientKeys = undefined;
    updates.ingredientAmounts = undefined;
  }

  await ctx.db.patch(recipe._id, updates);
  if (imageChanged) {
    await deleteImageIfUnused(ctx, recipe.storageId, recipe._id);
  }
  if (ingredientsChanged) {
    await scheduleTagging(ctx, recipe.userId, recipe._id);
  }
}

// Helper to check if a recipe is favorited by the current user
async function isRecipeFavorite(
  ctx: QueryCtx,
  recipeId: Id<"recipes">,
  userId: string | undefined
) {
  if (!userId) return false;
  const favorite = await ctx.db
    .query("favorites")
    .withIndex("by_user_recipe", (q) =>
      q.eq("userId", userId).eq("recipeId", recipeId)
    )
    .unique();
  return !!favorite;
}

/**
 * What lists need of a recipe. The ingredients and steps stay out: a page of
 * full recipes can be megabytes, and it would be sent again on every change.
 */
async function toCard(ctx: QueryCtx, recipe: Doc<"recipes">, userId: string | undefined) {
  return {
    _id: recipe._id,
    _creationTime: recipe._creationTime,
    userId: recipe.userId,
    title: recipe.title,
    description: recipe.description,
    tags: recipe.tags,
    isPublic: recipe.isPublic,
    cookingTime: recipe.cookingTime,
    difficulty: recipe.difficulty,
    calories: recipe.calories,
    servings: recipe.servings,
    authorName: recipe.authorName,
    imageUrl: recipe.storageId ? await ctx.storage.getUrl(recipe.storageId) : null,
    isFavorite: await isRecipeFavorite(ctx, recipe._id, userId),
  };
}

/** `toCard` with the author's current name, and none on the caller's own recipes. */
async function toFeedCard(ctx: QueryCtx, recipe: Doc<"recipes">, userId: string | undefined) {
  const card = await toCard(ctx, recipe, userId);
  const authorName = recipe.userId === userId ? undefined : (await nameOf(ctx, recipe.userId)) || undefined;
  return { ...card, authorName };
}

// List all recipes for the authenticated user (paginated)
//
// Filters run on each page after it's read, so a page may come back short, or
// empty, while there are more: callers go by `isDone`, never by the page size.
export const list = query({
  args: {
    search: v.optional(v.string()),
    difficulty: v.optional(v.string()),
    maxTime: v.optional(v.number()),
    /** Recipes with all of these tags */
    tags: v.optional(v.array(v.string())),
    favoritesOnly: v.optional(v.boolean()),
    myRecipesOnly: v.optional(v.boolean()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const userId = (await getUserId(ctx)) ?? undefined;

    // Signed-out visitors have no favorites or recipes of their own
    if ((args.favoritesOnly || args.myRecipesOnly) && !userId) {
      return { page: [], isDone: true, continueCursor: "" };
    }

    const difficulty = args.difficulty === "all" ? undefined : args.difficulty;
    const { maxTime, tags = [], search } = args;
    // Every path below ends here, whatever index the rows came from
    const matches = (recipe: Doc<"recipes"> | null): recipe is Doc<"recipes"> =>
      canReadRecipe(recipe, userId) &&
      (!difficulty || recipe.difficulty === difficulty) &&
      (!maxTime || recipe.cookingTime === undefined || recipe.cookingTime <= maxTime) &&
      tags.every((tag) => recipe.tags?.includes(tag));
    const cards = (recipes: Doc<"recipes">[]) =>
      Promise.all(recipes.map((recipe) => toFeedCard(ctx, recipe, userId)));

    if (args.favoritesOnly && userId) {
      const favorites = await ctx.db
        .query("favorites")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .order("desc")
        .paginate(args.paginationOpts);
      const recipes = await Promise.all(favorites.page.map((favorite) => ctx.db.get(favorite.recipeId)));
      const needle = search?.toLowerCase();
      return {
        ...favorites,
        // Without deleted recipes and ones that went private since
        page: await cards(
          recipes
            .filter(matches)
            .filter((recipe) => !args.myRecipesOnly || recipe.userId === userId)
            .filter(
              (recipe) =>
                !needle ||
                recipe.searchText?.toLowerCase().includes(needle) ||
                recipe.title.toLowerCase().includes(needle)
            )
        ),
      };
    }

    const mine = args.myRecipesOnly ? userId : undefined;

    if (search) {
      const found = await ctx.db
        .query("recipes")
        .withSearchIndex("search_recipes", (q) => {
          const text = q.search("searchText", search);
          const scoped = mine ? text.eq("userId", mine) : text.eq("isPublic", true);
          return difficulty ? scoped.eq("difficulty", difficulty) : scoped;
        })
        .paginate(args.paginationOpts);

      // A search index can't OR "public" with "mine", so the signed-in user's
      // own private matches are fetched separately and lead the first page.
      let ownPrivate: Doc<"recipes">[] = [];
      if (userId && !mine && args.paginationOpts.cursor === null) {
        const own = await ctx.db
          .query("recipes")
          .withSearchIndex("search_recipes", (q) => {
            const scoped = q.search("searchText", search).eq("userId", userId);
            return difficulty ? scoped.eq("difficulty", difficulty) : scoped;
          })
          .take(OWN_PRIVATE_SEARCH_LIMIT);
        ownPrivate = own.filter((recipe) => recipe.isPublic !== true);
      }
      return { ...found, page: await cards([...ownPrivate, ...found.page].filter(matches)) };
    }

    const source = mine ? ownRecipes(ctx, mine) : readableRecipes(ctx, userId);
    const result = await source
      .filterWith(async (recipe) => matches(recipe))
      .paginate({ ...args.paginationOpts, maximumRowsRead: FEED_MAX_ROWS_READ });
    return { ...result, page: await cards(result.page) };
  },
});

// List all recipes for the authenticated user (simple list for dropdowns etc)
export const listAll = query({
  handler: async (ctx) => {
    const userId = await getUserId(ctx);

    if (!userId) {
      return [];
    }

    const recipes = await takeWithinBudget(readableRecipes(ctx, userId));
    return await Promise.all(recipes.map((recipe) => toCard(ctx, recipe, userId)));
  },
});

/** Everything the recipe page and cook mode show. */
async function toDetail(ctx: QueryCtx, recipe: Doc<"recipes">, userId: string | undefined) {
  return {
    ...recipe,
    draftId: undefined, // Only the form that made it needs to know
    imageUrl: recipe.storageId ? await ctx.storage.getUrl(recipe.storageId) : null,
    authorName: (await nameOf(ctx, recipe.userId)) || undefined,
    isFavorite: await isRecipeFavorite(ctx, recipe._id, userId),
    isOwner: userId === recipe.userId,
  };
}

// Get a public recipe by ID
// Both getters take any string: ids come straight from the URL, and a
// malformed one should read as "not found" rather than throw.
export const getPublic = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const userId = (await getUserId(ctx)) ?? undefined;
    const id = ctx.db.normalizeId("recipes", args.id);
    const recipe = id && (await ctx.db.get(id));
    if (!recipe || !recipe.isPublic) {
      return null;
    }
    return await toDetail(ctx, recipe, userId);
  },
});

// Get a recipe by ID
export const get = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const userId = (await getUserId(ctx)) ?? undefined;
    const id = ctx.db.normalizeId("recipes", args.id);
    const recipe = id && (await ctx.db.get(id));
    // Private recipes are only visible to their owner
    if (!canReadRecipe(recipe, userId)) {
      return null;
    }
    return await toDetail(ctx, recipe, userId);
  },
});

// Search by ingredients
export const searchByIngredients = query({
  args: {
    ingredients: v.array(v.string()),
    /** The products were typed without commas; see `splitUnmatchedTerms`. */
    split: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const userId = await getUserId(ctx);
    if (!userId) {
      return [];
    }

    const typed = args.ingredients.map((term) => term.trim()).filter(Boolean).slice(0, 30);
    if (typed.length === 0) {
      return [];
    }

    const recipes = await takeWithinBudget(readableRecipes(ctx, userId));
    const terms = args.split
      ? splitUnmatchedTerms(typed, (term) =>
          recipes.some((recipe) =>
            recipe.ingredients.some((line, i) => pantryTermMatches(term, line, recipe.ingredientKeys?.[i]))
          )
        )
      : typed;

    const found = recipes.flatMap((recipe) => {
      const has = recipe.ingredients.map((line, i) =>
        terms.some((term) => pantryTermMatches(term, line, recipe.ingredientKeys?.[i]))
      );
      const matchingIngredients = recipe.ingredients.filter((_, i) => has[i]);
      if (matchingIngredients.length === 0) return [];
      return [
        {
          recipe,
          matchingIngredients,
          missingIngredients: recipe.ingredients.filter((_, i) => !has[i]),
          matchCount: matchingIngredients.length,
          matchPercentage: (matchingIngredients.length / recipe.ingredients.length) * 100,
        },
      ];
    });

    return await Promise.all(
      found
        .sort((a, b) => b.matchPercentage - a.matchPercentage)
        .slice(0, 100)
        .map(async ({ recipe, ...match }) => ({
          ...(await toCard(ctx, recipe, userId)),
          // "Имаш 3 от 11" counts them
          ingredients: recipe.ingredients,
          ...match,
        }))
    );
  },
});

// List public recipes by user
export const listPublic = query({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const currentUserId = (await getUserId(ctx)) ?? undefined;

    const recipes = await ctx.db
      .query("recipes")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .order("desc")
      .collect();

    return await Promise.all(
      recipes
        .filter((recipe) => recipe.isPublic === true)
        .map((recipe) => toCard(ctx, recipe, currentUserId))
    );
  },
});

// Toggle Favorite status
export const toggleFavorite = mutation({
  args: { id: v.id("recipes") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    // Check if already favorited
    const existingFavorite = await ctx.db
      .query("favorites")
      .withIndex("by_user_recipe", (q) =>
        q.eq("userId", userId).eq("recipeId", args.id)
      )
      .unique();

    if (existingFavorite) {
      // Unfavoriting always works, even if the recipe has since gone private
      await ctx.db.delete(existingFavorite._id);
    } else {
      const recipe = await ctx.db.get(args.id);
      if (!canReadRecipe(recipe, userId)) {
        throw new ConvexError("Няма такава рецепта.");
      }
      await ctx.db.insert("favorites", {
        userId,
        recipeId: args.id,
      });
    }
  },
});

// Delete a recipe
export const remove = mutation({
  args: { id: v.id("recipes") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const recipe = await ctx.db.get(args.id);
    if (!recipe) {
      throw new ConvexError("Няма такава рецепта.");
    }

    if (recipe.userId !== userId) {
      throw new ConvexError("Тази рецепта не е твоя.");
    }

    // Other people's favorites, plans and list items are cleaned up in the
    // background, in batches: anyone can reference a public recipe, so there
    // may be more rows than one mutation is allowed to touch.
    await ctx.scheduler.runAfter(0, internal.recipes.cleanupReferences, { recipeId: args.id });

    await deleteImageIfUnused(ctx, recipe.storageId, recipe._id);

    return await ctx.db.delete(args.id);
  },
});

const CLEANUP_BATCH = 200;

/**
 * Removes favorites and meal plans that point at a deleted recipe. Shopping-list
 * items stay (people may still need to buy them) but lose the link. Runs in
 * batches and reschedules itself until nothing is left.
 */
export const cleanupReferences = internalMutation({
  args: { recipeId: v.id("recipes") },
  handler: async (ctx, { recipeId }) => {
    const [favorites, plans, items] = await Promise.all([
      ctx.db.query("favorites").withIndex("by_recipe", (q) => q.eq("recipeId", recipeId)).take(CLEANUP_BATCH),
      ctx.db.query("mealPlans").withIndex("by_recipe", (q) => q.eq("recipeId", recipeId)).take(CLEANUP_BATCH),
      ctx.db.query("shoppingList").withIndex("by_recipe", (q) => q.eq("recipeId", recipeId)).take(CLEANUP_BATCH),
    ]);
    for (const favorite of favorites) await ctx.db.delete(favorite._id);
    for (const plan of plans) await ctx.db.delete(plan._id);
    for (const item of items) await ctx.db.patch(item._id, { recipeId: undefined });

    if ([favorites, plans, items].some((rows) => rows.length === CLEANUP_BATCH)) {
      await ctx.scheduler.runAfter(0, internal.recipes.cleanupReferences, { recipeId });
    }
  },
});
