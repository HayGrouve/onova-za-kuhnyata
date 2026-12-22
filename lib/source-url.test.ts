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

test("tracking and tokens are never published, what the page needs stays", () => {
  const base = "https://example.bg/r";
  for (const [query, kept] of [
    ["id=12&utm_source=fb&utm_medium=x&fbclid=abc&gclid=1", "?id=12"],
    ["UTM_Source=fb", ""],
    ["p=123&recipe=musaka&page=2", "?p=123&recipe=musaka&page=2"],
    ["token=abc&id=5", "?id=5"],
    ["access_token=a&accessToken=b&accesstoken=c&api_key=d&apikey=e&key=f", ""],
    ["sig=a&X-Amz-Signature=b&X-Amz-Credential=c&hash=ok", "?hash=ok"],
    ["auth=a&authToken=b&oauth_token=c&author=ivan", "?author=ivan"],
    ["session=a&sessionId=b&PHPSESSID=c&sid=d", ""],
    ["user%5Ftoken=a&id=1", "?id=1"],
    ["x=eyJhbGciOi.eyJzdWIi.c2ln&id=1", "?id=1"],
    ["keyword=%D1%81%D0%BE%D0%BB&monkey=1&email=a%40b.bg", "?keyword=%D1%81%D0%BE%D0%BB&monkey=1"],
    ["authkey=a&accesskey=b&accessKey=c&sess=d&hmac=e&id=1", "?id=1"],
    ["unlocked_article_code=1.ab.cd&smid=url", "?smid=url"],
    ["u=ivan%40abv.bg&r=Ivan@abv.bg&x=ivan%2540abv.bg&ivan@abv.bg&id=1", "?id=1"],
    ["at=@42.69,23.32&turkey=1&sessions=2", "?at=@42.69,23.32&turkey=1&sessions=2"],
    ["q=a+b&flag&&igshid=2", "?q=a+b&flag"],
  ]) {
    expect(cleanSourceUrl(`${base}?${query}`), query).toBe(base + kept);
  }
  expect(cleanSourceUrl("https://example.bg/r;jsessionid=AB12?id=1")).toBe("https://example.bg/r?id=1");
});

test("somebody's email in the path leaves only the site", () => {
  for (const path of [
    "u/ivan%40abv.bg",
    "u/ivan@abv.bg/recipes/5?id=1",
    "u/ivan%2540abv.bg",
    "u/ivan%252540abv.bg",
    "u/x;owner=ivan@abv.bg",
    "%FF/ivan%40abv.bg%ff",
    "u/%D0%B8%D0%B2%D0%B0%D0%BD%40%D0%BF%D0%BE%D1%89%D0%B0.%D0%B1%D0%B3",
  ]) {
    expect(cleanSourceUrl(`https://example.bg/${path}`), path).toBe("https://example.bg/");
  }
  for (const path of ["@ivan.petrov/musaka", "maps/@42.69,23.32,15z/data.html", "a@b/c.html", "%D1%81%D0%BE%D0%BB"]) {
    expect(cleanSourceUrl(`https://example.bg/${path}`), path).toBe(`https://example.bg/${path}`);
  }
  expect(cleanSourceUrl("https://example.bg/r?u=ivan%40abv.bg%ff&id=1")).toBe("https://example.bg/r?id=1");
});

test("a long address is answered at once", () => {
  const start = performance.now();
  for (const long of ["a".repeat(80_000), "a@".repeat(40_000), "%25".repeat(27_000), " ".repeat(80_000) + "x"]) {
    expect(cleanSourceUrl(`https://example.bg/${long}`)).toBeNull();
    expect(cleanSourceUrl(`https://example.bg/r?x=${long}`)).toBeNull();
  }
  // As long as is still read
  for (const unit of ["a", "a@", "a@b.", "%25", "%40", "."]) {
    const value = unit.repeat(7_900 / unit.length);
    cleanSourceUrl(`https://example.bg/${value}`);
    expect(cleanSourceUrl(`https://example.bg/r?utm_x=${value}&id=1`)).toBe("https://example.bg/r?id=1");
  }
  expect(performance.now() - start).toBeLessThan(500);
});
