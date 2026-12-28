"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useAuth } from "@clerk/nextjs";
import { useConvexAuth } from "convex/react";
// The feed is built from merged index streams, whose pages must be pinned
import { usePaginatedQuery } from "convex-helpers/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { PAGE_SIZE } from "@/lib/home-filters";

// Filtered pages can come back short or empty while there are more, so keep
// asking until there's something to look at, up to a point
const ENOUGH_RESULTS = 8;
const MAX_AUTO_PAGES = 10;

type Args = Omit<FunctionArgs<typeof api.recipes.list>, "paginationOpts">;
type Feed = {
  recipes: FunctionReturnType<typeof api.recipes.list>["page"];
  status: "LoadingFirstPage" | "CanLoadMore" | "LoadingMore" | "Exhausted";
  loadMore: () => void;
};
type Props = { args: Args | "skip"; children: (feed: Feed) => ReactNode };

/**
 * The recipes that match, a page at a time. Everybody has a list of their own,
 * and each page starts where the one before it ended, so when somebody signs in
 * or out, also in another tab, it starts from the beginning.
 */
export function RecipeFeed(props: Props) {
  const { userId } = useAuth();
  const { isAuthenticated } = useConvexAuth();
  return <FeedPages key={JSON.stringify([isAuthenticated ? userId : null, props.args])} {...props} />;
}

function FeedPages({ args, children }: Props) {
  const { results, status, loadMore } = usePaginatedQuery(api.recipes.list, args, { initialNumItems: PAGE_SIZE });

  // Search results and favourites come in shorter pages (`FULL_RECIPES_PAGE` in convex/recipes.ts)
  const enough = args !== "skip" && (args.search || args.favoritesOnly) ? PAGE_SIZE : ENOUGH_RESULTS;
  const autoPages = useRef(0);
  useEffect(() => {
    if (status !== "CanLoadMore" || results.length >= enough || autoPages.current >= MAX_AUTO_PAGES) return;
    autoPages.current++;
    loadMore(PAGE_SIZE);
  }, [status, results.length, enough, loadMore]);

  return children({ recipes: results, status, loadMore: () => loadMore(PAGE_SIZE) });
}
