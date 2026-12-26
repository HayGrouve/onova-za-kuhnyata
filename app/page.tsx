import type { Metadata } from "next";
import { cookies } from "next/headers";
import { fetchQuery } from "convex/nextjs";
import { api } from "../convex/_generated/api";
import { hasFilterParams, PAGE_SIZE } from "@/lib/home-filters";
import { showSignInBanner } from "@/lib/sign-in-banner";
import { Home } from "./home-page";

// Title, description and Open Graph come from the root layout.
export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

/**
 * The newest public recipes, asked without the visitor's sign-in, so the page
 * arrives with recipes in it (and search engines see them). The browser then
 * loads the visitor's own feed over it.
 */
async function newestPublicRecipes() {
  try {
    const { page } = await fetchQuery(api.recipes.list, {
      paginationOpts: { numItems: PAGE_SIZE, cursor: null },
    });
    return page;
  } catch (error) {
    console.error("Could not load recipes on the server", error);
    return [];
  }
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (value !== undefined) params.set(key, String(value));
  }
  // Filtered views load in the browser, where the filters are
  const initial = hasFilterParams(params) ? [] : await newestPublicRecipes();
  return <Home initial={initial} signInBanner={showSignInBanner((await cookies()).getAll())} />;
}
