// How much of a recipe to make. Everything works on one number, the scale
// (1 = as written); a recipe that says how many people it feeds shows it as
// people instead. The choice travels in the URL, so it survives sharing,
// opening cook mode and signing in on the way there.
import { RECIPE_LIMITS } from "./constants";

/** The steps offered when nobody said how many people the recipe is for. */
export const SCALES = [
  { value: 0.5, label: "½×" },
  { value: 1, label: "1×" },
  { value: 2, label: "2×" },
  { value: 3, label: "3×" },
] as const;

export const MAX_PEOPLE = RECIPE_LIMITS.servings;

export const peopleFor = (servings: number, scale: number) =>
  Math.min(MAX_PEOPLE, Math.max(1, Math.round(servings * scale)));

/** "4 души", "1 човек" */
export const peopleLabel = (people: number) => `${people} ${people === 1 ? "човек" : "души"}`;

/** How the chosen amount reads in a sentence: "за 6 души" or "2×". */
export function scaleLabel(scale: number, servings: number | undefined): string {
  if (servings) return `за ${peopleLabel(peopleFor(servings, scale))}`;
  return SCALES.find((s) => s.value === scale)?.label ?? `${scale}×`;
}

/** Only amounts the page can show: whole people, or one of the steps. */
export function validScale(scale: unknown, servings: number | undefined): number | null {
  if (typeof scale !== "number" || !Number.isFinite(scale) || scale <= 0) return null;
  if (servings) return peopleFor(servings, scale) / servings;
  return SCALES.some((s) => s.value === scale) ? scale : null;
}

/** The amount in a URL (?people=6 or ?scale=2), or null when it holds none. */
export function readScale(params: URLSearchParams, servings: number | undefined): number | null {
  const number = (name: string) => {
    const value = params.get(name);
    return value ? Number(value) : NaN;
  };
  const people = number("people");
  if (servings && Number.isInteger(people) && people >= 1 && people <= MAX_PEOPLE) {
    return people / servings;
  }
  return validScale(number("scale"), servings);
}

/** The recipe with a planned meal's amount already chosen. */
export const plannedRecipeHref = (recipeId: string, people: number | undefined) =>
  `/recipe/${recipeId}${people ? `?people=${people}` : ""}`;

/**
 * Cook mode for a planned meal. No amount in the plan means the recipe's own;
 * it's said out loud, or cook mode would use what was cooked last time.
 */
export const plannedCookHref = (recipeId: string, people: number | undefined) =>
  `/recipe/${recipeId}/cook?${people ? `people=${people}` : "scale=1"}`;

/**
 * Writes the amount into `params`. `explicit` keeps it even when it's the
 * recipe's own, so cook mode doesn't fall back to what was cooked last time.
 */
export function writeScale(
  params: URLSearchParams,
  scale: number,
  servings: number | undefined,
  explicit = false
): URLSearchParams {
  const next = new URLSearchParams(params);
  next.delete("people");
  next.delete("scale");
  if (scale === 1 && !explicit) return next;
  if (servings) next.set("people", String(peopleFor(servings, scale)));
  else next.set("scale", String(scale));
  return next;
}
