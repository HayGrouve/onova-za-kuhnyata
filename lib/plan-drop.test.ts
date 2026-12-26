import { expect, test } from "vitest";
import { dropSlot, slotLabel } from "./plan-drop";

const from = { date: "Monday", mealType: "dinner" };

test("a place in the plan gives the day and the meal", () => {
  expect(dropSlot("Friday:Lunch", from)).toEqual({ date: "Friday", mealType: "lunch" });
  expect(dropSlot("Monday:Lunch", from)).toEqual({ date: "Monday", mealType: "lunch" });
});

test("a day tab keeps the meal type", () => {
  expect(dropSlot("tab:Friday", from)).toEqual({ date: "Friday", mealType: "dinner" });
});

test("dropped where it already is, nothing moves", () => {
  expect(dropSlot("Monday:Dinner", from)).toBeNull();
  expect(dropSlot("tab:Monday", from)).toBeNull();
});

test("a place is told in Bulgarian", () => {
  expect(slotLabel({ date: "Friday", mealType: "dinner" })).toBe("петък, вечеря");
});
