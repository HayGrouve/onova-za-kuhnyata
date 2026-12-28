"use client";

import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { mayHaveWorked, useOnlineAction, useOnlineMutation } from "@/hooks/use-online";
import { tryOf } from "@/lib/draft-id";
import { uploadImage } from "@/lib/upload-image";
import type { Editor } from "./lib";

/**
 * Saves a reviewed import. `onSent` hears that it was sent straight away, in
 * case the page goes before the answer, and takes it back after a refusal.
 */
export function useSaveImport(editor: Editor, onSent: (isSent: boolean) => void) {
  const saveImport = useOnlineAction(api.importRecipe.save);
  const generateUploadUrl = useOnlineMutation(api.recipes.generateUploadUrl, "repeat");
  const [isSaving, setIsSaving] = useState(false);

  const save = async () => {
    const { form, image, result } = editor;
    const lines = (rows: { value: string }[]) => rows.map((row) => row.value.trim()).filter(Boolean);
    const toNumber = (text: string) => (text.trim() ? Math.round(Number(text)) : undefined);

    setIsSaving(true);
    try {
      const imageStorageId =
        image.kind === "file"
          ? await uploadImage(image.file, generateUploadUrl)
          : image.kind === "stored"
            ? image.storageId
            : undefined;
      onSent(true);
      return await saveImport({
        title: form.title.trim(),
        description: form.description.trim(),
        ingredients: lines(form.ingredients),
        steps: lines(form.steps),
        cookingTime: toNumber(form.cookingTime),
        calories: toNumber(form.calories),
        servings: toNumber(form.servings),
        sourceUrl: result.draft.sourceUrl ?? result.contextUrl,
        draftId: tryOf(editor.draftId),
        difficulty: form.difficulty || undefined,
        tags: form.tags,
        isPublic: form.isPublic,
        imageUrl: image.kind === "remote" ? image.url : undefined,
        imageStorageId,
      });
    } catch (error) {
      // A refusal says nothing about an earlier try
      if (!mayHaveWorked(error)) onSent(!!editor.isSent);
      setIsSaving(false);
      throw error;
    }
  };
  return { save, isSaving };
}
