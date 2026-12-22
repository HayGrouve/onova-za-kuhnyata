"use client";

import { useState, useEffect } from "react";
// recipes.list is built on merged index streams, whose pages must be pinned
import { usePaginatedQuery } from "convex-helpers/react";
import { api } from "../../convex/_generated/api";
import { Id } from "../../convex/_generated/dataModel";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { dayLabel, formatMinutes, mealTypeLabel } from "@/lib/labels";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Search, Loader2, Clock, Heart } from "lucide-react";
import { RecipePhoto } from "@/components/RecipeCard";

import { NoConnection } from "@/components/offline/NoConnection";
import { useIsOffline } from "@/hooks/use-shopping-list";
import { useDebounce } from "@/hooks/use-debounce";

export function MealSelector({
  isOpen,
  onClose,
  onSelect,
  currentDate,
  currentMealType,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (recipeId: Id<"recipes">) => void;
  currentDate: string | null;
  currentMealType: string | null;
}) {
  const isOffline = useIsOffline();
  const [searchQuery, setSearchQuery] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  // Simple debounce
  const debouncedSearchQuery = useDebounce(searchQuery, 500);

  const { results, status, loadMore, isLoading } = usePaginatedQuery(
    api.recipes.list,
    {
      search: debouncedSearchQuery || undefined,
      favoritesOnly: favoritesOnly,
    },
    { initialNumItems: 10 }
  );

  // A page can come back empty while later ones have matches (favourites are
  // filtered after they're read), so keep going until something turns up
  const isSearching = results.length === 0 && status !== "Exhausted";
  useEffect(() => {
    if (isOpen && results.length === 0 && status === "CanLoadMore") loadMore(20);
  }, [isOpen, results.length, status, loadMore]);

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col p-0 sm:max-w-[540px]">
        <SheetHeader className="px-6 pt-6 pb-0 mb-0">
          <SheetTitle>Избери рецепта</SheetTitle>
          <SheetDescription>
            {currentDate && currentMealType
              ? `${mealTypeLabel(currentMealType)}, ${dayLabel(currentDate).toLowerCase()}`
              : "Избери рецепта за плана"}
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-4 px-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              name="q"
              autoComplete="off"
              aria-label="Търси рецепти"
              placeholder="Търси рецепти…"
              className="pl-8 max-md:h-11"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="flex items-center space-x-2">
            <Switch
              id="favorites-mode"
              checked={favoritesOnly}
              onCheckedChange={setFavoritesOnly}
            />
            <Label htmlFor="favorites-mode" className="max-md:min-h-11">Само любими</Label>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-6 pb-6">
          {isSearching && isOffline ? (
            <NoConnection>Опитай пак, когато имаш интернет.</NoConnection>
          ) : isSearching ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              <span className="sr-only">Зареждам рецептите…</span>
            </div>
          ) : results.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              Няма такива рецепти.
            </div>
          ) : (
            <div className="space-y-3 pb-4">
              {results.map((recipe) => (
                <button
                  type="button"
                  key={recipe._id}
                  className="flex w-full items-center gap-3 rounded-lg border p-2 text-left transition-colors hover:bg-accent"
                  onClick={() => onSelect(recipe._id)}
                >
                  <RecipePhoto
                    src={recipe.imageUrl}
                    title={recipe.title}
                    alt=""
                    sizes="64px"
                    className="size-16 shrink-0 rounded-md"
                  />
                  <span className="block min-w-0 flex-1">
                    <span className="mb-1 block truncate font-medium leading-none">
                      {recipe.title}
                    </span>
                    <span className="flex items-center gap-3 text-xs text-muted-foreground">
                      {recipe.cookingTime && (
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatMinutes(recipe.cookingTime)}
                        </span>
                      )}
                      {recipe.isFavorite && (
                        <span className="flex items-center gap-1 text-primary">
                          <Heart className="h-3 w-3 fill-current" />
                          <span className="sr-only">Любима</span>
                        </span>
                      )}
                      {recipe.authorName && (
                        <span className="truncate">от {recipe.authorName}</span>
                      )}
                    </span>
                  </span>
                </button>
              ))}

              {status === "CanLoadMore" && (
                <Button
                  variant="ghost"
                  className="mt-2 w-full max-md:h-11"
                  onClick={() => loadMore(10)}
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  ) : null}
                  Покажи още
                </Button>
              )}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
