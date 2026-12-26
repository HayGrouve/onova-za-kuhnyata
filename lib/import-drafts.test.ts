import { expect, it } from "vitest";
import { draftToOpen } from "./import-drafts";

const draft = (name: string, sourceUrl?: string, contextUrl?: string) => ({
  name,
  result: { draft: { sourceUrl }, contextUrl },
});
const musaka = draft("Мусака", "https://example.com/musaka");
const banitsa = draft("Баница", "https://example.com/banitsa");

it("opens the draft in review when nothing was shared", () => {
  expect(draftToOpen(musaka, [banitsa])).toEqual({ open: musaka, waiting: [banitsa] });
  expect(draftToOpen(null, [banitsa])).toEqual({ open: null, waiting: [banitsa] });
});

it("lets another shared link win and keeps every unfinished draft", () => {
  expect(draftToOpen(musaka, [banitsa], "https://example.com/tarator")).toEqual({
    open: null,
    waiting: [musaka, banitsa],
  });
  expect(draftToOpen(musaka, [], "просто текст на рецепта")).toEqual({ open: null, waiting: [musaka] });
});

it("opens the draft that came from the shared link", () => {
  expect(draftToOpen(musaka, [], " https://EXAMPLE.com/musaka ")).toEqual({ open: musaka, waiting: [] });
  expect(draftToOpen(musaka, [banitsa], "https://example.com/banitsa")).toEqual({ open: banitsa, waiting: [musaka] });
});

it("knows a draft pasted as text because its link couldn't be read", () => {
  const pasted = draft("Паста", undefined, "https://example.com/pasta");
  expect(draftToOpen(pasted, [], "https://example.com/pasta").open).toBe(pasted);
});

it("doesn't match a draft without a link", () => {
  const photo = draft("Снимка");
  expect(draftToOpen(photo, [], "текст").open).toBeNull();
});
