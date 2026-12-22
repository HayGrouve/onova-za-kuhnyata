/** Names one form or import draft, so saving it twice makes one recipe. */
export const newDraftId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
