import { expect, test } from "vitest";
import { cleanSourceUrl, sourceHost } from "./source-url";

test("only ordinary web addresses are kept", () => {
  expect(cleanSourceUrl(" https://www.example.bg/musaka?id=2#top ")).toBe("https://www.example.bg/musaka?id=2");
  expect(cleanSourceUrl("http://example.bg")).toBe("http://example.bg/");
  expect(cleanSourceUrl("https://user:pass@example.bg/")).toBe("https://example.bg/");
  for (const bad of [
    "javascript:alert(1)",
    "JaVaScRiPt://example.bg/%0aalert(1)",
    "data:text/html,x",
    "ftp://example.bg/",
    "example.bg/musaka",
    "https://localhost/",
    "",
    `https://example.bg/${"a".repeat(2000)}`,
  ]) {
    expect(cleanSourceUrl(bad), bad).toBeNull();
  }
});

test("names the site", () => {
  expect(sourceHost("https://www.example.bg/musaka")).toBe("example.bg");
});
