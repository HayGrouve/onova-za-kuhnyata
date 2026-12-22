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
