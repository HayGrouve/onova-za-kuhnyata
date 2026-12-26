import { cache } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { fetchQuery } from "convex/nextjs";
import { auth } from "@clerk/nextjs/server";
import { api } from "../../../convex/_generated/api";
import { PAGE_SIZE } from "@/lib/home-filters";
import { firstCards } from "@/lib/recipe-cards";
import { hasSessionCookie } from "@/lib/session-cookie";
import { PublicProfile } from "./PublicProfile";

type Props = { params: Promise<{ userId: string }> };

/** The chef; null when there is none, undefined when Convex can't be reached. */
const getChef = cache(async (userId: string) => {
  try {
    return await fetchQuery(api.users.get, { userId });
  } catch (error) {
    console.error("Could not load the profile on the server", error);
    return undefined;
  }
});

/**
 * Their newest public recipes, asked without the visitor's sign-in, so nothing
 * private is ever in the HTML. The browser loads the rest.
 */
async function getCards(userId: string) {
  try {
    return firstCards(await fetchQuery(api.recipes.listPublic, { userId }), PAGE_SIZE);
  } catch (error) {
    console.error("Could not load the chef's recipes on the server", error);
    return undefined;
  }
}

/**
 * A new account's profile is stored by the browser, right after sign-in: until
 * then its owner must not be told it doesn't exist. With a token that has run
 * out it isn't known who the visitor is, so it may be them.
 */
const mayBeOwner = cache(async (userId: string) => {
  if (!hasSessionCookie((await cookies()).getAll())) return false;
  const visitor = await auth().catch(() => null);
  return !visitor?.userId || visitor.userId === userId;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { userId } = await params;
  const user = await getChef(userId);

  if (user === undefined) return { title: "Готвач" };
  if (user === null) {
    const title = (await mayBeOwner(userId)) ? "Готвач" : "Няма такъв готвач";
    return { title, robots: { index: false } };
  }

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

export default async function PublicProfilePage({ params }: Props) {
  const { userId } = await params;
  const [user, recipes] = await Promise.all([getChef(userId), getCards(userId)]);

  if (user === null && !(await mayBeOwner(userId))) notFound();

  return <PublicProfile key={userId} userId={userId} initialUser={user ?? undefined} initialRecipes={recipes} />;
}
