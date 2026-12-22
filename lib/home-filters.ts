// The home page's search and filters, and how they read in the address.
import { DIFFICULTIES } from "./labels";

/** Recipes per page of the feed; the server renders the first one. */
export const PAGE_SIZE = 24;

/** The time slider's right end: no limit. */
export const MAX_TIME_ANY = 180;

export type HomeFilters = {
  query: string;
  tags: string[];
  /** A stored difficulty key, or "all" */
  difficulty: string;
  maxTime: number;
  favorites: boolean;
  mine: boolean;
};

export const NO_FILTERS: HomeFilters = {
  query: "",
  tags: [],
  difficulty: "all",
  maxTime: MAX_TIME_ANY,
  favorites: false,
  mine: false,
};

const KEYS = ["q", "tags", "difficulty", "maxTime", "favorites", "myRecipes"];

/** Anything that isn't a sensible value in a hand-edited address means "any". */
export function readFilters(params: URLSearchParams): HomeFilters {
  const difficulty = params.get("difficulty") ?? "";
  const maxTime = Number.parseInt(params.get("maxTime") ?? "", 10);
  return {
    query: params.get("q") ?? "",
    tags: params.get("tags")?.split("|").filter(Boolean) ?? [],
    difficulty: (DIFFICULTIES as string[]).includes(difficulty) ? difficulty : "all",
    maxTime: maxTime > 0 ? Math.min(maxTime, MAX_TIME_ANY) : MAX_TIME_ANY,
    favorites: params.get("favorites") === "true",
    mine: params.get("myRecipes") === "true",
  };
}

/** The query string for these filters; other parameters stay as they are. */
export function writeFilters(current: URLSearchParams, filters: HomeFilters): string {
  const params = new URLSearchParams(current);
  KEYS.forEach((key) => params.delete(key));
  if (filters.query) params.set("q", filters.query);
  if (filters.tags.length > 0) params.set("tags", filters.tags.join("|"));
  if (filters.difficulty !== "all") params.set("difficulty", filters.difficulty);
  if (filters.maxTime !== MAX_TIME_ANY) params.set("maxTime", String(filters.maxTime));
  if (filters.favorites) params.set("favorites", "true");
  if (filters.mine) params.set("myRecipes", "true");
  return params.toString();
}

export const hasFilterParams = (params: URLSearchParams) => KEYS.some((key) => params.has(key));

export const countFilters = (f: HomeFilters) =>
  f.tags.length +
  (f.difficulty !== "all" ? 1 : 0) +
  (f.maxTime !== MAX_TIME_ANY ? 1 : 0) +
  (f.favorites ? 1 : 0) +
  (f.mine ? 1 : 0);

/** Products typed with commas ("яйца, сирене"), or null for an ordinary search. */
export function productList(query: string): string[] | null {
  if (!query.includes(",")) return null;
  const products = query.split(",").map((s) => s.trim()).filter(Boolean);
  return products.length > 0 ? products : null;
}
