import { expect, test } from "vitest";
import { hasSessionCookie } from "./session-cookie";

const cookies = (...pairs: string[]) =>
  pairs.map((pair) => ({ name: pair.split("=")[0], value: pair.split("=")[1] }));

test("an expired token still means someone is signed in", () => {
  expect(hasSessionCookie(cookies("__session=eyJ.old.x", "__client_uat=1797900000"))).toBe(true);
  expect(hasSessionCookie(cookies("__client_uat_a1B2=1797900000"))).toBe(true);
  expect(hasSessionCookie(cookies("__session_a1B2=eyJ.old.x"))).toBe(true);
});

test("visitors and people who signed out have none", () => {
  expect(hasSessionCookie([])).toBe(false);
  expect(hasSessionCookie(cookies("__client_uat=0", "__client_uat_a1B2=0", "__session=", "theme=dark"))).toBe(false);
});
