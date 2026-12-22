"use client";

// "Твоята страница" in Настройки: photo and bio. Mounted once the profile is
// loaded, so it starts from the saved values.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useUser } from "@clerk/nextjs";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { Camera, Loader2, Save, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useSingleFlight } from "@/hooks/use-single-flight";
import { compressImage } from "@/lib/image-utils";
import { ChefPhoto } from "@/components/profile/ChefPhoto";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const PHOTO_WIDTH = 512;

/** What "Запази" will do with the photo; null leaves it as it is. */
type PhotoChange = { file: File; preview: string } | "none" | "account" | null;

export function ProfileForm({ user, accountUrl }: { user: Doc<"users">; accountUrl: string }) {
  const router = useRouter();
  const { user: account } = useUser();
  const updateUser = useMutation(api.users.update);
  const generateUploadUrl = useMutation(api.recipes.generateUploadUrl);

  const [bio, setBio] = useState(user.bio ?? "");
  const [photo, setPhoto] = useState<PhotoChange>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const preview = photo && typeof photo === "object" ? photo.preview : undefined;
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const accountPhoto = account?.hasImage ? account.imageUrl : undefined;
  const shown = preview ?? (photo === "none" ? undefined : photo === "account" ? accountPhoto : user.avatarUrl);
  // The Акаунт's photo is what a profile starts with; offer it back only after a change
  const canUseAccountPhoto =
    !!accountPhoto && photo !== "account" && (photo !== null || !!user.avatarStorageId || !!user.avatarRemoved);

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      const small = await compressImage(file, PHOTO_WIDTH);
      setPhoto({ file: small, preview: URL.createObjectURL(small) });
    } catch {
      toast.error("Не успях да отворя снимката", { description: "Избери JPG, PNG или WebP." });
    }
  };

  const [save, isSaving] = useSingleFlight(async () => {
    try {
      let avatar: "none" | "account" | { storageId: Id<"_storage"> } | undefined;
      if (photo && typeof photo === "object") {
        const response = await fetch(await generateUploadUrl(), {
          method: "POST",
          headers: { "Content-Type": photo.file.type },
          body: photo.file,
        });
        if (!response.ok) throw new Error(`Upload failed: ${response.status}`);
        avatar = { storageId: (await response.json()).storageId };
      } else if (photo) {
        avatar = photo;
      }
      await updateUser({ bio, avatar });
      router.push(`/profile/${user.userId}`);
    } catch (error) {
      console.error("Failed to update profile:", error);
      toast.error("Не успях да запазя страницата ти", {
        description:
          error instanceof ConvexError && typeof error.data === "string"
            ? error.data
            : "Провери връзката си и опитай пак. Промените ти са още тук.",
      });
    }
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="space-y-6"
    >
      <fieldset className="flex items-center gap-4">
        <legend className="mb-2 text-sm font-medium">Снимка</legend>
        <ChefPhoto name={user.name} url={shown} />
        <div className="flex flex-wrap gap-2">
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              void pickPhoto(e.target.files?.[0]);
              // Picking the same file again must count as a change
              e.target.value = "";
            }}
          />
          <Button type="button" variant="outline" onClick={() => fileInput.current?.click()}>
            <Camera /> {shown ? "Смени снимката" : "Качи снимка"}
          </Button>
          {canUseAccountPhoto && (
            <Button type="button" variant="outline" onClick={() => setPhoto("account")}>
              <UserRound /> Върни тази от Акаунт
            </Button>
          )}
          {shown && (
            <Button type="button" variant="ghost" onClick={() => setPhoto("none")}>
              <Trash2 /> Махни снимката
            </Button>
          )}
        </div>
      </fieldset>

      <div className="space-y-2">
        <Label htmlFor="name">Име</Label>
        <Input id="name" value={user.name} disabled className="bg-muted" />
        <p className="text-xs text-muted-foreground">
          <a href={accountUrl} className="underline underline-offset-4 hover:text-foreground">
            Името си сменяш в Акаунт.
          </a>
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="bio">За теб</Label>
        <Textarea
          id="bio"
          name="bio"
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder="Как готвиш? Какво обичаш да правиш…"
          rows={4}
        />
      </div>

      <Button type="submit" disabled={isSaving} className="w-full">
        {isSaving ? <Loader2 className="animate-spin" /> : <Save />}
        {isSaving ? "Запазвам…" : "Запази"}
      </Button>
    </form>
  );
}
