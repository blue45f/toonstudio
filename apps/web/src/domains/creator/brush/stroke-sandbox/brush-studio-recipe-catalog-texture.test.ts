import { describe, expect, it } from "vitest";

import {
  applyStudioBrushTextureV1,
  normalizeStudioBrushTextureSettingsV1,
  studioBrushTextureIsActiveV1,
} from "../studio-brush-texture-combine";
import { STUDIO_BRUSH_GRAIN_TILE_CELLS, resolveStudioBrushGrainTileTexels } from "../studio-brush-grain-tile";
import { deferStudioBrushGrainTileAlphaMap } from "../studio-brush-grain-tile-composition";

import { BRUSH_STUDIO_V6_RECIPE_SEEDS } from "./brush-studio-recipe-catalog-lab";
import {
  BRUSH_STUDIO_V6_TEXTURE_RECIPE_GROUP,
  BRUSH_STUDIO_V6_TEXTURE_RECIPE_SEEDS,
  BRUSH_STUDIO_V6_TEXTURE_RECIPE_SPECS,
  brushStudioV6TextureRecipeGrainSettings,
  brushStudioV6TextureRecipeSpec,
} from "./brush-studio-recipe-catalog-texture";
import {
  createBrushStudioV6Program,
  normalizeBrushStudioV6Program,
} from "./brush-studio-engine";

const EXPECTED_IDS = [
  "texture-chalk",
  "texture-canvas-oil",
  "texture-halftone-tone",
  "texture-rough-charcoal",
  "texture-fibre-pencil",
  "texture-granule-wash",
] as const;

describe("texture default brush preset set — seeds & specs", () => {
  it("ships the six named texture presets in the 텍스처 group", () => {
    expect(BRUSH_STUDIO_V6_TEXTURE_RECIPE_SEEDS.map((seed) => seed.id)).toEqual([...EXPECTED_IDS]);
    for (const seed of BRUSH_STUDIO_V6_TEXTURE_RECIPE_SEEDS) {
      expect(seed.group).toBe(BRUSH_STUDIO_V6_TEXTURE_RECIPE_GROUP);
      expect(seed.label.length).toBeGreaterThan(0);
      expect(seed.description.length).toBeGreaterThan(0);
    }
  });

  it("keeps seeds and texture specs in exact 1:1 correspondence", () => {
    expect(BRUSH_STUDIO_V6_TEXTURE_RECIPE_SPECS.map((spec) => spec.recipeId)).toEqual([
      ...EXPECTED_IDS,
    ]);
    for (const spec of BRUSH_STUDIO_V6_TEXTURE_RECIPE_SPECS) {
      expect(brushStudioV6TextureRecipeSpec(spec.recipeId)).toBe(spec);
      // depth is authored explicitly — the resolver never relies on amount injection.
      expect(typeof spec.texture.depth).toBe("number");
      expect(spec.texture.depth!).toBeGreaterThan(0);
    }
    expect(brushStudioV6TextureRecipeSpec("texture-unknown")).toBeNull();
    expect(brushStudioV6TextureRecipeGrainSettings("texture-unknown")).toBeNull();
  });

  it("registers the presets in the full catalog without id collisions", () => {
    const ids = BRUSH_STUDIO_V6_RECIPE_SEEDS.map((seed) => seed.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of EXPECTED_IDS) expect(ids).toContain(id);
  });

  it("uses only engine node ids that survive program normalization unchanged", () => {
    for (const seed of BRUSH_STUDIO_V6_TEXTURE_RECIPE_SEEDS) {
      const created = createBrushStudioV6Program(seed.id);
      const normalized = normalizeBrushStudioV6Program(created);
      // An unknown slot id would be silently replaced by normalize — equality
      // with the created program proves every authored slot id is real.
      expect(normalized.slots).toEqual(created.slots);
      expect(normalized.tuning).toEqual(created.tuning);
    }
  });
});

describe("texture default brush preset set — grain wiring", () => {
  it("normalizes every spec losslessly onto the pattern tile + texture section", () => {
    for (const spec of BRUSH_STUDIO_V6_TEXTURE_RECIPE_SPECS) {
      const grain = brushStudioV6TextureRecipeGrainSettings(spec.recipeId);
      expect(grain).not.toBeNull();
      expect(grain!.tile).toEqual({ kind: "builtin", id: `pattern:${spec.patternStyleId}` });
      expect(grain!.source).toBeUndefined();
      expect(grain!.space).toBe(spec.grainSpace);
      // The spec authors one whole tile in CSS px; the stroke path stores the width of one cell.
      expect(grain!.scale * STUDIO_BRUSH_GRAIN_TILE_CELLS).toBe(spec.grainScale);
      expect(grain!.contrast).toBe(spec.grainContrast);
      expect(grain!.seed).toBe(spec.grainSeed);
      expect(grain!.amount).toBe(spec.texture.depth);
      // The authored texture section round-trips normalization unchanged —
      // no value was clamped or dropped on the way into the stroke path.
      expect(grain!.texture).toEqual(normalizeStudioBrushTextureSettingsV1(spec.texture));
      expect(grain!.texture!.mode).toBe(spec.texture.mode);
      expect(studioBrushTextureIsActiveV1(grain!.texture!)).toBe(true);
    }
  });

  it("covers the combine modes and pattern styles the set promises", () => {
    const modes = new Set(BRUSH_STUDIO_V6_TEXTURE_RECIPE_SPECS.map((spec) => spec.texture.mode));
    expect(modes).toEqual(new Set(["height", "overlay", "linear-height", "subtract"]));
    const styles = new Set(BRUSH_STUDIO_V6_TEXTURE_RECIPE_SPECS.map((spec) => spec.patternStyleId));
    expect(styles).toEqual(new Set(["noise", "canvas-weave", "halftone-dots", "paper-fibre"]));
  });
});

/** The alphas a stroke deposits for one fully inked dab of the recipe, through the renderer's own composition. */
function strokeDabAlphas(recipeId: string, size: number, strokeSeed?: number): Float32Array {
  const grain = brushStudioV6TextureRecipeGrainSettings(recipeId)!;
  return deferStudioBrushGrainTileAlphaMap({
    tip: { size, alphas: new Float32Array(size * size).fill(1), shape: "round", softness: 0, custom: true, revision: `recipe-tip:${size}` },
    tile: resolveStudioBrushGrainTileTexels(grain.tile!),
    grain,
    centerX: size / 2,
    centerY: size / 2,
    radiusX: size / 2,
    radiusY: size / 2,
    angleRadians: 0,
    strokeOriginX: 0,
    strokeOriginY: 0,
    strokeSeed: strokeSeed ?? grain.seed,
    erasing: false,
  }).alphas;
}

describe("texture default brush preset set — what a stroke deposits", () => {
  it("height presets leave the pattern peaks empty and ink the valleys", () => {
    // texture-chalk: height reach = 12 · depth(≈0.06) · coverage(1) ≈ 0.72, so a
    // texel survives only where the levelled pattern stays below the reach.
    const spec = brushStudioV6TextureRecipeSpec("texture-chalk")!;
    const texture = normalizeStudioBrushTextureSettingsV1(spec.texture);
    const bright = applyStudioBrushTextureV1(texture, 1, 0.95, spec.grainSeed, 0);
    const dark = applyStudioBrushTextureV1(texture, 1, 0.1, spec.grainSeed, 0);
    expect(bright).toBe(0);
    expect(dark).toBeGreaterThan(0.4);

    const alphas = strokeDabAlphas("texture-chalk", 48);
    // The chalk texture must actually break coverage both ways — a flat dab
    // would mean the pattern never reached the combine module.
    expect(alphas.some((alpha) => alpha === 0)).toBe(true);
    expect(alphas.some((alpha) => alpha > 0)).toBe(true);
  });

  it("halftone inks only dot centres at the height reach, background stays 0", () => {
    // reach = 12 · (round(0.07·255)/255) ≈ 0.847 — no texel may exceed it,
    // and the dot field must produce both inked centres and empty background.
    const alphas = strokeDabAlphas("texture-halftone-tone", 48);
    expect(alphas.every((alpha) => alpha <= 0.85)).toBe(true);
    expect(alphas.some((alpha) => alpha === 0)).toBe(true);
    expect(Math.max(...alphas)).toBeGreaterThan(0.5);
  });

  it("depth jitter varies the chalk texture between strokes but stays deterministic", () => {
    const first = strokeDabAlphas("texture-chalk", 32, 1);
    expect(strokeDabAlphas("texture-chalk", 32, 1)).toEqual(first);
    expect(strokeDabAlphas("texture-chalk", 32, 2)).not.toEqual(first);
  });
});
