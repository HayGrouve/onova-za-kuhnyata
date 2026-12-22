import { ingredientParts, phraseMatches } from "../lib/bg-words";

/**
 * Matching the products someone has against ingredient lines.
 *
 * Words are compared, not substrings, so "egg" doesn't match "eggplant" and
 * "лук" doesn't match "лукчета"; lib/bg-words.ts folds Bulgarian and English
 * forms, so "домати" matches "2 домата". Recipes can also carry AI-generated
 * canonical keys per ingredient line (e.g. "200g spaghetti" -> ["spaghetti",
 * "pasta"]) so broader terms like "pasta" still find the recipe.
 */
export function pantryTermMatches(
  term: string,
  ingredientLine: string,
  keys: string[] = []
): boolean {
  return [ingredientLine, ...keys].some((candidate) => phraseMatches(term, candidate));
}

/**
 * Products typed without commas: "яйца сирене" is two products unless some
 * line has both words together, as with "червен лук".
 */
export function splitUnmatchedTerms(terms: string[], matchesSomething: (term: string) => boolean) {
  return terms.flatMap((term) => {
    if (matchesSomething(term)) return [term];
    const words = term.split(/\s+/).filter((word) => ingredientParts(word).length > 0);
    return words.length > 1 ? words : [term];
  });
}
