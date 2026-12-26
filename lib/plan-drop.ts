// Where a planned meal lands when it's dropped in the weekly plan.
import { dayLabel, mealTypeLabel } from "./labels";

/** A place in the plan; `mealType` as stored, e.g. "dinner" */
export type PlanSlot = { date: string; mealType: string };

/**
 * `overId` is "Friday:Dinner" for a place in the plan, or "tab:Friday" for a
 * day on phones, where the meal keeps its type. Null when it's already there.
 */
export function dropSlot(overId: string, from: PlanSlot): PlanSlot | null {
  const [first, second] = overId.split(":");
  const to =
    first === "tab"
      ? { date: second, mealType: from.mealType }
      : { date: first, mealType: second.toLowerCase() };
  return to.date === from.date && to.mealType === from.mealType ? null : to;
}

/** "петък, вечеря" */
export function slotLabel({ date, mealType }: PlanSlot) {
  return `${dayLabel(date)}, ${mealTypeLabel(mealType)}`.toLowerCase();
}
