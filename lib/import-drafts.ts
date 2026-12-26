// Which unfinished import draft to open when /import loads.

type Draft = { result: { draft: { sourceUrl?: string }; contextUrl?: string } };

/** Links as the import stores them, so the same page compares equal. */
function normalLink(text?: string) {
  try {
    return text ? new URL(text.trim()).href : null;
  } catch {
    return null;
  }
}

/**
 * `shared` is the link or text the page was opened with. It wins over a draft
 * from somewhere else, which waits instead of being dropped.
 */
export function draftToOpen<T extends Draft>(
  current: T | null,
  waiting: T[],
  shared?: string
): { open: T | null; waiting: T[] } {
  if (!shared) return { open: current, waiting };
  const drafts = current ? [current, ...waiting] : waiting;
  const link = normalLink(shared);
  const open =
    drafts.find(
      ({ result }) => link && [result.draft.sourceUrl, result.contextUrl].some((url) => normalLink(url) === link)
    ) ?? null;
  return { open, waiting: drafts.filter((draft) => draft !== open) };
}
