import { v } from "convex/values";
import { internalMutation, MutationCtx } from "./_generated/server";

export type Quota = { limit: number; windowMs: number };

/**
 * What a caller sees when a limit stops them. The UI reads the seconds back
 * out of it for a countdown (components/import/lib.ts `rateLimitSeconds`).
 */
export function rateLimitMessage(retryAfterMs: number) {
  const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
  return `Твърде често. Изчакай ${seconds} ${seconds === 1 ? "секунда" : "секунди"}.`;
}

const MINUTE = 60 * 1000;

/** Background ingredient tagging (one Gemini call per recipe save). */
export const TAGGING_QUOTA: Quota = { limit: 30, windowMs: 60 * MINUTE };
/**
 * All on-demand AI features together (import, meal planning, Organize). Each
 * also has its own 30 s cooldown; this caps what one account can spend.
 */
export const AI_QUOTA: Quota = { limit: 40, windowMs: 60 * MINUTE };
/** Outbound page and image fetches made by recipe import. */
export const IMPORT_FETCH_QUOTA: Quota = { limit: 20, windowMs: 10 * MINUTE };

/** Recipes one person can add, and photos they can upload, in a day. */
export const NEW_RECIPES_QUOTA: Quota = { limit: 100, windowMs: 24 * 60 * MINUTE };
export const UPLOADS_QUOTA: Quota = { limit: 200, windowMs: 24 * 60 * MINUTE };

/**
 * Fixed-window counter: allows `limit` calls per `windowMs` per user and
 * action. Mutations are serializable, so concurrent calls can't overspend.
 */
export async function takeQuota(
  ctx: MutationCtx,
  userId: string,
  action: string,
  { limit, windowMs }: Quota
): Promise<{ ok: true } | { ok: false; retryAfterMs: number }> {
  const now = Date.now();
  const row = await ctx.db
    .query("rateLimits")
    .withIndex("by_user_action", (q) => q.eq("userId", userId).eq("action", action))
    .first();

  // lastCalledAt holds the start of the current window
  if (!row || now - row.lastCalledAt >= windowMs) {
    if (row) await ctx.db.patch(row._id, { lastCalledAt: now, count: 1 });
    else await ctx.db.insert("rateLimits", { userId, action, lastCalledAt: now, count: 1 });
    return { ok: true };
  }
  const count = row.count ?? 1;
  if (count >= limit) {
    return { ok: false, retryAfterMs: row.lastCalledAt + windowMs - now };
  }
  await ctx.db.patch(row._id, { count: count + 1 });
  return { ok: true };
}

/** `takeQuota` for actions, which can't touch the database directly. */
export const consume = internalMutation({
  args: { userId: v.string(), action: v.string(), limit: v.number(), windowMs: v.number() },
  handler: (ctx, { userId, action, limit, windowMs }) =>
    takeQuota(ctx, userId, action, { limit, windowMs }),
});
