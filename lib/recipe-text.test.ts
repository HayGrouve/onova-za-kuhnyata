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

describe("times of more than one part", () => {
  const MIN = 60;
  it.each<[string, [string, number][]]>([
    // One time
    ["Вари 1 час и 5 минути.", [["1 час и 5 минути", 65 * MIN]]],
    ["Печи 1 ч. 30 мин на 180 градуса.", [["1 ч. 30 мин", 90 * MIN]]],
    ["Печи 1ч 30мин.", [["1ч 30мин", 90 * MIN]]],
    ["Печи 1 час 15 мин.", [["1 час 15 мин", 75 * MIN]]],
    ["Къкри час и половина.", [["час и половина", 90 * MIN]]],
    ["Къкри един час и половина.", [["един час и половина", 90 * MIN]]],
    ["Къкри около час и 20 минути.", [["час и 20 минути", 80 * MIN]]],
    ["Къкри 2 часа и половина.", [["2 часа и половина", 150 * MIN]]],
    ["Къкри 2 и половина часа.", [["2 и половина часа", 150 * MIN]]],
    ["Остави половин час.", [["половин час", 30 * MIN]]],
    ["Половин час по-късно извади.", [["Половин час", 30 * MIN]]],
    ["Вари 1 минута и 30 секунди.", [["1 минута и 30 секунди", 90]]],
    ["Вари 1 час, 5 минути и 10 секунди.", [["1 час", 3600], ["5 минути и 10 секунди", 310]]],
    ["Bake for 1 hour and 5 minutes.", [["1 hour and 5 minutes", 65 * MIN]]],
    // Ranges start from the lower end
    ["Запържи 2-3 минути.", [["2-3 минути", 2 * MIN]]],
    ["Печи 20 до 25 минути.", [["20 до 25 минути", 20 * MIN]]],
    ["Печи 1 час и 10-15 минути.", [["1 час и 10-15 минути", 70 * MIN]]],
    // Separate times
    ["Печи 10 минути, после още 5 минути.", [["10 минути", 600], ["5 минути", 300]]],
    ["Печи 10 минути и 5 минути почивка.", [["10 минути", 600], ["5 минути", 300]]],
    ["Вари 1 час, после печи 20 минути.", [["1 час", 3600], ["20 минути", 1200]]],
    ["Печи 1 час. 5 минути преди края поръси.", [["1 час", 3600], ["5 минути", 300]]],
    ["Печи 5 минути и 1 час охлаждай.", [["5 минути", 300], ["1 час", 3600]]],
    ["Остави половин час и печи 20 минути.", [["половин час", 1800], ["20 минути", 1200]]],
    ["Къкри час и половина, после 10 минути.", [["час и половина", 5400], ["10 минути", 600]]],
    // Not times
    ["След час и 2 яйца", []],
    ["Добави половин чаша мляко и половин глава лук.", []],
    ["Вари до последния час и разбъркай.", []],
  ])("%s", (step, expected) => {
    expect(timers(step).map(([text, seconds]) => [text, seconds])).toEqual(expected);
    expect(segmentStep(step).map((s) => s.text).join("")).toBe(step);
  });
});
