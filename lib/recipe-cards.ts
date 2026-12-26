import type { RecipeCardData } from "@/components/RecipeCard";

/** The first `count` recipes, with only what a card shows: what the server hands to the page travels in its HTML. */
export function firstCards(recipes: RecipeCardData[], count: number): RecipeCardData[] {
  return recipes
    .slice(0, count)
    .map(({ _id, title, imageUrl, authorName, cookingTime, difficulty }) => ({
      _id,
      title,
      imageUrl,
      authorName,
      cookingTime,
      difficulty,
    }));
}
