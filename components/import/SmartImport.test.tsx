import { act } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { fakeStorage, propsOf, renderComponent } from "@/tests/render-hook";
import { ReviewStep } from "./ReviewStep";
import { SmartImport } from "./SmartImport";
import { SourceStep } from "./SourceStep";

const read = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/hooks/use-online", () => ({ useOnlineAction: () => read, useOnlineMutation: () => vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

const SHORT = "https://kratak.example.com/x1";

test("a short link shared again comes back to its draft", async () => {
  vi.stubGlobal("sessionStorage", fakeStorage());
  vi.stubGlobal("scrollTo", () => {});
  vi.stubGlobal("location", { search: "", pathname: "/import" });
  read.mockResolvedValue({
    title: "Мусака", description: "", ingredients: ["картофи"], steps: ["Печи."], tags: [], warnings: [],
    method: "structured-data", sourceUrl: "https://recepti.example.com/musaka/",
  });
  const first = await renderComponent(<SmartImport initialUrl={SHORT} />);
  await act(async () => propsOf(SourceStep, first.result.current).onImport("link"));
  const { draftId } = propsOf(ReviewStep, first.result.current).editor;
  await first.unmount();

  vi.stubGlobal("location", { search: `?url=${SHORT}`, pathname: "/import" });
  vi.stubGlobal("history", { state: null, replaceState: () => {} });
  const second = await renderComponent(<SmartImport initialUrl={SHORT} />);
  expect(propsOf(ReviewStep, second.result.current).editor.draftId).toBe(draftId);
});
