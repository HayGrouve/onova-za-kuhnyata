"use client";

import { once } from "@/hooks/use-single-flight";
import { logFailure, useOnlineAction, useOnlineMutation } from "@/hooks/use-online";
import { useShoppingList } from "@/hooks/use-shopping-list";
import { NoticeLine } from "@/components/offline/OfflineNotice";
import { ConvexError } from "convex/values";
import { api } from "../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  CloudOff,
  CloudUpload,
  Trash2,
  Plus,
  Eraser,
  ShoppingBasket,
  Sparkles,
  Loader2,
  MoreHorizontal,
  Share2,
} from "lucide-react";
import { useState, useMemo, useEffect } from "react";
import { toast } from "sonner";
import { cn, pluralize } from "@/lib/utils";
import { errorText } from "@/lib/error-text";
import { aisleLabel } from "@/lib/labels";
import type { ListItem } from "@/lib/offline-list";
import { listText, shareOrCopy } from "@/lib/share";
import { mergeLines, type MergedLine } from "@/lib/shopping-lines";

type Section = { id: string; title: string; lines: MergedLine<ListItem>[] };

/** The list in sections, each product summed into one line. */
function toSections(items: ListItem[], groupBy: "category" | "recipe"): Section[] {
  const position = new Map(items.map((item, index) => [item.key, index]));
  const merge = (some: ListItem[]) =>
    [
      ...mergeLines(some.filter((item) => !item.isChecked)),
      ...mergeLines(some.filter((item) => item.isChecked)),
    ].sort((a, b) => position.get(a.rows[0].key)! - position.get(b.rows[0].key)!);

  const sections = new Map<string, Section>();
  const put = (id: string, title: string, lines: MergedLine<ListItem>[]) => {
    const section = sections.get(id) ?? { id, title, lines: [] };
    section.lines.push(...lines);
    sections.set(id, section);
  };

  if (groupBy === "recipe") {
    for (const id of new Set(items.map((item) => item.recipeId ?? OWN))) {
      const some = items.filter((item) => (item.recipeId ?? OWN) === id);
      put(id, some[0].recipeTitle ?? "Други продукти", merge(some));
    }
    return [...sections.values()].sort(
      (a, b) => Number(b.id === OWN) - Number(a.id === OWN) || a.title.localeCompare(b.title, "bg")
    );
  }
  for (const line of merge(items)) {
    // The same product can have rows with and without an aisle
    const aisle = line.rows.find((item) => item.category !== "Other")?.category ?? "Other";
    put(aisle, aisleLabel(aisle), [line]);
  }
  return [...sections.values()].sort(
    (a, b) => Number(a.id === "Other") - Number(b.id === "Other") || a.title.localeCompare(b.title, "bg")
  );
}
const OWN = "own";

export default function ShoppingListPage() {
  const { items, isOffline, waitingCount, add, setChecked, remove } = useShoppingList();
  const organizeShoppingList = useOnlineAction(api.ai.organizeShoppingList);
  const restoreShoppingListItems = useOnlineMutation(api.ai.restoreShoppingListItems);

  const [newItem, setNewItem] = useState("");
  const [groupBy, setGroupBy] = useState<"category" | "recipe">("category");
  const [isOrganizing, setIsOrganizing] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [showClearAllDialog, setShowClearAllDialog] = useState(false);

  // Handle cooldown timer
  useEffect(() => {
    if (cooldown > 0) {
      const timer = setTimeout(() => setCooldown(cooldown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [cooldown]);

  const handleOrganize = async () => {
    if (!items || items.length === 0) return;

    setIsOrganizing(true);

    try {
      const { sorted, unsorted, originals } = await organizeShoppingList({});
      setCooldown(30);
      if (sorted === 0 && unsorted === 0) {
        toast.info("За останалите продукти няма подходящ щанд.");
        return;
      }
      toast.success(
        sorted > 0 ? `Подредих ${pluralize(sorted, "продукт", "продукта")} по щандове` : "Подредено по щандове",
        {
          description:
            unsorted > 0
              ? `За още ${pluralize(unsorted, "продукт", "продукта")} AI не отговори. Опитай пак след малко.`
              : undefined,
          action:
            originals.length > 0
              ? {
                  label: "Отмени",
                  onClick: once(() =>
                    restoreShoppingListItems({ items: originals }).catch((error) =>
                      toast.error("Не успях да върна щандовете", { description: errorText(error) })
                    )
                  ),
                }
              : undefined,
        }
      );
    } catch (error: unknown) {
      logFailure("Failed to organize:", error);
      const reason =
        error instanceof ConvexError && typeof error.data === "string" ? error.data : null;
      toast.error("Не успях да подредя списъка", {
        description: reason ?? "Опитай пак след минута. Списъкът ти не е променен.",
      });
    } finally {
      setIsOrganizing(false);
    }
  };

  // Load preference from local storage
  useEffect(() => {
    const saved = localStorage.getItem("shoppingListGroupBy");
    if (
      saved &&
      saved !== groupBy &&
      (saved === "category" || saved === "recipe")
    ) {
      // Use setTimeout to avoid synchronous state update warning
      const timer = setTimeout(() => setGroupBy(saved), 0);
      return () => clearTimeout(timer);
    }
  }, [groupBy]);

  const handleSetGroupBy = (value: "category" | "recipe") => {
    setGroupBy(value);
    localStorage.setItem("shoppingListGroupBy", value);
  };

  const removeWithUndo = (doomed: ListItem[], message: string) => {
    remove(doomed.map((item) => item.ref));
    toast.success(message, {
      action: {
        label: "Отмени",
        // Undo adds the items again, so a double click must not run it twice
        onClick: once(() =>
          add(
            doomed.map(({ ingredient, isChecked, category, recipeId, recipeTitle, planDate }) => ({
              ingredient,
              isChecked,
              category,
              recipeId,
              recipeTitle,
              planDate,
            }))
          )
        ),
      },
    });
  };

  const handleClearChecked = () => {
    const checked = (items ?? []).filter((item) => item.isChecked);
    const count = mergeLines(checked).length;
    if (count) removeWithUndo(checked, `Махнах ${pluralize(count, "отметнат продукт", "отметнати продукта")}`);
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    const ingredient = newItem.trim();
    if (!ingredient) return;
    setNewItem("");
    add([{ ingredient }]);
  };

  const sections = useMemo(() => toSections(items ?? [], groupBy), [items, groupBy]);

  const handleShare = async (text: string) => {
    const result = await shareOrCopy({ title: "Списък за пазаруване", text }, text);
    if (result === "copied") toast.success("Списъкът е копиран");
    if (result === "failed") toast.error("Не успях да копирам списъка", { description: "Опитай пак." });
  };

  if (items === undefined) {
    return (
      <div className="container mx-auto p-4 max-w-2xl space-y-4">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-10 w-full" />
        {[...Array(5)].map((_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  }

  if (items === null) {
    return (
      <div className="container mx-auto max-w-md px-4 py-24 text-center">
        <CloudOff className="mx-auto size-10 text-muted-foreground" aria-hidden />
        <h1 className="mt-4 font-display text-2xl font-bold">Няма връзка</h1>
        <p className="mt-2 text-muted-foreground">
          Списъкът ти още не е запазен на това устройство. Отвори го веднъж с интернет и после ще работи и без.
        </p>
      </div>
    );
  }

  const hasChecked = items.some((i) => i.isChecked);
  const textToShare = listText(sections);
  const hasUnsorted = items.some((i) => i.category === "Other" && !i.isChecked);

  return (
    <div className="container mx-auto max-w-2xl px-4 pb-16 pt-6 md:pt-10">

      <div className="flex items-center justify-between gap-2 mb-4">
        <h1 className="font-display text-3xl font-bold tracking-tight md:text-4xl">Списък за пазаруване</h1>
        {items.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Още действия">
                <MoreHorizontal className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={!textToShare} onSelect={() => void handleShare(textToShare)}>
                <Share2 className="h-4 w-4" />
                Сподели
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!hasChecked}
                onSelect={handleClearChecked}
              >
                <Eraser className="h-4 w-4" />
                Махни отметнатите
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => setShowClearAllDialog(true)}
              >
                <Trash2 className="h-4 w-4" />
                Изтрий всички
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Always there, so screen readers hear it appear */}
      <div role="status" className={cn((isOffline || waitingCount > 0) && "mb-4")}>
        {(isOffline || waitingCount > 0) && (
          <NoticeLine>
            {isOffline && "Няма връзка, но списъкът работи. "}
            {waitingCount > 0 &&
              (waitingCount === 1
                ? "1 промяна чака да се изпрати."
                : `${waitingCount} промени чакат да се изпратят.`)}
          </NoticeLine>
        )}
      </div>

      <form onSubmit={handleAddItem} className="flex gap-2 mb-4">
        <Input
          name="item"
          autoComplete="off"
          aria-label="Добави продукт"
          maxLength={300}
          value={newItem}
          onChange={(e) => setNewItem(e.target.value)}
          placeholder="Добави продукт, напр. мляко…"
        />
        <Button type="submit" size="icon" aria-label="Добави">
          <Plus className="w-4 h-4" />
        </Button>
      </form>

      {items.length === 0 ? (
        <div className="text-center text-muted-foreground py-16 flex flex-col items-center gap-3">
          <ShoppingBasket className="h-12 w-12 opacity-50" />
          <p>Списъкът ти за пазаруване е празен.</p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex gap-1 bg-muted p-1 rounded-md text-sm">
              {(["category", "recipe"] as const).map((value) => (
                <Button
                  key={value}
                  variant="ghost"
                  size="sm"
                  onClick={() => handleSetGroupBy(value)}
                  aria-pressed={groupBy === value}
                  className={cn(
                    "h-7 max-[379px]:px-2.5",
                    groupBy === value &&
                      "bg-background shadow-sm hover:bg-background"
                  )}
                >
                  {value === "category" ? "По щандове" : "По рецепти"}
                </Button>
              ))}
            </div>
            {groupBy === "category" && (hasUnsorted || isOrganizing) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleOrganize}
                disabled={isOrganizing || cooldown > 0 || isOffline}
                className="text-primary"
                title="AI намира щанд за продуктите в „Други“"
              >
                {isOrganizing ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Sparkles />
                )}
                {/* The row has room for one word on the narrowest phones */}
                {isOrganizing ? (
                  <span className="max-[379px]:sr-only">Подреждам…</span>
                ) : cooldown > 0 ? (
                  <span>
                    <span className="max-[379px]:sr-only">Изчакай</span> {cooldown} с
                  </span>
                ) : (
                  "Подреди"
                )}
              </Button>
            )}
          </div>

          <div className="space-y-6">
            {sections.map((section) => (
              <section key={section.id}>
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                  {section.title}
                </h2>
                <ul className="divide-y">
                  {section.lines.map(({ text, rows }) => {
                    const { key, isChecked } = rows[0];
                    const isWaiting = waitingCount > 0 && rows.some((item) => item.isPending);
                    return (
                      <li key={`${key}:${isChecked}`} className="group flex min-h-11 items-center gap-3">
                        <Checkbox
                          checked={isChecked}
                          onCheckedChange={(checked) => setChecked(rows.map((item) => item.ref), checked === true)}
                          id={key}
                          className="size-6 rounded-[6px] [&_svg]:size-4.5"
                        />
                        <label
                          htmlFor={key}
                          className={cn(
                            "min-w-0 flex-1 cursor-pointer py-2.5 [overflow-wrap:anywhere]",
                            isChecked && "line-through text-muted-foreground"
                          )}
                        >
                          {text}
                        </label>
                        {isWaiting && (
                          <span title="Чака връзка" className="text-muted-foreground">
                            <CloudUpload className="size-4" aria-hidden />
                            <span className="sr-only">Чака връзка</span>
                          </span>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          className="-mr-2 size-11 text-muted-foreground hover:text-destructive mouse:opacity-0 mouse:group-hover:opacity-100 focus-visible:opacity-100"
                          onClick={() => removeWithUndo(rows, `Махнах ${text}`)}
                          aria-label={`Махни ${text}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}

      <AlertDialog open={showClearAllDialog} onOpenChange={setShowClearAllDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Да изтрия ли всички продукти?</AlertDialogTitle>
            <AlertDialogDescription>
              Всички продукти от списъка за пазаруване ще се изтрият завинаги.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => remove(items.map((item) => item.ref))}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Изтрий всички
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
