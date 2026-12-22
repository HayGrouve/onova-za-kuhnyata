"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Search, X } from "lucide-react";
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
    <div className="space-y-6">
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

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <Label id="filter-max-time">Най-много време</Label>
          <span className="text-sm text-muted-foreground">
            {maxTime === MAX_TIME_ANY ? "Без граница" : `${maxTime}\u00A0мин`}
          </span>
        </div>
        <Slider
          value={[maxTime]}
          onValueChange={(val) => setMaxTime(val[0])}
          min={5}
          max={MAX_TIME_ANY}
          step={5}
          aria-labelledby="filter-max-time"
          className="py-1"
        />
      </div>

      <Authenticated>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <Label htmlFor="favorites-only" className="cursor-pointer">
              Само любими
            </Label>
            <Switch
              id="favorites-only"
              checked={favoritesOnly}
              onCheckedChange={setFavoritesOnly}
            />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="my-recipes-only" className="cursor-pointer">
              Само моите
            </Label>
            <Switch
              id="my-recipes-only"
              checked={myRecipesOnly}
              onCheckedChange={setMyRecipesOnly}
            />
          </div>
        </div>
      </Authenticated>

      {allTags.length > 0 && (
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium leading-none">Етикети</legend>
          {allTags.length > 8 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Търси етикет…"
                aria-label="Търси етикет"
                autoComplete="off"
                className="h-8 pl-8 text-sm"
                value={tagSearch}
                onChange={(e) => setTagSearch(e.target.value)}
              />
              {tagSearch && (
                <button
                  onClick={() => setTagSearch("")}
                  className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                  aria-label="Изчисти търсенето на етикет"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
          <div className="max-h-[240px] overflow-y-auto overscroll-contain space-y-2 pr-2 scrollbar-thin">
            {filteredTags.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2 text-center">
                Няма такъв етикет
              </p>
            ) : (
              filteredTags.map((tag) => (
                <div key={tag} className="flex items-center space-x-2">
                  <Checkbox
                    id={`tag-${tag}`}
                    checked={selectedTags.includes(tag)}
                    onCheckedChange={() => toggleTag(tag)}
                  />
                  <Label
                    htmlFor={`tag-${tag}`}
                    className="text-sm font-normal cursor-pointer leading-none"
                  >
                    {tagLabel(tag)}
                  </Label>
                </div>
              ))
            )}
          </div>
        </fieldset>
      )}
    </div>
  );
}
