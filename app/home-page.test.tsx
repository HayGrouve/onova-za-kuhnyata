// @vitest-environment node
import { Suspense, type ReactElement } from "react";
import { expect, test, vi } from "vitest";
import { RecipeFeed } from "@/components/RecipeFeed";
import { propsOf, renderComponent } from "@/tests/render-hook";
import { Home } from "./home-page";

const address = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(address.query) }));

async function searchFor(query: string) {
  address.query = new URLSearchParams({ q: query }).toString();
  const content = propsOf(Suspense, Home({ initial: [], signedOut: true })).children as ReactElement;
  const { result } = await renderComponent(content);
  return propsOf(RecipeFeed, result.current).args;
}

test("a list of products is searched for among the products only, not by name as well", async () => {
  expect(await searchFor("баница")).toMatchObject({ search: "баница" });
  expect(await searchFor("яйца, сирене")).toBe("skip");
});
