import { ImageResponse } from "next/og";
import { fetchQuery } from "convex/nextjs";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { difficultyLabel, formatMinutes } from "@/lib/labels";
import { peopleLabel } from "@/lib/portions";
import { ogFonts } from "@/lib/og-fonts";
import { ogPhoto } from "@/lib/og-photo";

// Route segment config
export const runtime = "edge";

// Image metadata
export const alt = "Рецепта в Онова за кухнята";
export const size = {
  width: 800,
  height: 420,
};
export const contentType = "image/png";

export default async function Image({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolvedParams = await params;
  const recipeId = resolvedParams.id as Id<"recipes">;
  const options = { ...size, fonts: await ogFonts() };

  try {
    // Fetch the recipe data from Convex
    const recipe = await fetchQuery(api.recipes.getPublic, { id: recipeId });

    if (!recipe) {
      return new ImageResponse(
        (
          <div tw="flex h-full w-full items-center justify-center bg-zinc-900 text-white text-4xl font-bold">
            Няма такава рецепта
          </div>
        ),
        options
      );
    }

    const photo = recipe.imageUrl ? await ogPhoto(recipe.imageUrl) : null;
    // Long names still have to fit; the words are never cut mid-letter
    const letters = recipe.title.length;
    const titleSize = photo ? (letters > 60 ? 28 : letters > 24 ? 36 : 48) : letters > 60 ? 34 : letters > 32 ? 42 : 64;
    const pill = "mr-3 px-3 py-1 rounded-full border border-zinc-700 text-zinc-300 text-sm";

    return new ImageResponse(
      (
        <div tw="flex h-full w-full bg-zinc-900 text-white" style={{ fontFamily: "Geist" }}>
          {photo ? (
            <div tw="flex w-1/2 h-full bg-zinc-800 border-r-4 border-[#d02e1e]">
              {/* next/og takes the bytes too; the DOM type doesn't know */}
              <img src={photo as unknown as string} tw="w-full h-full" alt="" style={{ objectFit: "cover" }} />
            </div>
          ) : (
            // No photo: the whole card is the name, behind the red edge
            <div tw="flex w-4 h-full bg-[#d02e1e]" />
          )}

          <div tw="flex flex-col flex-1 h-full p-8 justify-between">
            <div tw="flex flex-col">
              <span tw="text-[#f0604f] font-bold text-lg mb-4">онова за кухнята</span>
              <div tw="flex font-bold tracking-tight" style={{ fontSize: titleSize, lineHeight: 1.1 }}>
                {recipe.title}
              </div>
              {recipe.description && (
                <div
                  tw="text-xl text-zinc-400 leading-snug mt-4"
                  style={{ display: "block", lineClamp: photo && letters <= 24 ? 3 : 2 }}
                >
                  {recipe.description}
                </div>
              )}
            </div>

            <div tw="flex flex-col">
              <div tw="flex mb-4">
                {recipe.cookingTime && <span tw={pill}>{formatMinutes(recipe.cookingTime)}</span>}
                {recipe.servings && <span tw={pill}>За {peopleLabel(recipe.servings)}</span>}
                {recipe.difficulty && <span tw={pill}>{difficultyLabel(recipe.difficulty)}</span>}
              </div>
              <span tw="text-lg text-zinc-300 font-medium">
                {recipe.authorName ? `от ${recipe.authorName}` : "Рецепта"}
              </span>
            </div>
          </div>
        </div>
      ),
      options
    );
  } catch {
    return new ImageResponse(
      (
        <div tw="flex h-full w-full items-center justify-center bg-zinc-900 text-white text-4xl" style={{ fontFamily: "Geist" }}>
          Онова за кухнята
        </div>
      ),
      options
    );
  }
}
