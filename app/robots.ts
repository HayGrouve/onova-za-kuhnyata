import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

// Recipes, profiles and the about page are public; the rest needs an account.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/create",
        "/import",
        "/meal-planner",
        "/pantry",
        "/shopping-list",
        "/profile/edit",
        "/recipe/*/cook",
        "/sign-in",
        "/sign-up",
      ],
    },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
