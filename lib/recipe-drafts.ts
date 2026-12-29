// Recipes somebody was writing or editing and hasn't saved, kept on the device
// in case the phone drops the tab. They belong to one person: signing out, or
// somebody else signing in, erases them (components/offline/OfflineSync.tsx).
// Photos aren't kept: they are big, and localStorage holds about 5 MB in all.

/** A draft goes this long after its last change. */
export const DRAFT_DAYS = 7;
const MAX_AGE_MS = DRAFT_DAYS * 24 * 60 * 60 * 1000;

/** What is in the form. Numbers are text while they're typed. */
export type DraftFields = {
  title: string;
  description: string;
  ingredients: string[];
  steps: string[];
  tags: string[];
  isPublic: boolean;
  cookingTime?: string | number | null;
  calories?: string | number | null;
  servings?: string | number | null;
  difficulty?: string | null;
};

export type RecipeDraft = {
  /** Names the form (lib/draft-id.ts), so a save sent twice makes one recipe */
  draftId: string;
  /** The recipe being edited; none for a new one */
  recipeId?: string;
  /** The version of it the changes were made on */
  baseVersion?: number;
  fields: DraftFields;
  /** Edits that aren't fields */
  photoRemoved?: boolean;
  sourceRemoved?: boolean;
  /** There was a new photo, which has to be picked again */
  hadPhoto?: boolean;
  /** Saving it was tried and no answer came, so the recipe may be there */
  isSent?: boolean;
  savedAt: number;
};

type Saved = { userId: string; drafts: Record<string, RecipeDraft> };

const STORAGE_KEY = "kuhnyata.recipe-drafts.v1";

/** A recipe has one draft of its edits; every new recipe has its own. */
export const draftKey = ({ recipeId, draftId }: Pick<RecipeDraft, "recipeId" | "draftId">) =>
  recipeId ? `edit:${recipeId}` : `new:${draftId}`;

const lines = (rows: string[]) => rows.map((row) => row.trim()).filter(Boolean);

/** Whether saving either would make the same recipe. */
export function sameFields(a: DraftFields, b: DraftFields): boolean {
  const plain = (fields: DraftFields) =>
    JSON.stringify([
      fields.title.trim(),
      fields.description.trim(),
      lines(fields.ingredients),
      lines(fields.steps),
      [...fields.tags].sort(),
      fields.isPublic,
      ...[fields.cookingTime, fields.calories, fields.servings, fields.difficulty].map((value) => String(value ?? "")),
    ]);
  return plain(a) === plain(b);
}

const isSame = (a: Omit<RecipeDraft, "savedAt">, b: Omit<RecipeDraft, "savedAt">) =>
  sameFields(a.fields, b.fields) &&
  a.baseVersion === b.baseVersion &&
  !a.photoRemoved === !b.photoRemoved &&
  !a.sourceRemoved === !b.sourceRemoved &&
  !a.hadPhoto === !b.hadPhoto &&
  !a.isSent === !b.isSent;

/** Nobody misses a draft without a word in it. */
export const hasWords = ({ title, description, ingredients, steps }: DraftFields) =>
  [title, description, ...ingredients, ...steps].some((text) => text.trim() !== "");

const isText = (value: unknown): value is string => typeof value === "string";
const areTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);

function isDraft(value: unknown): value is RecipeDraft {
  const draft = value as Partial<RecipeDraft> | null;
  const fields = draft?.fields as Partial<DraftFields> | undefined;
  return (
    !!fields &&
    isText(draft?.draftId) &&
    typeof draft?.savedAt === "number" &&
    isText(fields.title) &&
    isText(fields.description) &&
    areTexts(fields.ingredients) &&
    areTexts(fields.steps) &&
    areTexts(fields.tags) &&
    typeof fields.isPublic === "boolean"
  );
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * The drafts on this device. `storage` returns null or throws when the browser
 * blocks it, and writing fails when it's full: then nothing is kept, and
 * writing the recipe goes on as before.
 */
export function createDraftStore(storage: () => Store | null) {
  const attempt = <T,>(work: (store: Store) => T): T | null => {
    try {
      const store = storage();
      return store && work(store);
    } catch {
      return null;
    }
  };

  /** What is stored, without anything broken or too old. */
  const read = (): Saved | null =>
    attempt((store) => {
      const saved = JSON.parse(store.getItem(STORAGE_KEY) ?? "null") as Partial<Saved> | null;
      if (!saved || !isText(saved.userId)) return null;
      const now = Date.now();
      const fresh = Object.entries(saved.drafts ?? {}).filter(
        // A date ahead of the clock (it was set back) counts as now
        ([, draft]) => isDraft(draft) && now - draft.savedAt < MAX_AGE_MS
      );
      return { userId: saved.userId, drafts: Object.fromEntries(fresh) };
    });

  const write = (saved: Saved | null) =>
    attempt((store) => {
      if (saved && Object.keys(saved.drafts).length > 0) store.setItem(STORAGE_KEY, JSON.stringify(saved));
      else store.removeItem(STORAGE_KEY);
      return true;
    }) ?? false;

  const draftsOf = (userId: string) => {
    const saved = read();
    return saved?.userId === userId ? saved.drafts : {};
  };

  return {
    /** The draft of a recipe's edits. */
    ofRecipe: (userId: string, recipeId: string): RecipeDraft | undefined =>
      draftsOf(userId)[draftKey({ recipeId, draftId: "" })],

    /** New recipes that weren't saved, the last one first. */
    ofNew: (userId: string): RecipeDraft[] =>
      Object.values(draftsOf(userId))
        .filter(({ recipeId }) => !recipeId)
        .sort((a, b) => b.savedAt - a.savedAt),

    /** False when the device wouldn't keep it. Somebody else's drafts make way. */
    keep(userId: string, draft: Omit<RecipeDraft, "savedAt">): boolean {
      const drafts = draftsOf(userId);
      const key = draftKey(draft);
      // Only opening it again is no change, and it goes on ageing
      if (drafts[key] && isSame(drafts[key], draft)) return true;
      return write({ userId, drafts: { ...drafts, [key]: { ...draft, savedAt: Date.now() } } });
    },

    forget(userId: string, draft: Pick<RecipeDraft, "recipeId" | "draftId">) {
      const drafts = draftsOf(userId);
      const key = draftKey(draft);
      if (!(key in drafts)) return;
      write({ userId, drafts: Object.fromEntries(Object.entries(drafts).filter(([other]) => other !== key)) });
    },

    /** Erases drafts that are too old, and all of them when their owner is gone. */
    sweep(hasLeft: (owner: string) => boolean) {
      if (attempt((store) => store.getItem(STORAGE_KEY)) === null) return;
      const saved = read();
      write(saved && !hasLeft(saved.userId) ? saved : null);
    },

    clear: () => void write(null),
  };
}
