import { mergedStream, stream } from "convex-helpers/server/stream";
import { getConvexSize, getDocumentSize } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { QueryCtx } from "./_generated/server";
import schema from "./schema";
import { canReadRecipe } from "./access";

/**
 * Recipes a caller may read, newest first, read through indexes instead of
 * scanning the table: public recipes, plus the caller's own private ones.
 *
 * Paginating this stream needs `endCursor` pinning on the client, so use
 * `usePaginatedQuery` from `convex-helpers/react` for queries built on it.
 */
export function readableRecipes(ctx: QueryCtx, userId: string | undefined) {
  const recipes = stream(ctx.db, schema).query("recipes");
  const publicRecipes = recipes
    .withIndex("by_isPublic", (q) => q.eq("isPublic", true))
    .order("desc")
    // A page cursor comes from the client, so every row is checked again
    .filterWith(async (recipe) => canReadRecipe(recipe, userId));
  if (!userId) return publicRecipes;
  const ownPrivate = stream(ctx.db, schema)
    .query("recipes")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .order("desc")
    // Their public recipes already come from the public stream
    .filterWith(async (recipe) => recipe.isPublic !== true && canReadRecipe(recipe, userId));
  return mergedStream([publicRecipes, ownPrivate], ["_creationTime"]);
}

/** The caller's own recipes, newest first. */
export function ownRecipes(ctx: QueryCtx, userId: string) {
  return stream(ctx.db, schema)
    .query("recipes")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .order("desc")
    .filterWith(async (recipe) => recipe.userId === userId);
}

// --- Many recipes at once ----------------------------------------------------------
//
// Pantry search and planning a week choose from many recipes in one function,
// and Convex functions have limits. Recipes differ in length, so what is read
// is counted in bytes and not only in rows.

const KiB = 1024;
const MiB = 1024 * KiB;

/** Recipes of ordinary size one such read may return. */
export const READABLE_RECIPES_LIMIT = 1000;
/** How many of them may be the caller's own, so there is room for others. */
const OWN_RECIPES_LIMIT = 500;
/** Large recipes that may come on top of those. */
const LARGE_RECIPES_LIMIT = 50;

/** A recipe over this is marked `isLarge`; four times a long ordinary one. */
export const LARGE_RECIPE_BYTES = 20 * KiB;

/** What one such read may load in all. */
const ALL_BYTES = 14 * MiB;
const OWN_BYTES = 2.5 * MiB;
/** Large recipes have the rest: at least 2 MiB, more when there is less to read before them. */
const ORDINARY_BYTES = 9 * MiB;

/** Bytes a mutation may load of the recipes on somebody's plan. */
export const READ_BYTES_BUDGET = 4 * MiB;

type Budget = { maxBytes: number; maxRows: number };
type Recipes = Doc<"recipes">[];

const sizeOf = (rows: Recipes) => rows.reduce((sum, row) => sum + getDocumentSize(row), 0);

/** Reads recipes in order until the rows or the bytes run out. */
export async function takeWithinBudget(
  rows: AsyncIterable<Doc<"recipes">>,
  { maxBytes, maxRows }: Budget
): Promise<{ rows: Recipes; isAll: boolean }> {
  const taken: Recipes = [];
  let bytesRead = 0;
  for await (const row of rows) {
    taken.push(row);
    bytesRead += getDocumentSize(row);
    if (taken.length >= maxRows || bytesRead >= maxBytes) return { rows: taken, isAll: false };
  }
  return { rows: taken, isAll: true };
}

/**
 * Other people's public recipes of one kind, a fair share from each: first
 * everybody's newest, then whoever has the fewest bytes so far is next, with
 * their newest one not taken yet. What some don't use goes to the rest.
 *
 * The first round jumps from author to author in the index, in the order of
 * their ids.
 */
async function fairShare(ctx: QueryCtx, me: string, isLarge: true | undefined, { maxBytes, maxRows }: Budget) {
  const taken: Recipes = [];
  let bytesRead = 0;
  const isFull = () => taken.length >= maxRows || bytesRead >= maxBytes;
  const take = (row: Doc<"recipes">) => {
    const size = getDocumentSize(row);
    bytesRead += size;
    if (row.userId !== me) taken.push(row);
    return size;
  };

  let authors: { bytes: number; rest: AsyncIterator<Doc<"recipes">> }[] = [];
  for (let last: string | null = null; !isFull(); ) {
    const before: string | null = last;
    const newest: Doc<"recipes"> | null = await ctx.db
      .query("recipes")
      .withIndex("by_isPublic_isLarge_userId", (q) => {
        const kind = q.eq("isPublic", true).eq("isLarge", isLarge);
        return before === null ? kind : kind.lt("userId", before);
      })
      .order("desc")
      .first();
    if (!newest) break;
    last = newest.userId;
    const bytes = take(newest);
    if (last === me) continue; // their own come separately
    const rest = ctx.db
      .query("recipes")
      .withIndex("by_isPublic_isLarge_userId", (q) =>
        q.eq("isPublic", true).eq("isLarge", isLarge).eq("userId", newest.userId).lt("_creationTime", newest._creationTime)
      )
      .order("desc");
    authors.push({ bytes, rest: rest[Symbol.asyncIterator]() });
  }

  while (authors.length > 0 && !isFull()) {
    const level = authors.reduce((least, { bytes }) => Math.min(least, bytes), Infinity) + LARGE_RECIPE_BYTES;
    const withMore: typeof authors = [];
    for (const author of authors) {
      let isDone = false;
      while (author.bytes < level && !isDone && !isFull()) {
        const next = await author.rest.next();
        if (next.done) isDone = true;
        else author.bytes += take(next.value);
      }
      if (!isDone) withMore.push(author);
    }
    authors = withMore;
  }
  return { rows: taken, bytesRead };
}

/**
 * The recipes a person can choose from, newest first: their own, then other
 * people's public ones, a fair share from everybody. Large recipes are read
 * separately.
 *
 * A recipe saved before `isLarge` existed counts as ordinary until
 * `recipes:markLargeRecipes` has run.
 */
export async function recipesToChooseFrom(ctx: QueryCtx, userId: string) {
  const { rows: own } = await takeWithinBudget(
    ctx.db
      .query("recipes")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .order("desc"),
    { maxBytes: OWN_BYTES, maxRows: OWN_RECIPES_LIMIT }
  );
  const ordinary = await fairShare(ctx, userId, undefined, {
    maxBytes: ORDINARY_BYTES,
    maxRows: READABLE_RECIPES_LIMIT - own.length,
  });
  const large = await fairShare(ctx, userId, true, {
    maxBytes: ALL_BYTES - sizeOf(own) - ordinary.bytesRead,
    maxRows: LARGE_RECIPES_LIMIT,
  });
  return [...own, ...ordinary.rows, ...large.rows].sort((a, b) => b._creationTime - a._creationTime);
}

/** The `isLarge` a recipe with these fields is saved with. */
export function sizeMark(
  recipe: Pick<Doc<"recipes">, "title" | "description" | "ingredients" | "steps"> &
    Partial<Pick<Doc<"recipes">, "ingredientKeys" | "ingredientAmounts">>
): true | undefined {
  const { title, description, ingredients, steps, ingredientKeys, ingredientAmounts } = recipe;
  const parts = [title, description, ingredients, steps, ingredientKeys, ingredientAmounts];
  const size = parts.reduce<number>((sum, part) => sum + (part === undefined ? 0 : getConvexSize(part)), 0);
  return size > LARGE_RECIPE_BYTES ? true : undefined;
}

// --- Pages -------------------------------------------------------------------------

/**
 * What one page of the feed may read, including recipes the filters skip,
 * before it returns short (the client then asks for more).
 */
export const FEED_MAX_ROWS_READ = 40;
export const PAGE_MAX_BYTES_READ = 8 * MiB;
