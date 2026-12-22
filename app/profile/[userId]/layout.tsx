import type { Metadata } from "next";
import { fetchQuery } from "convex/nextjs";
import { api } from "../../../convex/_generated/api";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ userId: string }>;
}): Promise<Metadata> {
  const { userId } = await params;
  const user = await fetchQuery(api.users.get, { userId }).catch(() => null);
  if (!user) return { title: "Готвач", robots: { index: false } };

  const description = user.bio || `Публичните рецепти на ${user.name} в онова за кухнята.`;
  // A page's openGraph replaces the layout's whole, so the site name and the
  // image are repeated here
  return {
    title: user.name,
    description,
    alternates: { canonical: `/profile/${userId}` },
    openGraph: {
      type: "profile",
      locale: "bg_BG",
      url: `/profile/${userId}`,
      title: user.name,
      description,
      siteName: "онова за",
      images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: "Онова за кухнята" }],
    },
    twitter: { card: "summary_large_image", title: user.name, description },
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
