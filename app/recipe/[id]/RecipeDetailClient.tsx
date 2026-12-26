"use client";

import { useAuth } from "@clerk/nextjs";
import { sayOffline, useIsOffline, useOnlineMutation } from "@/hooks/use-online";
import { useListChanges } from "@/hooks/use-shopping-list";
import { useSigningIn } from "@/hooks/use-signing-in";
import { useQuery, Authenticated, Unauthenticated } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { PlanRecipeButton } from "@/components/meal-planner/PlanRecipeButton";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ArrowLeft,
  Trash2,
  Heart,
  Pencil,
  Printer,
  ShoppingBasket,
  Share2,
  Play,
  MoreHorizontal,
  Loader2,
} from "lucide-react";
import Link from "next/link";
import { Suspense, useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { OfflineNotice } from "@/components/offline/OfflineNotice";
import { RecipePhoto } from "@/components/RecipeCard";
import { PortionControl, UnitsControl } from "@/components/portion-control";
import { formatIngredients } from "@/lib/quantities";
import { peopleFor, peopleLabel, readScale, recipeHref, scaleLabel, writeScale } from "@/lib/portions";
import { cleanSourceUrl, sourceHost } from "@/lib/source-url";
import { errorText } from "@/lib/error-text";
import { CookLink } from "@/components/cook/CookLink";
import { LoadingOrOffline } from "@/components/offline/NoConnection";
import { createRepeatGuard } from "@/lib/repeats";
import { shareOrCopy } from "@/lib/share";
import { useUnitSystem } from "@/hooks/use-unit-system";
import { cn, pluralize } from "@/lib/utils";
import { difficultyLabel, formatMinutes, tagLabel } from "@/lib/labels";

export type RecipeDetail = NonNullable<FunctionReturnType<typeof api.recipes.getPublic>>;

// Two of these and two icons share one line on the narrowest phones
const ACTION = "h-11 max-sm:flex-1 max-sm:gap-1.5 max-sm:has-[>svg]:px-2";
// With a third icon they take a line of their own there
const HALF_LINE = "max-[379px]:basis-[calc(50%-0.1875rem)]!";

function RecipeDetailContent({ id, initial }: { id: string; initial: RecipeDetail | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const recipeId = id as Id<"recipes">;
  const signingIn = useSigningIn();
  const { isSignedIn } = useAuth();
  const signedOut = !signingIn && !isSignedIn;

  // The server already rendered a public recipe; the live one takes over
  const live = useQuery(api.recipes.get, { id });
  // Until sign-in finishes, your own private recipe looks missing
  const recipe = live === undefined || (live === null && signingIn) ? (initial ?? undefined) : live;

  const deleteRecipe = useOnlineMutation(api.recipes.remove);
  const toggleFavorite = useOnlineMutation(api.recipes.toggleFavorite);
  const shoppingList = useListChanges();
  const [isNewTap] = useState(() => createRepeatGuard());
  const isOffline = useIsOffline();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const printAfterMenu = useRef(false);
  const [unitSystem, setUnitSystem] = useUnitSystem();

  // The amount lives in the URL (?people=6 or ?scale=2), so it can be shared
  // and goes along to cook mode
  const servings = recipe?.servings;
  const scale = readScale(searchParams, servings) ?? 1;
  const setScale = (value: number) => {
    const query = writeScale(searchParams, value, servings).toString();
    // Not router.replace: that asks the server again before anything changes
    window.history.replaceState(null, "", query ? `${pathname}?${query}` : pathname);
  };
  const cookHref = `/recipe/${recipeId}/cook?${writeScale(new URLSearchParams(), scale, servings, true)}`;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  // The server doesn't name a page it couldn't check
  const title = recipe === null ? "Няма такава рецепта" : recipe?.title;
  useEffect(() => {
    if (!initial && title) document.title = `${title} | Онова за кухнята`;
  }, [initial, title]);

  // While it's being deleted the live query is already empty
  if (recipe === undefined || (recipe === null && deleting)) {
    return (
      <LoadingOrOffline
        skeleton={
          <div className="container mx-auto max-w-5xl px-4 pt-6 md:pt-10">
            <Skeleton className="h-5 w-16" />
            <Skeleton className="mt-6 h-14 w-3/4" />
            <Skeleton className="mt-5 h-5 w-2/3" />
            <Skeleton className="mt-10 aspect-[21/9] w-full rounded-2xl" />
          </div>
        }
      >
        Рецептата се отваря само с интернет. <Link href="/shopping-list">Списъкът за пазаруване</Link> работи и без.
      </LoadingOrOffline>
    );
  }

  if (recipe === null) return <RecipeNotFound />;

  const formatted = formatIngredients(recipe.ingredients, recipe.ingredientAmounts, {
    scale,
    system: unitSystem,
  });
  const ingredients = formatted.lines;
  const showingMetric = formatted.canConvert && unitSystem === "metric";
  const isOwner = recipe.isOwner;
  const source = recipe.sourceUrl ? cleanSourceUrl(recipe.sourceUrl) : null;
  const facts = [
    { label: "Време", value: formatMinutes(recipe.cookingTime) },
    { label: "Трудност", value: recipe.difficulty ? difficultyLabel(recipe.difficulty) : null },
    { label: "На порция", value: recipe.calories ? `${recipe.calories}\u00A0ккал` : null },
    { label: "Стъпки", value: String(recipe.steps.length) },
  ].filter((f) => f.value);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteRecipe({ id: recipeId });
      toast.success("Рецептата е изтрита");
      router.replace("/");
    } catch (error) {
      setDeleting(false);
      toast.error("Не успях да изтрия рецептата", { description: errorText(error) });
    }
  };

  const handleFavorite = async () => {
    try {
      await toggleFavorite({ id: recipeId });
    } catch (error) {
      toast.error("Не успях да променя любимите", { description: errorText(error) });
    }
  };

  // Stored on the device first, so it works without a connection too
  const handleAddToCart = () => {
    if (!isNewTap()) return;
    const added = shoppingList.add(
      ingredients.map((ingredient) => ({ ingredient, recipeId: recipe._id, recipeTitle: recipe.title }))
    );
    toast.success(`Добавих ${pluralize(ingredients.length, "съставка", "съставки")} в списъка за пазаруване`, {
      description: isOffline ? "Другите ти устройства ще ги видят, щом има връзка." : undefined,
      action: { label: "Отмени", onClick: () => shoppingList.remove(added) },
    });
  };

  const goBack = () => {
    // Opened directly (shared link, new tab): there's nothing to go back to.
    if (window.history.length > 1) router.back();
    else router.push("/");
  };

  const handleShare = async () => {
    const url = `${window.location.origin}${recipeHref(recipe._id, scale, servings)}`;
    const result = await shareOrCopy(
      { title: `${recipe.title} | Онова за кухнята`, text: recipe.description, url },
      url
    );
    if (result === "copied") toast.success("Линкът е копиран");
    if (result === "failed") {
      toast.error("Не успях да копирам линка", { description: "Копирай го от адресната лента." });
    }
  };

  return (
    <article className="pb-16 print:pb-0">
      <div className="container mx-auto max-w-5xl px-4 pt-6 md:pt-10">
        <button
          onClick={goBack}
          className="-my-3 inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground print:hidden"
        >
          <ArrowLeft className="size-4" />
          Назад
        </button>

        <h1 className="mt-6 max-w-4xl text-balance break-words font-display text-4xl font-bold leading-[1.02] tracking-tight md:text-6xl">
          {recipe.title}
        </h1>
        {recipe.description && <ClampedText text={recipe.description} />}
        {recipe.authorName && (
          <p className="mt-4 text-sm touch:mt-1">
            от{" "}
            <Link
              href={`/profile/${recipe.userId}`}
              className="inline-flex items-center font-medium underline-offset-4 hover:underline touch:min-h-11 touch:min-w-11"
            >
              {recipe.authorName}
            </Link>
          </p>
        )}
        {source && (
          <p className="mt-1 text-sm text-muted-foreground touch:mt-0">
            Рецептата е от{" "}
            <a
              href={source}
              target="_blank"
              rel="noopener nofollow ugc"
              className="font-medium text-foreground underline decoration-muted-foreground/40 underline-offset-4 [overflow-wrap:anywhere] hover:decoration-foreground"
            >
              {sourceHost(source)}
            </a>
          </p>
        )}

        <Authenticated>
          <OfflineNotice className="mt-6 max-w-xl print:hidden">
            Можеш да добавиш съставките в списъка. За останалото трябва интернет.
          </OfflineNotice>
        </Authenticated>

        {/* Phones: cooking gets its own line, the rest fit on the next */}
        <div className="mt-8 flex flex-wrap items-center gap-x-1.5 gap-y-2 sm:gap-2 print:hidden">
          <Button asChild size="lg" className="h-12 text-base max-sm:w-full sm:h-11">
            {/* Signing in on the way brings you back to the same amount */}
            <CookLink href={signedOut ? `/sign-in?redirect_url=${encodeURIComponent(cookHref)}` : cookHref}>
              <Play />
              {signedOut ? "Влез, за да готвиш" : "Започни да готвиш"}
            </CookLink>
          </Button>
          <Authenticated>
            <Button
              size="lg"
              variant="outline"
              onClick={handleAddToCart}
              className={cn(ACTION, !isOwner && HALF_LINE)}
              aria-label="Добави в списъка за пазаруване"
            >
              <ShoppingBasket />
              В списъка
            </Button>
            <PlanRecipeButton
              recipeId={recipe._id}
              title={recipe.title}
              amount={servings ? { servings: peopleFor(servings, scale) } : { scale }}
              size="lg"
              className={cn(ACTION, !isOwner && HALF_LINE)}
            />
            <Button
              size="icon-lg"
              variant="ghost"
              className="size-11"
              onClick={handleFavorite}
              aria-pressed={!!recipe.isFavorite}
              aria-label={recipe.isFavorite ? "Махни от любими" : "Добави в любими"}
            >
              <Heart className={cn(recipe.isFavorite && "fill-primary text-primary")} />
            </Button>
          </Authenticated>
          {recipe.isPublic && !isOwner && (
            <Button size="icon-lg" variant="ghost" className="size-11" onClick={handleShare} aria-label="Сподели">
              <Share2 />
            </Button>
          )}
          {!isOwner && (
            <Button size="icon-lg" variant="ghost" className="size-11" onClick={() => window.print()} aria-label="Принтирай">
              <Printer />
            </Button>
          )}
          {isOwner && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon-lg" variant="ghost" className="size-11" aria-label="Още действия">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                onCloseAutoFocus={() => {
                  // Only now are the menu and its scroll lock off the page
                  if (!printAfterMenu.current) return;
                  printAfterMenu.current = false;
                  setTimeout(() => window.print());
                }}
              >
                {recipe.isPublic && (
                  <DropdownMenuItem onSelect={() => void handleShare()}>
                    <Share2 />
                    Сподели
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => (printAfterMenu.current = true)}>
                  <Printer />
                  Принтирай
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href={`/create?edit=${recipeId}`}>
                    <Pencil />
                    Редактирай
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => (isOffline ? sayOffline() : setShowDeleteDialog(true))}>
                  <Trash2 />
                  Изтрий рецептата
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {recipe.imageUrl && (
        <div className="container mx-auto mt-10 max-w-6xl px-4 print:max-w-md">
          <RecipePhoto
            src={recipe.imageUrl}
            title={recipe.title}
            alt={recipe.title}
            priority
            sizes="(max-width: 1200px) 100vw, 1152px"
            className="aspect-[16/9] rounded-2xl md:aspect-[21/9]"
          />
        </div>
      )}
      {facts.length > 0 && (
        <div className="container mx-auto mt-8 max-w-5xl px-4">
          <dl className="grid grid-cols-2 gap-y-4 md:grid-cols-4 print:grid-cols-4">
            {facts.map((f) => (
              <div key={f.label} className="border-l-2 border-primary/70 pl-4">
                <dt className="text-sm text-muted-foreground">{f.label}</dt>
                <dd className="font-display text-xl font-semibold tracking-tight">{f.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <div className="container mx-auto mt-14 grid max-w-5xl gap-12 px-4 md:grid-cols-[18rem_1fr]">
        <section className="min-w-0 md:sticky md:top-24 md:self-start">
          <h2 className="font-display text-2xl font-bold tracking-tight">Съставки</h2>
          {(servings || scale !== 1) && (
            <p className="hidden first-letter:uppercase print:block">{scaleLabel(scale, servings)}</p>
          )}
          <div className="mt-3 flex flex-col items-start gap-2 print:hidden">
            <PortionControl servings={servings} scale={scale} onChange={setScale} />
            {servings && scale !== 1 && (
              <p className="text-xs text-muted-foreground">
                Преизчислено, по рецепта е за {peopleLabel(servings)}.
              </p>
            )}
            {formatted.canConvert && <UnitsControl value={unitSystem} onChange={setUnitSystem} />}
          </div>
          <ul className="mt-5 flex flex-col gap-3 max-md:print:block max-md:print:columns-2">
            {ingredients.map((line, i) => (
              <li key={i} className="flex gap-3 leading-snug max-md:print:mb-3">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
                <span className="min-w-0 [overflow-wrap:anywhere]">{line}</span>
              </li>
            ))}
          </ul>
          {showingMetric && (
            <p className="mt-4 text-xs text-muted-foreground">
              Чашите и лъжиците са превърнати в грамове или милилитри, така че теглата са приблизителни.
            </p>
          )}
        </section>

        <section className="min-w-0">
          <h2 className="font-display text-2xl font-bold tracking-tight">Приготвяне</h2>
          <ol className="mt-6 flex flex-col gap-8">
            {recipe.steps.map((step, i) => (
              <li key={i} className="grid grid-cols-[3rem_1fr] gap-2">
                <span className="font-display text-3xl font-bold leading-none tabular-nums text-primary">
                  {i + 1}
                </span>
                <p className="min-w-0 max-w-[60ch] pt-1 text-[1.0625rem] leading-relaxed [overflow-wrap:anywhere] print:max-w-none">{step}</p>
              </li>
            ))}
          </ol>
          {recipe.tags && recipe.tags.length > 0 && (
            <div className="mt-12 flex flex-wrap items-center gap-2 text-sm text-muted-foreground print:hidden">
              Етикети
              {recipe.tags.map((tag) => (
                <Link
                  key={tag}
                  href={`/?tags=${encodeURIComponent(tag)}`}
                  className="inline-flex items-center rounded-full bg-muted px-3 py-1 hover:text-foreground touch:min-h-11 touch:px-4"
                >
                  {tagLabel(tag)}
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      <AlertDialog open={showDeleteDialog} onOpenChange={(open) => !deleting && setShowDeleteDialog(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Да изтрия ли „{recipe.title}“?</AlertDialogTitle>
            <AlertDialogDescription>
              Изтрива се завинаги, също и от плановете и любимите на всички.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Отказ</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                // Stay open until it's really gone, so a failure can be retried
                e.preventDefault();
                void handleDelete();
              }}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting && <Loader2 className="animate-spin" />}
              {deleting ? "Изтривам…" : "Изтрий"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}

/** Shows up to three lines, with a "Още" toggle only when the text is cut off. */
function ClampedText({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      if (!expanded) setOverflows(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, expanded]);

  return (
    <div className="mt-5 max-w-[60ch] print:max-w-none">
      <p
        ref={ref}
        className={cn(
          "whitespace-pre-line text-lg leading-relaxed text-muted-foreground",
          !expanded && "line-clamp-3 print:line-clamp-none"
        )}
      >
        {text}
      </p>
      {(overflows || expanded) && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-1 text-left text-sm font-medium text-primary hover:underline touch:mt-0 touch:min-h-11 touch:min-w-11 print:hidden"
        >
          {expanded ? "По-малко" : "Още"}
        </button>
      )}
    </div>
  );
}

/** The same words whether it's missing, deleted or somebody's private recipe. */
export function RecipeNotFound() {
  const pathname = usePathname();
  return (
    <div className="container mx-auto max-w-md px-4 py-24 text-center">
      <h1 className="font-display text-2xl font-bold">Няма такава рецепта</h1>
      <p className="mt-2 text-muted-foreground">Може да е лична или да не съществува.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button asChild variant="outline">
          <Link href="/">
            <ArrowLeft /> Към рецептите
          </Link>
        </Button>
        <Unauthenticated>
          <Button asChild>
            <Link href={`/sign-in?redirect_url=${encodeURIComponent(pathname)}`}>Влез, ако е твоя</Link>
          </Button>
        </Unauthenticated>
      </div>
    </div>
  );
}

/** `initial` is the public recipe as the server saw it; null for a private one. */
export default function RecipeDetailClient(props: { id: string; initial: RecipeDetail | null }) {
  return (
    <Suspense>
      <RecipeDetailContent {...props} />
    </Suspense>
  );
}
