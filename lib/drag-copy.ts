// What a screen reader says while something is moved with the keyboard.
// dnd-kit's own words are English and read out ids.
import type { Active, Announcements, Over, ScreenReaderInstructions } from "@dnd-kit/core";

/** `aria-roledescription` of what can be moved */
export const DRAG_ROLE = "може да се мести";

/**
 * For `DndContext`'s `accessibility`.
 *
 * - `nameOf`: what is moved, e.g. „Мусака“
 * - `placeOf`: where it would go now, e.g. „петък, вечеря“
 */
export function dragAccessibility(
  nameOf: (active: Active) => string,
  placeOf: (over: Over) => string
): { announcements: Announcements; screenReaderInstructions: ScreenReaderInstructions } {
  const at = (over: Over | null) => (over ? placeOf(over) : "тук не може да се пусне");
  return {
    announcements: {
      onDragStart: ({ active }) => `Държиш „${nameOf(active)}“.`,
      onDragOver: ({ over }) => `${upperFirst(at(over))}.`,
      onDragEnd: ({ active, over }) =>
        over ? `Пусна „${nameOf(active)}“: ${placeOf(over)}.` : `„${nameOf(active)}“ остана, където беше.`,
      onDragCancel: ({ active }) => `Отказано. „${nameOf(active)}“ остана, където беше.`,
    },
    screenReaderInstructions: {
      draggable:
        "За да преместиш, натисни интервал или Enter. Мести със стрелките и пусни с интервал или Enter. С Escape се отказваш.",
    },
  };
}

const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
