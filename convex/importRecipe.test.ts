/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { v } from "convex/values";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { RECIPE_LIMITS } from "../lib/constants";
import { api } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { caloriesFrom, draftFromJsonLd, resolveImageUrl, servingsFrom } from "./importRecipe";
import { decodeEntities, metaOf } from "./pageHtml";
import { isReservedAddress, parsePublicUrl } from "./publicUrl";
import schema from "./schema";

test("import refuses links to private or reserved hosts", () => {
  for (const url of [
    "http://localhost/",
    "http://localhost./",
    "http://foo.localhost/",
    "http://printer.local./",
    "http://metadata.google.internal./",
    "http://127.0.0.1/",
    "http://0.0.0.0/",
    "http://10.1.2.3/",
    "http://100.64.0.1/",
    "http://169.254.169.254/",
    "http://172.16.0.1/",
    "http://192.168.1.1/",
    "http://198.18.0.1/",
    "http://[::1]/",
    "http://2130706433/", // 127.0.0.1 as a decimal
    "ftp://example.com/",
  ]) {
    expect(() => parsePublicUrl(url), url).toThrow();
  }
  expect(parsePublicUrl("https://www.bbcgoodfood.com/recipes/x").hostname).toBe("www.bbcgoodfood.com");
  expect(parsePublicUrl("http://8.8.8.8/").hostname).toBe("8.8.8.8");
});

test("DNS answers pointing at private networks are refused", () => {
  for (const address of [
    "127.0.0.1",
    "10.0.0.5",
    "100.100.100.100",
    "169.254.169.254",
    "::",
    "::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:169.254.169.254",
    "64:ff9b::a00:1", // NAT64 for 10.0.0.1
    "2002:7f00:1::", // 6to4 for 127.0.0.1
    "fc00::1",
    "fd12:3456::1",
    "fe80::1%eth0",
    "ff02::1",
    "2001:db8::1",
    "not-an-ip",
  ]) {
    expect(isReservedAddress(address), address).toBe(true);
  }
  for (const address of ["8.8.8.8", "151.101.1.69", "2606:4700::6810:84e5", "::ffff:8.8.8.8", "64:ff9b::808:808"]) {
    expect(isReservedAddress(address), address).toBe(false);
  }
});

test("a broken character code or image address skips only itself", () => {
  expect(decodeEntities("2 &frac12; ч.ч. &#1073;рашно &#99999999; &#xD800;&#0;ok")).toBe("2 ½ ч.ч. брашно  ok");
  const page = "https://example.bg/musaka";
  expect(resolveImageUrl("/photo.jpg", page)).toBe("https://example.bg/photo.jpg");
  for (const bad of ["https://", "http://[broken", "data:image/png;base64,AAAA", " ", undefined]) {
    expect(resolveImageUrl(bad, page), bad).toBeUndefined();
  }
  const draft = draftFromJsonLd(
    { name: "Мусака &#99999999;", recipeIngredient: ["3 яйца"], recipeInstructions: "Печи.", image: "http://[broken" },
    page,
    metaOf('<meta property="og:image" content="/og.jpg">')
  );
  expect(draft).toMatchObject({ title: "Мусака", ingredients: ["3 яйца"], imageUrl: "https://example.bg/og.jpg" });
});

test("servings are read only when the yield is about people", () => {
  for (const [yields, people] of [
    ["4", 4], [6, 6], [["4", "4 servings"], 4], ["4-6 порции", 4], ["за 4 души", 4], ["Serves 8", 8],
    ["1 човек", 1], ["24 cookies", undefined], ["1 loaf", undefined], ["", undefined], [undefined, undefined], ["500", undefined],
  ] as const) {
    expect(servingsFrom(yields), String(yields)).toBe(people);
  }
});

test("calories are read with thousands, decimals and kilojoules", () => {
  for (const [published, calories] of [
    ["250", 250], [250, 250], ["250 kcal", 250], ["250 calories", 250], ["Calories: 250", 250], ["~250 ккал на порция", 250],
    ["1,250 kcal", 1250], ["1 250 ккал", 1250], ["1\u00a0250 ккал", 1250], ["1\u202f250", 1250], ["1.250 kcal", 1250], ["1,250.6 kcal", 1251],
    ["250.5 kcal", 251], ["250,5 ккал", 251], ["1250 kcal", 1250],
    ["1046 kJ", 250], ["1 046 кДж", 250], ["1046 kJ / 250 kcal", 250], ["1046kJ (250kcal)", 250], ["kJ: 1046, kcal: 250", 250],
    ["Energy 1046 kJ", 250], ["250 kcal, 1046 kJ", 250], [["1046 kJ", "250 kcal"], 250],
    ["kJ 1046 kcal 250", 250], ["kcal 250 kJ 1046", 250], ["кДж 1046 / ккал 250", 250], ["Енергия: kJ 1 046, kcal 250", 250],
    ["1046 kJ 250 kcal", 250], ["250 kcal 1046 kJ", 250], ["Калории 1046 kJ 250 kcal", 250], ["Calories 250 kcal 1046 kJ", 250],
    ["1046 kJ 250 kcal 12 g", 250], ["kJ 1046", 250], ["Calories 1,250 kcal", 1250],
    [382.123, 382], [12.345, 12], [9.123, 9], [[382.123], 382], ["382.123", 382], ["12.345 kcal", 12], ["382,123 ккал", 382], ["382.123 kJ", 91],
    ["1.250", 1250], ["9.500 kcal", 9500], ["1.046 kJ", 250], ["10.460 kJ", 2500], ["12 345 kcal", 12345],
    ["250-300 kcal", 250], ["250 \u2013 300 ккал", 250], ["1,000-1,200 kcal", 1000], ["Calories: 250-300", 250], ["250-300", 250],
    ["1046 kJ - 250 kcal", 250], ["1-2 порции, 250 kcal", 250], ["4 - 250 kcal", 250], ["1.000-1.200 kcal", 1000],
    ["Energy (kJ): 1046", 250], ["Енергия (kJ): 1 046", 250], ["Energy (kcal): 250", 250], ["Energy (kJ): 1046, (kcal): 250", 250], ["250 (kcal) 1046 (kJ)", 250],
    ["", undefined], [undefined, undefined], ["няма данни", undefined], ["0 kcal", undefined], ["999999 kcal", undefined],
  ] as const) {
    expect(caloriesFrom(published), String(published)).toBe(calories);
  }
});

describe("importing", () => {
  const USER = { subject: "user_a", name: "A", tokenIdentifier: "test|user_a" };
  const SHORT = "https://kratak.example.com/x1";
  const FINAL = "https://recepti.example.com/musaka/";

  type Page = { bytes: Uint8Array | string; contentType?: string; url?: string };
  /** The import with a made-up page and a stand-in for Gemini. */
  function setup(page: Page, answer: unknown = {}) {
    const bytes = typeof page.bytes === "string" ? new TextEncoder().encode(page.bytes) : page.bytes;
    const modules = {
      ...import.meta.glob("./**/*.ts"),
      "./safeFetch.ts": async () => ({
        fetchPublic: internalAction({
          args: { url: v.string(), maxBytes: v.number(), accept: v.string() },
          handler: async () => ({
            bytes: bytes.slice().buffer,
            contentType: page.contentType ?? "text/html; charset=utf-8",
            url: page.url ?? FINAL,
          }),
        }),
      }),
    };
    const sent: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body).contents[0].parts.map((part: { text: string }) => part.text).join("\n"));
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] });
    });
    const user = convexTest(schema, modules).withIdentity(USER);
    return { sent, user, fromUrl: () => user.action(api.importRecipe.fromUrl, { url: SHORT }) };
  }
  const jsonLd = (recipe: object) =>
    `<script type="application/ld+json">${JSON.stringify({ "@type": "Recipe", name: "Мусака", ...recipe })}</script>`;
  const many = (count: number, line: string) => Array.from({ length: count }, (_, i) => `${line} ${i + 1}`);
  const aiRecipe = { title: "Мусака", description: "", ingredients: ["картофи"], steps: ["Печи."], tags: [], warnings: [] };

  beforeEach(() => {
    vi.stubEnv("GEMINI_API_KEY", "test");
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("a windows-1251 page comes in readable, credited to where the link led", async () => {
    const letters = new Map(
      Array.from({ length: 256 }, (_, byte) => [new TextDecoder("windows-1251").decode(new Uint8Array([byte])), byte])
    );
    const html = jsonLd({ recipeIngredient: ["2 домата"], recipeInstructions: "Печи.", image: "/musaka.jpg" });
    const { fromUrl } = setup({ bytes: new Uint8Array([...html].map((c) => letters.get(c)!)), contentType: "text/html; charset=windows-1251" });
    expect(await fromUrl()).toMatchObject({
      title: "Мусака",
      ingredients: ["2 домата"],
      sourceUrl: FINAL,
      imageUrl: "https://recepti.example.com/musaka.jpg",
    });
  });

  test("a long recipe is kept up to the app's own limits, without a word when it fits", async () => {
    const { fromUrl } = setup({
      bytes: jsonLd({ recipeIngredient: many(100, "съставка"), recipeInstructions: many(100, "стъпка"), description: "о".repeat(2000) }),
    });
    const draft = await fromUrl();
    expect([draft.ingredients.length, draft.steps.length, draft.description.length]).toEqual([100, 100, 2000]);
    expect(draft.warnings).toEqual([]);
  });

  test("what doesn't fit is said, and the draft can be saved", async () => {
    const { fromUrl, user } = setup({
      bytes: jsonLd({
        recipeIngredient: ["я".repeat(400), ...many(129, "съставка")],
        recipeInstructions: many(101, "стъпка"),
        description: "о".repeat(2001),
      }),
    });
    const draft = await fromUrl();
    expect(draft.warnings).toEqual([
      "Описанието беше над 2000 знака и краят му липсва.",
      "Рецептата има 130 съставки, а тук се събират 100. Последните 30 липсват.",
      "Някои съставки бяха над 300 знака и краят им липсва.",
      "Рецептата има 101 стъпки, а тук се събират 100. Последната липсва.",
    ]);
    const { title, description, ingredients, steps, sourceUrl } = draft;
    const { recipeId } = await user.action(api.importRecipe.save, { title, description, ingredients, steps, sourceUrl, tags: [], isPublic: false });
    const saved = await user.query(api.recipes.get, { id: recipeId });
    expect(saved?.description).toHaveLength(RECIPE_LIMITS.description);
    expect(saved?.ingredients).toHaveLength(RECIPE_LIMITS.ingredients);
  });

  test("the AI's reading of a long recipe isn't cut either", async () => {
    const { fromUrl } = setup({ bytes: "<p>Рецепта</p>" }, { ...aiRecipe, ingredients: many(90, "съставка"), steps: many(70, "стъпка"), description: "о".repeat(900) });
    const draft = await fromUrl();
    expect([draft.ingredients.length, draft.steps.length, draft.description.length]).toEqual([90, 70, 900]);
    expect(draft).toMatchObject({ method: "ai-page", sourceUrl: FINAL });
  });

  test("the AI gets the beginning of a very long page or text, and the draft says so", async () => {
    const long = "дума ".repeat(200_000);
    // Fits, but not together with a long caption, title or facts
    const body = `<p>${"дума ".repeat(3500)}край</p>`;
    const notice = expect.stringMatching(/прочете само началото/);
    for (const bytes of [
      `<meta property="og:description" content="${long}"><p>${long}</p>`,
      `<meta property="og:title" content="${long}">${jsonLd({ recipeYield: long, totalTime: long })}${body}`,
      `<meta property="og:description" content="${long}">${body}`,
    ]) {
      const { fromUrl, sent } = setup({ bytes }, aiRecipe);
      const draft = await fromUrl();
      expect(sent).toHaveLength(1);
      expect(sent[0].length).toBeLessThan(30_000);
      if (bytes.endsWith(body)) expect(sent[0]).toContain("край");
      else expect(draft.warnings).toContainEqual(notice);
    }

    const pasted = setup({ bytes: "" }, aiRecipe);
    const draft = await pasted.user.action(api.importRecipe.fromText, { text: long });
    expect(pasted.sent[0].length).toBeLessThan(30_000);
    expect(draft.warnings).toContainEqual(notice);

    const short = await setup({ bytes: "" }, aiRecipe).user.action(api.importRecipe.fromText, { text: "картофи и кайма за мусака" });
    expect(short.warnings).toEqual([]);
  });

  test("estimating what a page left out goes by the beginning of a long recipe", async () => {
    const { fromUrl, sent } = setup({
      bytes: jsonLd({ recipeIngredient: many(5000, "дълга съставка"), recipeInstructions: many(2000, "дълга стъпка ".repeat(100)) }),
    });
    await fromUrl();
    expect(sent).toHaveLength(1);
    expect(sent[0].length).toBeLessThan(50_000);
  });
});
