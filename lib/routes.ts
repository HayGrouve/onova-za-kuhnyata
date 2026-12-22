const withSubpages = (path: string) => [path, `${path}/(.*)`];

/**
 * Pages that need an account, as Clerk route patterns (proxy.ts). Everything
 * else is public, so a mistyped address shows "not found" and not sign-in.
 * lib/routes.test.ts makes sure a new page is put on one side or the other.
 */
export const PRIVATE_ROUTES = [
  ...["/create", "/import", "/meal-planner", "/shopping-list"].flatMap(withSubpages),
  // Public profiles are readable by anyone, but editing your own isn't
  ...withSubpages("/profile/edit"),
  // Cooking needs an account; the rest of a recipe page is public
  ...withSubpages("/recipe/(.*)/cook"),
];

/** Pages anyone can open, listed by hand so that a new one is a decision. */
export const PUBLIC_PAGES = ["/", "/about", "/pantry", "/profile/[userId]", "/recipe/[id]"];
