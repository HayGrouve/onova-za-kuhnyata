import { ingredientParts, partsMatch } from "../lib/bg-words";

type Lines = { ingredients: string[]; ingredientKeys?: string[][] };

/**
 * Matching the products someone has against ingredient lines.
 *
 * Words are compared, not substrings, so "egg" doesn't match "eggplant" and
 * "лук" doesn't match "лукчета"; lib/bg-words.ts folds Bulgarian and English
 * forms, so "домати" matches "2 домата". Recipes can also carry AI-generated
 * canonical keys per ingredient line (e.g. "200g spaghetti" -> ["spaghetti",
 * "pasta"]) so broader terms like "pasta" still find the recipe.
 *
 * Reading a phrase is the slow part, so a matcher reads each one once. Use one
 * per search.
 */
export function pantryMatcher() {
  const read = new Map<string, string[][]>();
  const partsOf = (phrase: string) => {
    let parts = read.get(phrase);
    if (!parts) read.set(phrase, (parts = ingredientParts(phrase)));
    return parts;
  };
  return {
    /** For each line of the recipe, whether one of the products is in it */
    linesWith({ ingredients, ingredientKeys }: Lines, products: string[]): boolean[] {
      const wanted = products.map(partsOf);
      return ingredients.map((line, i) =>
        [line, ...(ingredientKeys?.[i] ?? [])].some((candidate) => {
          const parts = partsOf(candidate);
          return wanted.some((product) => partsMatch(product, parts));
        })
      );
    },
  };
}

/** Whether one ingredient line, or one of its keys, has the product. */
export function pantryTermMatches(term: string, line: string, keys?: string[]): boolean {
  return pantryMatcher().linesWith({ ingredients: [line], ingredientKeys: keys && [keys] }, [term])[0];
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
