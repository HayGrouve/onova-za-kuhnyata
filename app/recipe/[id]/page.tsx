import { Metadata } from "next";
import { fetchQuery } from "convex/nextjs";
import { auth } from "@clerk/nextjs/server";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import RecipeDetailClient from "./RecipeDetailClient";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const resolvedParams = await params;
  const recipeId = resolvedParams.id as Id<"recipes">;
  
  try {
    // Fetch the public recipe data for metadata
    const recipe = await fetchQuery(api.recipes.getPublic, { id: recipeId });

    if (!recipe) {
      // Not public: it may be the visitor's own private recipe. Title it for
      // them (asking as them), but keep it out of the social preview tags.
      // The онова за instances put `aud: "convex"` on the session token
      // itself, so the session token is what Convex checks.
      const token = (await (await auth()).getToken()) ?? undefined;
      const own = token ? await fetchQuery(api.recipes.get, { id: recipeId }, { token }) : null;
      return { title: own ? own.title : "Няма такава рецепта" };
    }

    // A page's openGraph replaces the layout's whole, so the site name and
    // the page's own address are repeated here.
    return {
      title: recipe.title,
      description: recipe.description,
      alternates: { canonical: `/recipe/${recipeId}` },
      openGraph: {
        title: recipe.title,
        description: recipe.description,
        url: `/recipe/${recipeId}`,
        siteName: "онова за",
        type: "article",
        authors: recipe.authorName ? [recipe.authorName] : undefined,
      },
      twitter: {
        card: "summary_large_image",
        title: recipe.title,
        description: recipe.description,
      },
    };
  } catch (error) {
    return {
      title: "Рецепта",
    };
  }
}

export default async function RecipePage() {
  return <RecipeDetailClient />;
}