// "Изтегли данните си" for accounts too big to read at once.

type Page = { rows: unknown[]; next: string | null };

/**
 * The whole export. `first` is what `exportMyData` returned; the parts it names
 * in `more` came cut short, so each is read again from the beginning with
 * `readPage`. Without `more` (small accounts, and Convex functions from before
 * it existed) everything is already there.
 */
export async function wholeExport<Part extends string, Data extends object>(
  first: Data & { more?: { parts: Part[] } },
  readPage: (part: Part, cursor: string | null) => Promise<Page>
): Promise<Omit<Data, "more">> {
  const { more, ...data } = first;
  const whole: Record<string, unknown> = {};
  for (const part of more?.parts ?? []) {
    const rows: unknown[] = [];
    let cursor: string | null = null;
    do {
      const page = await readPage(part, cursor);
      rows.push(...page.rows);
      cursor = page.next;
    } while (cursor !== null);
    whole[part] = rows;
  }
  return { ...data, ...whole };
}
