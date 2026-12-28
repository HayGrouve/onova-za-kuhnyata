/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { act, useEffect, useState } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { api } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import { mount } from "@/tests/render-hook";
import { RecipeFeed } from "./RecipeFeed";

type ListArgs = typeof api.recipes.list._args;
type Page = typeof api.recipes.list._returnType;

const here = vi.hoisted(() => ({ userId: null as string | null, ask: null as unknown as (args: unknown) => Promise<unknown> }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => ({ userId: here.userId }) }));
vi.mock("convex/react", () => ({
  useConvexAuth: () => ({ isAuthenticated: here.userId !== null }),
  useConvex: () => ({ logger: console }),
  /** Like Convex: when the person changes, every query is asked again as it is. */
  useQueries(queries: Record<string, { args: unknown }>) {
    const [answers, setAnswers] = useState<Record<string, unknown>>({});
    const ids = Object.entries(queries).map(([key, { args }]) => [key, JSON.stringify([here.userId, args])]);
    const missing = ids.map(([, id]) => id).filter((id) => !(id in answers)).join("\n");
    useEffect(() => {
      for (const id of missing.split("\n").filter(Boolean)) {
        void here.ask(JSON.parse(id)[1]).then((answer) => setAnswers((now) => ({ ...now, [id]: answer })));
      }
    }, [missing]);
    return Object.fromEntries(ids.map(([key, id]) => [key, answers[id]]));
  },
}));

const recipe = { description: "", ingredients: ["кори"], steps: ["Печи."], storageId: "", searchText: "баница" };
let t: ReturnType<typeof convexTest>;
/** How many questions still wait for an answer. */
let open = 0;

beforeEach(async () => {
  here.userId = null;
  t = convexTest(schema, import.meta.glob("../convex/**/*.ts"));
  here.ask = (args) => {
    const person = here.userId ? t.withIdentity({ subject: here.userId }) : t;
    open++;
    return person.query(api.recipes.list, args as ListArgs).finally(() => open--);
  };
  await t.run(async (ctx) => {
    for (let i = 0; i < 60; i++) await ctx.db.insert("recipes", { ...recipe, title: `Тайна ${i}`, userId: "maria", isPublic: false });
    for (let i = 0; i < 32; i++) await ctx.db.insert("recipes", { ...recipe, title: `Обща ${i}`, userId: "ivan", isPublic: true });
  });
});

async function openSearch() {
  let feed = { recipes: [] as Page["page"], status: "", loadMore: () => {} };
  const { render } = await mount(() => (
    <RecipeFeed args={{ search: "баница" }}>
      {(now) => {
        feed = now;
        return null;
      }}
    </RecipeFeed>
  ));
  const settle = async () => {
    do await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    while (open > 0);
  };
  await settle();
  return {
    titles: () => feed.recipes.map(({ title }) => title.split(" ")[0]),
    count: () => new Set(feed.recipes.map(({ _id }) => _id)).size,
    signIn: async (userId: string | null) => {
      here.userId = userId;
      await render();
      await settle();
    },
    showAll: async () => {
      for (let i = 0; i < 20 && feed.status !== "Exhausted"; i++) {
        await act(async () => feed.loadMore());
        await settle();
      }
    },
  };
}

test("a search shows a full page without asking for more", async () => {
  const search = await openSearch();
  expect(search.titles()).toHaveLength(24);
});

test("signing out in the middle of a list starts it from the beginning", async () => {
  here.userId = "maria";
  const search = await openSearch();
  await search.showAll();
  expect([search.titles().length, search.count()]).toEqual([92, 92]);

  await search.signIn(null);
  expect(new Set(search.titles())).toEqual(new Set(["Обща"]));
  expect(search.titles()).toHaveLength(24);
  await search.showAll();
  expect([search.titles().length, search.count()]).toEqual([32, 32]);
});

test("signing in in the middle of a list shows your own recipes too", async () => {
  const search = await openSearch();
  await search.showAll();
  await search.signIn("maria");
  expect(search.titles()[0]).toBe("Тайна");
  await search.showAll();
  expect([search.titles().length, search.count()]).toEqual([92, 92]);
});
