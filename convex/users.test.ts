/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

// The profile row is found by the Clerk user id (`subject`) alone, whatever
// issuer the token comes from.
async function setup() {
  const t = convexTest(schema, modules);
  await t.run((ctx) =>
    ctx.db.insert("users", { name: "Мария", userId: "user_m" })
  );
  return { t, me: t.withIdentity({ subject: "user_m", tokenIdentifier: "https://new-issuer|user_m" }) };
}

test("getMe finds the profile by subject", async () => {
  const { t, me } = await setup();
  expect((await me.query(api.users.getMe, {}))?.name).toBe("Мария");
  expect(await t.query(api.users.getMe, {})).toBeNull();
});

test("update finds the profile by subject", async () => {
  const { me } = await setup();
  await me.mutation(api.users.update, { bio: "Готвя супи." });
  expect((await me.query(api.users.getMe, {}))?.bio).toBe("Готвя супи.");
});

test("store finds the profile by subject and adds no second row", async () => {
  const { t, me } = await setup();
  await me.mutation(api.users.store, {});
  const rows = await t.run((ctx) => ctx.db.query("users").collect());
  expect(rows).toHaveLength(1);
  expect(rows[0].name).toBe("Мария");
});

test("store says created only on the call that inserts the profile", async () => {
  const t = convexTest(schema, modules);
  const me = t.withIdentity({ subject: "user_new", name: "Нова" });
  expect(await me.mutation(api.users.store, {})).toMatchObject({ created: true });
  expect(await me.mutation(api.users.store, {})).toMatchObject({ created: false });
  expect(await t.mutation(api.users.store, {})).toBeNull();
});

test("store writes no tokenIdentifier on a new profile", async () => {
  const t = convexTest(schema, modules);
  const me = t.withIdentity({ subject: "user_new", name: "Нова", tokenIdentifier: "https://clerk.example.com|user_new" });
  await me.mutation(api.users.store, {});
  const rows = await t.run((ctx) => ctx.db.query("users").collect());
  expect(rows).toHaveLength(1);
  expect("tokenIdentifier" in rows[0]).toBe(false);
});

test("store on an existing profile is not a new chef", async () => {
  const { me } = await setup();
  expect(await me.mutation(api.users.store, {})).toMatchObject({ created: false });
});

// Under `customJwt` the Clerk picture arrives as the raw `picture` claim
test("store takes the avatar from the picture claim on a new profile", async () => {
  const t = convexTest(schema, modules);
  const me = t.withIdentity({
    subject: "user_n",
    name: "Нина",
    picture: "https://img.clerk.com/nina",
  });
  await me.mutation(api.users.store, {});
  expect((await me.query(api.users.getMe, {}))?.avatarUrl).toBe("https://img.clerk.com/nina");
});

describe("photo", () => {
  const picture = (n: string) => `https://img.clerk.com/${n}`;
  async function withPhotos() {
    const { t } = await setup();
    const as = (n: string) =>
      t.withIdentity({ subject: "user_m", tokenIdentifier: "https://new-issuer|user_m", picture: picture(n) });
    const upload = (type = "image/jpeg") => t.run((ctx) => ctx.storage.store(new Blob(["photo"], { type })));
    const shown = async () => (await t.query(api.users.get, { userId: "user_m" }))?.avatarUrl;
    const exists = (id: Id<"_storage">) => t.run(async (ctx) => (await ctx.db.system.get(id)) !== null);
    return { t, as, upload, shown, exists };
  }

  test("follows the Акаунт until they choose their own", async () => {
    const { as, upload, shown, exists } = await withPhotos();
    await as("one").mutation(api.users.store, {});
    await as("two").mutation(api.users.store, {});
    expect(await shown()).toBe(picture("two"));

    const first = await upload();
    await as("two").mutation(api.users.update, { bio: "", avatar: { storageId: first } });
    await as("three").mutation(api.users.store, {});
    expect(await shown()).not.toContain("img.clerk.com");
    expect(await shown()).toBeTruthy();

    // A new photo replaces the file, and going back to the Акаунт one drops it
    const second = await upload();
    await as("three").mutation(api.users.update, { bio: "", avatar: { storageId: second } });
    expect(await exists(first)).toBe(false);
    await as("three").mutation(api.users.update, { bio: "", avatar: "account" });
    expect(await shown()).toBe(picture("three"));
    expect(await exists(second)).toBe(false);
  });

  test("a removed photo stays removed", async () => {
    const { as, shown } = await withPhotos();
    await as("one").mutation(api.users.store, {});
    await as("one").mutation(api.users.update, { bio: "", avatar: "none" });
    await as("one").mutation(api.users.store, {});
    await as("two").mutation(api.users.store, {});
    expect(await shown()).toBeUndefined();
    // Saving the text alone doesn't change that
    await as("two").mutation(api.users.update, { bio: "Готвя." });
    await as("two").mutation(api.users.store, {});
    expect(await shown()).toBeUndefined();
  });

  test("an older page removes with an empty link, and can't set a new one", async () => {
    const { as, shown } = await withPhotos();
    // No photo to remove: a later Акаунт one still arrives
    await as("one").mutation(api.users.update, { bio: "а", avatarUrl: "" });
    await as("one").mutation(api.users.store, {});
    expect(await shown()).toBe(picture("one"));
    await as("one").mutation(api.users.update, { bio: "б", avatarUrl: picture("one") });
    await expect(
      as("one").mutation(api.users.update, { bio: "", avatarUrl: "https://example.com/me.png" })
    ).rejects.toThrow("Презареди");
    await as("one").mutation(api.users.update, { bio: "", avatarUrl: "" });
    await as("one").mutation(api.users.store, {});
    expect(await shown()).toBeUndefined();
  });

  test("a link saved before uploads is no longer shown to anyone", async () => {
    const { t, as, shown } = await withPhotos();
    await t.run(async (ctx) => {
      const user = await ctx.db.query("users").first();
      await ctx.db.patch(user!._id, { avatarUrl: "https://tracker.example.com/me.png" });
    });
    expect(await shown()).toBeUndefined();
    expect((await as("one").query(api.users.getMe, {}))?.avatarUrl).toBeUndefined();
  });

  test("only a small photo nobody else uses", async () => {
    const { t, as, upload } = await withPhotos();
    const set = (storageId: Id<"_storage">) => as("one").mutation(api.users.update, { bio: "", avatar: { storageId } });
    await expect(set(await upload("image/svg+xml"))).rejects.toThrow("JPG");
    await expect(set(await upload("text/html"))).rejects.toThrow("JPG");

    const recipePhoto = await upload();
    await t.withIdentity({ subject: "user_b" }).mutation(api.recipes.create, {
      title: "Супа",
      description: "",
      ingredients: ["вода"],
      steps: ["Свари."],
      storageId: recipePhoto,
      isPublic: true,
    });
    await expect(set(recipePhoto)).rejects.toThrow("ползва другаде");
    const theirs = await upload();
    await t.run((ctx) => ctx.db.insert("users", { name: "Боб", userId: "user_b", avatarStorageId: theirs }));
    await expect(set(theirs)).rejects.toThrow("ползва другаде");
  });

  test("the daily clean-up keeps it, and erasing the account deletes it", async () => {
    vi.useFakeTimers();
    try {
      const { t, as, upload, exists } = await withPhotos();
      const photo = await upload();
      await as("one").mutation(api.users.update, { bio: "", avatar: { storageId: photo } });
      vi.advanceTimersByTime(8 * 24 * 60 * 60 * 1000);
      await t.mutation(internal.storageCleanup.deleteOrphanUploads, {});
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      expect(await exists(photo)).toBe(true);

      await t.mutation(internal.accountDeletion.deleteUserData, { userId: "user_m", keepRateLimits: false });
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      expect(await exists(photo)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
