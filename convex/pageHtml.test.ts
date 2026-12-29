import { expect, test } from "vitest";
import { cleanSourceUrl } from "../lib/source-url";
import { caloriesFrom, draftFromJsonLd, finalizeDraft, servingsFrom } from "./importRecipe";
import { decodePage } from "./pageCharset";
import { declaredCharset, jsonLdOf, metaOf, pageText, plainText } from "./pageHtml";

test("a page's text comes line by line, without what isn't part of it", () => {
  const html = `<head><STYLE>p { color: red }</STYLE></head><nav><a href="/">Начало</a></nav>
    <h1 class="big">Мусака &amp; салата</h1><p>За 4<br/>души</p><ul><li>2&nbsp;домата</li><li>сол</li></ul>
    <script>if (a < b) document.write("<p>реклама</p>")</script ><!-- <p>старо</p> --><div>5 < 6 минути</div>`;
  expect(pageText(html).split("\n").map((line) => line.trim())).toEqual(["Мусака & салата", "За 4", "души", "2 домата", "сол", "5"]);
  expect(plainText(" <b>2</b>\n домата &frac12; ")).toBe("2 домата ½");
  // What is never closed doesn't take the rest of the page with it
  expect(plainText("<header>Мусака<p>с кайма")).toBe("Мусака с кайма");
  expect(plainText("под 5 < 6")).toBe("под 5 < 6");
});

test("meta tags are read however they are written", () => {
  for (const tag of [
    '<meta property="og:title" content="Мусака &amp; салата">',
    "<META content='Мусака &amp; салата' data-x name='OG:title' />",
    '<meta property = "og:title"\n content = "Мусака &amp; салата"><meta property="og:title" content="друго">',
    '<meta name=og:title data-a="a > b" content="Мусака &amp; салата">',
  ]) {
    expect(metaOf(`<metal><meta charset=utf-8>${tag}`)("og:title"), tag).toBe("Мусака & салата");
  }
  expect(metaOf('<meta property="og:title" content="">')("og:title")).toBeUndefined();
  expect(metaOf('<meta property="og:description" content="Баба\'s ястие">')("og:description")).toBe("Баба's ястие");
});

test("JSON-LD is found among other scripts", () => {
  const html = `<script>"<script type='x'>"</script><script id="a" type='application/ld+json' >{"a":1}</script>
    <SCRIPT TYPE="application/ld+json">{"b":2}</SCRIPT><script type="application/ld+json">{"c":`;
  expect([...jsonLdOf(html)]).toEqual(['{"a":1}', '{"b":2}']);
});

test("reading stays quick, whatever is in the page", () => {
  const PAGE = 3_000_000; // the most that is fetched
  const fill = (piece: string, length = PAGE) => piece.repeat(Math.ceil(length / piece.length)).slice(0, length);
  const pages = [
    "<", "<a", "<a>", "<meta ", '<meta a="', "<meta a='\"", "<meta content=x ", '<meta property="og:title" ', "<meta name=a content=b>",
    "<meta charset", "<meta charset ", "<script", "<script>", "<script></script>", '<script type="application/ld+json">',
    '<script type="application/ld+json"></script>', "</script", "<svg><nav><style>", "<!--", "<!-- -->", "<br", "<br>", "</p >", "&", "&a", "&#1", "&#x", "&amp;", "\n", "\n ", " \n\t", "\r", "a", "1", "дума ",
  ].flatMap((piece) => [fill(piece), `${fill(piece, PAGE - 1)}>`]);
  pages.push(`<meta ${fill(" ")}`, `<meta a${fill(" ")}`, `<meta a=${fill(" ")}`, `<meta ${fill("a=")}>`, `</script${fill(" ")}`, `<script>${fill("</script ")}`);
  const heads = ["<meta charset= ", "<meta content='charset= ' ", '<?xml encoding= "'].flatMap((piece) => [fill(piece, 4096), fill("<meta ", 2048) + "charset=" + fill(" ", 2040)]);
  const facts = [
    "kcal 1 ", "1 kcal ", "kcal", "1 ", "1", "1,", "1.000", "1 000 ", "kJ:", "kJ 1 kcal 1 000,", " ", "1-", "за ", "за : ", "serves :", "1 -", "PT1", "1 h ", "1.1", "P1DT",
  ].map((piece) => fill(piece));
  facts.push(`${"kcal 1 ".repeat(16)}kcal`, `1${fill(" ")}`, `за${fill(" ")}x`);
  const titles = ["1 ", "1-", "1 minut", "111", "- "].map((piece) => fill(piece));
  const links = ["a@", "@a", "a@a.", "%40", "%", "?a=", "&token=", ";sid=", "/;sid="].map((piece) => `https://example.com/?${fill(piece, 7_900)}`);
  const headers = ["charset", "charset ", "charset= ", 'charset="'].map((piece) => fill(piece, 16_000));

  const recipe = (fact: string) => ({ nutrition: { calories: fact }, recipeYield: fact, totalTime: fact, prepTime: fact, cookTime: fact });
  const none = metaOf("");
  const jobs: [string, string[], (text: string) => unknown][] = [
    ["pageText", pages, pageText],
    ["metaOf", pages, metaOf],
    ["jsonLdOf", pages, (html) => [...jsonLdOf(html)].length],
    ["plainText", pages, plainText],
    ["declaredCharset", heads, declaredCharset],
    ["calories", facts, caloriesFrom],
    ["servings", facts, servingsFrom],
    ["times", facts, (fact) => draftFromJsonLd(recipe(fact), "https://example.com", none)],
    ["steps", [...facts, ...titles, fill(". "), fill(". 1"), `.${fill(" ")}`], (text) => draftFromJsonLd({ recipeInstructions: text }, "https://example.com", none)],
    ["advertised time", titles, (title) => finalizeDraft({ title, description: "", ingredients: [], steps: [], tags: [], method: "ai-page", warnings: [] })],
    ["ingredients", ["a", "1", "&amp;", "<b>"], (piece) => draftFromJsonLd({ recipeIngredient: fill(`${piece}\n`).split("\n") }, "https://example.com", none)],
    ["tags", [fill("a,"), fill(","), fill("https://schema.org/")], (text) => draftFromJsonLd({ keywords: text, recipeCategory: text.split(",") }, "https://example.com", none)],
    ["source links", links, cleanSourceUrl],
    ["charset", headers, (header) => decodePage(new ArrayBuffer(8), header)],
  ];
  const slow: string[] = [];
  const limit = 250; // alone each takes under 50, but the other tests run at the same time
  for (const [name, texts, work] of jobs) {
    for (const text of texts) {
      const time = () => {
        const start = performance.now();
        work(text);
        return performance.now() - start;
      };
      let took = time();
      for (let i = 0; i < 3 && took > limit; i++) took = Math.min(took, time());
      if (took > limit) slow.push(`${name}, ${JSON.stringify(text.slice(0, 40))}…: ${Math.round(took)} ms`);
    }
  }
  expect(slow).toEqual([]);
}, 60_000);
