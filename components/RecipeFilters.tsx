"use client";

import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { ChevronDown, Search, X } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Authenticated } from "convex/react";
import { MAX_TIME_ANY } from "@/lib/home-filters";
import { DIFFICULTIES, difficultyLabel, tagLabel } from "@/lib/labels";

export interface RecipeFiltersProps {
  difficulty: string;
  setDifficulty: (val: string) => void;
  maxTime: number;
  setMaxTime: (val: number) => void;
  favoritesOnly: boolean;
  setFavoritesOnly: (val: boolean) => void;
  myRecipesOnly: boolean;
  setMyRecipesOnly: (val: boolean) => void;
  selectedTags: string[];
  setSelectedTags: (val: string[]) => void;
  allTags: string[];
}

export function RecipeFilters({
  difficulty,
  setDifficulty,
  maxTime,
  setMaxTime,
  favoritesOnly,
  setFavoritesOnly,
  myRecipesOnly,
  setMyRecipesOnly,
  selectedTags,
  setSelectedTags,
  allTags,
}: RecipeFiltersProps) {
  const [tagSearch, setTagSearch] = useState("");

  // Tells whether there's more to scroll to
  const [atEnd, setAtEnd] = useState(true);
  const endRef = useCallback((end: HTMLDivElement | null) => {
    if (!end) return;
    const observer = new IntersectionObserver(([entry]) => setAtEnd(entry.isIntersecting), {
      root: end.parentElement,
    });
    observer.observe(end);
    return () => observer.disconnect();
  }, []);

  const query = tagSearch.toLowerCase();
  const filteredTags = allTags.filter(
    (tag) => tagLabel(tag).toLowerCase().includes(query) || tag.toLowerCase().includes(query)
  );

  const toggleTag = (tag: string) => {
    if (selectedTags.includes(tag)) {
      setSelectedTags(selectedTags.filter((t) => t !== tag));
    } else {
      setSelectedTags([...selectedTags, tag]);
    }
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div className="h-full space-y-5 overflow-y-auto overscroll-contain p-4">
        <div className="space-y-2">
          <Label htmlFor="filter-difficulty">Трудност</Label>
          <Select value={difficulty} onValueChange={setDifficulty}>
            <SelectTrigger id="filter-difficulty" className="w-full">
              <SelectValue placeholder="Всякаква" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Всякаква</SelectItem>
              {DIFFICULTIES.map((value) => (
                <SelectItem key={value} value={value}>
                  {difficultyLabel(value)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <MaxTime value={maxTime} onChange={setMaxTime} />

        <Authenticated>
          <div>
            <Label className="min-h-11 cursor-pointer justify-between">
              Само любими
              <Switch checked={favoritesOnly} onCheckedChange={setFavoritesOnly} />
            </Label>
            <Label className="min-h-11 cursor-pointer justify-between">
              Само моите
              <Switch checked={myRecipesOnly} onCheckedChange={setMyRecipesOnly} />
            </Label>
          </div>
        </Authenticated>

        {allTags.length > 0 && (
          <fieldset>
            <legend className="text-sm font-medium leading-none">Етикети</legend>
            <div className="relative mt-3">
              <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground" />
              <Input
                placeholder="Търси етикет…"
                aria-label="Търси етикет"
                autoComplete="off"
                className="h-11 pl-9 pr-11"
                value={tagSearch}
                onChange={(e) => setTagSearch(e.target.value)}
              />
              {tagSearch && (
                <button
                  type="button"
                  onClick={() => setTagSearch("")}
                  className="absolute right-0 top-0 grid size-11 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  aria-label="Изчисти търсенето на етикет"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
            {filteredTags.length === 0 ? (
              <p className="py-3 text-sm text-muted-foreground">Няма такъв етикет.</p>
            ) : (
              <div className="mt-2 grid grid-cols-2 gap-x-3">
                {filteredTags.map((tag) => (
                  <Label key={tag} className="min-h-11 cursor-pointer font-normal">
                    <Checkbox checked={selectedTags.includes(tag)} onCheckedChange={() => toggleTag(tag)} />
                    {tagLabel(tag)}
                  </Label>
                ))}
              </div>
            )}
          </fieldset>
        )}
        {/* Seen only at the end of the list */}
        <div ref={endRef} className="h-px" />
      </div>
      {!atEnd && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 flex h-16 items-end justify-center bg-gradient-to-t from-background to-transparent pb-1.5"
        >
          <span className="grid size-7 place-items-center rounded-full border bg-background shadow-sm">
            <ChevronDown className="size-4" />
          </span>
        </div>
      )}
    </div>
  );
}

/** Moves freely; the recipes are looked for once, when it comes to rest. */
function MaxTime({ value, onChange }: { value: number; onChange: (val: number) => void }) {
  const [time, setTime] = useState(value);
  const [movedBy, setMovedBy] = useState<"pointer" | "keys" | null>(null);

  // Changed from outside, e.g. by "Нулирай"
  const [seenValue, setSeenValue] = useState(value);
  if (value !== seenValue) {
    setSeenValue(value);
    setTime(value);
  }

  const settle = useEffectEvent(() => {
    if (time !== value) onChange(time);
  });
  useEffect(() => {
    // Until it's let go
    if (movedBy === "pointer") return;
    // The arrow keys come one step at a time
    const timer = setTimeout(settle, movedBy === "keys" ? 300 : 0);
    return () => clearTimeout(timer);
  }, [time, movedBy]);
  // Closed before the pause was over
  useEffect(() => () => settle(), []);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <Label id="filter-max-time">Най-много време</Label>
        <span className="text-sm text-muted-foreground">
          {time === MAX_TIME_ANY ? "Без граница" : `${time}\u00A0мин`}
        </span>
      </div>
      <Slider
        value={[time]}
        onValueChange={([next]) => setTime(next)}
        onPointerDown={() => setMovedBy("pointer")}
        onLostPointerCapture={() => setMovedBy(null)}
        onKeyDown={() => setMovedBy("keys")}
        // On the way to another button, which may be "Нулирай"
        onBlur={() => {
          if (time !== value) onChange(time);
        }}
        min={5}
        max={MAX_TIME_ANY}
        step={5}
        aria-labelledby="filter-max-time"
      />
    </div>
  );
}
