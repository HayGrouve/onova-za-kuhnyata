// @vitest-environment node
import { Suspense, type ReactElement } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { CookLink } from "@/components/cook/CookLink";
import { propsOf, renderComponent } from "@/tests/render-hook";
import RecipeDetailClient, { type RecipeDetail } from "./RecipeDetailClient";

const auth = vi.hoisted(() => ({ isLoaded: true, isSignedIn: false }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => auth }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => "/recipe/abc",
  useSearchParams: () => new URLSearchParams("people=6"),
}));
vi.mock("convex/react", async (original) => ({
  ...(await original<typeof import("convex/react")>()),
  useConvexAuth: () => ({ isLoading: false, isAuthenticated: auth.isSignedIn }),
  useQuery: () => undefined,
}));
vi.mock("@/hooks/use-online", () => ({ useIsOffline: () => false, useOnlineMutation: () => () => {} }));
vi.mock("@/hooks/use-shopping-list", () => ({ useListChanges: () => ({}) }));
afterEach(() => vi.unstubAllGlobals());

async function cookLink(isSignedIn: boolean) {
  auth.isSignedIn = isSignedIn;
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("localStorage", { getItem: () => null });
  const initial = { _id: "abc", title: "Мусака", servings: 4, ingredients: ["картофи"], steps: ["Печи."] } as unknown as RecipeDetail;
  const content = propsOf(Suspense, RecipeDetailClient({ id: "abc", initial })).children as ReactElement;
  const { result } = await renderComponent(content);
  return propsOf(CookLink, result.current).href;
}

test("signing in to cook leads to cooking for the number of people chosen on the page", async () => {
  const cooking = await cookLink(true);
  expect(cooking).toBe("/recipe/abc/cook?people=6");
  expect(await cookLink(false)).toBe(`/sign-in?redirect_url=${encodeURIComponent(cooking as string)}`);
});
