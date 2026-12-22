// What app/sitemap.ts lists for search engines.
import { v } from "convex/values";
import { query } from "./_generated/server";

const PAGE = 100;
/** A maximum-size recipe is ~250 KB, so a page is limited by bytes as well. */
const MAX_BYTES = 4 * 1024 * 1024;

/**
 * Public recipes a page at a time, newest first: only the id and when they
 * last changed. `next` is null on the last page.
 */
export const publicRecipes = query({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.object({
    recipes: v.array(v.object({ id: v.id("recipes"), changedAt: v.number() })),
    next: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, { cursor }) => {
    const { page, isDone, continueCursor } = await ctx.db
      .query("recipes")
      .withIndex("by_isPublic", (q) => q.eq("isPublic", true))
      .order("desc")
      .paginate({ numItems: PAGE, cursor: cursor ?? null, maximumBytesRead: MAX_BYTES });
    return {
      // The index already says so; checked again because a cursor comes from outside
      recipes: page
        .filter((recipe) => recipe.isPublic === true)
        .map((recipe) => ({ id: recipe._id, changedAt: recipe.updatedAt ?? recipe._creationTime })),
      next: isDone ? null : continueCursor,
    };
  },
});
