"use client";

// Amount and unit pickers, shared by the recipe page and cook mode. The pills
// look small but every button is at least 44px, for floury fingers.
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { MAX_PEOPLE, peopleFor, peopleLabel, SCALES } from "@/lib/portions";
import type { UnitSystem } from "@/lib/quantities";

const focusRing = "outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div className={cn("inline-flex h-11 rounded-full bg-muted px-1", className)} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className="group flex min-w-11 items-center justify-center outline-none"
        >
          <span
            className={cn(
              "flex h-8 w-full items-center justify-center whitespace-nowrap rounded-full px-3 text-sm font-medium text-muted-foreground transition-colors group-hover:text-foreground group-focus-visible:ring-[3px] group-focus-visible:ring-ring/50",
              value === o.value && "bg-background text-foreground shadow-sm"
            )}
          >
            {o.label}
          </span>
        </button>
      ))}
    </div>
  );
}

/** "За 4 души" with − and +, or ½× to 3× when the recipe doesn't say how many it feeds. */
export function PortionControl({
  servings,
  scale,
  onChange,
  className,
}: {
  servings: number | undefined;
  scale: number;
  onChange: (scale: number) => void;
  className?: string;
}) {
  if (!servings) {
    return <Segmented label="Количества" options={SCALES} value={scale} onChange={onChange} className={className} />;
  }
  const people = peopleFor(servings, scale);
  const button = cn(
    "grid size-11 place-items-center rounded-full text-foreground transition-colors hover:bg-foreground/10 disabled:opacity-35",
    focusRing
  );
  return (
    <div role="group" aria-label="За колко души" className={cn("inline-flex h-11 items-center rounded-full bg-muted", className)}>
      <button
        type="button"
        className={button}
        aria-label="С един човек по-малко"
        disabled={people <= 1}
        onClick={() => onChange((people - 1) / servings)}
      >
        <Minus className="size-4" />
      </button>
      <span className="min-w-22 whitespace-nowrap text-center text-sm font-medium tabular-nums" aria-live="polite">
        За {peopleLabel(people)}
      </span>
      <button
        type="button"
        className={button}
        aria-label="С един човек повече"
        disabled={people >= MAX_PEOPLE}
        onClick={() => onChange((people + 1) / servings)}
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}

const UNIT_SYSTEMS: { value: UnitSystem; label: string }[] = [
  { value: "original", label: "Както е писано" },
  { value: "metric", label: "Метрични" },
];

export function UnitsControl(props: {
  value: UnitSystem;
  onChange: (value: UnitSystem) => void;
  className?: string;
}) {
  return <Segmented label="Мерки" options={UNIT_SYSTEMS} {...props} />;
}
