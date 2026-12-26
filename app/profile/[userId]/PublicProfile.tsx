"use client";

import { useEffect } from "react";
import { useAuth } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Settings } from "lucide-react";
import Link from "next/link";
import { LoadingOrOffline } from "@/components/offline/NoConnection";
import { ChefPhoto } from "@/components/profile/ChefPhoto";
import { RecipeCard, type RecipeCardData } from "@/components/RecipeCard";
import { RecipeCardSkeleton } from "@/components/RecipeCardSkeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { useSigningIn } from "@/hooks/use-signing-in";
import ProfileNotFound from "./not-found";

type Chef = NonNullable<FunctionReturnType<typeof api.users.get>>;

/** `initialUser` and `initialRecipes` are what the server could load; the live data takes over. */
export function PublicProfile({
  userId,
  initialUser,
  initialRecipes,
}: {
  userId: string;
  initialUser?: Chef;
  initialRecipes?: RecipeCardData[];
}) {
  const { userId: visitorId } = useAuth();
  const isOwnProfile = visitorId === userId;
  const signingIn = useSigningIn();

  const live = useQuery(api.users.get, { userId });
  // Your own new profile looks missing until UserSync has stored it
  const user = live === undefined || (live === null && (signingIn || isOwnProfile)) ? initialUser : live;
  const recipes: RecipeCardData[] | undefined = useQuery(api.recipes.listPublic, { userId }) ?? initialRecipes;

  // The server doesn't name a page it couldn't check
  const title = user === null ? "Няма такъв готвач" : user?.name;
  useEffect(() => {
    if (!initialUser && title) document.title = `${title} | Онова за кухнята`;
  }, [initialUser, title]);

  if (user === undefined) {
    return (
      <LoadingOrOffline
        skeleton={
          <div className="container mx-auto p-4 flex flex-col items-center gap-4 pt-16">
            <Skeleton className="w-24 h-24 rounded-full" />
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-4 w-72" />
          </div>
        }
      >
        Опитай пак, когато имаш интернет.
      </LoadingOrOffline>
    );
  }
  if (user === null) return <ProfileNotFound />;

  return (
    <div className="container mx-auto p-4">
      <div className="mb-6 flex justify-between items-center">
        <Button asChild variant="ghost" className="pl-0">
          <Link href="/">
            <ArrowLeft /> Към рецептите
          </Link>
        </Button>
        {isOwnProfile && (
          <Button asChild variant="outline">
            <Link href="/profile/edit">
              <Settings /> Настройки
            </Link>
          </Button>
        )}
      </div>

      <div className="flex flex-col items-center mb-10 text-center">
        <ChefPhoto name={user.name} url={user.avatarUrl} className="mb-4" />
        <h1 className="font-display text-4xl font-bold tracking-tight">{user.name}</h1>
        {user.bio && <p className="text-muted-foreground mt-2 max-w-lg">{user.bio}</p>}
      </div>

      <div className="space-y-6">
        <h2 className="font-display text-2xl font-bold tracking-tight">Публични рецепти</h2>
        
        {recipes === undefined ? (
            <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">
                {[...Array(4)].map((_, i) => <RecipeCardSkeleton key={i} />)}
            </div>
        ) : recipes.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground bg-muted/30 rounded-lg">
                Този готвач още не е публикувал рецепти.
            </div>
        ) : (
            <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">
                {recipes.map((recipe) => (
                    <RecipeCard key={recipe._id} recipe={recipe} />
                ))}
            </div>
        )}
      </div>
    </div>
  );
}
