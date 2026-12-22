import { expect, test } from "vitest";
import { recipeJsonLd, toScriptJson } from "./recipe-json-ld";

const recipe = {
  _id: "abc",
  _creationTime: Date.UTC(2026, 11, 1),
  title: "Мусака",
  description: "",
  ingredients: ["3 яйца"],
  steps: ["Разбий яйцата."],
  imageUrl: null,
};

const plain = (data: unknown) => JSON.parse(JSON.stringify(data));

test("leaves out what the recipe doesn't say", () => {
  expect(plain(recipeJsonLd(recipe, "https://example.bg"))).toEqual({
    "@context": "https://schema.org",
    "@type": "Recipe",
    name: "Мусака",
    url: "https://example.bg/recipe/abc",
    mainEntityOfPage: "https://example.bg/recipe/abc",
    datePublished: "2026-12-01T00:00:00.000Z",
    recipeIngredient: ["3 яйца"],
    recipeInstructions: [{ "@type": "HowToStep", text: "Разбий яйцата." }],
  });
});

test("an imported recipe names its source, not the person who saved it", () => {
  const data = plain(
    recipeJsonLd(
      { ...recipe, authorName: "Мария", sourceUrl: "https://recepti.bg/musaka", servings: 4, cookingTime: 90, calories: 450, tags: ["Dinner"] },
      "https://example.bg"
    )
  );
  expect(data.author).toBeUndefined();
  expect(data).toMatchObject({
    isBasedOn: "https://recepti.bg/musaka",
    recipeYield: "4",
    totalTime: "PT90M",
    nutrition: { calories: "450 kcal" },
    keywords: "Вечеря",
  });
  expect(plain(recipeJsonLd({ ...recipe, authorName: "Мария" }, "https://example.bg")).author.name).toBe("Мария");
});

test("a title can't close the script tag", () => {
  const json = toScriptJson({ name: "</script><script>alert(1)</script>" });
  expect(json).not.toContain("<");
  expect(JSON.parse(json).name).toBe("</script><script>alert(1)</script>");
});
