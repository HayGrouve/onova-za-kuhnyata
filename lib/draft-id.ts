const random = (length: number) => Math.random().toString(36).slice(2, 2 + length);

/** Names one form or import draft, so sending it twice makes one recipe. */
export const newDraftId = () => `${Date.now().toString(36)}-${random(10)}`;

/**
 * The name a draft is sent to be saved under: its own, and a part that is new
 * for every try. Tries of a draft with the same content make one recipe
 * (`savedBefore` in convex/recipes.ts), others make one each.
 */
export const tryOf = (draftId: string) => `${draftOf(draftId)}~${random(6)}`;

/** The draft a try belongs to. */
export const draftOf = (tryId: string) => tryId.split("~")[0];
