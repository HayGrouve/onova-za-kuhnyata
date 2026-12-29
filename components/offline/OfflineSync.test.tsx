import { beforeEach, expect, test, vi } from "vitest";
import { recipeDrafts } from "@/hooks/use-recipe-draft";
import { fakeStorage, mount } from "@/tests/render-hook";
import { OfflineSync } from "./OfflineSync";

const auth = vi.hoisted(() => ({ isLoaded: true, userId: "maria" as string | null }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => auth, useClerk: () => ({ status: "ready" }) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("convex/react", async (original) => ({
  ...(await original<typeof import("convex/react")>()),
  useConvexAuth: () => ({ isAuthenticated: false }),
  useConvexConnectionState: () => ({ isWebSocketConnected: false }),
  useMutation: () => vi.fn(),
  useQuery: () => undefined,
}));

const fields = { title: "Мусака", description: "", ingredients: [], steps: [], tags: [], isPublic: true };
const SIGNED_IN = "__client_uat=1700000000";

beforeEach(() => {
  vi.stubGlobal("localStorage", fakeStorage());
  recipeDrafts.keep("maria", { draftId: "d1", fields });
});

/** What happens to Maria's drafts when somebody else, or nobody, is here after her. */
async function after({ cookie, ...person }: { isLoaded: boolean; userId: string | null; cookie: string }, isOnline = true) {
  vi.stubGlobal("navigator", { onLine: isOnline });
  Object.assign(auth, { isLoaded: true, userId: "maria" });
  const { page, render, unmount } = await mount(() => <OfflineSync />, { cookie: SIGNED_IN });
  expect(recipeDrafts.ofNew("maria")).toHaveLength(1);
  Object.assign(auth, person);
  page.cookie = cookie;
  await render();
  await unmount();
  return recipeDrafts.ofNew("maria").length;
}

test("drafts are erased when their owner signs out or somebody else signs in", async () => {
  expect(await after({ isLoaded: true, userId: null, cookie: "" })).toBe(0);
  recipeDrafts.keep("maria", { draftId: "d1", fields });
  expect(await after({ isLoaded: true, userId: "ivan", cookie: SIGNED_IN })).toBe(0);
});

test("drafts stay while it isn't known who is here", async () => {
  expect(await after({ isLoaded: false, userId: null, cookie: SIGNED_IN })).toBe(1);
  // Without a connection Clerk may say nobody
  expect(await after({ isLoaded: true, userId: null, cookie: SIGNED_IN }, false)).toBe(1);
});
