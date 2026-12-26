"use client";

import { Suspense, useState, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import {
  Authenticated,
  Unauthenticated,
  useConvexAuth,
  useQuery,
} from "convex/react";
// The feed is built from merged index streams, whose pages must be pinned
import { usePaginatedQuery } from "convex-helpers/react";
import { api } from "../convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { useUser } from "@clerk/nextjs";
import { useOnlineMutation } from "@/hooks/use-online";
import { CookLink } from "@/components/cook/CookLink";
import { LoadingOrOffline } from "@/components/offline/NoConnection";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { cn, pluralize } from "@/lib/utils";
import { difficultyLabel, formatMinutes, tagLabel } from "@/lib/labels";
import { PREDEFINED_TAGS } from "@/lib/constants";
import { errorText } from "@/lib/error-text";
import {
  countFilters,
  MAX_TIME_ANY,
  NO_FILTERS,
  PAGE_SIZE,
  productList,
  readFilters,
  writeFilters,
  type HomeFilters,
} from "@/lib/home-filters";
import { RecipeCard, RecipePhoto } from "@/components/RecipeCard";
import { RecipeCardSkeleton } from "@/components/RecipeCardSkeleton";
import {
  ArrowRight,
  Heart,
  Loader2,
  Play,
  Plus,
  Search,
  SearchX,
  SlidersHorizontal,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { Badge, RemovableBadge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { LikeButton } from "@/components/ui/like-button";
import { useSearchParams } from "next/navigation";
import { InstallLine } from "@/components/install-line";
import { SignInLink } from "@/components/SignInLink";
import { RecipeFilters } from "@/components/RecipeFilters";
import { plannedCookHref, plannedDinner, plannedRecipeHref } from "@/lib/portions";
import { isoDate, weekdayOf, WEEK_DAYS } from "@/lib/shopping-lines";
import { bannerDismissed, dismissBanner, HIDE_IF_DISMISSED, subscribeBanner } from "@/lib/sign-in-banner";
import { toast } from "sonner";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

// Filtered pages can come back short or empty while there are more, so keep
// asking until there's something to look at, up to a point
const ENOUGH_RESULTS = 8;
const MAX_AUTO_PAGES = 10;
const QUICK_MINUTES = 30;

type Recipe = FunctionReturnType<typeof api.recipes.list>["page"][number];

const ALL_TAGS = [...PREDEFINED_TAGS].sort((a, b) => tagLabel(a).localeCompare(tagLabel(b), "bg"));

/** The search box and filters, kept in step with the address both ways. */
function useHomeFilters() {
  const searchParams = useSearchParams();
  const address = searchParams.toString();
  const [filters, setFilters] = useState(() => readFilters(searchParams));
  // What's in the box; it becomes `filters.query` after a pause in typing
  const [search, setSearch] = useState(filters.query);

  useEffect(() => {
    if (search === filters.query) return;
    const timer = setTimeout(() => setFilters((f) => ({ ...f, query: search })), 400);
    return () => clearTimeout(timer);
  }, [search, filters.query]);

  const seenAddress = useRef(address);
  // Addresses we wrote that haven't come back yet
  const written = useRef<string[]>([]);
  useEffect(() => {
    if (address !== seenAddress.current) {
      seenAddress.current = address;
      const ours = written.current.indexOf(address);
      written.current = ours === -1 ? [] : written.current.slice(ours + 1);
      if (ours === -1) {
        // Changed by a link, e.g. the logo: the filters follow
        const next = readFilters(new URLSearchParams(address));
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is outside React
        setFilters(next);
        setSearch(next.query);
        return;
      }
    }
    const next = writeFilters(new URLSearchParams(address), filters);
    if (next === address || written.current.includes(next)) return;
    written.current.push(next);
    // Not the router: the server has nothing new to say about a filter
    window.history.replaceState(null, "", next ? `?${next}` : window.location.pathname);
  }, [address, filters]);

  return {
    filters,
    search,
    setSearch,
    change: (patch: Partial<HomeFilters>) => setFilters((f) => ({ ...f, ...patch })),
    clear: () => {
      setFilters(NO_FILTERS);
      setSearch("");
    },
  };
}

type HomeProps = {
  /** The newest public recipes, for the first look */
  initial: Recipe[];
  /** The server saw no sign of a session */
  signedOut: boolean;
};

function HomeContent({ initial, signedOut }: HomeProps) {
  const { filters, search, setSearch, change, clear } = useHomeFilters();
  const { query, tags, difficulty, maxTime, favorites, mine } = filters;
  const [filtersOpen, setFiltersOpen] = useState(false);

  // A comma means "these are ingredients I have": search the pantry instead.
  const products = productList(query);

  const args = {
    search: query || undefined,
    tags: tags.length > 0 ? tags : undefined,
    difficulty: difficulty === "all" ? undefined : difficulty,
    maxTime: maxTime === MAX_TIME_ANY ? undefined : maxTime,
    favoritesOnly: favorites || undefined,
    myRecipesOnly: mine || undefined,
  };
  const { results, status, loadMore, isLoading } = usePaginatedQuery(
    api.recipes.list,
    products ? "skip" : args,
    { initialNumItems: PAGE_SIZE }
  );

  const argsKey = JSON.stringify(args);
  const autoLoaded = useRef({ argsKey, pages: 0 });
  useEffect(() => {
    if (autoLoaded.current.argsKey !== argsKey) autoLoaded.current = { argsKey, pages: 0 };
    if (status !== "CanLoadMore" || results.length >= ENOUGH_RESULTS) return;
    if (autoLoaded.current.pages >= MAX_AUTO_PAGES) return;
    autoLoaded.current.pages++;
    loadMore(PAGE_SIZE);
  }, [argsKey, status, results.length, loadMore]);

  const activeFilterCount = countFilters(filters);
  const browsing = activeFilterCount > 0 || query !== "";
  // The buttons under the search box already show these three
  const chipCount = activeFilterCount - (favorites ? 1 : 0) - (mine ? 1 : 0) - (maxTime === QUICK_MINUTES ? 1 : 0);

  const filterProps = {
    difficulty,
    setDifficulty: (difficulty: string) => change({ difficulty }),
    maxTime,
    setMaxTime: (maxTime: number) => change({ maxTime }),
    favoritesOnly: favorites,
    setFavoritesOnly: (favorites: boolean) => change({ favorites }),
    myRecipesOnly: mine,
    setMyRecipesOnly: (mine: boolean) => change({ mine }),
    selectedTags: tags,
    setSelectedTags: (tags: string[]) => change({ tags }),
    allTags: ALL_TAGS,
  };

  const openShelf = (shelf: Shelf) => {
    window.scrollTo({ top: 0 });
    if (shelf.id === "quick") change({ maxTime: QUICK_MINUTES });
    else if (shelf.id === "mine") change({ mine: true });
    else if (shelf.id === "favorites") change({ favorites: true });
    else if (shelf.tag) change({ tags: [shelf.tag] });
  };

  const nothingYet = results.length === 0;
  const content = products ? (
    <PantryResults terms={products} />
  ) : status === "LoadingFirstPage" ? (
    !browsing && initial.length > 0 ? (
      <Discover recipes={initial} onOpenShelf={openShelf} />
    ) : (
      <Searching skeleton={browsing ? <ResultsSkeleton /> : <DiscoverSkeleton />} />
    )
  ) : nothingYet && status === "LoadingMore" ? (
    <Searching />
  ) : nothingYet && status === "CanLoadMore" ? (
    <p className="mt-10 text-center text-muted-foreground" role="status">
      В най-новите рецепти няма такава. Да търся ли и в по-старите?
    </p>
  ) : nothingYet ? (
    query && activeFilterCount === 0 ? (
      <PantryResults terms={[query]} insteadOf={query} onClear={clear} />
    ) : (
      <EmptyState
        filtered={browsing}
        none={activeFilterCount !== 1 || query ? undefined : mine ? "mine" : favorites ? "favorites" : undefined}
        onClear={clear}
      />
    )
  ) : browsing ? (
    <section className="mt-8">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {results.length}
        {status === "Exhausted" ? "" : "+"} {results.length === 1 ? "рецепта" : "рецепти"}
        {query && <> за &bdquo;{query}&ldquo;</>}
      </p>
      <RecipeGrid recipes={results} />
    </section>
  ) : (
    <Discover recipes={results} onOpenShelf={openShelf} />
  );

  return (
    <div className="container mx-auto px-4 pb-16 pt-6 md:pt-10">
      {signedOut && <SignInBanner />}
      <Authenticated>
        <InstallLine />
      </Authenticated>

      <div className="max-w-3xl">
        <h1 className="text-balance font-display text-4xl font-bold tracking-tight md:text-5xl">
          Какво ще готвим?
        </h1>
        <div className="mt-6 flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground max-[379px]:left-4" />
            <input
              type="search"
              name="q"
              autoComplete="off"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Рецепта или продукти…"
              aria-label="Търси рецепти или изброй продуктите, които имаш"
              aria-describedby="home-search-help"
              className="h-14 w-full rounded-full border bg-card pl-13 pr-12 placeholder-shown:pr-4 max-[379px]:pl-11 text-base shadow-sm outline-none transition-shadow placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40 [&::-webkit-search-cancel-button]:appearance-none"
            />
            {search && (
              <button
                onClick={() => setSearch("")}
                aria-label="Изчисти търсенето"
                className="absolute right-4 top-1/2 grid size-8 -translate-y-1/2 touch:right-1.5 touch:size-11 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          <Button
            variant="outline"
            className="relative h-14 gap-2 px-5 max-sm:w-14 max-sm:px-0"
            onClick={() => setFiltersOpen(true)}
            aria-label={activeFilterCount ? `Филтри, ${activeFilterCount} ${activeFilterCount === 1 ? "включен" : "включени"}` : "Филтри"}
          >
            <SlidersHorizontal className="size-5" />
            <span className="hidden sm:inline">Филтри</span>
            {activeFilterCount > 0 && (
              <Badge className="h-5 min-w-5 rounded-full px-1.5 max-sm:absolute max-sm:-right-1 max-sm:-top-1">
                {activeFilterCount}
              </Badge>
            )}
          </Button>
        </div>
        <p id="home-search-help" className="mt-2.5 pl-5 text-sm text-muted-foreground">
          Раздели продуктите със запетаи и виж какво можеш да сготвиш: <em>яйца, сирене, домати</em>
        </p>
        <div className="shelf -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 py-1" role="group" aria-label="Бързи филтри">
          <Authenticated>
            <QuickFilter on={mine} onClick={() => change({ mine: !mine, favorites: false })}>
              Моите рецепти
            </QuickFilter>
            <QuickFilter on={favorites} onClick={() => change({ favorites: !favorites, mine: false })}>
              Любими
            </QuickFilter>
          </Authenticated>
          <QuickFilter
            on={maxTime === QUICK_MINUTES}
            onClick={() => change({ maxTime: maxTime === QUICK_MINUTES ? MAX_TIME_ANY : QUICK_MINUTES })}
          >
            До {QUICK_MINUTES} минути
          </QuickFilter>
        </div>
      </div>

      {chipCount > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 touch:gap-y-4 touch:py-2">
          {difficulty !== "all" && (
            <FilterChip label={difficultyLabel(difficulty)} onRemove={() => change({ difficulty: "all" })} />
          )}
          {maxTime !== MAX_TIME_ANY && maxTime !== QUICK_MINUTES && (
            <FilterChip label={`≤ ${maxTime}\u00A0мин`} onRemove={() => change({ maxTime: MAX_TIME_ANY })} />
          )}
          {tags.map((tag) => (
            <FilterChip
              key={tag}
              label={tagLabel(tag)}
              onRemove={() => change({ tags: tags.filter((t) => t !== tag) })}
            />
          ))}
          <Button
            variant="ghost"
            size="sm"
            onClick={clear}
            className="h-7 px-2.5 text-muted-foreground touch:-my-2"
          >
            Изчисти всички
          </Button>
        </div>
      )}

      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-sm">
          <SheetHeader className="border-b">
            <SheetTitle className="font-display text-xl">Филтри</SheetTitle>
            <SheetDescription className="sr-only">Избери какви рецепти да виждаш.</SheetDescription>
          </SheetHeader>
          <RecipeFilters {...filterProps} />
          <SheetFooter className="mt-0 flex-row border-t pb-[max(env(safe-area-inset-bottom),1rem)]">
            {activeFilterCount > 0 && (
              <Button variant="outline" className="h-11 flex-1" onClick={clear}>
                Нулирай
              </Button>
            )}
            <Button className="h-11 flex-1" onClick={() => setFiltersOpen(false)}>
              Готово
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {content}

      {!products && status === "CanLoadMore" && (
        <div className="flex justify-center pt-10">
          <Button variant="outline" size="lg" onClick={() => loadMore(PAGE_SIZE)} disabled={isLoading}>
            {isLoading && <Loader2 className="animate-spin" />}
            {nothingYet ? "Търси още" : "Покажи още"}
          </Button>
        </div>
      )}
    </div>
  );
}

type Shelf = { id: string; title: string; tag?: string; recipes: Recipe[] };

/** The unfiltered home: a feature, then shelves, then everything. */
function Discover({
  recipes,
  onOpenShelf,
}: {
  recipes: Recipe[];
  onOpenShelf: (shelf: Shelf) => void;
}) {
  const { isAuthenticated } = useConvexAuth();
  const { user } = useUser();

  const shelves = useMemo<Shelf[]>(() => {
    const tagCounts = new Map<string, number>();
    for (const r of recipes) for (const t of r.tags ?? []) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    const topTags = [...tagCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 2)
      .map(([t]) => t);
    const list: Shelf[] = [
      { id: "quick", title: "Бързо за делничен ден", recipes: recipes.filter((r) => r.cookingTime && r.cookingTime <= 30) },
      ...(isAuthenticated
        ? [
            { id: "mine", title: "Твоите рецепти", recipes: recipes.filter((r) => r.userId === user?.id) },
            { id: "favorites", title: "Любими", recipes: recipes.filter((r) => r.isFavorite) },
          ]
        : []),
      ...topTags.map((t) => ({ id: `tag:${t}`, title: tagLabel(t), tag: t, recipes: recipes.filter((r) => r.tags?.includes(t)) })),
    ];
    // A shelf is only worth showing with a few recipes on it.
    return list.filter((s) => s.recipes.length >= 3);
  }, [recipes, isAuthenticated, user?.id]);

  return (
    <>
      <Feature recipes={recipes} />
      <div className="mt-14 flex flex-col gap-14">
        {shelves.map((shelf) => (
          <ShelfRow key={shelf.id} shelf={shelf} onSeeAll={() => onOpenShelf(shelf)} />
        ))}
        <section>
          <h2 className="font-display text-2xl font-bold tracking-tight">Всички рецепти</h2>
          <RecipeGrid recipes={recipes} />
        </section>
      </div>
    </>
  );
}

type Featured = Pick<Recipe, "_id" | "title" | "imageUrl"> &
  Partial<Pick<Recipe, "description" | "cookingTime" | "difficulty" | "authorName">>;

/** Tonight's planned dinner if there is one, otherwise the newest recipe with a photo. */
function Feature({ recipes }: { recipes: Recipe[] }) {
  const { isAuthenticated } = useConvexAuth();
  const week = useQuery(api.mealPlans.getWeek, isAuthenticated ? {} : "skip");
  const today = WEEK_DAYS[weekdayOf(isoDate(new Date()))];
  const tonight = week && plannedDinner(week, today);
  const planned: Featured | undefined = tonight && (
    recipes.find((r) => r._id === tonight.recipeId) ?? {
      // Not among the recipes loaded so far: the plan knows enough to show it
      _id: tonight.recipeId,
      title: tonight.recipeTitle,
      imageUrl: tonight.recipeImage,
    }
  );
  const recipe: Featured | undefined = planned ?? recipes.find((r) => r.imageUrl) ?? recipes[0];
  if (!recipe) return null;
  const href = plannedRecipeHref(recipe._id, tonight);
  // Not from the plan: cook mode picks up where it was left
  const cookHref = tonight ? plannedCookHref(recipe._id, tonight) : `/recipe/${recipe._id}/cook`;
  const facts = [
    formatMinutes(recipe.cookingTime),
    recipe.difficulty && difficultyLabel(recipe.difficulty),
    recipe.authorName && `от ${recipe.authorName}`,
  ].filter(Boolean);

  return (
    <section className="mt-12 grid overflow-hidden rounded-2xl border bg-card md:grid-cols-[1.4fr_1fr]">
      <Link href={href} tabIndex={-1} aria-hidden>
        <RecipePhoto
          src={recipe.imageUrl}
          title={recipe.title}
          alt=""
          priority
          sizes="(max-width: 768px) 100vw, 60vw"
          className="aspect-[16/10] h-full md:aspect-auto md:min-h-[22rem]"
        />
      </Link>
      <div className="flex flex-col justify-center gap-4 p-6 md:p-10">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
          {planned ? "В плана за довечера" : recipe === recipes[0] ? "Най-новата рецепта" : "От новите рецепти"}
        </p>
        <h2 className="text-balance break-words font-display text-3xl font-bold leading-[1.05] tracking-tight md:text-4xl">
          <Link href={href} className="decoration-primary decoration-2 underline-offset-4 hover:underline touch:-my-1.5 touch:inline-block touch:py-1.5">
            {recipe.title}
          </Link>
        </h2>
        {recipe.description && (
          <p className="line-clamp-3 max-w-[50ch] text-muted-foreground">{recipe.description}</p>
        )}
        {facts.length > 0 && <p className="text-sm text-muted-foreground">{facts.join(" · ")}</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          <Authenticated>
            <Button asChild size="lg">
              <CookLink href={cookHref}>
                <Play />
                Започни да готвиш
              </CookLink>
            </Button>
          </Authenticated>
          <Authenticated>
            <Button asChild size="lg" variant="ghost">
              <Link href={href}>Виж рецептата</Link>
            </Button>
          </Authenticated>
          <Unauthenticated>
            <Button asChild size="lg">
              <Link href={href}>Виж рецептата</Link>
            </Button>
          </Unauthenticated>
        </div>
      </div>
    </section>
  );
}

function ShelfRow({ shelf, onSeeAll }: { shelf: Shelf; onSeeAll: () => void }) {
  return (
    <section>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="font-display text-2xl font-bold tracking-tight">{shelf.title}</h2>
        <button
          onClick={onSeeAll}
          className="group flex shrink-0 items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground touch:-my-2.5 touch:min-h-11"
        >
          Виж всички
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
        </button>
      </div>
      <div className="shelf -mx-4 mt-5 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-2">
        {shelf.recipes.slice(0, 12).map((r) => (
          <RecipeTile key={r._id} recipe={r} className="w-44 shrink-0 snap-start sm:w-56" />
        ))}
      </div>
    </section>
  );
}

function RecipeGrid({ recipes }: { recipes: Recipe[] }) {
  return (
    <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {recipes.map((r) => (
        // Skip rendering off-screen tiles; the grid grows with every "Load more".
        // The padding keeps focus rings inside the contained box.
        <RecipeTile key={r._id} recipe={r} className="-m-1 p-1 [contain-intrinsic-size:auto_22rem] [content-visibility:auto]" />
      ))}
    </div>
  );
}

function RecipeTile({ recipe, className }: { recipe: Recipe; className?: string }) {
  const toggleFavorite = useOnlineMutation(api.recipes.toggleFavorite);
  return (
    <RecipeCard
      recipe={recipe}
      className={className}
      action={
        <Authenticated>
          <LikeButton
            isFavorite={recipe.isFavorite || false}
            onClick={(e) => {
              e.preventDefault();
              toggleFavorite({ id: recipe._id }).catch((error) =>
                toast.error("Не успях да променя любимите", { description: errorText(error) })
              );
            }}
          />
        </Authenticated>
      }
    />
  );
}

function PantryResults({
  terms,
  insteadOf,
  onClear,
}: {
  terms: string[];
  /** Set when no recipe is called that, so its ingredients are searched instead. */
  insteadOf?: string;
  onClear?: () => void;
}) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const results = useQuery(
    api.recipes.searchByIngredients,
    isAuthenticated ? { ingredients: terms, split: insteadOf !== undefined } : "skip"
  );

  if (isLoading) return <Searching />;
  if (!isAuthenticated) {
    return (
      <p className="mt-10 text-muted-foreground" role="status">
        {insteadOf !== undefined && "Няма рецепта с такова име. "}
        Търсенето по продуктите, които имаш, иска Акаунт.{" "}
        <SignInLink className="font-medium text-foreground underline underline-offset-4">Вход</SignInLink>
      </p>
    );
  }
  if (results === undefined) return <Searching />;
  if (results.length === 0 && insteadOf !== undefined) return <EmptyState filtered onClear={onClear ?? (() => {})} />;

  return (
    <section className="mt-10">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {results.length === 0
          ? "Още няма рецепти с тези продукти."
          : insteadOf !== undefined
            ? `Няма рецепта с такова име, но ${pluralize(results.length, "рецепта има", "рецепти имат")} това в съставките`
            : `${pluralize(results.length, "рецепта използва", "рецепти използват")} това, което имаш, първо най-близките`}
      </p>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {results.map((r) => (
          <Link
            key={r._id}
            href={`/recipe/${r._id}`}
            className="grid grid-cols-[6.5rem_1fr] gap-4 rounded-xl border bg-card p-3 transition-colors hover:border-foreground/20"
          >
            <RecipePhoto src={r.imageUrl} title={r.title} alt="" sizes="104px" className="aspect-square rounded-lg" />
            <div className="min-w-0 py-1">
              <h2 className="line-clamp-2 break-words font-display text-lg font-semibold leading-tight tracking-tight">{r.title}</h2>
              <p className="mt-1 text-sm font-medium text-primary">
                Имаш {r.matchCount} от {r.ingredients.length}
              </p>
              {r.missingIngredients.length > 0 && (
                <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                  Липсват: {r.missingIngredients.slice(0, 4).join(", ")}
                  {r.missingIngredients.length > 4 && ` и още ${r.missingIngredients.length - 4}`}
                </p>
              )}
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

function EmptyState({
  filtered,
  none,
  onClear,
}: {
  filtered: boolean;
  /** The only filter that is on, when it means there aren't any yet */
  none?: "mine" | "favorites";
  onClear: () => void;
}) {
  return (
    <div
      // Announced when a search or filter leaves nothing to show
      role="status"
      className="mt-12 flex flex-col items-center gap-4 rounded-2xl border border-dashed px-6 py-16 text-center"
    >
      {none === "favorites" ? (
        <>
          <Heart className="size-10 text-muted-foreground" strokeWidth={1.5} />
          <p className="font-display text-xl font-semibold">Още нямаш любими</p>
          <p className="max-w-sm text-muted-foreground">Докосни сърцето на рецепта и ще я намираш тук.</p>
          <Button variant="outline" onClick={onClear}>
            Покажи всички рецепти
          </Button>
        </>
      ) : filtered && !none ? (
        <>
          <SearchX className="size-10 text-muted-foreground" strokeWidth={1.5} />
          <p className="font-display text-xl font-semibold">Нищо не отговаря</p>
          <p className="max-w-sm text-muted-foreground">
            Опитай с друга дума или по-малко филтри.
          </p>
          <Button variant="outline" onClick={onClear}>
            Покажи всички рецепти
          </Button>
        </>
      ) : (
        <>
          <UtensilsCrossed className="size-10 text-muted-foreground" strokeWidth={1.5} />
          <Authenticated>
            <p className="font-display text-xl font-semibold">
              {none ? "Още нямаш свои рецепти" : "Готварската ти книга е празна"}
            </p>
            <p className="max-w-sm text-muted-foreground">Напиши първата или я добави от линк или снимка.</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link href="/create">
                  <Plus />
                  Напиши рецепта
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/import">От линк или снимка</Link>
              </Button>
            </div>
          </Authenticated>
          <Unauthenticated>
            <p className="font-display text-xl font-semibold">Още няма публични рецепти</p>
          </Unauthenticated>
        </>
      )}
    </div>
  );
}

function DiscoverSkeleton() {
  return (
    <div className="mt-12">
      <Skeleton className="h-80 rounded-2xl" />
      <Skeleton className="mt-14 h-7 w-48" />
      <div className="mt-5 flex gap-4 overflow-hidden">
        {Array.from({ length: 5 }, (_, i) => (
          <RecipeCardSkeleton key={i} className="w-44 shrink-0 sm:w-56" />
        ))}
      </div>
    </div>
  );
}

/** While recipes are looked for, or why they can't be. */
function Searching({ skeleton = <ResultsSkeleton /> }: { skeleton?: React.ReactNode }) {
  return (
    <LoadingOrOffline skeleton={skeleton}>
      Рецептите се търсят с интернет. <Link href="/shopping-list">Списъкът за пазаруване</Link> работи и без.
    </LoadingOrOffline>
  );
}

function ResultsSkeleton() {
  return (
    <div className="mt-14 grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {Array.from({ length: 8 }, (_, i) => (
        <RecipeCardSkeleton key={i} />
      ))}
    </div>
  );
}

export function Home(props: HomeProps) {
  return (
    <div className="min-h-screen bg-background">
      <Suspense
        fallback={
          <div className="container mx-auto px-4 pt-10">
            <Skeleton className="h-12 w-80 max-w-full" />
            <Skeleton className="mt-6 h-14 max-w-3xl rounded-full" />
            <DiscoverSkeleton />
          </div>
        }
      >
        <HomeContent {...props} />
      </Suspense>
    </div>
  );
}

function QuickFilter({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "h-11 shrink-0 rounded-full border px-4 text-sm font-medium outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50",
        on
          ? "border-primary bg-primary text-primary-foreground"
          : "bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground"
      )}
    >
      {children}
    </button>
  );
}

function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <RemovableBadge onRemove={onRemove} removeLabel={`Махни филтъра ${label}`}>
      {label}
    </RemovableBadge>
  );
}

const noStore = () => () => {};

function SignInBanner() {
  const { isAuthenticated } = useConvexAuth();
  const dismissed = useSyncExternalStore(subscribeBanner, bannerDismissed, () => false);
  // A script only runs in HTML from the server, so it's nowhere else
  const inServerHtml = useSyncExternalStore(noStore, () => false, () => true);

  if (isAuthenticated || dismissed) return null;

  return (
    // The script may have set `hidden` before React gets here
    <div suppressHydrationWarning className="mb-6 flex items-center gap-3 rounded-2xl bg-primary/10 px-4 py-2.5 text-sm">
      {inServerHtml && <script dangerouslySetInnerHTML={{ __html: HIDE_IF_DISMISSED }} />}
      <p className="flex-1">
        <span className="font-medium">Разглеждаш свободно.</span>{" "}
        <span className="text-muted-foreground">
          Влез, за да пазиш любими и да споделяш свои рецепти.
        </span>
      </p>
      <Button asChild size="sm">
        <SignInLink>Вход</SignInLink>
      </Button>
      <button
        onClick={dismissBanner}
        className="-m-1.5 grid place-items-center rounded-full p-1.5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground touch:-m-2 touch:size-11"
        aria-label="Скрий"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
