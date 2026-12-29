import { ConvexError } from "convex/values";
import { act, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CONNECTING_MS } from "@/hooks/use-online";
import { draftOf } from "@/lib/draft-id";
import { renderHook } from "@/tests/render-hook";
import { toEditor } from "./lib";
import { ReviewStep } from "./ReviewStep";
import { useSaveImport } from "./use-save-import";

const server = vi.hoisted(() => ({ save: vi.fn(), isConnected: true, onChange: new Set<(state: { isWebSocketConnected: boolean }) => void>() }));
const connectionState = () => ({ isWebSocketConnected: server.isConnected });
const convex = {
  connectionState,
  subscribeToConnectionState: (listener: (state: { isWebSocketConnected: boolean }) => void) => {
    server.onChange.add(listener);
    return () => void server.onChange.delete(listener);
  },
};
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/components/offline/OfflineNotice", () => ({ OfflineNotice: () => null }));
vi.mock("convex/react", () => ({
  useConvex: () => convex,
  useConvexConnectionState: () => connectionState(),
  useAction: () => server.save,
  useMutation: () => vi.fn(),
}));

const imported = () =>
  toEditor({
    kind: "link",
    draft: { title: "Мусака", description: "", ingredients: ["картофи"], steps: ["Печи."], tags: [], method: "structured-data", warnings: [] },
  });

async function openReview() {
  const { result } = await renderHook(() => {
    const [editor, setEditor] = useState(imported);
    return { editor, ...useSaveImport(editor, (isSent) => setEditor((now) => ({ ...now, isSent }))) };
  });
  return {
    review: () => result.current,
    save: () => act(async () => void (await result.current.save().catch(() => {}))),
  };
}

beforeEach(() => {
  server.save.mockReset();
  server.isConnected = true;
  vi.stubGlobal("navigator", { onLine: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const LOST = new Error("Connection lost while action was in flight");
const REFUSAL = new ConvexError("Днес добави 100 рецепти");

test("an import whose answer got lost is known to be sent, also after a refusal later", async () => {
  const { review, save } = await openReview();
  server.save.mockRejectedValueOnce(LOST);
  await save();
  expect(review()).toMatchObject({ isSaving: false, editor: { isSent: true } });
  server.save.mockRejectedValueOnce(REFUSAL);
  await save();
  expect(review().editor.isSent).toBe(true);
});

test("so is one that was under way when the connection dropped, but not one that never went out", async () => {
  vi.useFakeTimers();
  const { review } = await openReview();
  const saveOffline = () => act(async () => {
    const failed = review().save().catch(() => {});
    await vi.advanceTimersByTimeAsync(0);
    server.isConnected = false;
    server.onChange.forEach((listener) => listener(connectionState()));
    await vi.advanceTimersByTimeAsync(CONNECTING_MS);
    await failed;
  });

  server.isConnected = false;
  await saveOffline();
  expect(server.save).not.toHaveBeenCalled();
  expect(review()).toMatchObject({ isSaving: false, editor: { isSent: false } });

  server.isConnected = true;
  server.save.mockReturnValueOnce(new Promise(() => {}));
  await saveOffline();
  expect(server.save).toHaveBeenCalledOnce();
  expect(review()).toMatchObject({ isSaving: false, editor: { isSent: true } });
});

test("a refused import isn't", async () => {
  const { review, save } = await openReview();
  server.save.mockRejectedValueOnce(REFUSAL);
  await save();
  expect(review()).toMatchObject({ isSaving: false, editor: { isSent: false } });
});

test("it is known before the answer, and every try has a name of its own", async () => {
  const { review, save } = await openReview();
  server.save.mockRejectedValueOnce(LOST);
  await save();
  server.save.mockReturnValueOnce(new Promise(() => {}));
  await act(async () => void review().save());
  expect(review()).toMatchObject({ isSaving: true, editor: { isSent: true } });
  const [first, second] = server.save.mock.calls.map(([args]) => args.draftId);
  expect(first).not.toBe(second);
  expect([first, second].map(draftOf)).toEqual([review().editor.draftId, review().editor.draftId]);
});

test("the review says that the recipe may be there", () => {
  const show = (isSent: boolean) =>
    renderToStaticMarkup(
      <ReviewStep editor={{ ...imported(), isSent }} onChange={() => {}} onSent={() => {}} onStartOver={() => {}} onSaved={() => {}} />
    );
  expect(show(true)).toContain("Рецептата може вече да е запазена.");
  expect(show(false)).not.toContain("може вече да е запазена");
});
