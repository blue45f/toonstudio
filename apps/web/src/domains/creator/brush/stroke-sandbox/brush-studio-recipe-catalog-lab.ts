import { BRUSH_STUDIO_V6_TOPOLOGIES } from "./brush-studio-topology-catalog";
import { isBrushStudioV6ProceduralModel } from "./brush-studio-procedural-family-catalog";
import { BRUSH_STUDIO_V6_CORE_RECIPE_SEEDS } from "./brush-studio-recipe-catalog-core";
import { BRUSH_STUDIO_V6_KM7_SPECTRAL_RECIPE_SEEDS } from "./brush-studio-recipe-catalog-km7-spectral";
import { BRUSH_STUDIO_V6_MIXBOX_RECIPE_SEEDS } from "./brush-studio-recipe-catalog-mixbox";
import { BRUSH_STUDIO_V6_PROCEDURAL_RECIPE_SEEDS } from "./brush-studio-recipe-catalog-procedural";
import { BRUSH_STUDIO_V6_SHOWCASE_RECIPE_SEEDS } from "./brush-studio-recipe-catalog-showcase";
import { BRUSH_STUDIO_V7_MATERIAL_RECIPE_SEEDS } from "./brush-studio-recipe-catalog-material";
import { BRUSH_STUDIO_V7_ADVANCED_RECIPE_SEEDS } from "./brush-studio-recipe-catalog-material-advanced";
import { BRUSH_STUDIO_V8_RECIPE_SEEDS } from "./brush-studio-recipe-catalog";
import { BRUSH_STUDIO_V10_EXTREME_KM38_RECIPE_SEEDS } from "./brush-studio-recipe-catalog-extreme-km38";
import { BRUSH_STUDIO_V9_WEBTOON_MASTER_RECIPE_SEEDS } from "./brush-studio-recipe-catalog-webtoon-master";
import { BRUSH_STUDIO_V6_TEXTURE_RECIPE_SEEDS } from "./brush-studio-recipe-catalog-texture";
import { defineBrushStudioV6RecipeSeed } from "./brush-studio-recipe-types";

export type { BrushStudioV6RecipeSeed } from "./brush-studio-recipe-types";

export const BRUSH_STUDIO_V6_RECIPE_SEEDS = Object.freeze([
  ...BRUSH_STUDIO_V6_CORE_RECIPE_SEEDS,
  ...BRUSH_STUDIO_V6_SHOWCASE_RECIPE_SEEDS,
  ...BRUSH_STUDIO_V7_MATERIAL_RECIPE_SEEDS,
  ...BRUSH_STUDIO_V7_ADVANCED_RECIPE_SEEDS,
  ...BRUSH_STUDIO_V8_RECIPE_SEEDS,
  ...BRUSH_STUDIO_V9_WEBTOON_MASTER_RECIPE_SEEDS,
  ...BRUSH_STUDIO_V10_EXTREME_KM38_RECIPE_SEEDS,
  ...BRUSH_STUDIO_V6_KM7_SPECTRAL_RECIPE_SEEDS,
  ...BRUSH_STUDIO_V6_TEXTURE_RECIPE_SEEDS,
  ...BRUSH_STUDIO_V6_MIXBOX_RECIPE_SEEDS,
  // 절차 계열은 모델별 도포 재료가 달라 전용 시드 파일(recipe-catalog-procedural)이 레시피를 만든다.
  ...BRUSH_STUDIO_V6_TOPOLOGIES.filter((entry) => !isBrushStudioV6ProceduralModel(entry.model)).map((entry) => defineBrushStudioV6RecipeSeed(
    entry.recipeId,
    entry.label,
    entry.group ?? "획 구조·물리",
    entry.description,
    {
      slots: {
        motion: "motion-direct",
        carrier: entry.id,
        surface: "surface-kent",
        pigment: "pigment-spectral",
      },
      tuning: entry.tuning,
    },
  )),
  ...BRUSH_STUDIO_V6_PROCEDURAL_RECIPE_SEEDS,
]);
