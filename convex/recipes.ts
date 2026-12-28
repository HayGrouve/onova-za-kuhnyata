import { v, ConvexError } from "convex/values";
import { mutation, query, internalMutation, internalQuery, MutationCtx, QueryCtx } from "./_generated/server";
import { paginationOptsValidator } from "convex/server";
import { Doc, Id } from "./_generated/dataModel";
import { PREDEFINED_TAGS, RECIPE_LIMITS } from "../lib/constants";
import { tagLabel } from "../lib/labels";
import { internal } from "./_generated/api";
import { draftOf } from "../lib/draft-id";
import { cleanSourceUrl } from "../lib/source-url";
import { pantryMatcher, splitUnmatchedTerms } from "./ingredientMatch";
import { canReadRecipe } from "./access";
import { NEW_RECIPES_QUOTA, TAGGING_QUOTA, takeQuota, UPLOADS_QUOTA } from "./rateLimit";
import {
  FEED_MAX_ROWS_READ,
  ownRecipes,
  PAGE_MAX_BYTES_READ,
  readableRecipes,
  recipesToChooseFrom,
  sizeMark,
  takeWithinBudget,
} from "./feed";
import { getUserId, requireUserId } from "./lib/auth";

// Search results and favourites come in pages of so many recipes, and a recipe can
// be 1 MiB: together with the private matches below that is 14.5 of the 16 MiB a
// query may read. The app asks for the next page by itself until it has enough.
const FULL_RECIPES_PAGE = 12;

// Own private matches that lead the first page of a signed-in search. When there
// are more, they come first, on pages of their own (`list`).
const OWN_PRIVATE_SEARCH = { maxRows: 50, maxBytes: 1.5 * 1024 * 1024 };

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
      // Small batches: a recipe can be 1 MiB
      .paginate({ numItems: 10, cursor: cursor ?? null });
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

/**
 * One-off, after the deploy that added `isLarge`: marks the recipes saved
 * before it, a batch at a time.
 *   npx convex run recipes:markLargeRecipes
 * Safe to run again, or to stop halfway: it only writes marks that are wrong.
 * To go on from where a run stopped, pass the last cursor it logged.
 */
export const markLargeRecipes = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())), checked: v.optional(v.number()), changed: v.optional(v.number()) },
  returns: v.object({ checked: v.number(), changed: v.number(), next: v.union(v.string(), v.null()) }),
  handler: async (ctx, { cursor, checked = 0, changed = 0 }) => {
    const { page, isDone, continueCursor } = await ctx.db
      .query("recipes")
      .paginate({ numItems: 200, cursor: cursor ?? null, maximumBytesRead: 2 * 1024 * 1024 });
    const wrong = page.filter((recipe) => recipe.isLarge !== sizeMark(recipe));
    for (const recipe of wrong) await ctx.db.patch(recipe._id, { isLarge: sizeMark(recipe) });
    changed += wrong.length;
    const soFar = { checked: checked + page.length, changed };
    const next = isDone ? null : continueCursor;
    console.log(`markLargeRecipes: checked ${soFar.checked}, changed ${changed}, ${next ? `next ${next}` : "done"}`);
    // Slowly, so that nobody's save has to wait
    const wait = wrong.length > 0 ? 2000 : 0;
    if (next) await ctx.scheduler.runAfter(wait, internal.recipes.markLargeRecipes, { cursor: next, ...soFar });
    return { ...soFar, next };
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

type RecipeWords = RecipeInput & { isPublic?: boolean };

/** Everything in a recipe but its photo, to tell whether two are the same. */
const wordsOf = (recipe: RecipeWords) =>
  JSON.stringify([
    recipe.title,
    recipe.description,
    recipe.ingredients,
    recipe.steps,
    [...(recipe.tags ?? [])].sort(),
    recipe.isPublic ?? false,
    ...[recipe.cookingTime, recipe.difficulty, recipe.calories, recipe.servings, recipe.sourceUrl].map((value) => value ?? null),
  ]);

/**
 * Whether the recipe has this photo already. It may have been uploaded again, so
 * what is in the files counts. None at all is fine too: drafts don't keep photos.
 */
async function hasPhoto(ctx: QueryCtx, recipe: Doc<"recipes">, storageId: string) {
  if (!storageId || storageId === recipe.storageId) return true;
  const hashOf = async (id: string) => {
    const fileId = ctx.db.system.normalizeId("_storage", id);
    return fileId && (await ctx.db.system.get(fileId))?.sha256;
  };
  const hash = await hashOf(storageId);
  return !!hash && hash === (await hashOf(recipe.storageId));
}

/**
 * The recipe an earlier try to save this very draft made, when the answer got
 * lost on the way. One that differs, because either was changed since, is a
 * recipe in its own right.
 */
async function savedBefore(
  ctx: QueryCtx,
  userId: string,
  draftId: string | undefined,
  recipe: RecipeWords,
  storageId: string
) {
  if (!draftId) return null;
  const draft = draftOf(draftId);
  const tries = await ctx.db
    .query("recipes")
    .withIndex("by_userId_draftId", (q) =>
      q.eq("userId", userId).gte("draftId", draft).lt("draftId", `${draft}\u007f`)
    )
    .order("desc")
    .take(10);
  const words = wordsOf(recipe);
  for (const saved of tries) {
    if (draftOf(saved.draftId!) !== draft || wordsOf(saved) !== words) continue;
    if (await hasPhoto(ctx, saved, storageId)) return saved;
  }
  return null;
}

/** For the import action, which has the photo to see to before it saves. */
export const savedDraft = internalQuery({
  args: { ...recipeFields, userId: v.string(), draftId: v.optional(v.string()), photo: v.optional(v.id("_storage")) },
  handler: async (ctx, { userId, draftId, photo, ...recipe }) => {
    const saved = await savedBefore(ctx, userId, draftId, cleanRecipeInput(recipe), photo ?? "");
    const withPhoto = photo && (await ctx.db.query("recipes").withIndex("by_storageId", (q) => q.eq("storageId", photo)).first());
    return {
      saved: saved && { recipeId: saved._id, imageSaved: saved.storageId !== "" },
      /** An earlier try that was changed since has the photo, and a photo belongs to one recipe */
      isPhotoTaken: !!withPhoto && withPhoto.userId === userId,
    };
  },
});

// Create a new recipe
export const create = mutation({
  args: {
    ...recipeFields,
    /** Empty for a recipe without a photo */
    storageId: v.string(),
    /** Names the form or draft, so sending the same recipe again doesn't make a second. */
    draftId: v.optional(v.string()),
  },
  handler: async (ctx, { draftId, ...rawArgs }) => {
    const userId = await requireUserId(ctx);
    if (draftId !== undefined && draftId.length > 64) {
      throw new ConvexError("Рецептата не се запази. Презареди страницата и опитай пак.");
    }
    const args = cleanRecipeInput(rawArgs);
    const saved = await savedBefore(ctx, userId, draftId, args, args.storageId);
    if (saved) return saved._id;

    await assertImageAvailable(ctx, args.storageId);
    const quota = await takeQuota(ctx, userId, "newRecipes", NEW_RECIPES_QUOTA);
    if (!quota.ok) {
      throw new ConvexError(`Днес добави ${NEW_RECIPES_QUOTA.limit} рецепти, а повече на ден не може. Продължи утре.`);
    }

    const authorName = await nameOf(ctx, userId);
    const recipeId = await ctx.db.insert("recipes", {
      ...args,
      isLarge: sizeMark(args),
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
  updates.isLarge = sizeMark({ ...recipe, ...updates });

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

/** A search in one person's private recipes; `isPublic` is false, or undefined for those from before it existed. */
const searchPrivate = (
  ctx: QueryCtx,
  userId: string,
  search: string,
  difficulty: string | undefined,
  isPublic: false | undefined
) =>
  ctx.db.query("recipes").withSearchIndex("search_recipes", (q) => {
    const scoped = q.search("searchText", search).eq("userId", userId).eq("isPublic", isPublic);
    return difficulty ? scoped.eq("difficulty", difficulty) : scoped;
  });

async function* searchOwnPrivate(ctx: QueryCtx, userId: string, search: string, difficulty: string | undefined) {
  yield* searchPrivate(ctx, userId, search, difficulty, false);
  yield* searchPrivate(ctx, userId, search, difficulty, undefined);
}

// A signed-in search with more private matches than lead the first page goes
// through these one after the other. Its cursors are "part:skip:cursor", where
// `skip` counts the matches the first page has shown already. Other cursors are
// public ones, as they always were.
const SEARCH_PARTS = ["private", "older", "public"] as const;

function searchCursor(cursor: string | null) {
  const [, part, skip, at] = cursor?.match(/^(private|older|public):(\d+):(.*)$/) ?? [];
  return part
    ? { part: part as (typeof SEARCH_PARTS)[number], skip: Number(skip), at: at || null }
    : { part: "public" as const, skip: 0, at: cursor };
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
      // "До 30 минути" is a promise a recipe without a time can't make
      (!maxTime || (recipe.cookingTime !== undefined && recipe.cookingTime <= maxTime)) &&
      tags.every((tag) => recipe.tags?.includes(tag));
    const cards = (recipes: Doc<"recipes">[]) =>
      Promise.all(recipes.map((recipe) => toFeedCard(ctx, recipe, userId)));

    if (args.favoritesOnly && userId) {
      const favorites = await ctx.db
        .query("favorites")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .order("desc")
        .paginate({ ...args.paginationOpts, numItems: Math.min(args.paginationOpts.numItems, FULL_RECIPES_PAGE) });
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
      // Without `endCursor`, which only fits queries by an index
      const { cursor } = args.paginationOpts;
      const numItems = Math.min(args.paginationOpts.numItems, FULL_RECIPES_PAGE);
      const { part, skip, at } = searchCursor(cursor);

      if (part !== "public") {
        const next = SEARCH_PARTS[SEARCH_PARTS.indexOf(part) + 1];
        if (!userId) return { page: [], isDone: false, continueCursor: `${next}:0:` };
        const found = await searchPrivate(ctx, userId, search, difficulty, part === "private" ? false : undefined)
          // The skipped ones are few or small, see `OWN_PRIVATE_SEARCH`
          .paginate({ numItems: numItems + skip, cursor: at });
        const left = Math.max(0, skip - found.page.length);
        return {
          page: await cards(found.page.slice(skip).filter(matches)),
          isDone: false,
          continueCursor: found.isDone ? `${next}:${next === "public" ? 0 : left}:` : `${part}:${left}:${found.continueCursor}`,
        };
      }

      // The same query whoever asks: when somebody turns out to be signed in,
      // Convex runs it again from where it ended, and refuses if it's another
      const found = await ctx.db
        .query("recipes")
        .withSearchIndex("search_recipes", (q) => {
          const text = q.search("searchText", search);
          const scoped = mine ? text.eq("userId", mine) : text.eq("isPublic", true);
          return difficulty ? scoped.eq("difficulty", difficulty) : scoped;
        })
        .paginate({ numItems, cursor: at });

      // A search index can't OR "public" with "mine", so the signed-in user's
      // own private matches are fetched separately and lead the first page.
      if (!userId || mine || cursor !== null) return { ...found, page: await cards(found.page.filter(matches)) };
      const own = await takeWithinBudget(searchOwnPrivate(ctx, userId, search, difficulty), OWN_PRIVATE_SEARCH);
      if (own.isAll) return { ...found, page: await cards([...own.rows, ...found.page].filter(matches)) };
      const lead = own.rows.slice(0, numItems);
      return { page: await cards(lead.filter(matches)), isDone: false, continueCursor: `private:${lead.length}:` };
    }

    const source = mine ? ownRecipes(ctx, mine) : readableRecipes(ctx, userId);
    const result = await source
      .filterWith(async (recipe) => matches(recipe))
      .paginate({
        ...args.paginationOpts,
        maximumRowsRead: FEED_MAX_ROWS_READ,
        maximumBytesRead: PAGE_MAX_BYTES_READ,
      });
    return { ...result, page: await cards(result.page) };
  },
});

/** Everything the recipe page and cook mode show. */
async function toDetail(ctx: QueryCtx, recipe: Doc<"recipes">, userId: string | undefined) {
  return {
    ...recipe,
    draftId: undefined, // Only the form that made it needs to know
    isLarge: undefined,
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

    const recipes = await recipesToChooseFrom(ctx, userId);
    const matcher = pantryMatcher();
    const terms = args.split
      ? splitUnmatchedTerms(typed, (term) =>
          recipes.some((recipe) => matcher.linesWith(recipe, [term]).includes(true))
        )
      : typed;

    const found = recipes.flatMap((recipe) => {
      const has = matcher.linesWith(recipe, terms);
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

    // Equally good ones go in turns by author, everybody's newest first
    const turns = new Map<string, number>();
    const inTurns = found.map((match) => {
      const key = `${match.matchPercentage} ${match.recipe.userId}`;
      const turn = turns.get(key) ?? 0;
      turns.set(key, turn + 1);
      return { match, turn };
    });

    return await Promise.all(
      inTurns
        .sort((a, b) => b.match.matchPercentage - a.match.matchPercentage || a.turn - b.turn)
        .slice(0, 100)
        .map(({ match }) => match)
        .map(async ({ recipe, ...match }) => ({
          ...(await toCard(ctx, recipe, userId)),
          // "Имаш 3 от 11" counts them
          ingredients: recipe.ingredients,
          ...match,
        }))
    );
  },
});

/** A profile shows this many of somebody's newest public recipes, or as many as fit in the bytes. */
const PROFILE_LIMITS = { maxRows: 500, maxBytes: 10 * 1024 * 1024 };

// List public recipes by user
export const listPublic = query({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const currentUserId = (await getUserId(ctx)) ?? undefined;

    const { rows: recipes } = await takeWithinBudget(
      ctx.db
        .query("recipes")
        .withIndex("by_userId_isPublic", (q) => q.eq("userId", args.userId).eq("isPublic", true))
        .order("desc"),
      PROFILE_LIMITS
    );
    return await Promise.all(recipes.map((recipe) => toCard(ctx, recipe, currentUserId)));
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
