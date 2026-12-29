// @vitest-environment node
import { act, type ChangeEvent, type FormEvent } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { Input } from "@/components/ui/input";
import { recipeDrafts } from "@/hooks/use-recipe-draft";
import { fakeStorage, propsOf, renderComponent } from "@/tests/render-hook";
import SettingsPage from "./page";

const server = vi.hoisted(() => ({ user: { name: "Мария" } as object | null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {} }) }));
vi.mock("convex/react", async (original) => ({
  ...(await original<typeof import("convex/react")>()),
  useConvex: () => ({}),
  useQuery: () => server.user,
}));
vi.mock("@/hooks/use-online", async (original) => ({
  ...(await original<typeof import("@/hooks/use-online")>()),
  useOnlineMutation: () => async () => {},
}));
afterEach(() => vi.unstubAllGlobals());

test("„Изтрий данните“ erases the recipe drafts on the device too", async () => {
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("localStorage", fakeStorage());
  vi.stubGlobal("location", { hash: "" });
  const fields = { title: "Мусака", description: "", ingredients: [], steps: [], tags: [], isPublic: true };
  recipeDrafts.keep("maria", { draftId: "d1", fields });

  const { result, render } = await renderComponent(<SettingsPage />);
  await act(async () => propsOf(Input, result.current).onChange!({ target: { value: "ИЗТРИЙ" } } as ChangeEvent<HTMLInputElement>));
  await act(async () => propsOf("form", result.current).onSubmit!({ preventDefault: () => {} } as FormEvent<HTMLFormElement>));
  expect(recipeDrafts.ofNew("maria")).toHaveLength(1);
  server.user = null;
  await render();
  expect(recipeDrafts.ofNew("maria")).toEqual([]);
});
