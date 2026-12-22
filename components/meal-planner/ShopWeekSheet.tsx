"use client";

// "Пазарувай за седмицата": shows what would go on the list before it does.
import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { Loader2, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { once, useSingleFlight } from "@/hooks/use-single-flight";
import { dayLabel, mealTypeLabel } from "@/lib/labels";
import { isoDate, mergeLines, previewPlan, weekdayOf, WEEK_DAYS } from "@/lib/shopping-lines";
import { cn, pluralize } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";

export function ShopWeekSheet({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-[540px]">
        {/* Mounted on open, so the choice starts from today every time */}
        <ShopWeek onClose={onClose} />
      </SheetContent>
    </Sheet>
  );
}

const BIG_CHECKBOX = "relative size-6 rounded-md after:absolute after:-inset-2.5 [&_svg]:size-4.5";

function ShopWeek({ onClose }: { onClose: () => void }) {
  const planned = useQuery(api.shoppingList.plannedMeals, {});
  const list = useQuery(api.shoppingList.listWithDetails, {});
  const shopForPlan = useMutation(api.shoppingList.shopForPlan);
  const undoPlan = useMutation(api.shoppingList.undoPlan);

  const [today] = useState(() => isoDate(new Date()));
  const todayIndex = weekdayOf(today);
  // Only what the person changed; the rest follows the day
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const isChosen = (meal: { id: string; day: string }) =>
    choices[meal.id] ?? (WEEK_DAYS as readonly string[]).indexOf(meal.day) >= todayIndex;
  const choose = (meals: { id: string }[], isOn: boolean) =>
    setChoices((old) => ({ ...old, ...Object.fromEntries(meals.map(({ id }) => [id, isOn])) }));

  const meals = planned?.meals;
  const chosen = meals?.filter(isChosen) ?? [];
  const chosenKey = chosen.map(({ id }) => id).join();
  const preview = useMemo(
    () => {
      const ids = new Set<string>(chosenKey.split(","));
      return meals && list && previewPlan(meals.filter(({ id }) => ids.has(id)), list, today);
    },
    [meals, list, chosenKey, today]
  );

  const [submit, isSaving] = useSingleFlight(async () => {
    if (!preview) return;
    const count = mergeLines(preview.add).length;
    try {
      const result = await shopForPlan({ mealIds: chosen.map(({ id }) => id as Id<"mealPlans">), today });
      onClose();
      toast.success(
        count > 0 ? `Добавих ${pluralize(count, "продукт", "продукта")} в списъка` : "Обнових списъка по плана",
        {
          action: {
            label: "Отмени",
            onClick: once(() =>
              undoPlan({ added: result.added, replaced: result.replaced }).catch(() =>
                toast.error("Не успях да го отменя. Провери списъка си.")
              )
            ),
          },
        }
      );
    } catch (error) {
      console.error("Failed to shop for the plan:", error);
      toast.error("Не успях да добавя седмицата в списъка", {
        description:
          error instanceof ConvexError && typeof error.data === "string"
            ? error.data
            : "Провери връзката си и опитай пак.",
      });
    }
  });

  const header = (
    <SheetHeader className="border-b px-6 pb-4 pt-6 pr-12">
      <SheetTitle className="font-display text-xl">Пазарувай за седмицата</SheetTitle>
      <SheetDescription>
        Избери за кои ястия. Старите продукти от плана се сменят, а твоите и отметнатите остават.
      </SheetDescription>
    </SheetHeader>
  );

  if (!meals || !preview) {
    return (
      <>
        {header}
        <div className="space-y-3 p-6" role="status">
          <span className="sr-only">Зареждам плана…</span>
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
      </>
    );
  }
  if (meals.length === 0) {
    return (
      <>
        {header}
        <p className="p-6 text-muted-foreground">Първо сложи ястия в плана, за да пазаруваш за тях.</p>
      </>
    );
  }

  const { products, add, remove, bought } = preview;
  const newCount = mergeLines(add).length;
  const days = WEEK_DAYS.map((day) => ({ day, meals: meals.filter((meal) => meal.day === day) })).filter(
    (day) => day.meals.length > 0
  );

  return (
    <>
      {header}
      <div className="flex-1 space-y-8 overflow-y-auto overscroll-contain px-6 py-5">
        {!planned.complete && (
          <p className="rounded-lg bg-muted px-3 py-2.5 text-sm">
            Рецептите за седмицата са твърде много за наведнъж. Добави ги от всяка рецепта поотделно.
          </p>
        )}
        <div className="space-y-4">
          {days.map(({ day, meals: dayMeals }) => {
            const index = (WEEK_DAYS as readonly string[]).indexOf(day);
            return (
              <DayMeals
                key={day}
                label={dayLabel(day)}
                note={index === todayIndex ? "днес" : index < todayIndex ? "мина, важи за другата седмица" : null}
                meals={dayMeals}
                isChosen={isChosen}
                onChoose={choose}
              />
            );
          })}
        </div>

        <section aria-labelledby="shop-products">
          <h3 id="shop-products" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            За купуване{products.length > 0 && `: ${products.length}`}
          </h3>
          {bought.length > 0 && (
            <p className="mt-1 text-sm text-muted-foreground">
              {pluralize(mergeLines(bought).length, "продукт вече е купен", "продукта вече са купени")} и няма да се{" "}
              {mergeLines(bought).length === 1 ? "добави" : "добавят"} пак.
            </p>
          )}
          {products.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">
              {chosen.length === 0 ? "Избери поне едно ястие." : "Нищо, всичко е купено."}
            </p>
          ) : (
            <ul className="mt-1 divide-y">
              {products.map(({ text, onList }) => (
                <li key={text} className="py-2 [overflow-wrap:anywhere]">
                  {text}
                  {onList && (
                    <span className="block text-sm text-muted-foreground">В списъка вече имаш: {onList}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <SheetFooter className="border-t px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {newCount === 0 && remove.length === 0 ? (
          <div className="flex items-center justify-between gap-3" role="status">
            <p className="text-sm">
              {products.length > 0 ? "Всичко от плана вече е в списъка." : "Няма какво да добавя."}
            </p>
            <Button asChild variant="outline">
              <Link href="/shopping-list">Към списъка</Link>
            </Button>
          </div>
        ) : (
          <Button size="lg" onClick={() => void submit()} disabled={isSaving || !planned.complete}>
            {isSaving ? <Loader2 className="animate-spin" /> : <ShoppingCart />}
            {newCount > 0 ? `Добави ${pluralize(newCount, "продукт", "продукта")}` : "Обнови списъка"}
          </Button>
        )}
      </SheetFooter>
    </>
  );
}

type Meal = { id: string; day: string; mealType: string; title: string };

function DayMeals({
  label,
  note,
  meals,
  isChosen,
  onChoose,
}: {
  label: string;
  note: string | null;
  meals: Meal[];
  isChosen: (meal: Meal) => boolean;
  onChoose: (meals: Meal[], isOn: boolean) => void;
}) {
  const id = useId();
  const on = meals.filter(isChosen).length;
  return (
    <fieldset>
      <legend className="sr-only">{label}</legend>
      <div className="flex min-h-11 items-center gap-3">
        <Checkbox
          id={id}
          className={BIG_CHECKBOX}
          checked={on === 0 ? false : on === meals.length ? true : "indeterminate"}
          onCheckedChange={(checked) => onChoose(meals, checked === true)}
        />
        <label htmlFor={id} className="flex-1 cursor-pointer py-2 font-semibold">
          {label}
          {note && <span className="ml-2 text-sm font-normal text-muted-foreground">{note}</span>}
        </label>
      </div>
      <ul className="ml-9">
        {meals.map((meal) => (
          <li key={meal.id} className="flex min-h-11 items-center gap-3">
            <Checkbox
              id={`${id}-${meal.id}`}
              className={BIG_CHECKBOX}
              checked={isChosen(meal)}
              onCheckedChange={(checked) => onChoose([meal], checked === true)}
            />
            <label
              htmlFor={`${id}-${meal.id}`}
              className={cn("min-w-0 flex-1 cursor-pointer py-1.5 leading-snug", !isChosen(meal) && "text-muted-foreground")}
            >
              {meal.title}
              <span className="block text-xs text-muted-foreground">{mealTypeLabel(meal.mealType)}</span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
