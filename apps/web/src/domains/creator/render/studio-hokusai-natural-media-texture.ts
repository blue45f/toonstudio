import {
  studioOssApplyMaterialColorChannel,
  studioOssDirectionalWaxSample,
  studioOssMaterialColorModeForProfile,
  studioOssOilBristleFilm,
} from "../studio-oss-brush-kernels";
import {
  studioHokusaiMaterialProfileIsCompatible,
  type StudioHokusaiMaterialProfileId,
} from "./studio-hokusai-natural-media-contract";
import type { StudioHokusaiNaturalMediaRenderPlan } from "./studio-hokusai-natural-media-plan";
import {
  STUDIO_HOKUSAI_NATURAL_MEDIA_TEXTURE_VERSION,
  type StudioHokusaiNaturalMediaTextureMetrics,
  type StudioHokusaiNaturalMediaPixelLayout,
  clampByte,
  valueNoise1d,
  valueNoise2d,
  type MaterialTextureSample,
  type NoiseEvaluationDiagnostics,
  dominantStrokeDirection,
  localStrokeDirectionResolver,
  pencilTexture,
  charcoalTexture,
  pigmentFields,
  chalkTexture,
} from "./studio-hokusai-natural-media-fields";

export {
  STUDIO_HOKUSAI_NATURAL_MEDIA_TEXTURE_VERSION,
  STUDIO_HOKUSAI_LOCAL_DIRECTION_INDEX_LIMITS,
} from "./studio-hokusai-natural-media-fields";
export type {
  StudioHokusaiNaturalMediaTextureMetrics,
  StudioHokusaiNaturalMediaPixelLayout,
} from "./studio-hokusai-natural-media-fields";

function crayonTexture(
  x: number,
  y: number,
  seed: number,
  directionRadians: number,
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  // Direction-aligned wax scrape (OSS kernel, 3 value-noise samples) over paper tooth.
  //
  // The scrape alone was this material's entire texture, and it reads as procedural: a wax stick
  // does not lay an even film, it rides the peaks of the sheet and skips the valleys, and that
  // skipping is what the eye recognises as wax. Every sibling dry medium already carried a tooth
  // term — chalk, charcoal and pastel each spend 4 samples — while crayon spent 3 and had none,
  // which is why it was the one material that looked wrong. The extra field is deliberate cost:
  // texture is not traded away to keep a smaller noise budget.
  if (diagnostics) diagnostics.count += 3;
  const sample = studioOssDirectionalWaxSample(
    x,
    y,
    directionRadians,
    seed ^ 0x47,
  );
  // Two samples, not a full pigment field: the wax only needs the sheet's undulation and the
  // grain riding on it, so crayon lands at 5 like pencil rather than becoming the costliest
  // material. `broad` is the sheet, `fine` the grain.
  const broad = valueNoise2d(x * 0.026, y * 0.026, 0x47, seed, diagnostics);
  const fine = valueNoise2d(x * 0.071, y * 0.071, 0x48, seed, diagnostics);
  // Bias above the midpoint so the bed stays continuous instead of punching holes: a light pass
  // breaks up on the peaks while a burnished second pass still fills in.
  const peak = Math.min(1, Math.max(0, 0.46 + (broad - 0.5) * 1.24 + (fine - 0.5) * 0.52));
  const deposit = Math.min(1, Math.max(0, sample.wax * (0.58 + peak * 0.62)));
  return {
    alpha: 0.5 + deposit * 0.46,
    color: 0.62 + deposit * 0.54,
    // A bare valley reads as lifted paper, so skipped tooth joins the scrape and grit.
    lift: sample.scrape * 0.12 + sample.grit * 0.05 + (1 - peak) * 0.05,
  };
}

function pastelTexture(
  x: number,
  y: number,
  seed: number,
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  // Soft cake body via pigment fields (budget 4) with subtractive fine crumb.
  const field = pigmentFields(x, y, seed, 53, 0.034, 0.56, diagnostics);
  const powder = Math.max(
    0,
    field.broad * 0.62 + field.fine * 0.28 + field.fibre * 0.1 - field.fine * 0.12,
  );
  return {
    alpha: 0.36 + powder * 0.58,
    color: 0.68 + powder * 0.46,
    lift: 0.024 + (1 - field.broad) * 0.06 + Math.max(0, field.fine - 0.62) * 0.04,
  };
}

function oilTexture(
  x: number,
  y: number,
  seed: number,
  directionRadians: number,
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  // libmypaint modelling + soft bristle film (OSS kernel, 3× valueNoise1d).
  const film = studioOssOilBristleFilm(
    x,
    y,
    directionRadians,
    seed,
    (coordinate, lane, filmSeed) =>
      valueNoise1d(coordinate, lane, filmSeed, diagnostics),
  );
  return {
    alpha: film.alpha,
    color: film.color,
    lift: film.lift,
  };
}

/**
 * Two oblique document-coordinate fields are enough to add broken pigment
 * body to the multi-scale bristle evaluations above. Earlier profiles called
 * the full four-field powder kernel after `oilTexture`, exploding oil's
 * per-pixel noise cost. This compact pair keeps acrylic/oil-pastel/painterly
 * within a 2× oil budget while retaining non-square, deterministic variation.
 */
function compactPaintBodyFields(
  x: number,
  y: number,
  seed: number,
  lane: number,
  broadScale: number,
  detailScale: number,
  diagnostics?: NoiseEvaluationDiagnostics,
): Readonly<{ broad: number; detail: number }> {
  const broad = valueNoise2d(
    x * broadScale + y * broadScale * 0.61,
    x * broadScale * -0.47 + y * broadScale * 0.89,
    lane,
    seed ^ 0x6d2b_79f5,
    diagnostics,
  );
  const detail = valueNoise2d(
    x * detailScale - y * detailScale * 0.29,
    x * detailScale * 0.43 + y * detailScale * 0.83,
    lane + 1,
    seed ^ 0x85eb_ca6b,
    diagnostics,
  );
  return { broad, detail };
}

function oilPastelTexture(
  x: number,
  y: number,
  seed: number,
  directionRadians: number,
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  const oil = oilTexture(
    x,
    y,
    seed ^ 0x7f4a_7c15,
    directionRadians,
    diagnostics,
  );
  const tooth = compactPaintBodyFields(
    x,
    y,
    seed,
    59,
    0.046,
    0.28,
    diagnostics,
  );
  // Oil-pastel = soft oil film + wax scrape tooth (Krita oil pastel feel).
  const wax = tooth.broad * 0.38 + tooth.detail * 0.62;
  return {
    alpha: 0.7 + (oil.alpha * 0.4 + wax * 0.6) * 0.28,
    color: 0.72 + (oil.color * 0.35 + wax * 0.65) * 0.38,
    lift: oil.lift * 0.45 + Math.max(0, wax - 0.58) * 0.1,
  };
}

function acrylicTexture(
  x: number,
  y: number,
  seed: number,
  directionRadians: number,
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  const oil = oilTexture(
    x,
    y,
    seed ^ 0x1656_67b1,
    directionRadians,
    diagnostics,
  );
  const polymer = compactPaintBodyFields(
    x,
    y,
    seed,
    67,
    0.031,
    0.24,
    diagnostics,
  );
  return {
    alpha: 0.85 + (oil.alpha * 0.55 + polymer.broad * 0.45) * 0.14,
    color: 0.75 + (oil.color * 0.63 + polymer.detail * 0.37) * 0.34,
    lift: Math.max(0, polymer.detail - 0.66) * 0.085,
  };
}

function gouacheTexture(
  x: number,
  y: number,
  seed: number,
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  const field = pigmentFields(x, y, seed, 71, 0.026, 0.21, diagnostics);
  const matte = field.broad * 0.69 + field.fine * 0.21 + field.fibre * 0.1;
  return {
    alpha: 0.88 + matte * 0.11,
    color: 0.78 + matte * 0.27,
    lift: 0.018 + (1 - field.fine) * 0.035,
  };
}

function painterlyTexture(
  x: number,
  y: number,
  seed: number,
  directionRadians: number,
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  const oil = oilTexture(
    x,
    y,
    seed ^ 0x27d4_eb2f,
    directionRadians,
    diagnostics,
  );
  const broken = compactPaintBodyFields(
    x,
    y,
    seed,
    79,
    0.044,
    0.37,
    diagnostics,
  );
  const body = oil.alpha * 0.5 + broken.broad * 0.3 + broken.detail * 0.2;
  return {
    alpha: 0.71 + body * 0.28,
    color: 0.65 + (oil.color * 0.53 + broken.detail * 0.47) * 0.49,
    lift: oil.lift * 0.7 + Math.max(0, broken.detail - 0.55) * 0.1,
  };
}

function materialCoverage(
  alpha: number,
  materialProfileId: StudioHokusaiMaterialProfileId,
): number {
  const normalized = alpha / 255;
  // A monotonic contrast transfer suppresses Hokusai's low-alpha circular
  // halo without a blur/median pass. It keeps partial paper tooth inside the
  // body and cannot invert one-pass/retrace coverage ordering.
  switch (materialProfileId) {
    case "pencil":
      // A sub-3px graphite stroke is dominated by antialias coverage rather
      // than a fully opaque core. A gamma below one raises those legitimate
      // edge/core samples without painting transparent pixels, so the same
      // material transfer remains deterministic for packed live patches and
      // the canonical crop. Larger pencils still saturate naturally.
      return Math.min(1, normalized ** 0.72 * 1.35);
    case "charcoal":
      // The previous super-linear curve suppressed antialiased overlap between
      // neighbouring Hokusai dabs much more than their centres. That converted
      // a continuous carrier into visible beads during a long stroke. A
      // monotonic sub-linear transfer lifts legitimate overlap coverage while
      // preserving pressure order and never painting transparent pixels.
      return Math.min(1, normalized ** 0.86 * 1.28);
    case "chalk":
      // Powder build: sub-linear so overlapping mineral flakes accumulate softly.
      return Math.min(1, normalized ** 0.78 * 1.28);
    case "crayon":
      // Wax scrape still needs a continuous core; mild sub-linear keeps tooth
      // without bead gaps between Hokusai dabs.
      return Math.min(1, normalized ** 0.9 * 1.2);
    case "pastel":
      return Math.min(1, normalized ** 0.8 * 1.24);
    case "oil-pastel":
      return Math.min(1, normalized ** 0.94 * 1.18);
    case "oil":
      // Super-linear **1.18 punched soft dab shoulders into hard plastic ridges
      // (Magma-class oil wants soft film build, not posterized edges).
      return Math.min(1, normalized ** 0.94 * 1.16);
    case "acrylic":
      return Math.min(1, normalized ** 1.0 * 1.2);
    case "gouache":
      return Math.min(1, normalized ** 0.9 * 1.18);
    case "painterly":
      return Math.min(1, normalized ** 0.98 * 1.18);
    case "calligraphy":
    case "marker":
      return normalized;
  }
}

function materialTexture(
  materialProfileId: StudioHokusaiMaterialProfileId,
  x: number,
  y: number,
  seed: number,
  directionRadians: number,
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  switch (materialProfileId) {
    case "pencil":
      return pencilTexture(x, y, seed, diagnostics);
    case "charcoal":
      return charcoalTexture(x, y, seed, diagnostics);
    case "chalk":
      return chalkTexture(x, y, seed, diagnostics);
    case "crayon":
      return crayonTexture(x, y, seed, directionRadians, diagnostics);
    case "pastel":
      return pastelTexture(x, y, seed, diagnostics);
    case "oil-pastel":
      return oilPastelTexture(x, y, seed, directionRadians, diagnostics);
    case "oil":
      return oilTexture(x, y, seed, directionRadians, diagnostics);
    case "acrylic":
      return acrylicTexture(x, y, seed, directionRadians, diagnostics);
    case "gouache":
      return gouacheTexture(x, y, seed, diagnostics);
    case "painterly":
      return painterlyTexture(x, y, seed, directionRadians, diagnostics);
    case "calligraphy":
    case "marker":
      return { alpha: 1, color: 1, lift: 0 };
  }
}

/**
 * Deterministic operation-count probe for CI. It executes the same profile
 * kernel as production but counts noise-field evaluations instead of relying
 * on machine-dependent wall-clock timing.
 */
export function studioHokusaiMaterialProfileNoiseEvaluationCount(
  materialProfileId: StudioHokusaiMaterialProfileId,
): number {
  const diagnostics: NoiseEvaluationDiagnostics = { count: 0 };
  materialTexture(
    materialProfileId,
    37.25,
    19.75,
    0x1234_5678,
    Math.PI / 7,
    diagnostics,
  );
  return diagnostics.count;
}

/**
 * Applies a deterministic material transfer to Hokusai's transparent frame.
 *
 * The coverage curve is monotonic and every texture factor is positive; both
 * depend only on source alpha, document coordinates, preset and seed.
 * Therefore a retraced Hokusai stroke whose source alpha is non-decreasing
 * remains non-decreasing after this pass. The pass cannot punch a new
 * centreline hole and it never paints transparent pixels.
 */
export function applyStudioHokusaiNaturalMediaTextureV2(
  pixels: Uint8Array,
  plan: StudioHokusaiNaturalMediaRenderPlan,
  layout: StudioHokusaiNaturalMediaPixelLayout,
): StudioHokusaiNaturalMediaTextureMetrics {
  const [frameX, frameY, frameWidth, frameHeight] = layout.frameBounds;
  const [dirtyX, dirtyY, dirtyWidth, dirtyHeight] = layout.dirtyBounds;
  if (
    ![
      frameX,
      frameY,
      frameWidth,
      frameHeight,
      dirtyX,
      dirtyY,
      dirtyWidth,
      dirtyHeight,
    ].every(Number.isSafeInteger)
    || frameX < 0
    || frameY < 0
    || frameWidth <= 0
    || frameHeight <= 0
    || dirtyX < frameX
    || dirtyY < frameY
    || dirtyWidth <= 0
    || dirtyHeight <= 0
    || dirtyX + dirtyWidth > frameX + frameWidth
    || dirtyY + dirtyHeight > frameY + frameHeight
    || frameX + frameWidth > plan.raster.width
    || frameY + frameHeight > plan.raster.height
    || pixels.byteLength !== frameWidth * frameHeight * 4
  ) {
    throw new RangeError("Hokusai material texture pixel layout is invalid.");
  }
  if (!studioHokusaiMaterialProfileIsCompatible(
    plan.presetId,
    plan.materialProfileId,
  )) {
    throw new RangeError("Hokusai material profile does not match its carrier preset.");
  }
  const directionRadians = dominantStrokeDirection(plan.samples);
  if (
    plan.presetId !== "pencil"
    && plan.presetId !== "charcoal"
    && plan.presetId !== "oil"
  ) {
    let visiblePixels = 0;
    for (let y = dirtyY; y < dirtyY + dirtyHeight; y += 1) {
      let index = (
        (y - frameY) * frameWidth
        + dirtyX
        - frameX
      ) * 4 + 3;
      for (let x = 0; x < dirtyWidth; x += 1, index += 4) {
        if ((pixels[index] ?? 0) > 0) visiblePixels += 1;
      }
    }
    return Object.freeze({
      version: STUDIO_HOKUSAI_NATURAL_MEDIA_TEXTURE_VERSION,
      presetId: plan.presetId,
      materialProfileId: plan.materialProfileId,
      visiblePixels,
      alphaChangedPixels: 0,
      colorChangedPixels: 0,
      dominantDirectionRadians: directionRadians,
      directionIndexMode: "not-applicable",
      directionIndexSegments: 0,
      directionIndexCellReferences: 0,
    });
  }

  let visiblePixels = 0;
  let alphaChangedPixels = 0;
  let colorChangedPixels = 0;
  const inverseScale = 1 / plan.raster.scale;
  const directionAwareProfile = (
    plan.materialProfileId === "oil"
    || plan.materialProfileId === "oil-pastel"
    || plan.materialProfileId === "acrylic"
    || plan.materialProfileId === "painterly"
    || plan.materialProfileId === "crayon"
  );
  const localMaterialDirection = directionAwareProfile
    ? localStrokeDirectionResolver(plan, directionRadians)
    : null;
  const colorMode = studioOssMaterialColorModeForProfile(
    plan.materialProfileId,
  );
  for (let y = dirtyY; y < dirtyY + dirtyHeight; y += 1) {
    const documentY = plan.logicalBounds.y + y * inverseScale;
    let index = (
      (y - frameY) * frameWidth
      + dirtyX
      - frameX
    ) * 4;
    for (let x = dirtyX; x < dirtyX + dirtyWidth; x += 1, index += 4) {
      const alpha = pixels[index + 3] ?? 0;
      if (alpha <= 0) continue;
      visiblePixels += 1;
      const documentX = plan.logicalBounds.x + x * inverseScale;
      const texture = materialTexture(
        plan.materialProfileId,
        documentX,
        documentY,
        plan.seed,
        localMaterialDirection?.resolve(x, y) ?? directionRadians,
      );
      const coverage = materialCoverage(alpha, plan.materialProfileId);
      const powderCoefficient = plan.materialProfileId === "charcoal"
        ? 0.55
        : plan.materialProfileId === "chalk"
          ? 0.48
          : plan.materialProfileId === "pastel"
            ? 0.38
            : plan.materialProfileId === "crayon"
              ? 0.22
              : 0;
      const materialAlpha = powderCoefficient > 0
        ? texture.alpha ** (1 + (1 - coverage) * powderCoefficient)
        : texture.alpha;
      const texturedAlpha = Math.max(
        1,
        clampByte(255 * coverage * materialAlpha),
      );
      if (texturedAlpha !== alpha) alphaChangedPixels += 1;
      pixels[index + 3] = texturedAlpha;

      for (let channel = 0; channel < 3; channel += 1) {
        const source = pixels[index + channel] ?? 0;
        // Paint-film mode multiplies density only (OSS hybrid): dark oil no longer
        // invents grey glitter via (255-source)*lift white mix.
        const textured = clampByte(
          studioOssApplyMaterialColorChannel(
            source,
            texture.color,
            texture.lift,
            colorMode,
          ),
        );
        if (textured !== source) colorChangedPixels += 1;
        pixels[index + channel] = textured;
      }
    }
  }
  return Object.freeze({
    version: STUDIO_HOKUSAI_NATURAL_MEDIA_TEXTURE_VERSION,
    presetId: plan.presetId,
    materialProfileId: plan.materialProfileId,
    visiblePixels,
    alphaChangedPixels,
    colorChangedPixels,
    dominantDirectionRadians: directionRadians,
    directionIndexMode: localMaterialDirection?.mode ?? "not-applicable",
    directionIndexSegments: localMaterialDirection?.indexedSegments ?? 0,
    directionIndexCellReferences: localMaterialDirection?.cellReferences ?? 0,
  });
}
