// @vitest-environment node
import { act, Suspense, type FormEvent, type MouseEvent, type ReactElement } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DraftNoticeBar } from "@/components/DraftNoticeBar";
import { toRows } from "@/components/ListEditor";
import { AlertDialogAction } from "@/components/ui/alert-dialog";
import { Form } from "@/components/ui/form";
import { recipeDrafts } from "@/hooks/use-recipe-draft";
import { fakeStorage, propsOf, renderComponent } from "@/tests/render-hook";
import CreateRecipe from "./page";

const save = vi.hoisted(() => vi.fn());
vi.mock("@clerk/nextjs", () => ({ useAuth: () => ({ userId: "maria" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {} }), useSearchParams: () => new URLSearchParams() }));
vi.mock("convex/react", async (original) => ({ ...(await original<typeof import("convex/react")>()), useQuery: () => undefined }));
vi.mock("@/hooks/use-leave-guard", () => ({ useLeaveGuard: () => ({ back: () => {} }) }));
vi.mock("@/hooks/use-online", async (original) => ({
  ...(await original<typeof import("@/hooks/use-online")>()),
  useOnlineMutation: () => save,
}));

beforeEach(() => {
  vi.useFakeTimers();
  save.mockReset();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("localStorage", fakeStorage());
  vi.stubGlobal("navigator", {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const kept = () => recipeDrafts.ofNew("maria").map(({ fields }) => fields.title);

async function openForm() {
  const forUrl = await renderComponent(propsOf(Suspense, CreateRecipe()).children as ReactElement);
  const { result, unmount } = await renderComponent(forUrl.result.current as ReactElement);
  const wait = () => act(() => vi.advanceTimersByTimeAsync(1000));
  await wait();
  return { page: () => result.current, wait, leave: unmount };
}

/** A new recipe that is ready to be saved, and already kept on the device. */
async function writeRecipe() {
  const form = await openForm();
  await act(async () => {
    const { setValue } = propsOf(Form, form.page());
    setValue("title", "Мусака", { shouldDirty: true });
    setValue("ingredients", toRows(["картофи"]), { shouldDirty: true });
    setValue("steps", toRows(["Печи."]), { shouldDirty: true });
  });
  await form.wait();
  expect(kept()).toEqual(["Мусака"]);
  return form;
}

test("a saved recipe leaves no draft, from the moment it is saved", async () => {
  const form = await writeRecipe();
  save.mockResolvedValue("r1");
  await act(async () => propsOf("form", form.page()).onSubmit!({ preventDefault: () => {} } as FormEvent<HTMLFormElement>));
  expect(save).toHaveBeenCalledOnce();
  expect(kept()).toEqual([]);
});

test("neither does one that is thrown away on leaving", async () => {
  const form = await writeRecipe();
  await act(async () => propsOf(AlertDialogAction, form.page()).onClick!({} as MouseEvent<HTMLButtonElement>));
  await form.leave();
  expect(kept()).toEqual([]);
});

test("a draft that had a photo asks for it again", async () => {
  const fields = { title: "Мусака", description: "", ingredients: [], steps: [], tags: [], isPublic: true };
  recipeDrafts.keep("maria", { draftId: "d1", fields, hadPhoto: true });
  const form = await openForm();
  expect(propsOf(DraftNoticeBar, form.page())).toMatchObject({ photoLost: true, notice: { isRestored: true } });
});
