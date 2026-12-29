"use client";

import { useState, useRef, useEffect, Suspense } from "react";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useRouter, useSearchParams } from "next/navigation";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import { useRecipeDraft } from "@/hooks/use-recipe-draft";
import { logFailure, useOnlineMutation } from "@/hooks/use-online";
import { LoadingOrOffline } from "@/components/offline/NoConnection";
import { OfflineNotice } from "@/components/offline/OfflineNotice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Id } from "../../convex/_generated/dataModel";
import { Switch } from "@/components/ui/switch";
import { RemovableBadge } from "@/components/ui/badge";
import {
  Upload,
  Trash2,
  CheckCircle2,
  Check,
  Loader2,
  ChevronsUpDown,
  Sparkles,
  ArrowLeft,
} from "lucide-react";
import Link from "next/link";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import Image from "next/image";
import { toast } from "sonner";
import { useForm, useWatch, UseFormReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { recipeSchema, RecipeFormValues } from "@/lib/validations";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormDescription,
} from "@/components/ui/form";

import { FormSection, StatusBadge, type SectionMeta } from "@/components/import/FormSection";
import { ListEditor, toRows, type ListKind } from "@/components/ListEditor";
import { DraftNoticeBar } from "@/components/DraftNoticeBar";
import { ServingsInput } from "@/components/ServingsInput";
import { newDraftId } from "@/lib/draft-id";
import { errorText } from "@/lib/error-text";
import { hasWords, sameFields, type DraftFields, type RecipeDraft } from "@/lib/recipe-drafts";
import { compressImage } from "@/lib/image-utils";
import { offerInstallLater } from "@/lib/install-offer";
import { sourceHost } from "@/lib/source-url";
import { uploadImage } from "@/lib/upload-image";
import { PREDEFINED_TAGS } from "@/lib/constants";
import { cn, hasFinePointer, pluralize, scrollBehavior } from "@/lib/utils";
import { DIFFICULTIES, NO_DIFFICULTY, difficultyLabel, tagLabel, visibilityHint } from "@/lib/labels";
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
// --- Form Sections ---

type SectionFormProps = { form: UseFormReturn<RecipeFormValues> };

function BasicsFields({ form }: SectionFormProps) {
  // Start in the title field, but only with a mouse: on phones it would pop the keyboard.
  useEffect(() => {
    if (hasFinePointer()) form.setFocus("title");
  }, [form]);

  return (
    <div className="space-y-6">
      <FormField
        control={form.control}
        name="title"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Заглавие</FormLabel>
            <FormControl>
              <Input
                placeholder="напр. Мусака…"
                autoComplete="off"
                {...field}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="description"
        render={({ field }) => (
          <FormItem>
            <FormLabel>
              Описание <span className="font-normal text-muted-foreground">(по желание)</span>
            </FormLabel>
            <FormControl>
              <Textarea
                placeholder="Едно-две изречения за ястието…"
                {...field}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

    </div>
  );
}

function PhotoField({
  imagePreview,
  preparing,
  onImageChange,
  onRemove,
}: {
  imagePreview: string | null;
  preparing: boolean;
  onImageChange: (file: File) => void;
  onRemove: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <div>
      <button
        type="button"
        className="group flex w-full flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 transition-colors hover:bg-accent/50"
        onClick={() => fileInputRef.current?.click()}
        disabled={preparing}
        aria-label={imagePreview && !preparing ? "Смени снимката" : undefined}
      >
        {preparing ? (
          <span className="block space-y-2 text-center text-muted-foreground">
            <Loader2 className="mx-auto h-10 w-10 animate-spin" />
            <span className="block">Подготвям снимката…</span>
          </span>
        ) : imagePreview ? (
          <span className="relative block aspect-video w-full max-w-sm overflow-hidden rounded-md">
            <Image
              src={imagePreview}
              alt=""
              fill
              sizes="384px"
              className="object-cover"
              // A saved photo must show here even when the optimizer refuses it
              unoptimized
            />
            <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
              <span className="font-medium text-white">Смени снимката</span>
            </span>
          </span>
        ) : (
          <span className="block space-y-2 text-center text-muted-foreground">
            <Upload className="mx-auto h-10 w-10" />
            <span className="block">Избери снимка</span>
          </span>
        )}
      </button>
      {imagePreview && !preparing && (
        <Button type="button" variant="ghost" className="mt-2 h-11 text-muted-foreground" onClick={onRemove}>
          <Trash2 /> Махни снимката
        </Button>
      )}
      <Input
        ref={fileInputRef}
        type="file"
        className="hidden"
        aria-label="Снимка на ястието"
        accept="image/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // So picking the same file again still counts as a change
          e.target.value = "";
          if (file) onImageChange(file);
        }}
      />
    </div>
  );
}

function ExtrasFields({ form }: SectionFormProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <FormField
          control={form.control}
          name="cookingTime"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Време (мин)</FormLabel>
              <FormControl>
                <Input
                  type="number"
                  inputMode="numeric"
                  placeholder="30"
                  {...field}
                  value={field.value ?? ""}
                  onChange={(e) => field.onChange(e.target.value)}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="calories"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Калории на порция (ккал)</FormLabel>
              <FormControl>
                <Input
                  type="number"
                  inputMode="numeric"
                  placeholder="500"
                  {...field}
                  value={field.value ?? ""}
                  onChange={(e) => field.onChange(e.target.value)}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="difficulty"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Трудност</FormLabel>
              <Select
                onValueChange={(v) => field.onChange(v === NO_DIFFICULTY ? null : v)}
                value={field.value ?? NO_DIFFICULTY}
              >
                <FormControl>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value={NO_DIFFICULTY}>Не е избрана</SelectItem>
                  {DIFFICULTIES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {difficultyLabel(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>

      <FormField
        control={form.control}
        name="tags"
        render={({ field }) => (
          <FormItem className="flex flex-col">
            <FormLabel>Етикети</FormLabel>
            <Popover open={open} onOpenChange={setOpen}>
              <PopoverTrigger asChild>
                <FormControl>
                  <Button
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    className="w-full justify-between"
                  >
                    {field.value && field.value.length > 0
                      ? `Избрани: ${field.value.length}`
                      : "Избери етикети…"}
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </FormControl>
              </PopoverTrigger>
              <PopoverContent aria-label="Етикети" className="w-(--radix-popover-trigger-width) p-0">
                <Command>
                  <CommandInput placeholder="Търси етикет…" />
                  <CommandList>
                    <CommandEmpty>Няма такъв етикет.</CommandEmpty>
                    <CommandGroup className="max-h-64 overflow-auto">
                      {PREDEFINED_TAGS.map((tag) => (
                        <CommandItem
                          key={tag}
                          value={tagLabel(tag)}
                          keywords={[tag]}
                          onSelect={() => {
                            const currentTags = field.value || [];
                            const newTags = currentTags.includes(tag)
                              ? currentTags.filter((t) => t !== tag)
                              : [...currentTags, tag];
                            field.onChange(newTags);
                          }}
                        >
                          <Check
                            className={cn(
                              "mr-2 h-4 w-4",
                              field.value?.includes(tag)
                                ? "opacity-100"
                                : "opacity-0"
                            )}
                          />
                          {tagLabel(tag)}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            <div className="flex flex-wrap gap-2 mt-2 touch:gap-y-4 touch:py-2">
              {field.value?.map((tag) => (
                <RemovableBadge
                  key={tag}
                  removeLabel={`Махни етикета ${tagLabel(tag)}`}
                  onRemove={() => field.onChange(field.value?.filter((t) => t !== tag))}
                >
                  {tagLabel(tag)}
                </RemovableBadge>
              ))}
            </div>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="isPublic"
        render={({ field }) => (
          <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
            <div className="space-y-0.5">
              <FormLabel>Публична</FormLabel>
              <FormDescription>{visibilityHint(field.value)}</FormDescription>
            </div>
            <FormControl>
              <Switch checked={field.value} onCheckedChange={field.onChange} />
            </FormControl>
          </FormItem>
        )}
      />
    </div>
  );
}

function ListField({ form, name }: SectionFormProps & { name: ListKind }) {
  const id = `${name}-error`;
  return (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => {
        const error = form.formState.errors[name];
        return (
          <div>
            <ListEditor
              kind={name}
              rows={field.value}
              onRowsChange={field.onChange}
              onBlur={field.onBlur}
              errorId={error?.message ? id : undefined}
              rowErrors={field.value.map((_, i) => error?.[i]?.value?.message)}
            />
            {error?.message && (
              <p id={id} className="mt-2 text-sm text-destructive">
                {error.message}
              </p>
            )}
          </div>
        );
      }}
    />
  );
}

// --- Progress nav ---

function SectionNav({
  sections,
  onJump,
}: {
  sections: SectionMeta[];
  onJump: (id: string) => void;
}) {
  const required = sections.filter((s) => s.status !== "optional");
  const done = required.filter((s) => s.status === "done").length;

  return (
    <nav aria-label="Части на рецептата" className="sticky top-24 space-y-4">
      <div>
        <p className="text-sm font-medium">
          {done} от {required.length} задължителни
        </p>
        <div className="mt-2 h-1.5 rounded-full bg-muted overflow-hidden">
          <div
            className="h-full bg-primary transition-[width]"
            style={{ width: `${(done / required.length) * 100}%` }}
          />
        </div>
      </div>
      <ol className="space-y-1">
        {sections.map((section, i) => (
          <li key={section.id}>
            <button
              type="button"
              onClick={() => onJump(section.id)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted touch:min-h-11"
            >
              <StatusBadge index={i} status={section.status} />
              <span
                className={cn(
                  section.status === "done" ? "text-foreground" : "text-muted-foreground"
                )}
              >
                {section.title}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

// --- Drafts ---

const DISCARDED_TOAST = "recipe-draft-discarded";

const toFields = (values: RecipeFormValues): DraftFields => ({
  title: values.title,
  description: values.description,
  ingredients: values.ingredients.map((row) => row.value),
  steps: values.steps.map((row) => row.value),
  tags: values.tags ?? [],
  isPublic: values.isPublic,
  cookingTime: values.cookingTime ?? null,
  calories: values.calories ?? null,
  servings: values.servings ?? null,
  difficulty: values.difficulty ?? null,
});

const toFormValues = (fields: DraftFields) =>
  ({
    ...fields,
    ingredients: toRows(fields.ingredients),
    steps: toRows(fields.steps),
    // Empty as a cleared field is: undefined would bring the saved value back
    cookingTime: fields.cookingTime ?? "",
    calories: fields.calories ?? "",
    servings: fields.servings ?? "",
    difficulty: fields.difficulty ?? null,
  }) as unknown as RecipeFormValues;

// --- Main Component ---

// Next keeps the page's state when only ?edit= changes, so every recipe, and a
// new one, gets a form of its own.
function RecipeFormForUrl() {
  const editId = useSearchParams().get("edit") as Id<"recipes"> | null;
  return <CreateRecipeContent key={editId} editId={editId} />;
}

function CreateRecipeContent({ editId }: { editId: Id<"recipes"> | null }) {
  const router = useRouter();

  const generateUploadUrl = useOnlineMutation(api.recipes.generateUploadUrl, "repeat");
  const createRecipe = useOnlineMutation(api.recipes.create, "wait");
  const updateRecipe = useOnlineMutation(api.recipes.update, "wait");
  const liveRecipe = useQuery(api.recipes.get, editId ? { id: editId } : "skip");
  // Once it's in the form it stays there: a sign-in that ends meanwhile makes the
  // live one look missing, and what was typed must not go with it
  const [ownRecipe, setOwnRecipe] = useState<typeof liveRecipe>(undefined);
  if (liveRecipe?.isOwner && liveRecipe !== ownRecipe) setOwnRecipe(liveRecipe);
  const existingRecipe = ownRecipe && ownRecipe._id === editId ? ownRecipe : liveRecipe;

  // State
  const [image, setImage] = useState<{ file: File; previewUrl: string } | null>(null);
  const [preparingImage, setPreparingImage] = useState(false);
  // Editing: what the saved recipe has and this save takes away
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [sourceRemoved, setSourceRemoved] = useState(false);
  const imagePreview = image?.previewUrl ?? (photoRemoved ? null : (existingRecipe?.imageUrl ?? null));
  // A draft had a new photo, and photos aren't kept on the device
  const [photoLost, setPhotoLost] = useState(false);
  // One per open form, so trying a failed save again can't make a second recipe
  const [draftId, setDraftId] = useState(newDraftId);
  // The photo already sent, so trying again doesn't send it twice
  const uploaded = useRef<{ file: File; storageId: Id<"_storage"> } | null>(null);

  const [emptyLists] = useState(() => ({ ingredients: toRows([]), steps: toRows([]) }));
  const form = useForm<RecipeFormValues>({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resolver: zodResolver(recipeSchema) as any,
    defaultValues: {
      title: "",
      description: "",
      ...emptyLists,
      tags: [],
      isPublic: true,
      cookingTime: undefined,
      calories: undefined,
      servings: undefined,
      difficulty: null,
    },
    mode: "onTouched",
    // handleSave goes to the first problem itself; it may be in a closed section
    shouldFocusError: false,
  });

  // Load the recipe into the form once. Later live updates (a save from
  // another tab, background ingredient tagging) must not wipe unsaved edits.
  // The version is the one that was loaded, so saving can detect edits made elsewhere.
  const [loaded, setLoaded] = useState<{ fields: DraftFields; version: number }>();
  if (ownRecipe && !loaded) {
    setLoaded({
      fields: {
        title: ownRecipe.title,
        description: ownRecipe.description,
        ingredients: ownRecipe.ingredients,
        steps: ownRecipe.steps,
        tags: ownRecipe.tags ?? [],
        isPublic: ownRecipe.isPublic ?? false,
        cookingTime: ownRecipe.cookingTime,
        calories: ownRecipe.calories,
        servings: ownRecipe.servings,
        difficulty: ownRecipe.difficulty,
      },
      version: ownRecipe.updatedAt ?? ownRecipe._creationTime,
    });
  }
  useEffect(() => {
    if (loaded) form.reset(toFormValues(loaded.fields));
  }, [loaded, form]);

  useEffect(() => {
    const url = image?.previewUrl;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [image]);

  const handleImageChange = async (file: File) => {
    setPreparingImage(true);
    try {
      const compressed = await compressImage(file);
      setImage({ file: compressed, previewUrl: URL.createObjectURL(compressed) });
    } catch (error) {
      // Not an image this browser can read, e.g. a renamed text file or HEIC
      console.warn("Image compression failed:", error);
      showAlert("Не успях да прочета снимката", "Избери друга, най-добре JPG или PNG.");
    } finally {
      setPreparingImage(false);
    }
  };

  const removeImage = () => {
    setImage(null);
    setPhotoLost(false);
    setPhotoRemoved(true);
  };

  const showAlert = (title: string, message: string) => {
    toast.error(title, { description: message });
  };

  const [extrasOpen, setExtrasOpen] = useState(false);
  const values = useWatch({ control: form.control });

  // Warn before throwing away edits: on reload/close, Cancel, in-app links and Back.
  // `isSubmitSuccessful` can't tell us it was saved: onSubmit handles its own
  // errors, so the form counts a failed save as a success too.
  const [saved, setSaved] = useState(false);
  const { isDirty } = form.formState;
  const hasUnsavedChanges = (isDirty || image !== null || photoRemoved || sourceRemoved) && !saved;

  // Kept on the device meanwhile, in case the phone drops the page
  const fields = toFields(values as RecipeFormValues);
  const isWorthKeeping = loaded
    ? photoRemoved || sourceRemoved || !sameFields(fields, loaded.fields)
    : hasWords(fields);
  const changes =
    hasUnsavedChanges && isWorthKeeping
      ? {
          draftId,
          recipeId: editId ?? undefined,
          baseVersion: loaded?.version,
          fields,
          photoRemoved,
          sourceRemoved,
          hadPhoto: image !== null || photoLost,
        }
      : null;
  /** A draft in the form, or without one the form as it was at first */
  const fill = (draft: Pick<RecipeDraft, "fields" | "draftId" | "photoRemoved" | "sourceRemoved" | "hadPhoto"> | null) => {
    if (draft) form.reset(toFormValues(draft.fields), { keepDefaultValues: true });
    else {
      form.reset();
      setImage(null);
    }
    setPhotoRemoved(!!draft?.photoRemoved);
    setSourceRemoved(!!draft?.sourceRemoved);
    setPhotoLost(!!draft?.hadPhoto);
    if (!editId) setDraftId(draft?.draftId ?? newDraftId());
  };
  const draft = useRecipeDraft({
    recipeId: editId ?? undefined,
    draftId,
    saved: loaded,
    changes,
    fill,
  });
  const sayDiscarded = (undo: () => void) =>
    toast(editId ? "Промените са изхвърлени" : "Черновата е изхвърлена", {
      id: DISCARDED_TOAST,
      action: { label: "Отмени", onClick: undo },
    });
  const startOver = () => {
    const photo = image?.file;
    const undo = draft.startOver();
    if (!undo) return;
    sayDiscarded(() => {
      undo();
      if (photo) setImage({ file: photo, previewUrl: URL.createObjectURL(photo) });
    });
  };
  // Its "Отмени" is about this form
  useEffect(() => () => void toast.dismiss(DISCARDED_TOAST), []);

  const [confirmLeave, setConfirmLeave] = useState(false);
  // What "Изхвърли" does: go back (Cancel, Back button) or follow the clicked link
  const discardRef = useRef<() => void>(() => {});
  const discardConfirmed = useRef(false);
  const askToLeave = (proceed: () => void) => {
    discardRef.current = proceed;
    discardConfirmed.current = false;
    setConfirmLeave(true);
  };
  const leaveGuard = useLeaveGuard(hasUnsavedChanges, askToLeave);
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedChanges]);
  const leave = () => {
    if (window.history.length > 1) leaveGuard.back();
    else router.push(editId ? `/recipe/${editId}` : "/");
  };

  const scrollToSection = (id: string) =>
    document
      .getElementById(id)
      ?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });

  const handleSave = (e?: React.FormEvent) => {
    e?.preventDefault();
    form.handleSubmit(onSubmit, (errors) => {
      const extrasError = errors.cookingTime || errors.calories || errors.difficulty || errors.tags;
      const section =
        errors.title || errors.description
          ? "section-basics"
          : errors.servings || errors.ingredients
            ? "section-ingredients"
            : errors.steps
              ? "section-steps"
              : "section-extras";
      // Extras is collapsible; open it if the problem is in there
      if (extrasError) setExtrasOpen(true);
      toast.error("Поправи отбелязаните полета.");
      // After the errors are on the page
      setTimeout(() => {
        scrollToSection(section);
        document
          .querySelector<HTMLElement>(`#${section} [aria-invalid="true"]`)
          ?.focus({ preventScroll: true });
      });
    })();
  };

  const submitting = useRef(false);
  const onSubmit = async (data: RecipeFormValues) => {
    // Same-tick double clicks get past the isSubmitting state; this ref doesn't
    if (submitting.current) return;
    submitting.current = true;
    // Without a connection the save fails straight away and everything stays in
    // the form. One that drops later is waited for: the save may have gone
    // through, and saving an edit again would look like somebody else's change.
    const slowSave = setTimeout(() => {
      toast.info("Още запазвам…", {
        description: "Отнема повече от обикновено. Провери връзката. Промените ти са тук.",
      });
    }, 15_000);
    try {
      let storageId: Id<"_storage"> | undefined;
      if (image) {
        if (uploaded.current?.file !== image.file) {
          uploaded.current = {
            file: image.file,
            storageId: await uploadImage(image.file, generateUploadUrl),
          };
        }
        storageId = uploaded.current.storageId;
      }

      // Blank rows (e.g. left behind by pressing Enter) aren't saved
      const lines = (rows: RecipeFormValues["steps"]) =>
        rows.map((row) => row.value.trim()).filter(Boolean);
      const recipeData = {
        title: data.title,
        description: data.description,
        ingredients: lines(data.ingredients),
        steps: lines(data.steps),
        format: "image",
        tags: data.tags,
        isPublic: data.isPublic,
        cookingTime: data.cookingTime,
        // Leaving it out clears it
        difficulty: data.difficulty ?? undefined,
        calories: data.calories,
        servings: data.servings ?? null,
      };

      let savedId: string;
      if (editId) {
        await updateRecipe({
          id: editId,
          ...recipeData,
          storageId: storageId ?? (photoRemoved ? "" : undefined),
          sourceUrl: sourceRemoved ? null : undefined,
          baseVersion: loaded?.version,
        });
        savedId = editId;
      } else {
        savedId = await draft.send((tryId) => createRecipe({ ...recipeData, storageId: storageId ?? "", draftId: tryId }));
        offerInstallLater();
      }

      clearTimeout(slowSave);
      setSaved(true);
      draft.forget();
      toast.success("Рецептата е запазена");
      // Replace the editor in history, so Back from the recipe doesn't reopen it
      router.replace(`/recipe/${savedId}`);
    } catch (error) {
      clearTimeout(slowSave);
      submitting.current = false;
      logFailure("Failed to save recipe:", error);
      showAlert(
        "Не успях да запазя рецептата",
        errorText(error, "Провери връзката и опитай пак. Промените ти са тук.")
      );
    }
  };

  if (editId && existingRecipe === undefined) {
    return (
      <LoadingOrOffline
        skeleton={
          <div className="container mx-auto p-4 max-w-3xl space-y-6">
            <Skeleton className="h-9 w-48" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="aspect-video w-full max-w-sm" />
          </div>
        }
      >
        Опитай пак, когато имаш интернет.
      </LoadingOrOffline>
    );
  }

  // Missing, private, or someone else's: there's nothing here you can edit
  if (editId && (!existingRecipe || !existingRecipe.isOwner)) {
    return (
      <div className="container mx-auto max-w-md px-4 py-24 text-center">
        <h1 className="font-display text-2xl font-bold">Не можеш да редактираш тази рецепта</h1>
        <p className="mt-2 text-muted-foreground">
          Не съществува или е на някой друг.
        </p>
        <Button asChild variant="outline" className="mt-6">
          <Link href={existingRecipe ? `/recipe/${editId}` : "/"}>
            <ArrowLeft /> {existingRecipe ? "Към рецептата" : "Към рецептите"}
          </Link>
        </Button>
      </div>
    );
  }

  const isSubmitting = form.formState.isSubmitting;

  const hasRows = (rows?: { value?: string }[]) =>
    !!rows?.some((r) => r.value?.trim());
  const extrasSummary = [
    values.cookingTime ? `${values.cookingTime}\u00A0мин` : null,
    values.difficulty && difficultyLabel(values.difficulty),
    values.calories ? `${values.calories}\u00A0ккал` : null,
    values.tags?.length ? pluralize(values.tags.length, "етикет", "етикета") : null,
    values.isPublic ? "Публична" : "Лична",
  ]
    .filter(Boolean)
    .join(" · ");

  const sections: SectionMeta[] = [
    {
      id: "section-basics",
      title: "Основното",
      description: "Заглавието стига. Едно-две изречения помагат да я познаеш.",
      status: (values.title?.trim().length ?? 0) >= 2 ? "done" : "todo",
    },
    {
      id: "section-photo",
      title: "Снимка",
      description: "Със снимка рецептата се забелязва.",
      status: imagePreview ? "done" : "optional",
    },
    {
      id: "section-ingredients",
      title: "Съставки",
      description: "По една съставка на ред, с количеството.",
      status: hasRows(values.ingredients) ? "done" : "todo",
    },
    {
      id: "section-steps",
      title: "Приготвяне",
      description: "По една стъпка на ред, подред.",
      status: hasRows(values.steps) ? "done" : "todo",
    },
    {
      id: "section-extras",
      title: "Подробности",
      description: "Време, калории, трудност, етикети и кой я вижда.",
      status: "optional",
    },
  ];
  const [basics, photo, ingredients, steps, extras] = sections;

  return (
    <div className="container mx-auto max-w-5xl px-4 pb-4 pt-6 md:pt-10">
      <title>{editId ? "Редактирай рецептата | Онова за кухнята" : "Нова рецепта | Онова за кухнята"}</title>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-3xl font-bold tracking-tight md:text-4xl">
          {editId ? "Редактирай рецептата" : "Нова рецепта"}
        </h1>
        {!editId && (
          <Button asChild variant="outline" size="sm">
            <Link href="/import">
              <Sparkles className="h-4 w-4" />
              От линк или снимка
            </Link>
          </Button>
        )}
      </div>

      <DraftNoticeBar
        notice={draft.notice}
        photoLost={photoLost && image === null}
        onRestore={draft.restore}
        onStartOver={startOver}
        onDecline={(notice) => sayDiscarded(draft.decline(notice))}
        onDismiss={draft.dismiss}
      />

      <div className="grid gap-8 lg:grid-cols-[13rem_1fr]">
        <aside className="hidden lg:block">
          <SectionNav sections={sections} onJump={scrollToSection} />
        </aside>

        <Form {...form}>
          <form onSubmit={handleSave} className="min-w-0 space-y-4">
            <FormSection meta={basics} index={0}>
              <BasicsFields form={form} />
              {editId && existingRecipe?.sourceUrl && !sourceRemoved && (
                <p className="mt-4 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                  Рецептата е от {sourceHost(existingRecipe.sourceUrl)}
                  <Button type="button" variant="ghost" className="h-11 px-3" onClick={() => setSourceRemoved(true)}>
                    Махни връзката
                  </Button>
                </p>
              )}
            </FormSection>

            <FormSection meta={photo} index={1}>
              <PhotoField
                imagePreview={imagePreview}
                preparing={preparingImage}
                onImageChange={handleImageChange}
                onRemove={removeImage}
              />
            </FormSection>

            <FormSection meta={ingredients} index={2}>
              <FormField
                control={form.control}
                name="servings"
                render={({ field, fieldState }) => (
                  <ServingsInput
                    id="servings"
                    value={field.value ?? ""}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                  />
                )}
              />
              <ListField form={form} name="ingredients" />
            </FormSection>

            <FormSection meta={steps} index={3}>
              <ListField form={form} name="steps" />
            </FormSection>

            <FormSection
              meta={extras}
              index={4}
              collapsible={{
                open: extrasOpen,
                onOpenChange: setExtrasOpen,
                summary: extrasSummary,
              }}
            >
              <ExtrasFields form={form} />
            </FormSection>

            <div data-sticky-actions className="sticky bottom-16 z-10 -mx-4 border-t bg-background/95 px-4 py-3 backdrop-blur md:bottom-0">
              <OfflineNotice className="mb-3">
                {isSubmitting ? "Ще запазя, щом се върне." : "Пиши спокойно, ще запазиш, щом се върне."} Всичко е тук.
              </OfflineNotice>
              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => (hasUnsavedChanges ? askToLeave(leave) : leave())}
                  disabled={isSubmitting}
                >
                  Отказ
                </Button>
                <Button type="submit" disabled={isSubmitting || preparingImage} className="min-w-32">
                  {isSubmitting ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <CheckCircle2 />
                  )}
                  {isSubmitting
                    ? "Запазвам…"
                    : editId
                      ? "Запази промените"
                      : "Запази рецептата"}
                </Button>
              </div>
            </div>
          </form>
        </Form>
      </div>

      <AlertDialog open={confirmLeave} onOpenChange={setConfirmLeave}>
        <AlertDialogContent
          onCloseAutoFocus={(e) => {
            if (!discardConfirmed.current) return;
            // Leave only once the dialog is gone. If it went together with the
            // header menu under it, the next page would ignore every click.
            e.preventDefault();
            discardRef.current();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Да изхвърля ли промените?</AlertDialogTitle>
            <AlertDialogDescription>
              {editId
                ? "Промените по рецептата не са запазени."
                : "Рецептата още не е запазена."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Остани</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                discardConfirmed.current = true;
                draft.forget();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Изхвърли
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function CreateRecipe() {
  return (
    <Suspense
      fallback={
        <div className="container mx-auto p-4 max-w-3xl space-y-6">
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-10 w-full" />
        </div>
      }
    >
      <RecipeFormForUrl />
    </Suspense>
  );
}
