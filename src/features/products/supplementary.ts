import { z } from "zod";

export type ProductFaqItem = {
  id: string;
  question: string;
  answer: string;
};

export const productFaqItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  question: z.string().trim().min(3, "FAQ question must be at least 3 characters.").max(240),
  answer: z.string().trim().min(3, "FAQ answer must be at least 3 characters.").max(2000),
});

export const productIngredientsSchema = z
  .array(z.string().trim().min(1, "Ingredient cannot be empty.").max(120))
  .max(50, "At most 50 ingredients are allowed.");

export const productHowToUseSchema = z
  .array(z.string().trim().min(1, "Usage step cannot be empty.").max(500))
  .max(20, "At most 20 usage steps are allowed.");

export const productAdditionalInfoSchema = z
  .string()
  .trim()
  .max(4000, "Additional information must be at most 4000 characters.")
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v && v.length > 0 ? v : null));

export const productFaqsSchema = z
  .array(productFaqItemSchema)
  .max(20, "At most 20 FAQs are allowed.");

export function parseProductIngredientsJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = productIngredientsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function parseProductHowToUseJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = productHowToUseSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function parseProductFaqsJson(raw: string | null | undefined): ProductFaqItem[] {
  if (!raw) return [];
  try {
    const parsed = productFaqsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}
