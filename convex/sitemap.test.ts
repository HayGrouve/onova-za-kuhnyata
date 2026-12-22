/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

test("lists public recipes only, and only their id and date", async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const recipe = { userId: "a", title: "Тайна", description: "", ingredients: [], steps: [], storageId: "" };
    await ctx.db.insert("recipes", { ...recipe, isPublic: false });
    await ctx.db.insert("recipes", recipe); // older rows can lack the field
    const made = [];
    for (let i = 0; i < 150; i++) made.push(await ctx.db.insert("recipes", { ...recipe, isPublic: true, updatedAt: i }));
    return made;
  });

  const seen = [];
  let cursor: string | null = null;
  do {
    const page: { recipes: { id: string; changedAt: number }[]; next: string | null } = await t.query(
      api.sitemap.publicRecipes,
      { cursor }
    );
    seen.push(...page.recipes);
    cursor = page.next;
  } while (cursor);
  expect(seen).toHaveLength(150);
  expect(seen.map((r) => r.id).sort()).toEqual([...ids].sort());
  expect(Object.keys(seen[0]).sort()).toEqual(["changedAt", "id"]);
  expect(seen[0].changedAt).toBe(149);
});
