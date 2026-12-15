import { z } from "zod";
import {
  describeDrawingStyle, drawingStyleRecipeSchema, drawingStyleVisualProfileSchema,
  type DrawingStyleRecipe,
} from "../../ai/studio-drawing-style-model";
import type { PlotrArtStyleDna, PlotrDocumentState } from "./story-beat-types";

const trait = z.string().trim().min(1).max(90);
/** 이미지 분석은 관찰하지 못한 특징을 limitations에 명시한다. 숫자는 생성 지시용 추정값이다. */
export const storyStyleAnalysisSchema = z.object({
  recipe: z.object({
    name: z.string().trim().min(1).max(48),
    line: trait, figure: trait, color: trait, texture: trait, background: trait,
    visualProfile: drawingStyleVisualProfileSchema,
  }).strict(),
  limitations: z.array(z.string().trim().min(1).max(180)).max(4),
}).strict();
export type StoryStyleAnalysis = z.infer<typeof storyStyleAnalysisSchema>;
export interface StoryStyleAnalysisReceipt extends StoryStyleAnalysis {
  readonly provider: string;
  readonly model: string;
  readonly analyzedAtIso: string;
  readonly inputFingerprint: string;
}
export type StoryStyleDocumentChange = (
  document: PlotrDocumentState, guard?: () => boolean,
) => boolean | void | Promise<boolean | void>;

export function applyStoryStyleRecipe(document: PlotrDocumentState, input: DrawingStyleRecipe): PlotrDocumentState {
  const recipe = drawingStyleRecipeSchema.parse(input);
  return {
    ...document,
    artStyle: { ...document.artStyle, ...recipe.visualProfile, presetId: "custom", labelKo: recipe.name, traitRecipe: recipe },
    updatedAtIso: new Date().toISOString(),
  };
}
/** 저장한 특징 설명만으로도 생성한다. 참조 이미지가 없는 보관함 항목을 이미지 참조라고 표시하지 않는다. */
export function describeStoryStyle(style: PlotrArtStyleDna): string {
  if (style.traitRecipe) {
    const recipe = drawingStyleRecipeSchema.parse(style.traitRecipe);
    const profile = recipe.visualProfile ? { lineWeight: style.lineWeight, proportionStyle: style.proportionStyle, coloringTone: style.coloringTone, textureGrain: style.textureGrain, backgroundAtmosphere: style.backgroundAtmosphere } : undefined;
    return `Art direction: ${describeDrawingStyle(recipe, true)}${profile ? `\nVisual profile: ${JSON.stringify(profile)}` : ""}`;
  }
  const { referenceImages: _references, ...profile } = style;
  return `Art style: ${JSON.stringify(profile)}`;
}
