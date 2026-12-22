import type { Id } from "@/convex/_generated/dataModel";

/** Uploads a photo and returns its id; throws when the server didn't take it. */
export async function uploadImage(
  file: File,
  generateUploadUrl: () => Promise<string>
): Promise<Id<"_storage">> {
  const response = await fetch(await generateUploadUrl(), {
    method: "POST",
    headers: { "Content-Type": file.type },
    body: file,
  });
  if (!response.ok) throw new Error(`Upload failed: ${response.status}`);
  const { storageId } = (await response.json()) as { storageId?: Id<"_storage"> };
  if (!storageId) throw new Error("Upload returned no id");
  return storageId;
}
