"use client";

// Ingredients or steps as rows: Enter adds one, pasting several lines fills
// several, and the handle reorders. Used by the recipe form and import review.
import { useId, useRef } from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { DRAG_ROLE, dragAccessibility } from "@/lib/drag-copy";
import { cn } from "@/lib/utils";
import { pasteIntoRow, splitLines } from "@/lib/recipe-lines";

export type Row = { id: number; value: string };

let nextRowId = 1;
export const newRow = (value = ""): Row => ({ id: nextRowId++, value });
export const toRows = (lines: string[]): Row[] => (lines.length ? lines.map((line) => newRow(line)) : [newRow()]);

export type ListKind = "ingredients" | "steps";

const COPY = {
  ingredients: {
    item: "Съставка",
    add: "Добави съставка",
    placeholder: "напр. 200 г спагети…",
    hint: "Enter добавя ред. Постави цял списък и всеки ред става отделна съставка.",
  },
  steps: {
    item: "Стъпка",
    add: "Добави стъпка",
    placeholder: "напр. Свари спагетите в подсолена вода…",
    hint: "Enter добавя ред. Постави целия текст и всеки ред става отделна стъпка.",
  },
};

export function ListEditor({
  kind,
  rows,
  onRowsChange,
  onBlur,
  errorId,
  rowErrors = [],
}: {
  kind: ListKind;
  rows: Row[];
  onRowsChange: (rows: Row[]) => void;
  onBlur?: () => void;
  /** Set when the whole list is invalid; links each row to the error message. */
  errorId?: string;
  /** Message under a single row, by position. */
  rowErrors?: (string | undefined)[];
}) {
  const copy = COPY[kind];
  // Stable id so dnd-kit's aria ids match between server and client render
  const dndId = useId();
  const refs = useRef(new Map<number, HTMLTextAreaElement>());
  const focus = (id: number) => requestAnimationFrame(() => refs.current.get(id)?.focus());

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const at = (id: unknown) => rows.findIndex((r) => r.id === id);
    onRowsChange(arrayMove(rows, at(active.id), at(over.id)));
  };

  const position = (id: unknown) => rows.findIndex((r) => r.id === id) + 1;
  const accessibility = dragAccessibility(
    ({ id }) => rows.find((r) => r.id === id)?.value.trim() || `${copy.item.toLowerCase()} ${position(id)}`,
    ({ id }) => `място ${position(id)} от ${rows.length}`
  );

  const insertAfter = (index: number) => {
    const added = newRow();
    onRowsChange([...rows.slice(0, index + 1), added, ...rows.slice(index + 1)]);
    focus(added.id);
  };

  const remove = (index: number) => {
    const next = rows.filter((_, i) => i !== index);
    onRowsChange(next.length ? next : [newRow()]);
  };

  const onKeyDown = (e: React.KeyboardEvent, index: number, row: Row) => {
    // Enter also picks a suggestion on some keyboards; that isn't a new row
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      insertAfter(index);
    } else if (e.key === "Backspace" && row.value === "" && rows.length > 1) {
      e.preventDefault();
      remove(index);
      focus(rows[index > 0 ? index - 1 : 1].id);
    }
  };

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>, index: number, row: Row) => {
    const lines = splitLines(e.clipboardData.getData("text"));
    if (lines.length < 2) return;
    e.preventDefault();
    const { selectionStart: start, selectionEnd: end } = e.currentTarget;
    const [first, ...rest] = pasteIntoRow(row.value, lines, { start, end });
    const added = rest.map((value) => newRow(value));
    onRowsChange([...rows.slice(0, index), { ...row, value: first }, ...added, ...rows.slice(index + 1)]);
    focus(added[added.length - 1].id);
  };

  return (
    <div className="space-y-2">
      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={onDragEnd}
        accessibility={accessibility}
      >
        <SortableContext items={rows} strategy={verticalListSortingStrategy}>
          {rows.map((row, index) => {
            const error = rowErrors[index];
            const rowErrorId = `${dndId}-row-${row.id}`;
            return (
              <SortableRow key={row.id} id={row.id} handleLabel={`Премести ${copy.item.toLowerCase()} ${index + 1}`}>
                <span className="mt-2.5 w-6 shrink-0 text-right text-sm font-medium touch:mt-3 tabular-nums text-muted-foreground">
                  {index + 1}.
                </span>
                <div className="min-w-0 flex-1">
                  <Textarea
                    ref={(el) => {
                      if (el) refs.current.set(row.id, el);
                      else refs.current.delete(row.id);
                    }}
                    rows={1}
                    value={row.value}
                    placeholder={copy.placeholder}
                    aria-label={`${copy.item} ${index + 1}`}
                    aria-invalid={error || errorId ? true : undefined}
                    aria-describedby={error ? rowErrorId : errorId}
                    onChange={(e) =>
                      onRowsChange(rows.map((r) => (r.id === row.id ? { ...r, value: e.target.value } : r)))
                    }
                    onBlur={onBlur}
                    onKeyDown={(e) => onKeyDown(e, index, row)}
                    onPaste={(e) => onPaste(e, index, row)}
                    className="min-h-10 resize-none touch:min-h-11"
                  />
                  {error && (
                    <p id={rowErrorId} className="mt-1 text-sm text-destructive">
                      {error}
                    </p>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Махни ${copy.item.toLowerCase()} ${index + 1}`}
                  className="shrink-0 text-muted-foreground hover:text-destructive touch:-mr-3"
                  onClick={() => remove(index)}
                >
                  <Trash2 />
                </Button>
              </SortableRow>
            );
          })}
        </SortableContext>
      </DndContext>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-11 w-full border border-dashed text-muted-foreground"
        onClick={() => insertAfter(rows.length - 1)}
      >
        <Plus /> {copy.add}
      </Button>
      <p className="text-xs text-muted-foreground">{copy.hint}</p>
    </div>
  );
}

function SortableRow({
  id,
  handleLabel,
  children,
}: {
  id: number;
  handleLabel: string;
  children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    attributes: { roleDescription: DRAG_ROLE },
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("relative flex items-start gap-1.5", isDragging && "z-10 select-none opacity-50")}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={handleLabel}
        className="mt-2 grid shrink-0 cursor-grab touch-none place-items-center rounded p-1 touch:relative touch:z-[1] touch:-mx-3.5 touch:mt-0 touch:size-11 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 active:cursor-grabbing"
      >
        <GripVertical className="size-4" />
      </button>
      {children}
    </div>
  );
}
