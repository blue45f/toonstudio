import { z } from "zod";
import { STUDIO_LOOKS, type StudioLook } from "../workspace/looks";

export const STYLE_TRAITS = ["line", "figure", "color", "texture", "background"] as const;
export const drawingStyleLooks = [
  { id: "pen-drawing", en: "Pen and ink" }, { id: "sumi-e-webtoon", en: "Ink wash" },
  { id: "classic-manga", en: "Black-and-white manga" }, { id: "american-comic", en: "Color halftone" },
  { id: "noir", en: "Noir" }, { id: "golden-hour", en: "Golden hour" },
].flatMap(item => {
  const look = STUDIO_LOOKS.find(preset => preset.id === item.id);
  return look ? [{ look, en: item.en }] : [];
});
const trait = z.string().trim().max(90);
export const drawingStyleVisualProfileSchema = z.object({
  lineWeight: z.number().finite().min(0).max(12),
  proportionStyle: z.enum(["sd", "webtoon", "realistic"]),
  coloringTone: z.enum(["cel", "watercolor", "monochrome", "cinematic"]),
  textureGrain: z.number().finite().min(0).max(100),
  backgroundAtmosphere: z.string().trim().max(180),
}).strict();

export const drawingStyleRecipeSchema = z.object({
  name: z.string().trim().min(1).max(48),
  line: trait, figure: trait, color: trait, texture: trait, background: trait,
  lookId: z.string().refine(id => drawingStyleLooks.some(({ look }) => look.id === id)).optional(),
  contrastOffset: z.number().int().min(-50).max(50).optional(),
  visualProfile: drawingStyleVisualProfileSchema.optional(),
}).refine(recipe => Boolean(recipe.lookId) || STYLE_TRAITS.some(key => recipe[key].length > 0));
export type DrawingStyleRecipe = z.infer<typeof drawingStyleRecipeSchema>;
export const blankDrawingStyle: DrawingStyleRecipe = {
  name: "", line: "", figure: "", color: "", texture: "", background: "",
};

export function describeDrawingStyle(recipe: DrawingStyleRecipe, english = false): string {
  const labels = english
    ? ["Line", "Proportions", "Color and shade", "Texture", "Background"]
    : ["선", "인물 비례", "채색과 명암", "질감", "배경"];
  const selected = drawingStyleLooks.find(item => item.look.id === recipe.lookId);
  const treatment = selected ? [(english ? "Image treatment · " + selected.en : "이미지 보정 · " + selected.look.label)
    + (recipe.contrastOffset ? " (" + (english ? "contrast " : "대비 ") + signedOffset(recipe.contrastOffset) + ")" : "")] : [];
  return treatment.concat(STYLE_TRAITS.flatMap((key, index) =>
    recipe[key].trim() ? [labels[index] + " · " + recipe[key].trim()] : [],
  )).join("\n");
}

function signedOffset(offset: number) {
  return offset > 0 ? "+" + offset : String(offset);
}

export function imageLookForDrawingStyle(recipe: DrawingStyleRecipe): StudioLook | undefined {
  const base = drawingStyleLooks.find(item => item.look.id === recipe.lookId)?.look;
  if (!base) return undefined;
  const offset = recipe.contrastOffset ?? 0;
  if (!offset) return base;
  return { ...base, patch: { ...base.patch, contrast: Math.max(-100, Math.min(100, (base.patch.contrast ?? 0) + offset)) } };
}

