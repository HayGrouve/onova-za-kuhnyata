/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as access from "../access.js";
import type * as accountDeletion from "../accountDeletion.js";
import type * as ai from "../ai.js";
import type * as categories from "../categories.js";
import type * as cleanup from "../cleanup.js";
import type * as commandPalette from "../commandPalette.js";
import type * as crons from "../crons.js";
import type * as devSeed from "../devSeed.js";
import type * as feed from "../feed.js";
import type * as gemini from "../gemini.js";
import type * as http from "../http.js";
import type * as importRecipe from "../importRecipe.js";
import type * as ingredientMatch from "../ingredientMatch.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_clerkWebhook from "../lib/clerkWebhook.js";
import type * as lib_names from "../lib/names.js";
import type * as mealPlans from "../mealPlans.js";
import type * as pageCharset from "../pageCharset.js";
import type * as pageHtml from "../pageHtml.js";
import type * as publicUrl from "../publicUrl.js";
import type * as rateLimit from "../rateLimit.js";
import type * as recipes from "../recipes.js";
import type * as safeFetch from "../safeFetch.js";
import type * as seed from "../seed.js";
import type * as shoppingList from "../shoppingList.js";
import type * as sitemap from "../sitemap.js";
import type * as storageCleanup from "../storageCleanup.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  access: typeof access;
  accountDeletion: typeof accountDeletion;
  ai: typeof ai;
  categories: typeof categories;
  cleanup: typeof cleanup;
  commandPalette: typeof commandPalette;
  crons: typeof crons;
  devSeed: typeof devSeed;
  feed: typeof feed;
  gemini: typeof gemini;
  http: typeof http;
  importRecipe: typeof importRecipe;
  ingredientMatch: typeof ingredientMatch;
  "lib/auth": typeof lib_auth;
  "lib/clerkWebhook": typeof lib_clerkWebhook;
  "lib/names": typeof lib_names;
  mealPlans: typeof mealPlans;
  pageCharset: typeof pageCharset;
  pageHtml: typeof pageHtml;
  publicUrl: typeof publicUrl;
  rateLimit: typeof rateLimit;
  recipes: typeof recipes;
  safeFetch: typeof safeFetch;
  seed: typeof seed;
  shoppingList: typeof shoppingList;
  sitemap: typeof sitemap;
  storageCleanup: typeof storageCleanup;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
