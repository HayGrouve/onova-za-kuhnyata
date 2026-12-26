import { describe, expect, test } from "vitest";
import {
  nextPlanned,
  plannedDinner,
  plannedAmount,
  plannedCookHref,
  plannedLabel,
  plannedRecipeHref,
  readScale,
  recipeHref,
  scaleLabel,
  validScale,
  writeScale,
} from "./portions";

const read = (query: string, servings?: number) => readScale(new URLSearchParams(query), servings);

describe("the amount in the URL", () => {
  test("people when the recipe says how many it feeds", () => {
    expect(read("people=6", 4)).toBe(1.5);
    expect(read("people=1", 4)).toBe(0.25);
    // Links shared before recipes had servings
    expect(read("scale=2", 4)).toBe(2);
    expect(read("scale=0.5", 3)).toBeCloseTo(2 / 3);
  });

  test("a step when it doesn't", () => {
    expect(read("scale=2")).toBe(2);
    expect(read("scale=0.5")).toBe(0.5);
    expect(read("people=6")).toBeNull();
  });

  test("anything else counts as not chosen", () => {
    for (const query of ["", "scale=", "scale=abc", "scale=7", "scale=-1", "scale=Infinity"]) {
      expect(read(query), query).toBeNull();
    }
    for (const query of ["people=0", "people=2.5", "people=1e9", "people="]) {
      expect(read(query, 4), query).toBeNull();
    }
  });

  test("goes to cook mode and back unchanged", () => {
    for (const [scale, servings] of [[2, undefined], [1, undefined], [1.5, 4], [1, 4], [5 / 3, 3]] as const) {
      const params = writeScale(new URLSearchParams("step=2"), scale, servings, true);
      expect(params.get("step")).toBe("2");
      expect(readScale(params, servings)).toBeCloseTo(scale);
    }
  });

  test("the recipe's own amount leaves the address clean", () => {
    expect(writeScale(new URLSearchParams("people=6"), 1, 4).toString()).toBe("");
    expect(writeScale(new URLSearchParams("scale=2"), 1, undefined).toString()).toBe("");
  });
});

test("a saved amount still fits after the recipe's servings change", () => {
  expect(validScale(1.5, undefined)).toBeNull();
  expect(validScale(1.5, 3)).toBeCloseTo(5 / 3);
  expect(validScale("2", 4)).toBeNull();
});

test("labels", () => {
  expect(scaleLabel(1.5, 4)).toBe("за 6 души");
  expect(scaleLabel(0.25, 4)).toBe("за 1 човек");
  expect(scaleLabel(0.5, undefined)).toBe("½×");
});

test("a planned meal opens with its own amount, never with none", () => {
  const amount = (href: string, servings?: number) => readScale(new URL(href, "https://x.bg").searchParams, servings);
  expect(plannedCookHref("r1", { servings: 6 })).toBe("/recipe/r1/cook?people=6");
  expect(amount(plannedCookHref("r1", { servings: 6 }), 4)).toBe(1.5);
  expect(amount(plannedCookHref("r1", { scale: 2 }))).toBe(2);
  // The recipe's own, with and without a number of people
  expect(amount(plannedCookHref("r1"), 4)).toBe(1);
  expect(amount(plannedCookHref("r1"))).toBe(1);
  expect(plannedRecipeHref("r1", { servings: 6 })).toBe("/recipe/r1?people=6");
  expect(plannedRecipeHref("r1", { scale: 0.5 })).toBe("/recipe/r1?scale=0.5");
  expect(plannedRecipeHref("r1")).toBe("/recipe/r1");
});

test("what was planned follows the recipe when it starts or stops saying how many it feeds", () => {
  expect(plannedAmount({ servings: 7 }, 4)).toEqual({ servings: 7 });
  expect(plannedAmount({ scale: 2 }, 4)).toEqual({ servings: 8 });
  expect(plannedAmount({}, 4)).toEqual({});
  expect(plannedAmount({ scale: 2 }, undefined)).toEqual({ scale: 2 });
  expect(plannedAmount({ servings: 7 }, undefined)).toEqual({});
  expect(plannedAmount({ scale: 1 }, undefined)).toEqual({});
  expect([{ servings: 1 }, { scale: 0.5 }, {}].map(plannedLabel)).toEqual(["за 1 човек", "½×", null]);
});

test("a recipe planned twice counts for the next time, across the end of the week", () => {
  const meal = (recipeId: string, date: string) => ({ recipeId, date });
  const week = [meal("a", "Monday"), meal("a", "Thursday"), meal("b", "Tuesday")];
  expect(nextPlanned(week, "a", "Tuesday")?.date).toBe("Thursday");
  expect(nextPlanned(week, "a", "Thursday")?.date).toBe("Thursday");
  expect(nextPlanned(week, "a", "Friday")?.date).toBe("Monday");
  expect(nextPlanned(week, "c", "Friday")).toBeUndefined();
});

test("the recipe page's address carries only an amount that isn't its own", () => {
  expect(recipeHref("r1", 1, 4)).toBe("/recipe/r1");
  expect(recipeHref("r1", 1.5, 4)).toBe("/recipe/r1?people=6");
  expect(recipeHref("r1", 2, undefined)).toBe("/recipe/r1?scale=2");
});

test("today's dinner is the first one that can still be read", () => {
  const meal = (date: string, mealType: string, recipeTitle?: string) => ({ date, mealType, recipeTitle });
  const week = [
    meal("Monday", "lunch", "Супа"),
    meal("Monday", "dinner"),
    meal("Monday", "Dinner", "Мусака"),
    meal("Tuesday", "dinner"),
  ];
  expect(plannedDinner(week, "Monday")?.recipeTitle).toBe("Мусака");
  expect(plannedDinner(week, "Tuesday")).toBeUndefined();
  expect(plannedDinner(week, "Wednesday")).toBeUndefined();
});
