import { z } from "zod";
import { PREDEFINED_TAGS, RECIPE_LIMITS as L } from "./constants";

/** An optional whole number typed in a form, where empty means not given. */
function optionalNumber(min: number, max: number, message: string) {
  return z
    .preprocess(
      (val) => (val === "" || val === null || val === undefined ? undefined : Number(val)),
      z.number({ message }).min(min, { message }).max(max, { message }).optional()
    )
    .optional();
}

/** Rows of a list. Blank ones are fine while typing; saving leaves them out. */
function rows(what: string, rowMax: number, none: string, max: number, tooMany: string) {
  return z
    .array(
      z.object({
        id: z.number(),
        value: z.string().max(rowMax, { message: `${what} може да е най-много ${rowMax} знака.` }),
      })
    )
    .refine((list) => list.some((row) => row.value.trim()), { message: none })
    .refine((list) => list.filter((row) => row.value.trim()).length <= max, { message: tooMany });
}

export const recipeSchema = z.object({
  title: z.string().trim().min(2, { message: "Дай заглавие от поне 2 знака." })
    .max(L.title, { message: `Заглавието може да е най-много ${L.title} знака.` }),
  // A photo and a description help, but nobody should be stopped without them
  description: z.string().trim()
    .max(L.description, { message: `Описанието може да е най-много ${L.description} знака.` }),
  cookingTime: optionalNumber(1, L.cookingTime, `Времето трябва да е между 1 и ${L.cookingTime} минути.`),
  calories: optionalNumber(0, L.calories, `Калориите трябва да са между 0 и ${L.calories}.`),
  servings: optionalNumber(1, L.servings, `Рецептата може да е за 1 до ${L.servings} души.`),
  // null when there's none: react-hook-form shows the loaded value again for undefined
  difficulty: z.enum(["Easy", "Medium", "Hard"]).nullish(),
  ingredients: rows("Съставката", L.ingredientLength, "Добави поне една съставка.", L.ingredients,
    `Рецептата може да има най-много ${L.ingredients} съставки.`),
  steps: rows("Стъпката", L.stepLength, "Добави поне една стъпка.", L.steps,
    `Рецептата може да има най-много ${L.steps} стъпки.`),
  tags: z.array(z.string()).refine((tags) => tags.every((tag) => (PREDEFINED_TAGS as unknown as string[]).includes(tag)), {
    message: "Има непознат етикет.",
  }).optional(),
  isPublic: z.boolean().default(true),
});

export type RecipeFormValues = z.infer<typeof recipeSchema>;
