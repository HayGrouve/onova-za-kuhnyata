type Section = { title: string; lines: { text: string; rows: { isChecked: boolean }[] }[] };

/** What's still to buy as a message: the lines on the screen under the same headings. */
export function listText(sections: Section[]): string {
  const left = sections
    .map(({ title, lines }) => ({ title, lines: lines.filter(({ rows }) => !rows[0].isChecked) }))
    .filter(({ lines }) => lines.length > 0);
  return left
    .map(({ title, lines }) =>
      // One group is just the list, "Други:" above it says nothing
      [...(left.length > 1 ? [`${title}:`] : []), ...lines.map(({ text }) => text)].join("\n")
    )
    .join("\n\n");
}

/** Opens the share sheet, or copies `text` where there isn't one or it fails. */
export async function shareOrCopy(
  data: ShareData,
  text: string
): Promise<"shared" | "cancelled" | "copied" | "failed"> {
  if (navigator.share && navigator.canShare?.(data)) {
    try {
      await navigator.share(data);
      return "shared";
    } catch (error) {
      if ((error as Error).name === "AbortError") return "cancelled";
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}
