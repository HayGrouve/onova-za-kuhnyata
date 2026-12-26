import { describe, expect, test } from "vitest";
import { signInHref, signInReturnUrl } from "./sign-in-redirect";

const ORIGIN = "https://armyant.app";

describe("signInReturnUrl", () => {
  test("a relative target becomes absolute on this origin", () => {
    expect(signInReturnUrl("/create", ORIGIN)).toBe("https://armyant.app/create");
    expect(signInReturnUrl("/recipe/abc/cook?servings=2", ORIGIN)).toBe(
      "https://armyant.app/recipe/abc/cook?servings=2"
    );
  });

  test("an absolute same-origin target is kept", () => {
    expect(signInReturnUrl("https://armyant.app/meal-planner", ORIGIN)).toBe("https://armyant.app/meal-planner");
  });

  test("off-site targets are dropped", () => {
    expect(signInReturnUrl("https://evil.example/create", ORIGIN)).toBe("https://armyant.app/");
    expect(signInReturnUrl("//evil.example/create", ORIGIN)).toBe("https://armyant.app/");
    expect(signInReturnUrl("javascript:alert(1)", ORIGIN)).toBe("https://armyant.app/");
  });

  test("no target means the start page", () => {
    expect(signInReturnUrl(null, ORIGIN)).toBe("https://armyant.app/");
  });
});

describe("signInHref", () => {
  const roundTrip = (address: string) =>
    signInReturnUrl(new URL(signInHref(address), ORIGIN).searchParams.get("redirect_url"), ORIGIN);

  test("signing in brings you back to the whole address", () => {
    for (const address of [
      "/recipe/abc?people=6",
      "/?tags=Quick+%26+Easy%7CVegetarian&maxTime=30",
      "/?q=%D1%8F%D0%B9%D1%86%D0%B0%2C+%D1%81%D0%B8%D1%80%D0%B5%D0%BD%D0%B5",
    ]) {
      expect(roundTrip(address)).toBe(ORIGIN + address);
    }
  });

  test("a doubled slash in the address doesn't lead to another site", () => {
    expect(roundTrip("//evil.example/x?y=1")).toBe(`${ORIGIN}/`);
  });

  test("the start page needs no saying", () => {
    expect(signInHref("/")).toBe("/sign-in");
    expect(roundTrip("/")).toBe(`${ORIGIN}/`);
  });
});
