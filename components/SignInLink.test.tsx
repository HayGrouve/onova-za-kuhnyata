import type { ComponentProps, SyntheticEvent } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { renderHook } from "@/tests/render-hook";
import { SignInLink } from "./SignInLink";

vi.mock("next/navigation", () => ({ usePathname: () => "/recipe/abc" }));
afterEach(() => vi.unstubAllGlobals());

test("signing in comes back to the number of people chosen on the page", async () => {
  const { result } = await renderHook(() => SignInLink({}));
  vi.stubGlobal("location", { pathname: "/recipe/abc", search: "?people=6" });
  const link = result.current.props as ComponentProps<"a">;
  expect(link.href).toBe("/sign-in?redirect_url=%2Frecipe%2Fabc");
  for (const use of [link.onClick, link.onPointerDown, link.onContextMenu]) {
    const currentTarget = { href: "" } as HTMLAnchorElement;
    (use as (event: SyntheticEvent<HTMLAnchorElement>) => void)({ currentTarget } as SyntheticEvent<HTMLAnchorElement>);
    expect(currentTarget.href).toBe("/sign-in?redirect_url=%2Frecipe%2Fabc%3Fpeople%3D6");
  }
});
