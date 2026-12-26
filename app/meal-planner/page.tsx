"use client";

import { useState, useSyncExternalStore } from "react";
import { once, useSingleFlight } from "@/hooks/use-single-flight";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Plus,
  Trash2,
  ShoppingCart,
  Sparkles,
  MoreHorizontal,
  Loader2,
  CalendarArrowUp,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { MealSelector } from "@/components/meal-planner/MealSelector";
import { ShopWeekSheet } from "@/components/meal-planner/ShopWeekSheet";
import { RecipePhoto } from "@/components/RecipeCard";
import { Id, Doc } from "../../convex/_generated/dataModel";
import { ConvexError } from "convex/values";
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
  DndContext,
  pointerWithin,
  rectIntersection,
  type CollisionDetection,
  DragEndEvent,
  type DragMoveEvent,
  KeyboardSensor,
  type Modifier,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { logFailure, sayOffline, useIsOffline, useOnlineAction, useOnlineMutation } from "@/hooks/use-online";
import { NoConnection } from "@/components/offline/NoConnection";
import { DRAG_ROLE, dragAccessibility } from "@/lib/drag-copy";
import { OfflineNotice } from "@/components/offline/OfflineNotice";
import { errorText } from "@/lib/error-text";
import { cn } from "@/lib/utils";
import { dayLabel, mealTypeLabel } from "@/lib/labels";
import { dropSlot, slotLabel, type PlanSlot } from "@/lib/plan-drop";
import { plannedLabel, plannedRecipeHref } from "@/lib/portions";
import { WEEK_DAYS } from "@/lib/shopping-lines";

type PlannedMeal = Doc<"mealPlans"> & {
  recipeTitle?: string;
  recipeImage?: string | null;
};

const MEAL_TYPES = ["Breakfast", "Lunch", "Dinner"];

function todayName(): string {
  // getDay(): 0 = Sunday
  return WEEK_DAYS[(new Date().getDay() + 6) % 7];
}

function subscribeToDesktop(callback: () => void) {
  const mql = window.matchMedia("(min-width: 768px)");
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

// Only one layout is mounted at a time so drag/drop ids stay unique.
function useIsDesktop() {
  return useSyncExternalStore(
    subscribeToDesktop,
    () => window.matchMedia("(min-width: 768px)").matches,
    () => true
  );
}

function DraggableMeal({
  meal,
  onRemove,
  onMove,
}: {
  meal: PlannedMeal;
  onRemove: (meal: PlannedMeal) => void;
  onMove: (meal: PlannedMeal, to: PlanSlot) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } =
    useDraggable({
      id: meal._id,
      data: { meal },
      attributes: { roleDescription: DRAG_ROLE },
    });
  // Undefined when the recipe was made private by its author
  const unavailable = meal.recipeTitle === undefined;
  const title = meal.recipeTitle ?? "недостъпна рецепта";

  const style = transform
    ? {
        transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`,
        zIndex: 100,
      }
    : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "group relative flex items-center gap-2 rounded-md border bg-background p-1.5 pr-7 shadow-xs touch:pr-12",
        isDragging && "opacity-60 shadow-lg"
      )}
    >
      {/* Pointer drags start anywhere on the card; keyboard drags only from the
          thumbnail button (the activator), so Enter on the link still navigates.
          Holding a finger here lifts the meal, so no link preview and no selection. */}
      <div
        {...listeners}
        className="flex min-w-0 flex-1 items-center gap-2 touch-manipulation select-none [-webkit-touch-callout:none] cursor-grab active:cursor-grabbing"
      >
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          aria-label={`Премести ${title}`}
          className="size-9 shrink-0 overflow-hidden rounded touch:size-11"
        >
          <RecipePhoto
            src={meal.recipeImage}
            title={title}
            alt=""
            sizes="44px"
            className="pointer-events-none size-full"
          />
        </button>
        {unavailable ? (
          <span className="text-sm italic leading-tight text-muted-foreground line-clamp-2">
            Рецептата вече не е достъпна
          </span>
        ) : (
          <Link
            href={plannedRecipeHref(meal.recipeId, meal)}
            className="group/link flex min-h-9 min-w-0 flex-1 flex-col justify-center text-sm leading-tight touch:min-h-11"
          >
            <span className="line-clamp-2 font-medium group-hover/link:underline">{meal.recipeTitle}</span>
            {plannedLabel(meal) && <span className="text-xs text-muted-foreground">{plannedLabel(meal)}</span>}
          </Link>
        )}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="absolute right-1 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground touch:size-11 mouse:opacity-0 mouse:group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
            aria-label={`Действия за ${title}`}
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {/* The non-drag way to move a meal; it keeps its meal type, like dropping on a day tab. */}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <CalendarArrowUp className="h-4 w-4" />
              Премести в
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {WEEK_DAYS.filter((d) => d !== meal.date).map((d) => (
                <DropdownMenuItem key={d} onSelect={() => onMove(meal, { date: d, mealType: meal.mealType })}>
                  {dayLabel(d)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => onRemove(meal)}>
            <Trash2 className="h-4 w-4" />
            Махни
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function MealSlot({
  day,
  mealType,
  meals,
  onAdd,
  onRemove,
  onMove,
  showLabel,
}: {
  day: string;
  mealType: string;
  meals: PlannedMeal[];
  onAdd: () => void;
  onRemove: (meal: PlannedMeal) => void;
  onMove: (meal: PlannedMeal, to: PlanSlot) => void;
  showLabel?: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `${day}:${mealType}` });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex flex-col gap-1.5 rounded-md p-1.5 min-h-12 transition-colors",
        isOver && "bg-primary/10 ring-2 ring-primary/40"
      )}
    >
      {showLabel && (
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {mealTypeLabel(mealType)}
        </span>
      )}
      {meals.map((meal) => (
        <DraggableMeal key={meal._id} meal={meal} onRemove={onRemove} onMove={onMove} />
      ))}
      <button
        onClick={onAdd}
        className={cn(
          "flex items-center justify-center gap-1 rounded-md border border-dashed py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary touch:min-h-11",
          meals.length > 0 && "border-transparent"
        )}
        aria-label={`Добави ${mealTypeLabel(mealType).toLowerCase()} за ${dayLabel(day).toLowerCase()}`}
      >
        <Plus className="h-3.5 w-3.5" />
        {meals.length === 0 && <span>Добави</span>}
      </button>
    </div>
  );
}

function DayTab({
  day,
  isSelected,
  hasMeals,
  isToday,
  onSelect,
}: {
  day: string;
  isSelected: boolean;
  hasMeals: boolean;
  isToday: boolean;
  onSelect: () => void;
}) {
  // Dropping a meal on a tab moves it to that day (keeping its meal type)
  const { setNodeRef, isOver } = useDroppable({ id: `tab:${day}` });

  return (
    <button
      ref={setNodeRef}
      onClick={onSelect}
      className={cn(
        "relative flex flex-1 flex-col items-center rounded-md py-2 text-sm font-medium transition-colors",
        isSelected
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:bg-muted",
        isOver && "ring-2 ring-primary"
      )}
      aria-pressed={isSelected}
    >
      <span aria-hidden="true" className={cn(isToday && !isSelected && "text-primary")}>
        {dayLabel(day).slice(0, 3)}
      </span>
      <span className="sr-only">
        {[dayLabel(day), isToday && "днес", hasMeals && "има ястия"].filter(Boolean).join(", ")}
      </span>
      <span
        className={cn(
          "mt-1 h-1 w-1 rounded-full",
          hasMeals
            ? isSelected
              ? "bg-primary-foreground"
              : "bg-primary"
            : "bg-transparent"
        )}
      />
    </button>
  );
}

// Drop where the pointer is, not where most of the (wide) card overlaps.
// Keyboard drags have no pointer, so fall back to overlap.
const collisionDetection: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : rectIntersection(args);
};

// A card past the edge would make the page longer, and holding it there would
// scroll into the emptiness forever
const keepInWindow: Modifier = ({ transform, draggingNodeRect: card, windowRect }) => {
  if (!card || !windowRect) return transform;
  const within = (move: number, toStart: number, toEnd: number) => Math.max(toStart, Math.min(move, toEnd));
  return {
    ...transform,
    x: within(transform.x, windowRect.left - card.left, windowRect.right - card.right),
    y: within(transform.y, windowRect.top - card.top, windowRect.bottom - card.bottom),
  };
};
const MODIFIERS = [keepInWindow];

// Near the edge of a phone the usual 10 runs through the page before you can aim
const AUTO_SCROLL = { acceleration: 3 };

/** Less than this is a hand that isn't quite still, in px */
const DRAG_DISTANCE = 6;

// Letting go over the title is still a click for the browser, which would open
// the recipe. After a real move no click counts until the next press; a slow,
// still press opens it as usual, and so does the keyboard.
const stopClick = (event: MouseEvent) => {
  if (event.detail > 0) event.preventDefault();
};
const allowClicks = () => window.removeEventListener("click", stopClick, true);
function ignoreClickAfterMove({ delta }: DragMoveEvent) {
  if (Math.hypot(delta.x, delta.y) < DRAG_DISTANCE) return;
  window.addEventListener("click", stopClick, true);
  window.addEventListener("pointerdown", allowClicks, { capture: true, once: true });
}

const DRAG_ACCESSIBILITY = dragAccessibility(
  ({ data }) => (data.current?.meal as PlannedMeal | undefined)?.recipeTitle ?? "недостъпна рецепта",
  // "Friday:dinner" for a place in the plan, "tab:Friday" for a day on phones
  ({ id }) => {
    const [first, second] = String(id).split(":");
    return first === "tab" ? dayLabel(second).toLowerCase() : slotLabel({ date: first, mealType: second });
  }
);

export default function MealPlannerPage() {
  const mealPlans = useQuery(api.mealPlans.getWeek, {});

  const addMeal = useOnlineMutation(api.mealPlans.add);
  const removeMeal = useOnlineMutation(api.mealPlans.remove);
  const moveMeal = useOnlineMutation(api.mealPlans.move);
  const autoGenerate = useOnlineMutation(api.mealPlans.autoGenerate);
  const generateMealPlanWithAI = useOnlineAction(api.ai.generateMealPlanWithAI);
  const clearAll = useOnlineMutation(api.mealPlans.clearAll);

  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedMealType, setSelectedMealType] = useState<string>("dinner");
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [showClearConfirmDialog, setShowClearConfirmDialog] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isShopOpen, setIsShopOpen] = useState(false);

  const isDesktop = useIsDesktop();
  const isOffline = useIsOffline();
  const [mobileDay, setMobileDay] = useState(todayName);
  const today = todayName();

  const sensors = useSensors(
    // Small drag threshold so taps on the recipe link still navigate
    useSensor(MouseSensor, { activationConstraint: { distance: DRAG_DISTANCE } }),
    // Hold to lift, so a swipe that starts on a meal scrolls the page
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor)
  );

  const mealsFor = (day: string, mealType?: string) =>
    mealPlans?.filter(
      (p) =>
        p.date === day &&
        (mealType === undefined || p.mealType === mealType.toLowerCase())
    ) ?? [];

  const openAdd = (day: string, mealType: string) => {
    if (isOffline) return sayOffline();
    setSelectedDate(day);
    setSelectedMealType(mealType);
    setIsAddDialogOpen(true);
  };

  // The meal may already be gone (removed in another tab) or its recipe made private
  const failed = (what: string, error: unknown) =>
    void toast.error(`Не успях да ${what}`, { description: errorText(error, "Презареди и опитай пак.") });

  const handleRemove = async (meal: PlannedMeal) => {
    try {
      await removeMeal({ id: meal._id });
    } catch (error) {
      return failed("махна ястието", error);
    }
    toast.success(`Махнах ${meal.recipeTitle ?? "ястието"}`, {
      action: {
        label: "Отмени",
        onClick: once(() =>
          addMeal({
            date: meal.date,
            mealType: meal.mealType,
            recipeId: meal.recipeId,
            servings: meal.servings,
            scale: meal.scale,
            // e.g. "Your week is full"; otherwise the recipe went away
          }).catch((error) => toast.error(errorText(error, "Тази рецепта вече не е достъпна.")))
        ),
      },
    });
  };

  const handleMove = async (meal: PlannedMeal, to: PlanSlot) => {
    try {
      await moveMeal({ id: meal._id, ...to });
    } catch (error) {
      return failed("преместя ястието", error);
    }
    toast.success(`Преместено: ${slotLabel(to)}`, {
      // One per meal, so an older "Отмени" can't take back more than the last move
      id: `moved:${meal._id}`,
      action: {
        label: "Отмени",
        onClick: once(() =>
          moveMeal({ id: meal._id, date: meal.date, mealType: meal.mealType }).catch((error) =>
            failed("върна ястието", error)
          )
        ),
      },
    });
  };

  const [handleAddMeal] = useSingleFlight(async (recipeId: string) => {
    if (selectedDate && selectedMealType) {
      try {
        await addMeal({
          date: selectedDate,
          mealType: selectedMealType.toLowerCase(),
          recipeId: recipeId as Id<"recipes">,
        });
        setIsAddDialogOpen(false);
      } catch (error) {
        failed("добавя ястието", error);
      }
    }
  });

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    const meal = active.data.current?.meal as PlannedMeal | undefined;
    const to = meal && over && dropSlot(String(over.id), meal);
    if (to) void handleMove(meal, to);
  };

  const [showAutoGenerateConfirm, setShowAutoGenerateConfirm] = useState(false);

  const handleAutoGenerate = async () => {
    setShowAutoGenerateConfirm(true);
  };

  const confirmAutoGenerate = async () => {
    setShowAutoGenerateConfirm(false);
    setIsGenerating(true);

    try {
      // 1. Try AI Generation
      const result = await generateMealPlanWithAI();

      if (result && result.count > 0) {
        toast.success(result.message);
      } else {
        // 2. AI succeeded but returned 0 meals (hallucination/confusion) -> Fallback
        console.warn("AI returned 0 meals, falling back to random generation.");
        const fallbackResult = await autoGenerate({});
        if (fallbackResult?.count === 0) {
          // Nothing to fill (e.g. the week is already planned): say why
          toast.info(result?.message ?? fallbackResult.message);
        } else if (fallbackResult) {
          toast.info(fallbackResult.message, {
            description: "AI не предложи нищо, затова рецептите са избрани на случаен принцип.",
          });
        }
      }
    } catch (error: unknown) {
      // 3. AI failed (timeout, rate limit, invalid JSON) -> Fallback
      logFailure("AI Generation Failed:", error);
      try {
        const fallbackResult = await autoGenerate({});
        if (fallbackResult?.count === 0) {
          // Nothing to fill (e.g. the week is already planned): say why
          toast.info(fallbackResult.message);
        } else if (fallbackResult) {
          toast.info(fallbackResult.message, {
            description: `${
              error instanceof ConvexError && typeof error.data === "string"
                ? error.data
                : "Планирането с AI не работи в момента."
            } Затова рецептите са избрани на случаен принцип.`,
          });
        }
      } catch (error) {
        toast.error("Не успях да напълня седмицата", {
          description: errorText(error, "Опитай пак след минута или добавяй ястията едно по едно."),
        });
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const handleClearAll = async () => {
    try {
      await clearAll();
    } catch (error) {
      return failed("изчистя плана", error);
    }
    toast.success("Планът е изчистен");
  };

  return (
    <div className="container mx-auto px-4 pb-16 pt-6 md:pt-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-2 gap-y-4">
        <h1 className="font-display text-3xl font-bold tracking-tight md:text-4xl">План за седмицата</h1>

        <div className="flex items-center gap-2 max-sm:w-full">
          <Button variant="outline" onClick={handleAutoGenerate} disabled={isGenerating || isOffline}>
            {isGenerating ? <Loader2 className="animate-spin" /> : <Sparkles className="text-primary" />}
            {isGenerating ? (
              "Пълня…"
            ) : (
              <span>
                Напълни<span className="max-sm:sr-only"> седмицата</span>
              </span>
            )}
          </Button>
          <Button className="max-sm:flex-1" onClick={() => setIsShopOpen(true)} disabled={isOffline}>
            <ShoppingCart />
            <span>
              Пазарувай<span className="max-sm:sr-only"> за седмицата</span>
            </span>
          </Button>
          {mealPlans && mealPlans.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Още действия">
                  <MoreHorizontal className="h-5 w-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => (isOffline ? sayOffline() : setShowClearConfirmDialog(true))}
                >
                  <Trash2 className="h-4 w-4" />
                  Изчисти плана
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {mealPlans && (
        <OfflineNotice className="mb-4">
          Това е планът, както е бил последно. За промени трябва интернет, а{" "}
          <Link href="/shopping-list" className="font-medium underline underline-offset-4">
            списъкът за пазаруване
          </Link>{" "}
          работи и без.
        </OfflineNotice>
      )}

      {mealPlans === undefined && isOffline ? (
        <NoConnection>
          Планът се отваря само с интернет. <Link href="/shopping-list">Списъкът за пазаруване</Link> работи и без.
        </NoConnection>
      ) : mealPlans === undefined ? (
        <div className="space-y-2">
          {[...Array(7)].map((_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={collisionDetection}
          modifiers={MODIFIERS}
          autoScroll={AUTO_SCROLL}
          onDragMove={ignoreClickAfterMove}
          onDragEnd={handleDragEnd}
          accessibility={DRAG_ACCESSIBILITY}
        >
          {isDesktop ? (
            <div className="rounded-lg border">
              <table className="w-full table-fixed border-collapse">
                <caption className="sr-only">Ястията, планирани за седмицата</caption>
                <thead className="border-b bg-muted/40 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th scope="col" className="w-32 px-3 py-2">
                      <span className="sr-only">Ден</span>
                    </th>
                    {MEAL_TYPES.map((type) => (
                      <th key={type} scope="col" className="px-3 py-2 font-semibold">
                        {mealTypeLabel(type)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {WEEK_DAYS.map((day) => (
                    <tr key={day} className="border-b last:border-b-0">
                      <th
                        scope="row"
                        className={cn(
                          "px-3 py-3 text-left align-top text-sm font-semibold",
                          day === today && "text-primary"
                        )}
                      >
                        {dayLabel(day)}
                        {day === today && (
                          <span className="block text-xs font-normal text-muted-foreground">
                            <span className="sr-only">, </span>
                            Днес
                          </span>
                        )}
                      </th>
                      {MEAL_TYPES.map((type) => (
                        <td key={type} className="border-l p-1 align-top">
                          <MealSlot
                            day={day}
                            mealType={type}
                            meals={mealsFor(day, type)}
                            onAdd={() => openAdd(day, type)}
                            onRemove={handleRemove}
                            onMove={handleMove}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex gap-1 rounded-lg bg-muted/50 p-1 max-[379px]:gap-0">
                {WEEK_DAYS.map((day) => (
                  <DayTab
                    key={day}
                    day={day}
                    isSelected={day === mobileDay}
                    isToday={day === today}
                    hasMeals={mealsFor(day).length > 0}
                    onSelect={() => setMobileDay(day)}
                  />
                ))}
              </div>
              <h2 className="text-lg font-semibold">
                {dayLabel(mobileDay)}
                {mobileDay === today && (
                  <span className="ml-2 text-sm font-normal text-muted-foreground">
                    Днес
                  </span>
                )}
              </h2>
              <div className="space-y-3">
                {MEAL_TYPES.map((type) => (
                  <MealSlot
                    key={type}
                    day={mobileDay}
                    mealType={type}
                    meals={mealsFor(mobileDay, type)}
                    onAdd={() => openAdd(mobileDay, type)}
                    onRemove={handleRemove}
                    onMove={handleMove}
                    showLabel
                  />
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Съвет: за да преместиш ястие, задръж го и го влачи върху друг ден или ползвай менюто му ⋯.
              </p>
            </div>
          )}
        </DndContext>
      )}

      <MealSelector
        isOpen={isAddDialogOpen}
        onClose={() => setIsAddDialogOpen(false)}
        onSelect={handleAddMeal}
        currentDate={selectedDate}
        currentMealType={selectedMealType}
      />

      <ShopWeekSheet isOpen={isShopOpen} onClose={() => setIsShopOpen(false)} />

      <AlertDialog
        open={showClearConfirmDialog}
        onOpenChange={setShowClearConfirmDialog}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Да изчистя ли плана?</AlertDialogTitle>
            <AlertDialogDescription>
              Всички ястия от плана за седмицата ще се махнат. Не може да се върне.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleClearAll}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Изчисти
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={showAutoGenerateConfirm}
        onOpenChange={setShowAutoGenerateConfirm}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Да напълня ли седмицата?</AlertDialogTitle>
            <AlertDialogDescription>
              AI ще попълни празните места с разнообразни рецепти от твоите и от публичните. Продължаваме ли?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isGenerating}>Отказ</AlertDialogCancel>
            <AlertDialogAction onClick={confirmAutoGenerate} disabled={isGenerating}>
              Напълни
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </div>
  );
}
