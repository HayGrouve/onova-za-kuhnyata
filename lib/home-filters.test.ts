import { expect, test } from "vitest";
import { countFilters, NO_FILTERS, productList, readFilters, writeFilters } from "./home-filters";

const read = (query: string) => readFilters(new URLSearchParams(query));

test("filters go to the address and back", () => {
  const filters = { query: "мусака", tags: ["Dinner", "Quick & Easy"], difficulty: "Easy", maxTime: 30, favorites: true, mine: true };
  const query = writeFilters(new URLSearchParams("utm=x&q=old"), filters);
  expect(read(query)).toEqual(filters);
  expect(new URLSearchParams(query).get("utm")).toBe("x");
  expect(countFilters(filters)).toBe(6);
});

test("a bare address means no filters, and no filters a bare address", () => {
  expect(read("")).toEqual(NO_FILTERS);
  expect(writeFilters(new URLSearchParams("tags=Dinner&maxTime=30"), NO_FILTERS)).toBe("");
});

test("nonsense in the address is ignored", () => {
  expect(read("difficulty=Impossible&maxTime=abc&favorites=1&tags=|")).toEqual(NO_FILTERS);
  expect(read("maxTime=-5").maxTime).toBe(NO_FILTERS.maxTime);
  expect(read("maxTime=9999").maxTime).toBe(NO_FILTERS.maxTime);
});

test("a comma makes it a list of products", () => {
  expect(productList("яйца, сирене,")).toEqual(["яйца", "сирене"]);
  expect(productList("мусака")).toBeNull();
  expect(productList(" , ")).toBeNull();
});
