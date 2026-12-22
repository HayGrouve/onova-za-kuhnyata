import { mergedStream, stream } from "convex-helpers/server/stream";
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

/**
 * Upper bound for queries that need every readable recipe at once (the planner
 * picker, pantry search, auto-fill), so they stay within Convex read limits as
 * the public catalogue grows. The newest recipes win.
 */
export const READABLE_RECIPES_LIMIT = 1000;

/**
 * Bytes of recipes a whole-catalogue read may return. A single maximum-size
 * recipe is ~500 KB in Cyrillic, so a row cap alone isn't enough.
 */
export const READ_BYTES_BUDGET = 4 * 1024 * 1024;

/** Bytes it may read to find them; Convex stops a function after 16 MiB. */
const MAX_BYTES_READ = 10 * 1024 * 1024;

/**
 * One person's part of the budget, so a few of them can't push everyone
 * else's recipes out of product search. Room for ~500 ordinary recipes.
 */
const AUTHOR_BYTES_BUDGET = 1024 * 1024;

const encoder = new TextEncoder();

/**
 * Takes rows from a stream until the row cap or the byte budget runs out.
 * Rows with a `userId` past that person's part of the budget are skipped.
 */
export async function takeWithinBudget<T extends { userId?: string }>(
  rows: AsyncIterable<T | null | undefined>,
  maxRows = READABLE_RECIPES_LIMIT,
  maxBytes = READ_BYTES_BUDGET
): Promise<T[]> {
  const taken: T[] = [];
  const perAuthor = new Map<string, number>();
  let bytes = 0;
  let bytesRead = 0;
  for await (const row of rows) {
    // Filtered streams yield null for the rows they skip
    if (row == null) continue;
    // Approximate document size; close enough to stay well under the limit
    const size = encoder.encode(JSON.stringify(row)).length;
    bytesRead += size;
    if (bytes + size > maxBytes) break;
    const authorBytes = (perAuthor.get(row.userId ?? "") ?? 0) + size;
    if (row.userId === undefined || authorBytes <= AUTHOR_BYTES_BUDGET) {
      if (row.userId !== undefined) perAuthor.set(row.userId, authorBytes);
      bytes += size;
      taken.push(row);
    }
    if (taken.length >= maxRows || bytesRead > MAX_BYTES_READ) break;
  }
  return taken;
}

/**
 * Rows a single feed page may read, including ones filters skip, before it
 * returns short (the client then offers "Load more"). Stream pagination can't
 * cap bytes, so this keeps a page of maximum-size recipes under 16 MiB.
 */
export const FEED_MAX_ROWS_READ = 40;
