import { describe, expect, test } from "vitest";
import { plannedCookHref, plannedRecipeHref, readScale, scaleLabel, validScale, writeScale } from "./portions";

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
  expect(plannedCookHref("r1", 6)).toBe("/recipe/r1/cook?people=6");
  expect(amount(plannedCookHref("r1", 6), 4)).toBe(1.5);
  // The recipe's own, with and without a number of people
  expect(amount(plannedCookHref("r1", undefined), 4)).toBe(1);
  expect(amount(plannedCookHref("r1", undefined))).toBe(1);
  expect(plannedRecipeHref("r1", 6)).toBe("/recipe/r1?people=6");
  expect(plannedRecipeHref("r1", undefined)).toBe("/recipe/r1");
});
