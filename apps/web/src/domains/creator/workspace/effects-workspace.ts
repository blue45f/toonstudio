/**
 * Purpose-built effect recipes and deterministic stack diagnostics.
 *
 * This module intentionally composes the existing StudioAdjustmentStack only. It does not add a
 * second effect document model or claim a renderer that the Studio does not have. As a result,
 * recipe application automatically inherits the existing save, undo, filter-mask, Worker and
 * export boundaries.
 */

import {
  STUDIO_ADJUSTMENT_ENGINE_IDS,
  STUDIO_ADJUSTMENT_STACK_MAX_SERIALIZED_BYTES,
  admitStudioAdjustmentStack,
  createEmptyStudioAdjustmentStack,
  normalizeStudioAdjustmentStack,
  studioAdjustmentDefaultParams,
  studioAdjustmentStackSerializedByteLength,
  type StudioAdjustmentEngineId,
  type StudioAdjustmentEntry,
  type StudioAdjustmentStack,
} from "../filter/adjustment-stack";
import { studioEffectRecipeEnglishWords } from "./effect-recipe-copy";
import { studioEffectStackMessages } from "./effect-stack-messages";
import {
  type StudioEffectRecipeCategory,
  type StudioEffectRecipeApplyMode,
  type StudioEffectCostTier,
  type StudioEffectRecipe,
  type StudioEffectRecipeApplicationReceipt,
  type StudioEffectStackDiagnostics,
  STUDIO_EFFECT_RECIPES,
} from "./effects-recipe-catalog";

export {
  STUDIO_EFFECT_RECIPE_VERSION,
  STUDIO_EFFECT_RECIPE_CATEGORY_ORDER,
  STUDIO_EFFECT_RECIPES,
} from "./effects-recipe-catalog";
export type {
  StudioEffectRecipeCategory,
  StudioEffectRecipeApplyMode,
  StudioEffectCostTier,
  StudioEffectDiagnosticSeverity,
  StudioEffectRecipeEntry,
  StudioEffectRecipe,
  StudioEffectRecipeApplicationReceipt,
  StudioEffectDiagnosticMessage,
  StudioEffectStackDiagnostics,
} from "./effects-recipe-catalog";

const CATEGORY_LABELS: Readonly<Record<StudioEffectRecipeCategory, string>> = Object.freeze({
  restore: "복원",
  "line-art": "선화",
  color: "색감",
  light: "빛·초점",
  motion: "동작·왜곡",
  print: "인쇄·톤",
  stylize: "재질·화풍",
});

export function studioEffectRecipeCategoryLabel(category: StudioEffectRecipeCategory): string {
  return CATEGORY_LABELS[category];
}

export function studioEffectRecipeById(recipeId: string): StudioEffectRecipe | null {
  return STUDIO_EFFECT_RECIPES.find((recipe) => recipe.id === recipeId) ?? null;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function studioEffectSearchTokens(value: string): readonly string[] {
  const normalized = normalizeSearchText(value).slice(0, 256);
  if (!normalized) return [];
  return normalized.split(/\s+/u).filter(Boolean).slice(0, 12);
}

export function searchStudioEffectRecipes(
  query: string,
  category: StudioEffectRecipeCategory | "all" = "all",
): readonly StudioEffectRecipe[] {
  const needles = studioEffectSearchTokens(query);
  return STUDIO_EFFECT_RECIPES.filter((recipe) => {
    if (category !== "all" && recipe.category !== category) return false;
    if (needles.length === 0) return true;
    const haystack = normalizeSearchText([
      recipe.title,
      recipe.description,
      studioEffectRecipeCategoryLabel(recipe.category),
      ...recipe.tags,
      studioEffectRecipeEnglishWords(recipe),
    ].join(" "));
    return needles.every((needle) => haystack.includes(needle));
  });
}

function nextRecipeRun(
  existingIds: ReadonlySet<string>,
  recipeId: string,
): number {
  const prefix = `fxr-${recipeId}-`;
  let highest = 0;
  for (const id of existingIds) {
    if (!id.startsWith(prefix)) continue;
    const match = id.slice(prefix.length).match(/^(\d+)-/u);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return highest + 1;
}

function recipeEntries(
  base: StudioAdjustmentStack,
  recipe: StudioEffectRecipe,
): StudioAdjustmentEntry[] {
  const ids = new Set(base.entries.map((entry) => entry.id));
  const run = nextRecipeRun(ids, recipe.id);
  return recipe.entries.map((entry, index) => {
    if (!STUDIO_ADJUSTMENT_ENGINE_IDS.includes(entry.engine)) {
      throw new Error(`Unsupported effect recipe engine: ${entry.engine}`);
    }
    const id = `fxr-${recipe.id}-${run}-${index + 1}`.slice(0, 80);
    ids.add(id);
    const opacity = entry.opacity === undefined
      ? undefined
      : Math.max(0, Math.min(1, entry.opacity));
    return {
      id,
      engine: entry.engine,
      enabled: true,
      ...(opacity !== undefined && opacity < 1 ? { opacity } : {}),
      params: {
        ...studioAdjustmentDefaultParams(entry.engine),
        ...entry.params,
      },
    };
  });
}

export function applyStudioEffectRecipe(
  stack: unknown,
  recipeId: string,
  mode: StudioEffectRecipeApplyMode = "append",
): StudioEffectRecipeApplicationReceipt {
  const current = normalizeStudioAdjustmentStack(stack);
  const recipe = studioEffectRecipeById(recipeId);
  if (!recipe) {
    return {
      status: "unknown-recipe",
      stack: current,
      recipe: null,
      mode,
      addedCount: 0,
      replacedCount: 0,
      serializedBytes: studioAdjustmentStackSerializedByteLength(current),
      maximumSerializedBytes: STUDIO_ADJUSTMENT_STACK_MAX_SERIALIZED_BYTES,
    };
  }

  const base = mode === "replace" ? createEmptyStudioAdjustmentStack() : current;
  const additions = recipeEntries(base, recipe);
  const admission = admitStudioAdjustmentStack({
    version: base.version,
    entries: [...base.entries, ...additions],
  }, current);
  const accepted = admission.status === "accepted";

  return {
    status: admission.status,
    stack: admission.stack,
    recipe,
    mode,
    addedCount: accepted ? additions.length : 0,
    replacedCount: accepted && mode === "replace" ? current.entries.length : 0,
    serializedBytes: admission.serializedBytes,
    maximumSerializedBytes: admission.maximumSerializedBytes,
  };
}

function nextDuplicateId(entries: readonly StudioAdjustmentEntry[], sourceId: string): string {
  const existing = new Set(entries.map((entry) => entry.id));
  const stem = `${sourceId}-copy`.slice(0, 72);
  if (!existing.has(stem)) return stem;
  let suffix = 2;
  while (existing.has(`${stem}-${suffix}`.slice(0, 80))) suffix += 1;
  return `${stem}-${suffix}`.slice(0, 80);
}

/** Duplicate next to the source, preserving its exact engine parameters and opacity. */
export function duplicateStudioEffectEntry(
  stack: unknown,
  entryId: string,
): StudioAdjustmentStack {
  const current = normalizeStudioAdjustmentStack(stack);
  const sourceIndex = current.entries.findIndex((entry) => entry.id === entryId);
  if (sourceIndex < 0) return current;
  const source = current.entries[sourceIndex]!;
  const duplicate: StudioAdjustmentEntry = {
    ...source,
    id: nextDuplicateId(current.entries, source.id),
    params: { ...source.params },
  };
  return admitStudioAdjustmentStack({
    version: current.version,
    entries: [
      ...current.entries.slice(0, sourceIndex + 1),
      duplicate,
      ...current.entries.slice(sourceIndex + 1),
    ],
  }, current).stack;
}

/** Reset parameters and opacity while preserving the entry identity and visibility state. */
export function resetStudioEffectEntry(
  stack: unknown,
  entryId: string,
): StudioAdjustmentStack {
  const current = normalizeStudioAdjustmentStack(stack);
  if (!current.entries.some((entry) => entry.id === entryId)) return current;
  return admitStudioAdjustmentStack({
    version: current.version,
    entries: current.entries.map((entry) => entry.id === entryId
      ? {
        id: entry.id,
        engine: entry.engine,
        enabled: entry.enabled,
        params: studioAdjustmentDefaultParams(entry.engine),
      }
      : entry),
  }, current).stack;
}

const HEAVY_ENGINES = new Set<StudioAdjustmentEngineId>([
  "lens-blur",
  "field-iris-blur",
  "tilt-shift-blur",
  "selective-gaussian-blur",
  "surface-blur",
  "edge-aware-denoise",
  "dust-scratches",
  "watercolor",
  "diffuse-glow",
  "god-rays",
  "stained-glass",
]);

const BLUR_ENGINES = new Set<StudioAdjustmentEngineId>([
  "blur",
  "gaussian-blur",
  "motion-blur",
  "spin-blur",
  "zoom-blur",
  "lens-blur",
  "field-iris-blur",
  "tilt-shift-blur",
  "selective-gaussian-blur",
  "tileable-blur",
  "surface-blur",
  "dust-scratches",
  "diffuse-glow",
]);

const GEOMETRY_ENGINES = new Set<StudioAdjustmentEngineId>([
  "wave-warp",
  "ripple-warp",
  "fisheye",
  "twirl",
  "pinch-bloat",
  "lens-distortion",
  "polar-coordinates",
  "offset",
]);

const MONO_OR_THRESHOLD_ENGINES = new Set<StudioAdjustmentEngineId>([
  "grayscale", "ink-threshold", "line-extraction", "photocopy", "ordered-dither",
]);

const BASE_COST_POINTS: Readonly<Record<StudioAdjustmentEngineId, number>> = Object.freeze({
  "brightness-contrast": 1, "shadow-highlight": 2, levels: 1, curves: 1, "hue-saturation": 1, "color-balance": 1,
  "channel-mixer": 1, "gradient-map": 1, invert: 1, grayscale: 1, sepia: 1, posterize: 1, exposure: 1,
  blur: 2,
  sharpen: 2,
  "smart-sharpen": 3,
  "unsharp-mask": 3,
  "median-despeckle": 3,
  "high-pass": 2,
  noise: 2,
  "film-grain-pro": 2,
  "rgb-noise": 2,
  "salt-pepper": 2,
  "line-cleanup": 3,
  "screentone-removal": 4,
  "jpeg-artifact-reduction": 5,
  "edge-aware-denoise": 7,
  "dust-scratches": 6,
  "difference-of-gaussians": 4,
  "color-to-alpha": 3,
  screentone: 3,
  "color-halftone": 4,
  pixelate: 2,
  "ink-threshold": 2,
  "line-extraction": 3,
  "chromatic-aberration": 3,
  "edge-detect": 3,
  emboss: 3,
  solarize: 2,
  "oil-paint": 6,
  morphology: 3,
  offset: 3,
  "custom-convolution": 3,
  clouds: 4,
  "gaussian-blur": 4,
  "motion-blur": 5,
  "spin-blur": 6,
  "zoom-blur": 6,
  "lens-blur": 8,
  "field-iris-blur": 10,
  "tilt-shift-blur": 9,
  "selective-gaussian-blur": 7,
  "tileable-blur": 5,
  "surface-blur": 6,
  "crystal-mosaic": 5,
  "pencil-sketch": 4,
  crosshatch: 4,
  "ordered-dither": 2,
  "glowing-edges": 5,
  cutout: 4,
  "retro-film": 4,
  watercolor: 7,
  "diffuse-glow": 5,
  "wave-warp": 5,
  "ripple-warp": 5,
  fisheye: 5,
  twirl: 5,
  "pinch-bloat": 5,
  "lens-distortion": 5,
  "perlin-texture": 5,
  pointillize: 6,
  "stained-glass": 7,
  "poster-edges": 5,
  photocopy: 4,
  "normal-map": 5,
  "god-rays": 8,
  "polar-coordinates": 6,
  "flow-based-abstraction": 7,
  "pencil-art": 6,
  smoothing: 4,
  "sharp-strong": 4,
  "sphere-warp": 5,
  "zigzag-warp": 5,
  "panorama-warp": 5,
  "line-width-correct": 5,
  "film-camera-style": 4,
});

function numericParam(
  entry: StudioAdjustmentEntry,
  key: string,
  fallback = 0,
): number {
  const value = entry.params[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function entryCostPoints(entry: StudioAdjustmentEntry): number {
  let cost = BASE_COST_POINTS[entry.engine];
  if (BLUR_ENGINES.has(entry.engine)) {
    const radius = Math.max(
      numericParam(entry, "radius"),
      numericParam(entry, "maximumBlurRadius"),
    );
    if (radius >= 18) cost += 3;
    else if (radius >= 8) cost += 1;
  }
  const samples = numericParam(entry, "sampleCount");
  if (samples >= 40) cost += 4;
  else if (samples >= 24) cost += 2;
  const detail = numericParam(entry, "detail");
  if (detail >= 180) cost += 2;
  return cost;
}

/**
 * Hardware-independent heuristic. It detects composition risks; it is not a frame-time benchmark.
 */
export function diagnoseStudioEffectStack(
  stack: unknown,
  bt: (ko: string, en: string) => string = (ko) => ko,
): StudioEffectStackDiagnostics {
  const current = normalizeStudioAdjustmentStack(stack);
  const zeroOpacityCount = current.entries.filter((entry) => entry.enabled && entry.opacity === 0).length;
  const active = current.entries.filter((entry) => entry.enabled && entry.opacity !== 0);
  const disabledCount = current.entries.length - active.length - zeroOpacityCount;
  const costPoints = active.reduce((sum, entry) => sum + entryCostPoints(entry), 0);
  const tier: StudioEffectCostTier = costPoints <= 8
    ? "light"
    : costPoints <= 26
      ? "balanced"
      : "heavy";
  const recommendedPreviewScale = tier === "heavy" ? 0.5 : tier === "balanced" ? 0.75 : 1;
  const expensive = active.filter((entry) => HEAVY_ENGINES.has(entry.engine));
  const blurEntries = active.filter((entry) => BLUR_ENGINES.has(entry.engine));
  const geometryEntries = active.filter((entry) => GEOMETRY_ENGINES.has(entry.engine));
  const colorToAlphaIndex = active.findIndex((entry) => entry.engine === "color-to-alpha");
  const firstMonoIndex = active.findIndex((entry) => MONO_OR_THRESHOLD_ENGINES.has(entry.engine));
  const colorAfterMono = firstMonoIndex >= 0 && active.slice(firstMonoIndex + 1).some((entry) =>
    entry.engine === "hue-saturation"
    || entry.engine === "color-balance"
    || entry.engine === "channel-mixer"
    || entry.engine === "gradient-map"
  );
  const messages = studioEffectStackMessages({
    active,
    expensive,
    blurCount: blurEntries.length,
    geometry: geometryEntries,
    effectsAfterTransparency: colorToAlphaIndex >= 0 && colorToAlphaIndex < active.length - 1,
    colorAfterMono,
    zeroOpacityCount,
  }, bt);

  return {
    entryCount: current.entries.length,
    activeCount: active.length,
    disabledCount,
    zeroOpacityCount,
    costPoints,
    tier,
    recommendedPreviewScale,
    expensiveEngineCount: expensive.length,
    messages,
  };
}

export function studioEffectCostTierLabel(tier: StudioEffectCostTier): string {
  switch (tier) {
    case "light": return "가벼움";
    case "balanced": return "균형";
    case "heavy": return "고부하";
  }
}

export function estimateStudioEffectRecipeCost(recipe: StudioEffectRecipe): StudioEffectStackDiagnostics {
  const receipt = applyStudioEffectRecipe(undefined, recipe.id, "replace");
  return diagnoseStudioEffectStack(receipt.stack);
}
