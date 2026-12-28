import { expect, test } from "vitest";
import { draftOf, newDraftId, tryOf } from "./draft-id";

test("every try has a name of its own and leads back to its draft", () => {
  const draft = newDraftId();
  const tries = Array.from({ length: 20 }, () => tryOf(draft));
  expect(new Set([draft, ...tries]).size).toBe(21);
  for (const name of [...tries, tryOf(tries[0])]) {
    expect(draftOf(name)).toBe(draft);
    // The server takes no longer ones
    expect(name.length).toBeLessThanOrEqual(64);
  }
});
