import type { Active, Over } from "@dnd-kit/core";
import { expect, test } from "vitest";
import { dragAccessibility } from "./drag-copy";

test("moving with the keyboard is told in Bulgarian and without ids", () => {
  const active = { id: "j57abc", data: { current: { title: "Мусака" } } } as unknown as Active;
  const over = { id: "Friday:dinner" } as unknown as Over;
  const { announcements, screenReaderInstructions } = dragAccessibility(
    ({ data }) => data.current?.title,
    () => "петък, вечеря"
  );
  const said = [
    announcements.onDragStart({ active }),
    announcements.onDragOver({ active, over }),
    announcements.onDragOver({ active, over: null }),
    announcements.onDragEnd({ active, over }),
    announcements.onDragEnd({ active, over: null }),
    announcements.onDragCancel({ active, over }),
    screenReaderInstructions.draggable,
  ];
  expect(said.slice(0, 4)).toEqual([
    "Държиш „Мусака“.",
    "„Мусака“: петък, вечеря.",
    "„Мусака“: тук не може да се пусне.",
    "Пусна „Мусака“: петък, вечеря.",
  ]);
  for (const words of said) expect(words).not.toMatch(/j57|Friday|dinner|draggable/);
});
