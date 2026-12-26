"use client";

// Smart Import: review and edit the draft, then save it.
import { useRef, useState } from "react";
import { useOnlineAction, useOnlineMutation } from "@/hooks/use-online";
import { OfflineNotice } from "@/components/offline/OfflineNotice";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BadgeCheck,
  Camera,
  CheckCircle2,
  ExternalLink,
  ImageIcon,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ListEditor, type Row } from "@/components/ListEditor";
import { ServingsInput } from "@/components/ServingsInput";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { compressImage } from "@/lib/image-utils";
import { uploadImage } from "@/lib/upload-image";
import { sourceHost } from "@/lib/source-url";
import { offerInstallLater } from "@/lib/install-offer";
import { PREDEFINED_TAGS, RECIPE_LIMITS } from "@/lib/constants";
import { cn, pluralize, scrollBehavior } from "@/lib/utils";
import { DIFFICULTIES, NO_DIFFICULTY, difficultyLabel, tagLabel, visibilityHint } from "@/lib/labels";
import { FormSection, type SectionMeta } from "./FormSection";
import {
  errorMessage,
  type Difficulty,
  type EditableDraft,
  type Editor,
  type ImageState,
} from "./lib";

type Props = {
  editor: Editor;
  onChange: (editor: Editor) => void;
  onStartOver: () => void;
  onSaved: () => void;
};

export function ReviewStep({ editor, onChange, onStartOver, onSaved }: Props) {
  const router = useRouter();
  const save = useOnlineAction(api.importRecipe.save);
  const generateUploadUrl = useOnlineMutation(api.recipes.generateUploadUrl, "repeat");

  const { result, form, image } = editor;
  const { draft } = result;
  const [extrasOpen, setExtrasOpen] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);

  const setForm = (patch: Partial<EditableDraft>) => onChange({ ...editor, form: { ...form, ...patch } });
  const setImage = (next: ImageState) => onChange({ ...editor, image: next });

  const filled = (rows: Row[]) => rows.some((r) => r.value.trim());
  const errors = {
    title: !form.title.trim() ? "Дай заглавие на рецептата." : null,
    ingredients: !filled(form.ingredients) ? "Добави поне една съставка." : null,
    steps: !filled(form.steps) ? "Добави поне една стъпка." : null,
  };

  const sections: Record<string, SectionMeta> = {
    basics: {
      id: "section-basics",
      title: "Основното",
      description: "Заглавието и едно-две изречения за ястието.",
      status: errors.title ? "todo" : "done",
    },
    photo: {
      id: "section-photo",
      title: "Снимка",
      description: "Със снимка рецептата се забелязва.",
      status: image.kind === "none" ? "optional" : "done",
    },
    ingredients: {
      id: "section-ingredients",
      title: "Съставки",
      description: "По една на ред, с количеството.",
      status: errors.ingredients ? "todo" : "done",
    },
    steps: {
      id: "section-steps",
      title: "Приготвяне",
      description: "По една стъпка на ред, подред.",
      status: errors.steps ? "todo" : "done",
    },
    extras: {
      id: "section-extras",
      title: "Подробности",
      description: "Време, трудност, калории, етикети и кой я вижда.",
      status: "optional",
    },
  };

  const required = [sections.basics, sections.ingredients, sections.steps];
  const doneCount = required.filter((s) => s.status === "done").length;

  const extrasSummary = [
    form.cookingTime ? `${form.cookingTime}\u00A0мин` : null,
    form.difficulty ? difficultyLabel(form.difficulty) : null,
    form.calories
      ? `${draft.caloriesEstimated && form.calories === String(draft.calories) ? "~" : ""}${form.calories}\u00A0ккал на порция`
      : null,
    form.tags.length ? pluralize(form.tags.length, "етикет", "етикета") : null,
    form.isPublic ? "Публична" : "Лична",
  ]
    .filter(Boolean)
    .join(" · ");

  const handleSave = async () => {
    const firstError = errors.title
      ? sections.basics.id
      : errors.ingredients
        ? sections.ingredients.id
        : errors.steps
          ? sections.steps.id
          : null;
    // The extras are optional, but out-of-range numbers would only be caught
    // (or silently dropped) on save
    const badNumber = (value: string, min: number, max: number) => {
      if (!value.trim()) return false;
      const n = Number(value);
      return !Number.isFinite(n) || n < min || n > max;
    };
    const L = RECIPE_LIMITS;
    const numberError = badNumber(form.servings, 1, L.servings)
      ? { id: "import-servings", message: `Рецептата може да е за 1 до ${L.servings} души.` }
      : badNumber(form.cookingTime, 1, L.cookingTime)
        ? { id: "import-time", message: `Времето трябва да е между 1 и ${L.cookingTime} минути.` }
        : badNumber(form.calories, 0, L.calories)
          ? { id: "import-calories", message: `Калориите трябва да са между 0 и ${L.calories}.` }
          : null;
    if (!firstError && numberError) {
      toast.error(numberError.message);
      if (numberError.id !== "import-servings") setExtrasOpen(true);
      // After the closed section has opened
      setTimeout(() => document.getElementById(numberError.id)?.focus());
      return;
    }
    if (firstError) {
      setShowErrors(true);
      const section = document.getElementById(firstError);
      section?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
      section?.querySelector<HTMLElement>("input, textarea")?.focus({ preventScroll: true });
      return;
    }

    setSaving(true);
    try {
      let imageStorageId: Id<"_storage"> | undefined;
      let imageUrl: string | undefined;
      if (image.kind === "stored") imageStorageId = image.storageId;
      if (image.kind === "remote") imageUrl = image.url;
      if (image.kind === "file") imageStorageId = await uploadImage(image.file, generateUploadUrl);

      const toNumber = (s: string) => (s.trim() ? Math.round(Number(s)) : undefined);

      const { recipeId, imageSaved } = await save({
        title: form.title.trim(),
        description: form.description.trim(),
        ingredients: form.ingredients.map((r) => r.value.trim()).filter(Boolean),
        steps: form.steps.map((r) => r.value.trim()).filter(Boolean),
        cookingTime: toNumber(form.cookingTime),
        calories: toNumber(form.calories),
        servings: toNumber(form.servings),
        sourceUrl: draft.sourceUrl ?? editor.result.contextUrl,
        draftId: editor.draftId,
        difficulty: form.difficulty || undefined,
        tags: form.tags,
        isPublic: form.isPublic,
        imageUrl,
        imageStorageId,
      });

      onSaved();
      offerInstallLater();
      toast.success("Рецептата е запазена", {
        description:
          image.kind !== "none" && !imageSaved
            ? "Снимката не се копира от сайта. Можеш да добавиш снимка, като редактираш рецептата."
            : undefined,
      });
      router.push(`/recipe/${recipeId}`);
    } catch (error) {
      toast.error("Не успях да запазя рецептата", { description: errorMessage(error) });
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <ProvenanceBanner editor={editor} />

      <FormSection meta={sections.basics} index={0}>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="import-title">Заглавие</Label>
            <Input
              id="import-title"
              name="title"
              autoComplete="off"
              value={form.title}
              onChange={(e) => setForm({ title: e.target.value })}
              aria-invalid={showErrors && !!errors.title}
              aria-describedby={showErrors && errors.title ? "import-title-error" : undefined}
            />
            {showErrors && errors.title && <FieldError id="import-title-error">{errors.title}</FieldError>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="import-description">Описание</Label>
            <Textarea
              id="import-description"
              value={form.description}
              onChange={(e) => setForm({ description: e.target.value })}
              placeholder="Едно-две изречения за ястието…"
            />
          </div>
        </div>
      </FormSection>

      <FormSection meta={sections.photo} index={1}>
        <PhotoEditor
          image={image}
          onImageChange={setImage}
          sourcePhoto={result.sourcePhoto}
        />
      </FormSection>

      <FormSection meta={sections.ingredients} index={2}>
        <ServingsInput
          id="import-servings"
          value={form.servings}
          onChange={(servings) => setForm({ servings })}
        />
        <ListEditor
          kind="ingredients"
          rows={form.ingredients}
          onRowsChange={(ingredients) => setForm({ ingredients })}
          errorId={showErrors && errors.ingredients ? "import-ingredients-error" : undefined}
        />
        {showErrors && errors.ingredients && (
          <FieldError id="import-ingredients-error">{errors.ingredients}</FieldError>
        )}
      </FormSection>

      <FormSection meta={sections.steps} index={3}>
        <ListEditor
          kind="steps"
          rows={form.steps}
          onRowsChange={(steps) => setForm({ steps })}
          errorId={showErrors && errors.steps ? "import-steps-error" : undefined}
        />
        {showErrors && errors.steps && <FieldError id="import-steps-error">{errors.steps}</FieldError>}
      </FormSection>

      <FormSection
        meta={sections.extras}
        index={4}
        collapsible={{ open: extrasOpen, onOpenChange: setExtrasOpen, summary: extrasSummary }}
      >
        <ExtrasEditor
          form={form}
          setForm={setForm}
          estimatedCalories={draft.caloriesEstimated ? draft.calories : undefined}
        />
      </FormSection>

      <div data-sticky-actions className="sticky bottom-16 z-10 -mx-4 border-t bg-background/95 px-4 py-3 backdrop-blur md:bottom-0">
        <OfflineNotice className="mb-3">Пиши спокойно, ще запазиш, щом се върне. Всичко е тук.</OfflineNotice>
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" onClick={onStartOver} disabled={saving}>
            <RotateCcw className="h-4 w-4" /> Отначало
          </Button>
          <span className="ml-auto hidden text-sm text-muted-foreground sm:inline">
            {doneCount === required.length ? "Готова за запазване" : `${doneCount} от ${required.length} задължителни`}
          </span>
          <Button type="button" onClick={handleSave} disabled={saving} className="ml-auto min-w-40 sm:ml-0">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            {saving ? "Запазвам…" : "Запази рецептата"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function FieldError({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <p id={id} className="mt-2 text-sm text-destructive">
      {children}
    </p>
  );
}

// --- Provenance ----------------------------------------------------------------

function ProvenanceBanner({ editor }: { editor: Editor }) {
  const { draft, kind, contextUrl } = editor.result;
  const exact = draft.method === "structured-data";
  const source = draft.sourceUrl ?? contextUrl;
  const origin =
    kind === "photo" ? "От твоята снимка" : kind === "text" ? "От поставен текст" : null;

  return (
    <div
      className={cn(
        "rounded-xl border p-4 text-sm",
        exact ? "border-emerald-500/30 bg-emerald-500/5" : "border-primary/30 bg-primary/5"
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Badge
          variant="outline"
          className={cn(
            "gap-1 font-medium",
            exact ? "border-emerald-600/40 text-emerald-700 dark:text-emerald-400" : "border-primary/40 text-primary"
          )}
        >
          {exact ? <BadgeCheck className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
          {exact ? "Прочетена от данните на страницата" : "Извадена от AI"}
        </Badge>
        {origin && <span className="text-muted-foreground">{origin}</span>}
        {source && (
          <a
            href={source}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-w-0 items-center gap-1 text-muted-foreground underline-offset-4 touch:-my-2 touch:min-h-11 hover:text-foreground hover:underline"
          >
            <span className="truncate">{sourceHost(source)}</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        )}
      </div>
      <p className="mt-2 text-muted-foreground">
        {exact
          ? "Копирана така, както сайтът я публикува. Прегледай я и я запази."
          : "Провери количествата и стъпките, преди да запазиш."}
      </p>
      {draft.warnings.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-amber-900 dark:text-amber-200">
          {draft.warnings.map((w) => (
            <li key={w} className="flex gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{w}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// --- Photo -------------------------------------------------------------------

function PhotoEditor({
  image,
  onImageChange,
  sourcePhoto,
}: {
  image: ImageState;
  onImageChange: (image: ImageState) => void;
  sourcePhoto?: { storageId: Id<"_storage">; previewUrl: string };
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);

  const previewUrl =
    image.kind === "remote" ? image.url : image.kind === "none" ? null : image.previewUrl;

  const remove = () => {
    const previous = image;
    onImageChange({ kind: "none" });
    toast("Снимката е махната", { action: { label: "Отмени", onClick: () => onImageChange(previous) } });
  };

  return (
    <div className="space-y-3">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const picked = e.target.files?.[0];
          e.target.value = "";
          if (!picked) return;
          if (!picked.type.startsWith("image/")) {
            toast.error("Това не е снимка. Избери снимка.");
            return;
          }
          // Compressing decodes the image, so a renamed non-image fails here
          // instead of being saved as a broken photo
          let file: File;
          try {
            file = await compressImage(picked);
          } catch {
            toast.error("Не успях да прочета снимката", { description: "Избери друга снимка PNG, JPEG или WEBP." });
            return;
          }
          onImageChange({ kind: "file", file, previewUrl: URL.createObjectURL(file) });
        }}
      />

      {previewUrl ? (
        <div className="space-y-2">
          <div className="relative aspect-video w-full max-w-md overflow-hidden rounded-lg border bg-muted">
            {brokenUrl === previewUrl ? (
              <div className="flex h-full flex-col items-center justify-center gap-1 p-4 text-center text-sm text-muted-foreground">
                <ImageIcon className="h-6 w-6" />
                {image.kind === "remote"
                  ? "Снимката от сайта не се показва тук. Ще опитам да я копирам, когато запазиш."
                  : "Не се показва, но снимката пак ще се запази."}
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- arbitrary remote hosts / blob previews
              <img
                src={previewUrl}
                alt="Снимка на рецептата"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
                onError={() => setBrokenUrl(previewUrl)}
              />
            )}
          </div>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => inputRef.current?.click()}>
              <Upload className="h-4 w-4" /> Смени
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-muted-foreground hover:text-destructive"
              onClick={remove}
            >
              <Trash2 className="h-4 w-4" /> Махни
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="flex w-full max-w-md flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed px-4 py-8 text-sm text-muted-foreground transition-colors hover:bg-accent/50"
        >
          <Camera className="h-7 w-7" />
          <span className="font-medium text-foreground">Добави снимка</span>
          <span className="text-xs">Можеш да запазиш и без снимка</span>
        </button>
      )}

      {sourcePhoto && (
        <div className="flex max-w-md items-center justify-between gap-3 rounded-lg border p-3">
          <Label htmlFor="use-source-photo" className="font-normal">
            Тази снимка да е снимката на рецептата
          </Label>
          <Switch
            id="use-source-photo"
            checked={image.kind === "stored"}
            onCheckedChange={(on) => onImageChange(on ? { kind: "stored", ...sourcePhoto } : { kind: "none" })}
          />
        </div>
      )}
    </div>
  );
}

// --- Extras ------------------------------------------------------------------

function ExtrasEditor({
  form,
  setForm,
  estimatedCalories,
}: {
  form: EditableDraft;
  setForm: (patch: Partial<EditableDraft>) => void;
  /** Calories the AI estimated from the ingredients, if any. */
  estimatedCalories?: number;
}) {
  const toggleTag = (tag: string) =>
    setForm({ tags: form.tags.includes(tag) ? form.tags.filter((t) => t !== tag) : [...form.tags, tag] });

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="import-time">Време (мин)</Label>
          <Input
            id="import-time"
            type="number"
            inputMode="numeric"
            min={0}
            value={form.cookingTime}
            onChange={(e) => setForm({ cookingTime: e.target.value })}
            placeholder="30"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="import-calories">Калории на порция (ккал)</Label>
          <Input
            id="import-calories"
            type="number"
            inputMode="numeric"
            min={0}
            value={form.calories}
            onChange={(e) => setForm({ calories: e.target.value })}
            placeholder="500"
          />
          {estimatedCalories !== undefined && form.calories === String(estimatedCalories) && (
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <Sparkles className="h-3 w-3" /> Изчислени от съставките
            </p>
          )}
        </div>
        <div className="col-span-2 space-y-2 md:col-span-1">
          <Label htmlFor="import-difficulty">Трудност</Label>
          <Select
            value={form.difficulty || NO_DIFFICULTY}
            onValueChange={(v) => setForm({ difficulty: v === NO_DIFFICULTY ? "" : (v as Difficulty) })}
          >
            <SelectTrigger id="import-difficulty" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_DIFFICULTY}>Не е избрана</SelectItem>
              {DIFFICULTIES.map((value) => (
                <SelectItem key={value} value={value}>
                  {difficultyLabel(value)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium leading-none">Етикети</legend>
        <div className="flex flex-wrap gap-1.5">
          {PREDEFINED_TAGS.map((tag) => {
            const on = form.tags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={on}
                onClick={() => toggleTag(tag)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs transition-colors touch:min-h-11 touch:px-3.5 touch:text-sm",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                )}
              >
                {tagLabel(tag)}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
        <div>
          <Label htmlFor="import-public">Публична</Label>
          <p id="import-public-hint" className="text-xs text-muted-foreground">
            {visibilityHint(form.isPublic)}
          </p>
        </div>
        <Switch
          id="import-public"
          aria-describedby="import-public-hint"
          checked={form.isPublic}
          onCheckedChange={(isPublic) => setForm({ isPublic })}
        />
      </div>
    </div>
  );
}
