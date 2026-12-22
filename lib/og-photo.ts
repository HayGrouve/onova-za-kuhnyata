import { siteUrl } from "./site-url";

/**
 * A photo next/og can draw, or null. It only reads JPEG and PNG, and anything
 * else (sites often have WebP) breaks the whole share image. Those go through
 * Next's own image route, which answers with JPEG when WebP isn't accepted.
 */
export async function ogPhoto(url: string): Promise<ArrayBuffer | null> {
  const converted = `${siteUrl()}/_next/image?url=${encodeURIComponent(url)}&w=828&q=75`;
  for (const source of [url, converted]) {
    try {
      const response = await fetch(source, {
        headers: { Accept: "image/jpeg,image/png" },
        signal: AbortSignal.timeout(4000),
      });
      const type = response.headers.get("Content-Type") ?? "";
      if (response.ok && /^image\/(jpeg|png)\b/.test(type)) return await response.arrayBuffer();
    } catch {
      // Try the next one; without a photo the image is still good
    }
  }
  return null;
}
