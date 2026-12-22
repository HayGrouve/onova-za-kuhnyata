import { afterEach, expect, test, vi } from "vitest";
import { uploadImage } from "./upload-image";

const file = new File(["x"], "a.jpg", { type: "image/jpeg" });
const link = async () => "https://upload.example/";

afterEach(() => vi.unstubAllGlobals());

test("a refused upload is an error, not a saved photo", async () => {
  vi.stubGlobal("fetch", async () => new Response('{"code":"TooLarge"}', { status: 413 }));
  await expect(uploadImage(file, link)).rejects.toThrow(/413/);
  vi.stubGlobal("fetch", async () => new Response("{}"));
  await expect(uploadImage(file, link)).rejects.toThrow();
  vi.stubGlobal("fetch", async () => new Response('{"storageId":"s1"}'));
  expect(await uploadImage(file, link)).toBe("s1");
});
