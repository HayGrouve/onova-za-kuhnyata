import { expect, test } from "vitest";
import { pasteIntoRow, splitLines } from "./recipe-lines";

test("one row per line, without bullets and numbers", () => {
  expect(splitLines("• 2 яйца\r\n\r\n- 200 г брашно\n[ ] сол\n  1.5 кг картофи ")).toEqual([
    "2 яйца",
    "200 г брашно",
    "сол",
    "1.5 кг картофи",
  ]);
  expect(splitLines("1. Разбий яйцата.\n2) Добави 3 домата.\n3️⃣ Печи 20 минути.")).toEqual([
    "Разбий яйцата.",
    "Добави 3 домата.",
    "Печи 20 минути.",
  ]);
  expect(splitLines("2 яйца")).toEqual(["2 яйца"]);
  expect(splitLines(" \n ")).toEqual([]);
});

test("pasting keeps the text around the cursor and replaces the selection", () => {
  expect(pasteIntoRow("", ["а", "б"], { start: 0, end: 0 })).toEqual(["а", "б"]);
  expect(pasteIntoRow("сол пипер", ["а", "б"], { start: 3, end: 3 })).toEqual(["сол а", "б пипер"]);
  expect(pasteIntoRow("сол", ["а", "б", "в"], { start: 0, end: 3 })).toEqual(["а", "б", "в"]);
});

test("the heading copied with a list isn't a row, a part's name is", () => {
  expect(splitLines("Необходими продукти:\n2 яйца\nЗа соса:\nпродукти за гарнитура")).toEqual([
    "2 яйца",
    "За соса:",
    "продукти за гарнитура",
  ]);
  expect(splitLines("Начин на приготвяне\n1. Печи.")).toEqual(["Печи."]);
});
