// Deletes uploads no recipe or profile uses. Upload URLs hand out storage before a recipe
// exists (the create form, photo import), so abandoned forms leave files behind.
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";

/** Files younger than this are left alone: someone may still be filling in the form. */
export const ORPHAN_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
const BATCH = 100;

export const deleteOrphanUploads = internalMutation({
  args: {
    // "check" walks the recipes first; "sweep" then deletes unused files
    phase: v.optional(v.union(v.literal("check"), v.literal("sweep"))),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  returns: v.object({ deleted: v.number(), aborted: v.boolean() }),
  handler: async (ctx, { phase = "check", cursor }) => {
    if (phase === "check") {
      // Recipes reference photos by id string. If any id isn't a current-format
      // storage id, the by_storageId lookups below can't be trusted to find its
      // file, so delete nothing rather than risk removing a live photo.
      // Small batches: a maximum-size recipe is ~250 KB.
      const recipes = await ctx.db
        .query("recipes")
        .paginate({ numItems: 20, cursor: cursor ?? null });
      for (const recipe of recipes.page) {
        if (recipe.storageId && !ctx.db.system.normalizeId("_storage", recipe.storageId)) {
          console.error(`Skipping upload cleanup: recipe ${recipe._id} has an unrecognised storageId`);
          return { deleted: 0, aborted: true };
        }
      }
      await ctx.scheduler.runAfter(0, internal.storageCleanup.deleteOrphanUploads, {
        phase: recipes.isDone ? "sweep" : "check",
        cursor: recipes.isDone ? null : recipes.continueCursor,
      });
      return { deleted: 0, aborted: false };
    }

    const cutoff = Date.now() - ORPHAN_GRACE_MS;
    const page = await ctx.db.system
      .query("_storage")
      .order("asc")
      .paginate({ numItems: BATCH, cursor: cursor ?? null });

    let deleted = 0;
    let reachedRecent = false;
    for (const file of page.page) {
      if (file._creationTime > cutoff) {
        reachedRecent = true;
        break;
      }
      const recipe = await ctx.db
        .query("recipes")
        .withIndex("by_storageId", (q) => q.eq("storageId", file._id))
        .first();
      const usedBy =
        recipe ??
        (await ctx.db
          .query("users")
          .withIndex("by_avatarStorageId", (q) => q.eq("avatarStorageId", file._id))
          .first());
      if (!usedBy) {
        await ctx.storage.delete(file._id);
        deleted++;
      }
    }

    if (!page.isDone && !reachedRecent) {
      await ctx.scheduler.runAfter(0, internal.storageCleanup.deleteOrphanUploads, {
        phase: "sweep",
        cursor: page.continueCursor,
      });
    }
    return { deleted, aborted: false };
  },
});
