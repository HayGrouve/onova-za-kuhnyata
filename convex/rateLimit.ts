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
/** Not a Clerk id, so erasing a person's data never touches this counter. */
const EVERYONE = "app:everyone";

function dailyLimit() {
  const set = Number(process.env.AI_DAILY_LIMIT || NaN);
  return Number.isInteger(set) && set >= 0 ? set : AI_DAILY_LIMIT;
}

/** Counts one AI call against today's shared budget (UTC days); false when it's spent. */
export async function takeDailyAiCall(ctx: MutationCtx): Promise<boolean> {
  const limit = dailyLimit();
  if (limit === 0) return false;
  const today = new Date(Date.now()).toISOString().slice(0, 10);
  // One counter a day; the daily trim removes old ones
  const taken = await takeQuota(ctx, EVERYONE, `aiDaily:${today}`, { limit, windowMs: 48 * 60 * MINUTE });
  if (!taken.ok) console.warn(`Shared AI limit of ${limit} calls reached for ${today}`);
  return taken.ok;
}

/** `takeDailyAiCall` for actions. Throws the friendly message when the budget is spent. */
export const consumeDailyAiCall = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await takeDailyAiCall(ctx))) throw new ConvexError(AI_DAILY_MESSAGE);
    return null;
  },
});
