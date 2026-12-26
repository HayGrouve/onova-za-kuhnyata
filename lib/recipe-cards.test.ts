import { expect, test } from "vitest";
import { firstCards } from "./recipe-cards";

const recipe = (id: number) => ({
  _id: `r${id}`,
  title: `Мусака ${id}`,
  imageUrl: null,
  authorName: "Ана",
  cookingTime: 90,
  difficulty: "Medium",
  description: "Класическа мусака",
  tags: ["Dinner"],
  isFavorite: false,
});

test("a card keeps only what it shows", () => {
  expect(firstCards([recipe(1)], 24)).toEqual([
    { _id: "r1", title: "Мусака 1", imageUrl: null, authorName: "Ана", cookingTime: 90, difficulty: "Medium" },
  ]);
});

test("only the first ones are kept, in order", () => {
  const cards = firstCards([1, 2, 3].map(recipe), 2);
  expect(cards.map((card) => card._id)).toEqual(["r1", "r2"]);
});
