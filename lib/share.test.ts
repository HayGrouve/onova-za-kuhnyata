import { afterEach, describe, expect, test, vi } from "vitest";
import { listText, shareOrCopy } from "./share";

const line = (text: string, isChecked = false) => ({ text, rows: [{ isChecked }] });

describe("listText", () => {
  test("groups what is still to buy under the headings on the screen", () => {
    expect(
      listText([
        { title: "Месо", lines: [line("500 г кайма")] },
        { title: "Плодове и зеленчуци", lines: [line("3 лимона"), line("1 кг картофи")] },
      ])
    ).toBe("Месо:\n500 г кайма\n\nПлодове и зеленчуци:\n3 лимона\n1 кг картофи");
  });

  test("leaves out what is ticked, and headings with nothing left under them", () => {
    expect(
      listText([
        { title: "Месо", lines: [line("500 г кайма", true)] },
        { title: "Млечни", lines: [line("мляко"), line("сирене", true)] },
        { title: "Други", lines: [line("хляб")] },
      ])
    ).toBe("Млечни:\nмляко\n\nДруги:\nхляб");
  });

  test("a single group needs no heading", () => {
    expect(listText([{ title: "Други", lines: [line("мляко"), line("хляб")] }])).toBe("мляко\nхляб");
  });

  test("is empty when nothing is left to buy", () => {
    expect(listText([])).toBe("");
    expect(listText([{ title: "Други", lines: [line("хляб", true)] }])).toBe("");
  });
});

describe("shareOrCopy", () => {
  afterEach(() => vi.unstubAllGlobals());

  const device = (share?: () => Promise<void>, canShare = true, writeText = vi.fn(async () => {})) => {
    vi.stubGlobal("navigator", { share, canShare: share && (() => canShare), clipboard: { writeText } });
    return writeText;
  };
  const named = (name: string) => Object.assign(new Error(name), { name });

  test("opens the share sheet where there is one", async () => {
    const writeText = device(async () => {});
    expect(await shareOrCopy({ text: "мляко" }, "мляко")).toBe("shared");
    expect(writeText).not.toHaveBeenCalled();
  });

  test("copies nothing when the person closes the sheet", async () => {
    const writeText = device(() => Promise.reject(named("AbortError")));
    expect(await shareOrCopy({ text: "мляко" }, "мляко")).toBe("cancelled");
    expect(writeText).not.toHaveBeenCalled();
  });

  test.each([
    ["there is no share sheet", undefined, true],
    ["it can't take this", async () => {}, false],
    ["it fails", () => Promise.reject(named("NotAllowedError")), true],
  ])("copies when %s", async (_, share, canShare) => {
    const writeText = device(share, canShare);
    expect(await shareOrCopy({ text: "мляко" }, "мляко")).toBe("copied");
    expect(writeText).toHaveBeenCalledWith("мляко");
  });

  test("says when copying failed too", async () => {
    device(undefined, true, vi.fn(() => Promise.reject(named("NotAllowedError"))));
    expect(await shareOrCopy({ text: "мляко" }, "мляко")).toBe("failed");
  });
});
