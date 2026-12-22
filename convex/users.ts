import { v, ConvexError } from "convex/values";
import type { UserIdentity } from "convex/server";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { getIdentity, getUserId, requireUserId } from "./lib/auth";
import { FALLBACK_NAME, nextSyncedAuthName } from "./lib/names";

const MAX_BIO = 500;

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];

function isClerkImage(url: string) {
  try {
    const { hostname, protocol } = new URL(url);
    return protocol === "https:" && hostname === "img.clerk.com";
  } catch {
    return false;
  }
}

/**
 * The photo to show, or undefined for initials: an uploaded one, else the
 * Акаунт one. Links to other sites, which could be saved until December 2026,
 * are not shown: whoever runs such a site would see every visitor's address.
 */
export async function avatarOf(ctx: QueryCtx, user: Doc<"users">) {
  if (user.avatarStorageId) return (await ctx.storage.getUrl(user.avatarStorageId)) ?? undefined;
  return user.avatarUrl && isClerkImage(user.avatarUrl) ? user.avatarUrl : undefined;
}

/** Refuses anything but a small photo that nothing else uses. */
async function assertAvatar(ctx: MutationCtx, storageId: Id<"_storage">, userId: string) {
  const file = await ctx.db.system.get(storageId);
  if (!file) throw new ConvexError("Снимката не се качи както трябва. Добави я пак.");
  if (!file.contentType || !AVATAR_TYPES.includes(file.contentType) || file.size > MAX_AVATAR_BYTES) {
    throw new ConvexError("Снимката трябва да е JPG, PNG или WebP под 5 MB.");
  }
  // Recipe photo ids are public. A photo with two owners would vanish from
  // one of them when the other replaces it.
  const recipe = await ctx.db
    .query("recipes")
    .withIndex("by_storageId", (q) => q.eq("storageId", storageId))
    .first();
  const owner = await ctx.db
    .query("users")
    .withIndex("by_avatarStorageId", (q) => q.eq("avatarStorageId", storageId))
    .first();
  if (recipe || (owner && owner.userId !== userId)) {
    throw new ConvexError("Тази снимка вече се ползва другаде. Качи я пак.");
  }
}

/**
 * The Clerk profile picture from the token's `picture` claim. Under
 * `customJwt` claims arrive under their own names, untyped.
 */
function tokenPicture(identity: UserIdentity) {
  return typeof identity.picture === "string" ? identity.picture : undefined;
}

/** The profile row of a Clerk user, found by `subject` (stored as `userId`). */
async function findUser(ctx: QueryCtx, userId: string) {
  return await ctx.db
    .query("users")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();
}

export const get = query({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .unique();
    if (!user) return null;
    // Public profile: never expose email or the auth token identifier
    return {
      _id: user._id,
      userId: user.userId,
      name: user.name,
      bio: user.bio,
      avatarUrl: await avatarOf(ctx, user),
    };
  },
});

export const getMe = query({
  handler: async (ctx) => {
    const userId = await getUserId(ctx);
    if (!userId) {
      return null;
    }
    const user = await findUser(ctx, userId);
    return user && { ...user, avatarUrl: await avatarOf(ctx, user) };
  },
});

export const update = mutation({
  args: {
    bio: v.string(),
    /** An uploaded photo, none at all, or the one from the Акаунт. Omitted: no change. */
    avatar: v.optional(
      v.union(v.object({ storageId: v.id("_storage") }), v.literal("none"), v.literal("account"))
    ),
    /** From pages opened before photos were uploaded; "" removes the photo. */
    avatarUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await getIdentity(ctx);
    const userId = await requireUserId(ctx);
    const user = await findUser(ctx, userId);

    if (!user) {
      throw new ConvexError("Няма такъв готвач.");
    }

    const bio = args.bio.trim();
    if (bio.length > MAX_BIO) {
      throw new ConvexError(`Текстът за теб може да е най-много ${MAX_BIO} знака.`);
    }

    let avatar = args.avatar;
    if (!avatar && args.avatarUrl !== undefined) {
      const link = args.avatarUrl.trim();
      const shown = await avatarOf(ctx, user);
      if (!link) avatar = shown ? "none" : undefined;
      else if (link !== shown && link !== user.avatarUrl) {
        throw new ConvexError("Снимката вече се качва, а не се слага с линк. Презареди страницата.");
      }
    }

    const photo: Partial<Doc<"users">> = {};
    if (avatar === "none") {
      Object.assign(photo, { avatarStorageId: undefined, avatarUrl: undefined, avatarRemoved: true });
    } else if (avatar === "account") {
      const picture = identity ? tokenPicture(identity) : undefined;
      Object.assign(photo, { avatarStorageId: undefined, avatarUrl: picture, avatarRemoved: undefined });
    } else if (avatar) {
      await assertAvatar(ctx, avatar.storageId, userId);
      Object.assign(photo, { avatarStorageId: avatar.storageId, avatarUrl: undefined, avatarRemoved: undefined });
    }
    await ctx.db.patch(user._id, { bio, ...photo });
    const old = user.avatarStorageId;
    if (old && "avatarStorageId" in photo && photo.avatarStorageId !== old && (await ctx.db.system.get(old))) {
      await ctx.storage.delete(old);
    }
  },
});

/**
 * Syncs the signed-in user's profile from their token. `created` is true only
 * on the call that inserts the profile, so the client can welcome a new chef
 * once (the install prompt).
 */
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await getIdentity(ctx);
    if (!identity) {
      return null;
    }
    const userId = identity.subject;
    const user = await findUser(ctx, userId);

    if (user !== null) {
      // Follow the Акаунт picture only while they haven't uploaded their own
      // or taken it down
      const usesClerkAvatar =
        !user.avatarStorageId && !user.avatarRemoved && (!user.avatarUrl || isClerkImage(user.avatarUrl));
      const avatarUrl = usesClerkAvatar ? tokenPicture(identity) : user.avatarUrl;
      // A token without a name (an email code sign-in) never renames anyone;
      // names change on /akaunt and arrive with the next token.
      const name = nextSyncedAuthName(user.name, identity.name);
      if (name !== undefined || user.avatarUrl !== avatarUrl) {
        await ctx.db.patch(user._id, {
          ...(name !== undefined && { name }),
          avatarUrl,
        });
      }
      if (name !== undefined) {
        await ctx.scheduler.runAfter(0, internal.recipes.refreshAuthorName, {
          userId,
          name,
        });
      }
      return { userId: user._id, created: false };
    }

    // Clerk accounts don't always have a name (e.g. email-only sign-up). The
    // name is public, so don't fall back to part of the email address.
    const name = identity.name?.trim() || FALLBACK_NAME;
    // Recipes saved before the profile existed have no author name yet
    await ctx.scheduler.runAfter(0, internal.recipes.refreshAuthorName, {
      userId,
      name,
    });
    // Email is not stored; rows are found by `userId`
    const id = await ctx.db.insert("users", {
      name,
      userId,
      avatarUrl: tokenPicture(identity),
    });
    return { userId: id, created: true };
  },
});
