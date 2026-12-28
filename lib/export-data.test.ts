import { expect, test, vi } from "vitest";
import { wholeExport } from "./export-data";

test("a small export, or one from older Convex functions, is saved as it came", async () => {
  const readPage = vi.fn();
  const data = { recipes: ["a"], favorites: ["b"] };
  expect(await wholeExport(data as typeof data & { more?: { parts: string[] } }, readPage)).toEqual(data);
  expect(readPage).not.toHaveBeenCalled();
});

test("a part that came cut short is read again from the beginning, to the end", async () => {
  const pages: Record<string, { rows: string[]; next: string | null }> = {
    start: { rows: ["a", "b"], next: "1" },
    "1": { rows: [], next: "2" },
    "2": { rows: ["c"], next: null },
  };
  const first = { recipes: ["a"], favorites: ["b"], more: { parts: ["recipes"], note: "непълен" } };
  const data = await wholeExport(first, async (_part, cursor) => pages[cursor ?? "start"]);
  expect(data).toEqual({ recipes: ["a", "b", "c"], favorites: ["b"] });
});
