import { expect, test } from "vitest";
import { recipeSchema } from "./validations";

const minimal = {
  title: "Мусака",
  description: "",
  ingredients: [{ id: 1, value: "3 яйца" }],
  steps: [{ id: 2, value: "Печи." }],
};

test("a name, one ingredient and one step are enough", () => {
  const result = recipeSchema.safeParse({ ...minimal, cookingTime: "", calories: "", servings: "" });
  expect(result.success).toBe(true);
  expect(result.data).toMatchObject({ isPublic: true, servings: undefined, cookingTime: undefined });
  expect(recipeSchema.parse({ ...minimal, servings: "4" }).servings).toBe(4);
});

test("difficulty can be left empty", () => {
  expect(recipeSchema.parse({ ...minimal, difficulty: null }).difficulty).toBeNull();
  expect(recipeSchema.parse(minimal).difficulty).toBeUndefined();
  expect(recipeSchema.safeParse({ ...minimal, difficulty: "none" }).success).toBe(false);
});

test("every message is in Bulgarian", () => {
  const result = recipeSchema.safeParse({
    title: "",
    description: "я".repeat(3000),
    ingredients: [{ id: 1, value: " " }],
    steps: [{ id: 2, value: "я".repeat(5000) }],
    servings: "0",
    calories: "много",
    cookingTime: "-1",
  });
  const messages = result.error!.issues.map((issue) => issue.message);
  expect(messages.length).toBeGreaterThanOrEqual(7);
  for (const message of messages) expect(message).toMatch(/^[А-Я][^a-zA-Z]+\.$/);
});

test("blank rows left behind while typing don't count as a mistake", () => {
  const steps = [{ id: 2, value: "Печи." }, { id: 3, value: "" }];
  expect(recipeSchema.safeParse({ ...minimal, steps }).success).toBe(true);
});
