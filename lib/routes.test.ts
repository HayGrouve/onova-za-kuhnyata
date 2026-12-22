// @vitest-environment node
import { readdirSync } from "node:fs";
import { expect, test } from "vitest";
import { PRIVATE_ROUTES, PUBLIC_PAGES } from "./routes";

const pages = readdirSync("app", { recursive: true, encoding: "utf8" })
  .filter((path) => /(^|\/)page\.tsx$/.test(path))
  .map((path) => `/${path.replace(/\/?page\.tsx$/, "")}`);
const isPrivate = (path: string) => PRIVATE_ROUTES.some((route) => new RegExp(`^${route}$`).test(path));

test("every page is either private or knowingly public", () => {
  expect(pages.length).toBeGreaterThan(8);
  expect(pages.filter((page) => !isPrivate(page)).sort()).toEqual([...PUBLIC_PAGES].sort());
});

test("private pages stay private below their address too", () => {
  for (const path of ["/create", "/create/x", "/import", "/meal-planner", "/shopping-list", "/profile/edit", "/recipe/abc/cook", "/recipe/abc/cook/x"]) {
    expect(isPrivate(path)).toBe(true);
  }
  for (const path of ["/", "/about", "/recipe/abc", "/profile/user_1", "/no-such-page", "/shopping-lists", "/sitemap.xml"]) {
    expect(isPrivate(path)).toBe(false);
  }
});
