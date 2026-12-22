import { cleanSourceUrl } from "./source-url";
import { tagLabel } from "./labels";

type PublicRecipe = {
  _id: string;
  _creationTime: number;
  updatedAt?: number;
  title: string;
  description: string;
  ingredients: string[];
  steps: string[];
  imageUrl: string | null;
  tags?: string[];
  cookingTime?: number;
  calories?: number;
  servings?: number;
  authorName?: string;
  sourceUrl?: string;
};

/**
 * schema.org data for a public recipe. Only what the recipe says: a field
 * nobody filled in is left out, and an imported recipe names its source
 * instead of calling the person who saved it the author.
 */
export function recipeJsonLd(recipe: PublicRecipe, siteUrl: string) {
  const url = new URL(`/recipe/${recipe._id}`, siteUrl).toString();
  const source = recipe.sourceUrl ? cleanSourceUrl(recipe.sourceUrl) : null;
  return {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name: recipe.title,
    url,
    mainEntityOfPage: url,
    description: recipe.description || undefined,
    image: recipe.imageUrl ? [recipe.imageUrl] : undefined,
    author: recipe.authorName && !source ? { "@type": "Person", name: recipe.authorName } : undefined,
    isBasedOn: source ?? undefined,
    datePublished: new Date(recipe._creationTime).toISOString(),
    dateModified: recipe.updatedAt ? new Date(recipe.updatedAt).toISOString() : undefined,
    recipeYield: recipe.servings ? String(recipe.servings) : undefined,
    totalTime: recipe.cookingTime ? `PT${recipe.cookingTime}M` : undefined,
    nutrition: recipe.calories
      ? { "@type": "NutritionInformation", calories: `${recipe.calories} kcal` }
      : undefined,
    keywords: recipe.tags?.length ? recipe.tags.map(tagLabel).join(", ") : undefined,
    recipeIngredient: recipe.ingredients,
    recipeInstructions: recipe.steps.map((text) => ({ "@type": "HowToStep", text })),
  };
}

/** JSON that can't close the script tag it sits in. */
export function toScriptJson(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
