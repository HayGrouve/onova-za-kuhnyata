"use client";

// "Сложи в плана" for a recipe page: pick a day and a meal, done. Needs only
// the recipe; signed-out visitors go to sign-in and come back.
import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useConvexAuth, useQuery } from "convex/react";
import { CalendarPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useIsOffline, useOnlineMutation } from "@/hooks/use-online";
import { once, useSingleFlight } from "@/hooks/use-single-flight";
import { errorText } from "@/lib/error-text";
import { dayLabel, mealTypeLabel } from "@/lib/labels";
import { plannedLabel, type PlannedAmount } from "@/lib/portions";
import { isoDate, weekdayOf, WEEK_DAYS } from "@/lib/shopping-lines";
import { cn } from "@/lib/utils";
import { OfflineNotice } from "@/components/offline/OfflineNotice";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const MEALS = ["breakfast", "lunch", "dinner"] as const;

type Props = {
  recipeId: Id<"recipes">;
  /** The recipe's title, for the dialog and the message */
  title: string;
  /** How much was chosen on the page; the week is shopped for and cooked with that */
  amount?: PlannedAmount;
} & Pick<React.ComponentProps<typeof Button>, "variant" | "size" | "className">;

export function PlanRecipeButton({ recipeId, title, amount = {}, ...button }: Props) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);

  const face = (
    <>
      <CalendarPlus /> <span className="sr-only">Сложи</span> В плана
    </>
  );
  if (!isAuthenticated && !isLoading) {
    return (
      <Button asChild variant="outline" {...button}>
        <Link href={`/sign-in?redirect_url=${encodeURIComponent(pathname)}`}>{face}</Link>
      </Button>
    );
  }
  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" {...button} disabled={isLoading}>
          {face}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <PickSlot recipeId={recipeId} title={title} amount={amount} onDone={() => setIsOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** Breakfast in the morning, dinner from the afternoon on. */
function nextMeal(hour: number): (typeof MEALS)[number] {
  return hour < 10 ? "breakfast" : hour < 14 ? "lunch" : "dinner";
}

function PickSlot({
  recipeId,
  title,
  amount,
  onDone,
}: Required<Pick<Props, "recipeId" | "title" | "amount">> & { onDone: () => void }) {
  // 1× goes without saying
  const label = amount.scale === 1 ? null : plannedLabel(amount);
  const what = label ? `${title}, ${label}` : title;
  const isOffline = useIsOffline();
  const plan = useQuery(api.mealPlans.getWeek, {});
  const addMeal = useOnlineMutation(api.mealPlans.add);
  const removeMeal = useOnlineMutation(api.mealPlans.remove);

  // Today first, then the days ahead
  const [days] = useState(() => {
    const today = weekdayOf(isoDate(new Date()));
    return [...WEEK_DAYS.slice(today), ...WEEK_DAYS.slice(0, today)];
  });
  const [day, setDay] = useState<string>(days[0]);
  const [meal, setMeal] = useState<string>(() => nextMeal(new Date().getHours()));

  const there = plan?.filter((entry) => entry.date === day && entry.mealType === meal) ?? [];

  const [submit, isSaving] = useSingleFlight(async () => {
    try {
      const id = await addMeal({ date: day, mealType: meal, recipeId, ...amount });
      onDone();
      toast.success(`В плана: ${dayLabel(day).toLowerCase()}, ${mealTypeLabel(meal).toLowerCase()}`, {
        description: what,
        action: {
          label: "Отмени",
          onClick: once(() => 
            removeMeal({ id }).catch((error) =>
              toast.error("Не успях да го махна от плана", { description: errorText(error) })
            )
          ),
        },
      });
    } catch (error) {
      toast.error("Не успях да сложа рецептата в плана", {
        description: errorText(error),
      });
    }
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle>Сложи в плана</DialogTitle>
        <DialogDescription className="[overflow-wrap:anywhere]">{what}</DialogDescription>
      </DialogHeader>
      <Choice
        legend="Ден"
        className="grid-cols-2 sm:grid-cols-4"
        value={day}
        onChange={setDay}
        options={days.map((value, i) => ({ value, label: i === 0 ? "Днес" : dayLabel(value) }))}
      />
      <Choice
        legend="Хранене"
        className="grid-cols-3"
        value={meal}
        onChange={setMeal}
        options={MEALS.map((value) => ({ value, label: mealTypeLabel(value) }))}
      />
      <p className="min-h-5 text-sm text-muted-foreground" role="status">
        {there.length > 0 &&
          `Там вече има: ${there.map((entry) => entry.recipeTitle ?? "недостъпна рецепта").join(", ")}.`}
      </p>
      <OfflineNotice>Ще я сложиш в плана, щом се върне.</OfflineNotice>
      <DialogFooter>
        <Button size="lg" onClick={() => void submit()} disabled={isSaving || isOffline}>
          {isSaving && <Loader2 className="animate-spin" />}
          Сложи
        </Button>
      </DialogFooter>
    </>
  );
}

function Choice({
  legend,
  options,
  value,
  onChange,
  className,
}: {
  legend: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  className: string;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className={cn("grid gap-2", className)}>
        {options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-2 text-sm font-medium transition-colors hover:bg-accent has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
          >
            <input
              type="radio"
              name={legend}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
