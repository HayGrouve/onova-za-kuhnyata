import { v, ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import { canReadRecipe } from "./access";
import { RECIPE_LIMITS } from "../lib/constants";
import { plannedAmount, validScale } from "../lib/portions";
import { WEEK_DAYS } from "../lib/shopping-lines";
import { readableRecipes, takeWithinBudget } from "./feed";
import { getUserId, requireUserId } from "./lib/auth";

const MEAL_TYPES = ["breakfast", "lunch", "dinner"];
// Several meals per slot are fine, but keep the week bounded
export const MAX_PLANNED_MEALS = 100;

/** Rejects slots the planner can't show; stored meal types are lowercase. */
export function validSlot(date: string, mealType: string) {
  const type = mealType.toLowerCase();
  if (!(WEEK_DAYS as readonly string[]).includes(date) || !MEAL_TYPES.includes(type)) {
    throw new ConvexError("Няма такова място в плана.");
  }
  return { date, mealType: type };
}

// Get the static weekly plan
export const getWeek = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getUserId(ctx);
    if (!userId) {
      return [];
    }

    // Fetch all meal plans for the user
    // We treat 'date' as the day name (e.g., "Monday")
    const meals = await ctx.db
      .query("mealPlans")
      .withIndex("by_user_date", (q) => q.eq("userId", userId))
      .collect();

    // Join with recipe details
    return await Promise.all(
      meals.map(async (meal) => {
        const recipe = await ctx.db.get(meal.recipeId);
        if (!canReadRecipe(recipe, userId)) {
          return { ...meal, recipeTitle: undefined, recipeImage: null };
        }
        return {
          ...meal,
          servings: undefined,
          scale: undefined,
          ...plannedAmount(meal, recipe.servings),
          recipeTitle: recipe.title,
          recipeImage: recipe.storageId
            ? await ctx.storage.getUrl(recipe.storageId)
            : null,
        };
      })
    );
  },
});

// Add a meal plan (date is now "Monday", "Tuesday", etc.)
export const add = mutation({
  args: {
    date: v.string(), // Day of week
    mealType: v.string(),
    recipeId: v.id("recipes"),
    /** For how many people, when it isn't what the recipe is written for */
    servings: v.optional(v.number()),
    /** How much of it, for a recipe that doesn't say how many it feeds */
    scale: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const { servings, scale } = args;
    if (servings !== undefined && !(Number.isInteger(servings) && servings >= 1 && servings <= RECIPE_LIMITS.servings)) {
      throw new ConvexError(`Избери от 1 до ${RECIPE_LIMITS.servings} души.`);
    }
    if (scale !== undefined && validScale(scale, undefined) === null) {
      throw new ConvexError("Избери ½×, 1×, 2× или 3×.");
    }
    const slot = validSlot(args.date, args.mealType);
    const planned = await ctx.db
      .query("mealPlans")
      .withIndex("by_user_date", (q) => q.eq("userId", userId))
      .take(MAX_PLANNED_MEALS);
    if (planned.length >= MAX_PLANNED_MEALS) {
      throw new ConvexError("Седмицата ти е пълна. Първо махни някои ястия.");
    }
    const recipe = await ctx.db.get(args.recipeId);
    if (!canReadRecipe(recipe, userId)) {
      throw new ConvexError("Няма такава рецепта.");
    }
    return await ctx.db.insert("mealPlans", {
      userId,
      ...slot,
      recipeId: args.recipeId,
      ...plannedAmount({ servings, scale }, recipe.servings),
    });
  },
});

// Move a meal plan
export const move = mutation({
  args: {
    id: v.id("mealPlans"),
    date: v.string(), // Day of week
    mealType: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const meal = await ctx.db.get(args.id);
    if (!meal || meal.userId !== userId) {
      throw new ConvexError("Това не е в твоя план.");
    }

    await ctx.db.patch(args.id, validSlot(args.date, args.mealType));
  },
});

// Auto-generate for empty slots in the static week
export const autoGenerate = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const recipes = await takeWithinBudget(readableRecipes(ctx, userId));

    if (recipes.length === 0) {
      return {
        count: 0,
        message: "Няма рецепти. Напиши своя или изчакай публични.",
      };
    }

    const existingPlans = await ctx.db
      .query("mealPlans")
      .withIndex("by_user_date", (q) => q.eq("userId", userId))
      .collect();

    const mealTypes = ["breakfast", "lunch", "dinner"];
    const newPlans = [];

    for (const day of WEEK_DAYS) {
      for (const type of mealTypes) {
        const hasPlan = existingPlans.some(
          (p) => p.date === day && p.mealType === type
        );
        if (!hasPlan) {
          // Filter recipes by tag
          const taggedRecipes = recipes.filter((recipe) =>
            recipe.tags?.some((tag) => tag.toLowerCase() === type.toLowerCase())
          );

          // Use tagged recipes if available, otherwise fallback to all recipes
          const candidates = taggedRecipes.length > 0 ? taggedRecipes : recipes;

          const randomRecipe =
            candidates[Math.floor(Math.random() * candidates.length)];

          newPlans.push({
            userId,
            date: day,
            mealType: type,
            recipeId: randomRecipe._id,
          });
        }
      }
    }

    if (newPlans.length === 0) {
      return { count: 0, message: "Седмицата ти вече е планирана." };
    }
    // Empty slots can remain when other slots hold several meals each
    const room = MAX_PLANNED_MEALS - existingPlans.length;
    if (room <= 0) {
      return { count: 0, message: "Седмицата ти е пълна. Първо махни някои ястия." };
    }
    newPlans.splice(room);

    await Promise.all(newPlans.map((plan) => ctx.db.insert("mealPlans", plan)));

    return {
      count: newPlans.length,
      message: newPlans.length === 1 ? "Добавих 1 ястие в плана." : `Добавих ${newPlans.length} ястия в плана.`,
    };
  },
});

export const remove = mutation({
  args: { id: v.id("mealPlans") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const meal = await ctx.db.get(args.id);
    if (!meal || meal.userId !== userId) {
      throw new ConvexError("Това не е в твоя план.");
    }
    await ctx.db.delete(args.id);
  },
});

export const clearAll = mutation({
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const meals = await ctx.db
      .query("mealPlans")
      .withIndex("by_user_date", (q) => q.eq("userId", userId))
      .collect();

    await Promise.all(meals.map((meal) => ctx.db.delete(meal._id)));
  },
});
