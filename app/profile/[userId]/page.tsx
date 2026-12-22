"use client";

import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Settings } from "lucide-react";
import Link from "next/link";
import { LoadingOrOffline } from "@/components/offline/NoConnection";
import { useParams } from "next/navigation";
import { ChefPhoto } from "@/components/profile/ChefPhoto";
import { RecipeCard } from "@/components/RecipeCard";
import { RecipeCardSkeleton } from "@/components/RecipeCardSkeleton";
import { Skeleton } from "@/components/ui/skeleton";

export default function PublicProfilePage() {
  const params = useParams();
  const userId = params.userId as string;

  const user = useQuery(api.users.get, { userId });
  const currentUser = useQuery(api.users.getMe);
  
  const recipes = useQuery(api.recipes.listPublic, { userId });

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
  if (user === null) {
    return (
      <div className="container mx-auto max-w-md px-4 py-24 text-center">
        <h1 className="font-display text-2xl font-bold">Няма такъв готвач</h1>
        <p className="mt-2 text-muted-foreground">Страницата не съществува или е изтрита.</p>
        <Button asChild variant="outline" className="mt-6">
          <Link href="/">
            <ArrowLeft /> Към рецептите
          </Link>
        </Button>
      </div>
    );
  }

  const isOwnProfile = currentUser?.userId === userId;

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
