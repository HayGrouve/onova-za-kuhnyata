import { expect, test } from "vitest";
import { pantryTermMatches, splitUnmatchedTerms } from "./ingredientMatch";

test("Bulgarian products match any form, and the AI's keys widen the search", () => {
  expect(pantryTermMatches("домати", "2 домата")).toBe(true);
  expect(pantryTermMatches("яйца", "1 яйце")).toBe(true);
  expect(pantryTermMatches("малко", "малко зехтин")).toBe(false);
  expect(pantryTermMatches("паста", "200 г спагети")).toBe(false);
  expect(pantryTermMatches("паста", "200 г спагети", ["спагети", "паста"])).toBe(true);
  expect(pantryTermMatches("egg", "1 eggplant")).toBe(false);
});

test("several products typed without commas are split only when they aren't one", () => {
  const lines = ["1 глава червен лук", "3 яйца", "200 г сирене"];
  const found = (term: string) => lines.some((line) => pantryTermMatches(term, line));
  expect(splitUnmatchedTerms(["яйца сирене"], found)).toEqual(["яйца", "сирене"]);
  expect(splitUnmatchedTerms(["червен лук"], found)).toEqual(["червен лук"]);
  expect(splitUnmatchedTerms(["малко ориз"], found)).toEqual(["малко ориз"]);
});
