import { ConvexError, v } from "convex/values";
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

/**
 * Gemini calls all of Кухнята may make in a day, over every account, so many
 * free accounts can't run up the bill. `AI_DAILY_LIMIT` on the Convex
 * deployment overrides it.
 */
export const AI_DAILY_LIMIT = 500;
export const AI_DAILY_MESSAGE =
  "AI достигна дневния си лимит. Утре пак ще работи, а дотогава всичко останало е на линия.";
/** One person's share of it, so nobody can use up everyone's. */
export const AI_DAILY_SHARE = 60;
export const AI_SHARE_MESSAGE =
  "Стигна дневния си лимит за AI. Утре пак ще работи, а дотогава всичко останало е на линия.";
/** Not a Clerk id, so erasing a person's data never touches this counter. */
const EVERYONE = "app:everyone";

function dailyLimit() {
  const set = Number(process.env.AI_DAILY_LIMIT || NaN);
  return Number.isInteger(set) && set >= 0 ? set : AI_DAILY_LIMIT;
}

/**
 * Counts one AI call against today's budgets (UTC days): the person's share
 * and everyone's. Throws the friendly message when either is spent, which
 * takes back whatever this mutation counted. No `userId`: work nobody asked
 * for, like a backfill.
 */
export async function chargeDailyAiCall(ctx: MutationCtx, userId: string | null) {
  // One counter a day; the daily trim removes old ones
  const action = `aiDaily:${new Date(Date.now()).toISOString().slice(0, 10)}`;
  const windowMs = 48 * 60 * MINUTE;
  if (userId && !(await takeQuota(ctx, userId, action, { limit: AI_DAILY_SHARE, windowMs })).ok) {
    throw new ConvexError(AI_SHARE_MESSAGE);
  }
  const limit = dailyLimit();
  if (limit === 0 || !(await takeQuota(ctx, EVERYONE, action, { limit, windowMs })).ok) {
    console.warn(`Shared AI limit of ${limit} calls reached (${action})`);
    throw new ConvexError(AI_DAILY_MESSAGE);
  }
}

/** Another call within something `ai.checkRateLimit` let through: the hourly quota and both daily budgets. */
export const consumeAiCall = internalMutation({
  args: { userId: v.string() },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    const quota = await takeQuota(ctx, userId, "aiCalls", AI_QUOTA);
    if (!quota.ok) throw new ConvexError(rateLimitMessage(quota.retryAfterMs));
    await chargeDailyAiCall(ctx, userId);
    return null;
  },
});

/** `chargeDailyAiCall` for background actions, which have a quota of their own. */
export const consumeDailyAiCall = internalMutation({
  args: { userId: v.union(v.string(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    await chargeDailyAiCall(ctx, userId);
    return null;
  },
});
