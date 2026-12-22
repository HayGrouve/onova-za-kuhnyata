import { cache } from "react";
import { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { fetchQuery } from "convex/nextjs";
import { auth } from "@clerk/nextjs/server";
import { api } from "../../../convex/_generated/api";
import { hasSessionCookie } from "@/lib/session-cookie";
import { recipeJsonLd, toScriptJson } from "@/lib/recipe-json-ld";
import { siteUrl } from "@/lib/site-url";
import RecipeDetailClient, { type RecipeDetail } from "./RecipeDetailClient";

type Props = { params: Promise<{ id: string }> };

/** The recipe if it's public, asked without the visitor's sign-in; undefined when Convex can't be reached. */
const getPublicRecipe = cache(async (id: string) => {
  try {
    return await fetchQuery(api.recipes.getPublic, { id });
  } catch (error) {
    console.error("Could not load the recipe on the server", error);
    return undefined;
  }
});

/**
 * The visitor's own private recipe, by title only: the page loads the rest
 * in the browser, so nothing private is ever written into the HTML's body.
 */
const getOwnTitle = cache(async (id: string) => {
  // The онова за instances put `aud: "convex"` on the session token
  // itself, so the session token is what Convex checks.
  const token = (await (await auth()).getToken()) ?? undefined;
  const own = token ? await fetchQuery(api.recipes.get, { id }, { token }) : null;
  return own?.title ?? null;
});

/** Someone may be signed in, even if their token has run out meanwhile. */
const mayBeOwner = async () => hasSessionCookie((await cookies()).getAll());

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const recipe = await getPublicRecipe(id);

  if (recipe === undefined) return { title: "Рецепта" };
  if (recipe === null) {
    // Titled for its owner, but kept out of social previews and search
    const own = await getOwnTitle(id).catch(() => null);
    const otherwise = (await mayBeOwner()) ? "Рецепта" : "Няма такава рецепта";
    return { title: own ?? otherwise, robots: { index: false } };
  }

  const description = recipe.description || recipe.ingredients.slice(0, 6).join(", ");
  // A page's openGraph replaces the layout's whole, so the site name and
  // the page's own address are repeated here.
  return {
    title: recipe.title,
    description,
    alternates: { canonical: `/recipe/${id}` },
    openGraph: {
      title: recipe.title,
      description,
      url: `/recipe/${id}`,
      siteName: "онова за",
      type: "article",
      authors: recipe.authorName ? [recipe.authorName] : undefined,
    },
    twitter: {
      card: "summary_large_image",
      title: recipe.title,
      description,
    },
  };
}

/** What the page shows; the search text and the AI's pantry keys stay on the server. */
function forPage(recipe: RecipeDetail): RecipeDetail {
  return { ...recipe, searchText: undefined, ingredientKeys: undefined };
}

export default async function RecipePage({ params }: Props) {
  const { id } = await params;
  const recipe = await getPublicRecipe(id);

  // With a session, even an expired one, the recipe may be the visitor's own:
  // the page opens empty and the browser finds out
  if (recipe === null && !(await mayBeOwner())) notFound();

  return (
    <>
      {recipe && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: toScriptJson(recipeJsonLd(recipe, siteUrl())) }}
        />
      )}
      <RecipeDetailClient key={id} id={id} initial={recipe ? forPage(recipe) : null} />
    </>
  );
}
