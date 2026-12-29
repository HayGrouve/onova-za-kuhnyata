import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// One ingredient amount as marked by Gemini; see `Amount` in lib/quantities.ts
const amountValidator = v.object({
  text: v.string(),
  value: v.number(),
  max: v.optional(v.number()),
  unit: v.optional(v.string()),
  one: v.optional(v.string()),
  other: v.optional(v.string()),
  split: v.optional(v.union(v.literal("any"), v.literal("half"), v.literal("whole"))),
  fixed: v.optional(v.boolean()),
  metric: v.optional(v.object({ value: v.number(), unit: v.union(v.literal("g"), v.literal("ml")) })),
  restates: v.optional(v.boolean()),
});

// Per ingredient line; null where the AI's reading didn't check out
export const ingredientAmountsValidator = v.array(v.union(v.array(amountValidator), v.null()));

export default defineSchema({
  users: defineTable({
    name: v.string(),
    email: v.optional(v.string()),
    userId: v.optional(v.string()), // The 'subject' field from the identity, matching recipes.userId
    bio: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    // An uploaded photo; wins over avatarUrl
    avatarStorageId: v.optional(v.id("_storage")),
    // They took their photo down, so the Акаунт one must not come back by itself
    avatarRemoved: v.optional(v.boolean()),
  })
    .index("by_userId", ["userId"])
    .index("by_avatarStorageId", ["avatarStorageId"])
    .searchIndex("search_users", {
      searchField: "name",
    }),
  recipes: defineTable({
    userId: v.string(),
    title: v.string(),
    description: v.string(),
    ingredients: v.array(v.string()),
    steps: v.array(v.string()),
    storageId: v.string(), // For the image
    format: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    isPublic: v.optional(v.boolean()),
    cookingTime: v.optional(v.number()),
    difficulty: v.optional(v.string()), // "Easy" | "Medium" | "Hard"
    calories: v.optional(v.number()),
    /** How many people the amounts are for */
    servings: v.optional(v.number()),
    /** The page it was imported from; http(s) only, see lib/source-url.ts */
    sourceUrl: v.optional(v.string()),
    // One id per form or import draft, so saving again after a lost
    // connection finds the recipe instead of making a second one
    draftId: v.optional(v.string()),
    authorName: v.optional(v.string()),
    searchText: v.optional(v.string()),
    // Set by each edit; the edit form sends the version it loaded so a save
    // from a stale tab can't silently overwrite a newer one
    updatedAt: v.optional(v.number()),
    // AI-generated canonical names per ingredient line, used for pantry
    // matching, e.g. "200g spaghetti" -> ["spaghetti", "pasta"]
    ingredientKeys: v.optional(v.array(v.array(v.string()))),
    // Far bigger than an ordinary recipe; see `recipesToChooseFrom` in feed.ts
    isLarge: v.optional(v.literal(true)),
    // AI-marked amounts per ingredient line, for scaling and metric conversion,
    // e.g. "1½ cups flour" -> 1.5 cups ≈ 180 g. Lines without fall back to a parser.
    ingredientAmounts: v.optional(ingredientAmountsValidator),
  })
    .index("by_userId", ["userId"])
    // Somebody's public recipes without reading their private ones
    .index("by_userId_isPublic", ["userId", "isPublic"])
    .index("by_isPublic", ["isPublic"])
    .index("by_isPublic_isLarge_userId", ["isPublic", "isLarge", "userId"])
    .index("by_storageId", ["storageId"])
    .index("by_userId_draftId", ["userId", "draftId"])
    .searchIndex("search_recipes", {
      searchField: "searchText",
      filterFields: ["userId", "isPublic", "difficulty"],
    })
    .searchIndex("search_ingredients_description", {
      searchField: "description",
    }),
  favorites: defineTable({
    userId: v.string(),
    recipeId: v.id("recipes"),
  })
    .index("by_user_recipe", ["userId", "recipeId"])
    .index("by_user", ["userId"])
    .index("by_recipe", ["recipeId"]),
  shoppingList: defineTable({
    userId: v.string(),
    ingredient: v.string(),
    isChecked: v.boolean(),
    recipeId: v.optional(v.id("recipes")), // Optional link back to recipe
    category: v.optional(v.string()),
    // Set on rows "Пазарувай за седмицата" added: the date of the meal they're
    // for. Only these rows are ever replaced when it runs again.
    planDate: v.optional(v.string()),
    // The device's own id for an item added there, so one sent twice (the
    // answer got lost, the page was reloaded) is still added once
    clientId: v.optional(v.string()),
    // When the tick last changed, so an older offline tick can't undo a newer one
    checkedAt: v.optional(v.number()),
  })
    .index("by_user", ["userId"])
    .index("by_user_client", ["userId", "clientId"])
    .index("by_recipe", ["recipeId"]),
  // What must be remembered about rows gone from a shopping list; trimmed
  // after a month (convex/cleanup.ts)
  removedItems: defineTable({
    userId: v.string(),
    removedAt: v.number(),
    // A device that never heard its item arrived sends it again; it must not
    // come back after another device deleted it
    clientId: v.optional(v.string()),
    // A line bought for the plan, so shopping for the plan again before
    // `planDate` doesn't ask for it twice
    planDate: v.optional(v.string()),
    recipeId: v.optional(v.id("recipes")),
    ingredient: v.optional(v.string()),
  })
    .index("by_user_client", ["userId", "clientId"])
    .index("by_user_plan", ["userId", "planDate"])
    .index("by_removedAt", ["removedAt"]),
  mealPlans: defineTable({
    userId: v.string(),
    date: v.string(), // Day of the repeating week, e.g. "Monday"
    mealType: v.string(), // breakfast, lunch, dinner
    recipeId: v.id("recipes"),
    // For how many people; without it, as many as the recipe is written for
    servings: v.optional(v.number()),
    // How much of a recipe that doesn't say how many it feeds, e.g. 2 for a
    // double amount; without it, as written
    scale: v.optional(v.number()),
  })
    .index("by_user_date", ["userId", "date"])
    .index("by_recipe", ["recipeId"]),
  rateLimits: defineTable({
    userId: v.string(),
    action: v.string(),
    lastCalledAt: v.number(),
    // Calls made in the window starting at lastCalledAt (quota-style limits)
    count: v.optional(v.number()),
  })
    .index("by_user_action", ["userId", "action"])
    // For the daily trim of counters nobody has used in a day
    .index("by_lastCalledAt", ["lastCalledAt"]),
  // Clerk webhook deliveries already handled (`svix-id`); deliveries repeat
  processedWebhookEvents: defineTable({
    eventId: v.string(),
    processedAt: v.number(),
  })
    .index("by_eventId", ["eventId"])
    .index("by_processedAt", ["processedAt"]),
});
