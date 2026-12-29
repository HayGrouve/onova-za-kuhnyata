import { act, useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { draftOf } from "@/lib/draft-id";
import type { DraftFields } from "@/lib/recipe-drafts";
import { fakeStorage, renderHook } from "@/tests/render-hook";
import { recipeDrafts, useRecipeDraft } from "./use-recipe-draft";

const auth = vi.hoisted(() => ({ userId: "maria" as string | null }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => auth }));

/** `navigator.locks`, shared by all tabs of the test. */
function fakeLocks() {
  const queues = new Map<string, Promise<unknown>[]>();
  return {
    async request(name: string, { ifAvailable }: { ifAvailable?: boolean }, work: (lock: object | null) => Promise<void>) {
      const queue = queues.get(name) ?? [];
      queues.set(name, queue);
      if (ifAvailable && queue.length > 0) return await work(null);
      const before = Promise.all(queue);
      const mine = before.then(() => work({ name }));
      queue.push(mine);
      await mine;
      queue.splice(queue.indexOf(mine), 1);
    },
  };
}

const EMPTY: DraftFields = { title: "", description: "", ingredients: [], steps: [], tags: [], isPublic: true };
let newForms = 0;

/** A tab with the recipe form open. */
async function openForm({ recipeId, saved }: { recipeId?: string; saved?: { fields: DraftFields; version: number } } = {}) {
  const { result, render, unmount, page } = await renderHook(() => {
    const [fields, setFields] = useState(saved?.fields ?? EMPTY);
    const [draftId, setDraftId] = useState(() => `form-${++newForms}`);
    const isChanged = JSON.stringify(fields) !== JSON.stringify(saved?.fields ?? EMPTY);
    const draft = useRecipeDraft({
      recipeId,
      draftId,
      saved,
      changes: isChanged ? { draftId, recipeId, baseVersion: saved?.version, fields } : null,
      fill: (draft) => {
        setFields(draft?.fields ?? saved?.fields ?? EMPTY);
        setDraftId(draft?.draftId ?? `form-${++newForms}`);
      },
    });
    return { ...draft, title: fields.title, type: (title: string) => setFields({ ...fields, title }) };
  });
  const wait = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));
  await wait(0);
  return {
    form: () => result.current,
    /** Types a title and waits until it's kept */
    type: async (title: string) => {
      await act(async () => result.current.type(title));
      await wait();
    },
    signIn: async (userId: string | null) => {
      auth.userId = userId;
      await render();
      await wait();
    },
    close: unmount,
    page,
    wait,
  };
}
const kept = (userId = "maria") => recipeDrafts.ofNew(userId).map(({ fields, isSent }) => [fields.title, !!isSent]);

beforeEach(() => {
  vi.useFakeTimers();
  auth.userId = "maria";
  vi.stubGlobal("localStorage", fakeStorage());
  vi.stubGlobal("navigator", { locks: fakeLocks() });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a new recipe", () => {
  test("comes back the next time, and starting over throws it away until it's undone", async () => {
    const first = await openForm();
    await first.type("Мусака");
    await first.close();

    const second = await openForm();
    expect(second.form()).toMatchObject({ title: "Мусака", notice: { isRestored: true } });
    let undo: (() => void) | null = null;
    await act(async () => void (undo = second.form().startOver()));
    expect(second.form()).toMatchObject({ title: "", notice: null });
    expect(kept()).toEqual([]);
    await act(async () => undo?.());
    await second.wait();
    expect(second.form().title).toBe("Мусака");
    expect(kept()).toEqual([["Мусака", false]]);

    await act(async () => second.form().forget());
    expect(kept()).toEqual([]);
  });

  test("is kept when the page is left or hidden before the pause in typing", async () => {
    const left = await openForm();
    await act(async () => left.form().type("Мусака"));
    await left.close();
    expect(kept()).toEqual([["Мусака", false]]);

    const hidden = await openForm();
    await act(async () => hidden.form().type("Баница"));
    hidden.page.visibilityState = "hidden";
    hidden.page.dispatchEvent(new Event("visibilitychange"));
    expect(kept()).toEqual([["Баница", false]]);

    await act(async () => hidden.form().type("Баница с тиква"));
    window.dispatchEvent(new Event("pagehide"));
    expect(kept()).toEqual([["Баница с тиква", false]]);
  });

  test("isn't kept once its words are deleted", async () => {
    const tab = await openForm();
    await tab.type("Мусака");
    await tab.type("");
    expect(kept()).toEqual([]);
  });

  test("waits for a yes when something else is typed already", async () => {
    const first = await openForm();
    await first.type("Мусака");
    await first.close();

    auth.userId = null;
    const second = await openForm();
    await second.type("Баница");
    await second.signIn("maria");
    expect(second.form()).toMatchObject({ title: "Баница", notice: { isRestored: false, draft: { fields: { title: "Мусака" } } } });
  });

  test("belongs to who opened the form: nobody who signs in after them keeps it", async () => {
    const tab = await openForm();
    await tab.type("Мусака");
    recipeDrafts.clear(); // as signing out does
    await tab.signIn(null);
    await tab.type("Мусака с кайма");
    expect(kept()).toEqual([]);

    await tab.signIn("ivan");
    await tab.type("Мусака с тиквички");
    expect(kept("ivan")).toEqual([]);
    expect(kept()).toEqual([]);
    expect(tab.form().notice).toBeNull();

    await tab.signIn("maria");
    expect(kept()).toEqual([["Мусака с тиквички", false]]);
  });

  test("doesn't come back in a second tab while the first one has it", async () => {
    const first = await openForm();
    await first.type("Мусака");
    const second = await openForm();
    expect(second.form()).toMatchObject({ title: "", notice: null });
    await second.close();

    await first.close();
    const third = await openForm();
    expect(third.form().title).toBe("Мусака");
    // Brought back, it's as taken as a new one
    const fourth = await openForm();
    expect(fourth.form().title).toBe("");
    await fourth.close();

    // Also while that page, still open, has nobody signed in
    await third.signIn(null);
    auth.userId = "maria";
    expect((await openForm()).form().title).toBe("");
  });
});

describe("a new recipe that is being saved", () => {
  const noAnswer = () => new Promise<string>(() => {});
  const refusal = () => Promise.reject(new Error("не"));
  const send = (tab: Awaited<ReturnType<typeof openForm>>, save: (tryId: string) => Promise<string>) =>
    act(async () => void tab.form().send(save).catch(() => {}));

  test("is marked before the answer, so the next time says it may be there", async () => {
    const tab = await openForm();
    await tab.type("Мусака");
    await send(tab, async () => {
      expect(kept()).toEqual([["Мусака", true]]);
      return await noAnswer();
    });
    await tab.close();
    expect((await openForm()).form().notice).toMatchObject({ isRestored: true, draft: { isSent: true } });
  });

  test("goes under a name of its own at every try", async () => {
    const tab = await openForm();
    await tab.type("Мусака");
    const names: string[] = [];
    for (let i = 0; i < 2; i++) {
      await send(tab, (tryId) => {
        names.push(tryId);
        return refusal();
      });
    }
    expect(names[0]).not.toBe(names[1]);
    expect(names.map(draftOf)).toEqual(Array(2).fill(recipeDrafts.ofNew("maria")[0].draftId));
  });

  test("isn't marked any more after a refusal", async () => {
    const tab = await openForm();
    await tab.type("Мусака");
    await send(tab, refusal);
    expect(kept()).toEqual([["Мусака", false]]);
    await tab.wait();
    expect(kept()).toEqual([["Мусака", false]]);
  });

  test("stays marked when a second try is refused after a first one without an answer", async () => {
    const first = await openForm();
    await first.type("Мусака");
    await send(first, noAnswer);
    await first.close();

    const second = await openForm();
    await send(second, refusal);
    await second.wait();
    await second.type("Мусака с кайма");
    await second.close();
    expect((await openForm()).form()).toMatchObject({ title: "Мусака с кайма", notice: { draft: { isSent: true } } });
  });
});

describe("the edits of a recipe", () => {
  const saved = { fields: { ...EMPTY, title: "Мусака" }, version: 1 };

  test("come back, unless another tab has them open", async () => {
    const first = await openForm({ recipeId: "r1", saved });
    await first.type("Мусака с кайма");
    const second = await openForm({ recipeId: "r1", saved });
    expect(second.form()).toMatchObject({ title: "Мусака", notice: null });
    await second.close();
    await first.close();
    expect((await openForm({ recipeId: "r1", saved })).form().title).toBe("Мусака с кайма");
  });

  test("wait for a yes when the recipe was saved again since", async () => {
    const tab = await openForm({ recipeId: "r1", saved });
    await tab.type("Мусака с кайма");
    await tab.close();
    const later = await openForm({ recipeId: "r1", saved: { fields: { ...EMPTY, title: "Мусака с тиквички" }, version: 2 } });
    expect(later.form()).toMatchObject({ title: "Мусака с тиквички", notice: { isRestored: false, isBehind: true } });
    await act(async () => later.form().restore(later.form().notice!.draft));
    expect(later.form().title).toBe("Мусака с кайма");
  });

  test("thrown away unseen don't take what was typed since with them", async () => {
    const tab = await openForm({ recipeId: "r1", saved });
    await tab.type("Мусака с кайма");
    await tab.close();
    const later = await openForm({ recipeId: "r1", saved: { ...saved, version: 2 } });
    await later.type("Мусака с тиквички");
    const typed = () => recipeDrafts.ofRecipe("maria", "r1")?.fields.title;
    let undo = () => {};
    await act(async () => void (undo = later.form().decline(later.form().notice!)));
    expect(later.form().notice).toBeNull();
    expect(typed()).toBe("Мусака с тиквички");
    await act(async () => undo());
    expect(later.form().notice).toMatchObject({ draft: { fields: { title: "Мусака с кайма" } } });
    expect(typed()).toBe("Мусака с тиквички");
  });

  test("that turn out to be saved are gone without a word", async () => {
    const tab = await openForm({ recipeId: "r1", saved });
    await tab.type("Мусака с кайма");
    await tab.close();
    const later = await openForm({ recipeId: "r1", saved: { fields: { ...EMPTY, title: "Мусака с кайма" }, version: 2 } });
    expect(later.form().notice).toBeNull();
    expect(recipeDrafts.ofRecipe("maria", "r1")).toBeUndefined();
  });
});
