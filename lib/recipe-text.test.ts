import { describe, expect, it } from "vitest";
import { ingredientsForStep, segmentStep } from "./recipe-text";

const timers = (step: string) =>
  segmentStep(step).flatMap((s) => (s.type === "timer" ? [[s.text, s.seconds, s.label]] : []));

describe("timers in steps", () => {
  it("finds English times and names them after the verb", () => {
    expect(timers("Simmer for 6-8 minutes, then rest 30 secs.")).toEqual([
      ["6-8 minutes", 360, "Simmer"],
      ["30 secs", 30, "Rest"],
    ]);
  });

  it("finds Bulgarian times", () => {
    expect(timers("Вари 10 минути, после печи 1,5 часа.")).toEqual([
      ["10 минути", 600, "Вари"],
      ["1,5 часа", 5400, "Печи"],
    ]);
    expect(timers("Разбъркай и остави 5 до 7 мин.")).toEqual([["5 до 7 мин", 300, "Остави"]]);
    expect(timers("Сложи 2 ч. в хладилника.")[0]).toEqual(["2 ч", 7200, "Таймер"]);
  });

  it("does not read units inside other words", () => {
    expect(timers("Добави 2 чаши брашно и 3 часовника")).toEqual([]);
  });
});

describe("ingredients a step needs", () => {
  const needs = (step: string, ingredients: string[]) =>
    ingredientsForStep(step, ingredients).map((i) => ingredients[i]);

  const musaka = [
    "1 кг картофи, нарязани на кубчета",
    "500 г кайма",
    "1 глава червен лук",
    "2 домата",
    "3 с.л. олио",
    "сол и черен пипер на вкус",
    "1 ч.л. червен пипер",
    "3 яйца",
    "400 г кисело мляко",
    "2 с.л. брашно",
  ];

  it.each([
    ["Нарежи лука и го запържи в олиото.", ["1 глава червен лук", "3 с.л. олио"]],
    ["Добави каймата и разбърквай 5 минути.", ["500 г кайма"]],
    ["Сложи картофите и настърганите домати.", ["1 кг картофи, нарязани на кубчета", "2 домата"]],
    ["Поръси с червения пипер.", ["1 ч.л. червен пипер"]],
    ["Посоли на вкус.", ["сол и черен пипер на вкус"]],
    ["Разбий яйцата с киселото мляко и брашното.", ["3 яйца", "400 г кисело мляко", "2 с.л. брашно"]],
    ["Залей с млякото и печи до златисто.", ["400 г кисело мляко"]],
    ["Остави да се охлади малко.", []],
    ["Загрей фурната на 200 градуса.", []],
  ])("%s", (step, expected) => {
    expect(needs(step, musaka)).toEqual(expected);
  });

  it("tells similar ingredients apart, and shows both when the step doesn't", () => {
    const lines = ["1 глава червен лук", "3 стръка зелен лук", "200 мл прясно мляко", "1 кофичка кисело мляко"];
    expect(needs("Добави зеления лук.", lines)).toEqual(["3 стръка зелен лук"]);
    expect(needs("Добави лука.", lines)).toEqual(["1 глава червен лук", "3 стръка зелен лук"]);
    expect(needs("Стопли млякото.", lines)).toEqual(["200 мл прясно мляко"]);
    expect(needs("Прибави сметаната и доматите.", lines)).toEqual([]);
  });

  it("still reads English recipes", () => {
    const lines = ["2 tbsp olive oil", "600g chicken thighs, cut into chunks", "3 cloves garlic, minced", "2 onions, diced", "1 eggplant"];
    expect(needs("Heat the oil and brown the chicken.", lines)).toEqual([lines[0], lines[1]]);
    expect(needs("Add the onion and garlic.", lines)).toEqual([lines[2], lines[3]]);
    expect(needs("Beat the eggs.", lines)).toEqual([]);
  });
});
