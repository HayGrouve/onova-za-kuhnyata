import type { MetadataRoute } from "next";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { siteUrl } from "@/lib/site-url";

// Built once an hour at most, however often it's asked for
export const revalidate = 3600;

/** A sitemap may hold 50 000 addresses; this many reads is plenty until then. */
const MAX_PAGES = 100;

async function publicRecipes(): Promise<MetadataRoute.Sitemap> {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) return [];
  const convex = new ConvexHttpClient(url);
  const entries: MetadataRoute.Sitemap = [];
  let cursor: string | null = null;
  try {
    for (let i = 0; i < MAX_PAGES; i++) {
      const page: { recipes: { id: string; changedAt: number }[]; next: string | null } = await convex.query(
        api.sitemap.publicRecipes,
        { cursor }
      );
      for (const { id, changedAt } of page.recipes) {
        entries.push({ url: `${siteUrl()}/recipe/${id}`, lastModified: new Date(changedAt) });
      }
      cursor = page.next;
      if (!cursor) break;
    }
  } catch (error) {
    // A build must not fail over this; the next hour's try fills it in
    console.error("Sitemap without (all) recipes:", error);
  }
  return entries;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return [{ url: siteUrl() }, { url: `${siteUrl()}/about` }, ...(await publicRecipes())];
}
