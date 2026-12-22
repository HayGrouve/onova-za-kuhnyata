import { afterEach, expect, test, vi } from "vitest";
import { ogPhoto } from "./og-photo";

afterEach(() => vi.unstubAllGlobals());

const PHOTO = "https://x.convex.cloud/api/storage/1";
const image = (type: string) => new Response("img", { headers: { "Content-Type": type } });

test("a WebP photo is asked for again as JPEG", async () => {
  const fetch = vi.fn(async (url: string) => image(url === PHOTO ? "image/webp" : "image/jpeg"));
  vi.stubGlobal("fetch", fetch);
  expect(await ogPhoto(PHOTO)).not.toBeNull();
  expect(fetch.mock.calls[1][0]).toContain(`/_next/image?url=${encodeURIComponent(PHOTO)}`);
});

test("no photo beats a broken share image", async () => {
  vi.stubGlobal("fetch", async () => image("image/webp"));
  expect(await ogPhoto(PHOTO)).toBeNull();
  vi.stubGlobal("fetch", async () => Promise.reject(new Error("offline")));
  expect(await ogPhoto(PHOTO)).toBeNull();
});
