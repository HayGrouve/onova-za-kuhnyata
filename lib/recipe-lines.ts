// The heading above the list, copied along with it; "За соса:" stays
const HEADING = /^(?:(?:необходими )?(?:продукти|съставки)|(?:начин на )?приготвяне|ingredients|method)\s*:?$/i;

/**
 * Splits pasted text into rows: one per line, without the bullets, check
 * boxes and numbers recipes put in front ("• 2 яйца", "1. Разбий яйцата").
 */
export function splitLines(text: string): string[] {
  return text
    .split(/\r\n|[\n\r\u2028\u2029]/)
    .map((line) =>
      line
        .trim()
        .replace(/^(?:[•●▪◦‣·*\u2013\u2014-]|\[ ?\]|[☐□✓✔])\s+/u, "")
        // "1. ", "2) ", "3️⃣ ", but not "1.5 кг" or "2 яйца"
        .replace(/^(?:\d{1,2}[.)]\s+|\d\uFE0F?\u20E3\s*)/u, "")
        .trim()
    )
    .filter((line) => line && !HEADING.test(line));
}

/** What a row becomes when `lines` are pasted over its selected text. */
export function pasteIntoRow(
  value: string,
  lines: string[],
  selection: { start: number; end: number }
): string[] {
  const before = value.slice(0, selection.start).trim();
  const after = value.slice(selection.end).trim();
  const rows = [...lines];
  rows[0] = [before, rows[0]].filter(Boolean).join(" ");
  rows[rows.length - 1] = [rows[rows.length - 1], after].filter(Boolean).join(" ");
  return rows;
}
