// How much of a recipe to make. Everything works on one number, the scale
// (1 = as written); a recipe that says how many people it feeds shows it as
// people instead. The choice travels in the URL, so it survives sharing,
// opening cook mode and signing in on the way there.
import { RECIPE_LIMITS } from "./constants";
import { WEEK_DAYS } from "./shopping-lines";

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

// --- Planned meals ------------------------------------------------------------------

/**
 * How much of a recipe a planned meal is for, when it isn't what the recipe is
 * written for: people, or a scale if the recipe doesn't say how many it feeds.
 */
export type PlannedAmount = { servings?: number; scale?: number };

/** What was planned, in the recipe's terms now: it may have said since how many it feeds. */
export function plannedAmount({ servings, scale }: PlannedAmount, recipeServings: number | undefined): PlannedAmount {
  if (recipeServings) {
    const people = servings ?? (scale && peopleFor(recipeServings, scale));
    return people ? { servings: people } : {};
  }
  const valid = validScale(scale, undefined);
  return valid && valid !== 1 ? { scale: valid } : {};
}

/** "за 6 души", "2×", or null for the recipe's own amount. */
export const plannedLabel = ({ servings, scale }: PlannedAmount) =>
  servings ? `за ${peopleLabel(servings)}` : scale ? scaleLabel(scale, undefined) : null;

const plannedQuery = ({ servings, scale }: PlannedAmount) =>
  servings ? `?people=${servings}` : scale ? `?scale=${scale}` : "";

/** The recipe with a planned meal's amount already chosen. Every link from the plan uses this or the next one. */
export const plannedRecipeHref = (recipeId: string, amount: PlannedAmount = {}) =>
  `/recipe/${recipeId}${plannedQuery(amount)}`;

/**
 * Cook mode for a planned meal. No amount in the plan means the recipe's own;
 * it's said out loud, or cook mode would use what was cooked last time.
 */
export const plannedCookHref = (recipeId: string, amount: PlannedAmount = {}) =>
  `/recipe/${recipeId}/cook${plannedQuery(amount) || "?scale=1"}`;

/** The next time a recipe is on the repeating week's plan, today included. */
export function nextPlanned<Meal extends { recipeId: string; date: string }>(
  week: Meal[],
  recipeId: string,
  today: string
): Meal | undefined {
  const start = (WEEK_DAYS as readonly string[]).indexOf(today);
  const daysAhead = ({ date }: Meal) => ((WEEK_DAYS as readonly string[]).indexOf(date) - start + 7) % 7;
  return week.filter((meal) => meal.recipeId === recipeId).sort((a, b) => daysAhead(a) - daysAhead(b))[0];
}

/** Today's dinner from the week's plan. The plan has no title for a recipe that can't be read any more. */
export function plannedDinner<Meal extends { date: string; mealType: string; recipeTitle?: string }>(
  week: Meal[],
  today: string
): (Meal & { recipeTitle: string }) | undefined {
  return week.find(
    (meal): meal is Meal & { recipeTitle: string } =>
      meal.date === today && meal.mealType.toLowerCase() === "dinner" && meal.recipeTitle !== undefined
  );
}

// --- The address --------------------------------------------------------------------

/** The recipe page with an amount chosen; the recipe's own needs no saying. */
export function recipeHref(recipeId: string, scale: number, servings: number | undefined): string {
  const query = writeScale(new URLSearchParams(), scale, servings).toString();
  return `/recipe/${recipeId}${query && `?${query}`}`;
}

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
