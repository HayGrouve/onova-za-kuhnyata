"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import { tryOf } from "@/lib/draft-id";
import {
  createDraftStore,
  draftKey,
  sameFields,
  type DraftFields,
  type RecipeDraft,
} from "@/lib/recipe-drafts";

/** Recipes written or edited here and not saved yet. */
export const recipeDrafts = createDraftStore(() => (typeof window === "undefined" ? null : window.localStorage));

const KEEP_AFTER_MS = 500;

export type DraftNotice = {
  draft: RecipeDraft;
  /** Already in the form, or waiting for a yes because it would replace something */
  isRestored: boolean;
  /** The recipe was saved again after these edits were made */
  isBehind: boolean;
};

/**
 * Marks a draft as open while the page is, so another tab doesn't bring back
 * the same one. False when another tab has it, unless `wait` queues for it.
 */
function hold(key: string, until: Promise<void>, { wait = false } = {}): Promise<boolean> {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise((resolve) => {
    navigator.locks
      .request(`kuhnyata.draft.${key}`, { ifAvailable: !wait }, async (lock) => {
        resolve(!!lock);
        if (lock) await until;
      })
      .catch(() => resolve(true));
  });
}

/** What the form knows of its draft; whether it was sent is known here. */
type Changes = Omit<RecipeDraft, "savedAt" | "isSent">;

/**
 * Keeps what is in the recipe form on the device until it's saved, and brings
 * back what was left there the last time.
 */
export function useRecipeDraft({
  recipeId,
  draftId,
  saved,
  changes,
  fill,
}: {
  recipeId?: string;
  draftId: string;
  /** The recipe being edited as it was loaded, once it's in the form */
  saved?: { fields: DraftFields; version: number };
  /** What is in the form and would be lost; null when nothing would */
  changes: Changes | null;
  /** Puts a draft in the form, or with null empties it */
  fill: (draft: Changes | null) => void;
}) {
  const { userId } = useAuth();
  // Whose form this is: the first person it was opened for. Nothing is kept for
  // anybody who signs in on the open page after them.
  const [owner, setOwner] = useState<string | null>(null);
  const [notice, setNotice] = useState<DraftNotice | null>(null);
  // It was sent once and no answer came, so the recipe may be there
  const [isSent, setIsSent] = useState(false);
  // Whether the stored draft holds what is in this form
  const isKept = useRef(false);
  const pending = useRef<(() => void) | null>(null);

  const flush = useCallback(() => {
    pending.current?.();
    pending.current = null;
  }, []);
  const isHere = owner !== null && owner === userId;

  const keep = (isSent: boolean) => {
    if (isHere && changes) isKept.current = recipeDrafts.keep(owner, { ...changes, isSent });
  };
  const forget = () => {
    pending.current = null;
    isKept.current = false;
    if (owner) recipeDrafts.forget(owner, { recipeId, draftId });
  };

  // --- Bringing back ---
  const restore = (draft: RecipeDraft) => {
    flush();
    isKept.current = true;
    fill(draft);
    setIsSent(!!draft.isSent);
    setNotice({ draft, isRestored: true, isBehind: false });
  };

  const bringBack = useEffectEvent((user: string, draft: RecipeDraft | undefined) => {
    if (owner) return;
    setOwner(user);
    if (!draft) return;
    if (saved && !draft.photoRemoved && !draft.sourceRemoved && sameFields(saved.fields, draft.fields)) {
      // It was saved after all, only the answer didn't come
      recipeDrafts.forget(user, draft);
      return;
    }
    const isBehind = !!saved && draft.baseVersion !== saved.version;
    if (changes || isBehind) setNotice({ draft, isRestored: false, isBehind });
    else restore(draft);
  });

  const isReady = !recipeId || !!saved;
  useEffect(() => {
    if (!userId || !isReady) return;
    let letGo = () => {};
    const closed = new Promise<void>((resolve) => (letGo = resolve));
    let isClosed = false;
    const timer = setTimeout(async () => {
      if (recipeId) {
        // The tab that has these edits open keeps them; this one leaves them alone
        if (!(await hold(draftKey({ recipeId, draftId: "" }), closed)) || isClosed) return;
        return bringBack(userId, recipeDrafts.ofRecipe(userId, recipeId));
      }
      for (const draft of recipeDrafts.ofNew(userId)) {
        const isFree = await hold(draftKey(draft), closed);
        if (isClosed) return;
        if (isFree) return bringBack(userId, draft);
      }
      bringBack(userId, undefined);
    });
    return () => {
      isClosed = true;
      clearTimeout(timer);
      letGo();
    };
  }, [userId, isReady, recipeId]);

  useEffect(() => {
    if (recipeId) return;
    let letGo = () => {};
    void hold(draftKey({ draftId }), new Promise<void>((resolve) => (letGo = resolve)), { wait: true });
    return () => letGo();
  }, [recipeId, draftId]);

  // --- Keeping ---
  const keepNow = useEffectEvent(() => {
    if (changes) keep(isSent);
    else if (isHere && isKept.current) forget();
  });
  // As text, because it's a new object on every render
  const text = JSON.stringify([changes, isSent]);
  useEffect(() => {
    if (!isHere) return;
    pending.current = () => keepNow();
    const timer = setTimeout(flush, KEEP_AFTER_MS);
    return () => clearTimeout(timer);
  }, [text, isHere, flush]);

  useEffect(() => {
    // The last moment a phone gives before it drops the page
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
      flush(); // left without a question, e.g. from the search palette
    };
  }, [flush]);

  return {
    notice: isHere ? notice : null,
    dismiss: () => setNotice(null),
    restore,
    /** After saving: nothing of it stays on the device. */
    forget,
    /**
     * Sends a new recipe to be saved. The draft knows of it straight away, in
     * case the page goes before the answer. A refusal is an answer: this time
     * nothing was saved, but an earlier time it may have been.
     */
    async send<Answer>(save: (tryId: string) => Promise<Answer>): Promise<Answer> {
      setIsSent(true);
      keep(true);
      try {
        return await save(tryOf(draftId));
      } catch (error) {
        setIsSent(isSent);
        keep(isSent);
        throw error;
      }
    },
    /** Empties the form. Returns how to take that back, if there was something in it. */
    startOver(): (() => void) | null {
      forget();
      setNotice(null);
      setIsSent(false);
      fill(null);
      const savedAt = notice?.draft.savedAt ?? Date.now();
      return changes && (() => restore({ ...changes, isSent, savedAt }));
    },
    /** Throws away a draft that isn't in the form. Returns how to take that back. */
    decline(waiting: DraftNotice) {
      // An edit typed over since has taken its place in the store
      const isStored = !(recipeId && isKept.current);
      if (owner && isStored) recipeDrafts.forget(owner, waiting.draft);
      setNotice(null);
      return () => {
        if (owner && isStored) recipeDrafts.keep(owner, waiting.draft);
        setNotice(waiting);
      };
    },
  };
}
