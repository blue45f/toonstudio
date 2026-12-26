import {
  studioOssApplyMaterialColorChannel,
  studioOssDirectionalWaxSample,
  studioOssMaterialColorModeForProfile,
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

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

function evalOilBristleFilm(
  x: number,
  y: number,
  directionRadians: number,
  seed: number,
  out: { alpha: number; color: number; lift: number },
  diagnostics?: NoiseEvaluationDiagnostics,
): void {
  const dir = Number.isFinite(directionRadians) ? directionRadians : 0;
  const sx = Number.isFinite(x) ? x : 0;
  const sy = Number.isFinite(y) ? y : 0;
  const tangentX = Math.cos(dir);
  const tangentY = Math.sin(dir);
  const across = sx * -tangentY + sy * tangentX;
  const along = sx * tangentX + sy * tangentY;
  const fine = clamp01(valueNoise1d(across * 1.42 + along * 0.022, 31, seed ^ 0x9e57_41b3, diagnostics));
  const mid = clamp01(valueNoise1d(across * 0.48 + along * 0.011, 33, seed ^ 0x2c1b_8e47, diagnostics));
  const broad = clamp01(valueNoise1d(across * 0.18 - along * 0.006, 32, seed ^ 0x4b16_f2d9, diagnostics));
  const ridge = clamp01((fine * 0.5 + mid * 0.32 + broad * 0.18 - 0.28) / 0.52);
  out.alpha = 0.68 + ridge * 0.3;
  out.color = 0.32 + ridge * 0.98;
  out.lift = (1 - ridge) * 0.35;
}

function crayonTexture(
  x: number,
  y: number,
  seed: number,
  directionRadians: number,
  out: { alpha: number; color: number; lift: number },
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  if (diagnostics) diagnostics.count += 3;
  const sample = studioOssDirectionalWaxSample(x, y, directionRadians, seed ^ 0x47);
  const broad = valueNoise2d(x * 0.026, y * 0.026, 0x47, seed, diagnostics);
  const fine = valueNoise2d(x * 0.071, y * 0.071, 0x48, seed, diagnostics);
  const peak = clamp01(0.46 + (broad - 0.5) * 1.24 + (fine - 0.5) * 0.52);
  const deposit = clamp01(sample.wax * (0.58 + peak * 0.62));
  out.alpha = 0.5 + deposit * 0.46;
  out.color = 0.62 + deposit * 0.54;
  out.lift = sample.scrape * 0.12 + sample.grit * 0.05 + (1 - peak) * 0.05;
  return out;
}

function pastelTexture(
  x: number,
  y: number,
  seed: number,
  out: { alpha: number; color: number; lift: number },
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  const field = pigmentFields(x, y, seed, 53, 0.034, 0.56, diagnostics);
  const powder = Math.max(0, field.broad * 0.62 + field.fine * 0.28 + field.fibre * 0.1 - field.fine * 0.12);
  out.alpha = 0.36 + powder * 0.58;
  out.color = 0.68 + powder * 0.46;
  out.lift = 0.024 + (1 - field.broad) * 0.06 + Math.max(0, field.fine - 0.62) * 0.04;
  return out;
}

function oilTexture(
  x: number,
  y: number,
  seed: number,
  directionRadians: number,
  out: { alpha: number; color: number; lift: number },
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  evalOilBristleFilm(x, y, directionRadians, seed, out, diagnostics);
  return out;
}

function compactPaintBodyFields(
  x: number,
  y: number,
  seed: number,
  lane: number,
  broadScale: number,
  detailScale: number,
  diagnostics?: NoiseEvaluationDiagnostics,
): Readonly<{ broad: number; detail: number }> {
  const broad = valueNoise2d(x * broadScale + y * broadScale * 0.61, x * broadScale * -0.47 + y * broadScale * 0.89, lane, seed ^ 0x6d2b_79f5, diagnostics);
  const detail = valueNoise2d(x * detailScale - y * detailScale * 0.29, x * detailScale * 0.43 + y * detailScale * 0.83, lane + 1, seed ^ 0x85eb_ca6b, diagnostics);
  return { broad, detail };
}

function oilPastelTexture(
  x: number,
  y: number,
  seed: number,
  directionRadians: number,
  out: { alpha: number; color: number; lift: number },
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  evalOilBristleFilm(x, y, directionRadians, seed ^ 0x7f4a_7c15, out, diagnostics);
  const broad = valueNoise2d(x * 0.046 + y * 0.02806, x * -0.02162 + y * 0.04094, 59, seed ^ 0x6d2b_79f5, diagnostics);
  const detail = valueNoise2d(x * 0.28 - y * 0.0812, x * 0.1204 + y * 0.2324, 60, seed ^ 0x85eb_ca6b, diagnostics);
  const wax = broad * 0.38 + detail * 0.62;
  out.alpha = 0.7 + (out.alpha * 0.4 + wax * 0.6) * 0.28;
  out.color = 0.72 + (out.color * 0.35 + wax * 0.65) * 0.38;
  out.lift = out.lift * 0.45 + Math.max(0, wax - 0.58) * 0.1;
  return out;
}

function acrylicTexture(
  x: number,
  y: number,
  seed: number,
  directionRadians: number,
  out: { alpha: number; color: number; lift: number },
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  evalOilBristleFilm(x, y, directionRadians, seed ^ 0x1656_67b1, out, diagnostics);
  const polymer = compactPaintBodyFields(x, y, seed, 67, 0.031, 0.24, diagnostics);
  out.alpha = 0.85 + (out.alpha * 0.55 + polymer.broad * 0.45) * 0.14;
  out.color = 0.75 + (out.color * 0.63 + polymer.detail * 0.37) * 0.34;
  out.lift = Math.max(0, polymer.detail - 0.66) * 0.085;
  return out;
}

function gouacheTexture(
  x: number,
  y: number,
  seed: number,
  out: { alpha: number; color: number; lift: number },
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  const field = pigmentFields(x, y, seed, 71, 0.026, 0.21, diagnostics);
  const matte = field.broad * 0.69 + field.fine * 0.21 + field.fibre * 0.1;
  out.alpha = 0.88 + matte * 0.11;
  out.color = 0.78 + matte * 0.27;
  out.lift = 0.018 + (1 - field.fine) * 0.035;
  return out;
}

function painterlyTexture(
  x: number,
  y: number,
  seed: number,
  directionRadians: number,
  out: { alpha: number; color: number; lift: number },
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  evalOilBristleFilm(x, y, directionRadians, seed ^ 0x27d4_eb2f, out, diagnostics);
  const broken = compactPaintBodyFields(x, y, seed, 79, 0.044, 0.37, diagnostics);
  const body = out.alpha * 0.5 + broken.broad * 0.3 + broken.detail * 0.2;
  out.alpha = 0.71 + body * 0.28;
  out.color = 0.65 + (out.color * 0.53 + broken.detail * 0.47) * 0.49;
  out.lift = out.lift * 0.7 + Math.max(0, broken.detail - 0.55) * 0.1;
  return out;
}

const COVERAGE_LUT_CACHE = new Map<StudioHokusaiMaterialProfileId, Float64Array>();
const POWDER_EXP_LUT_CACHE = new Map<StudioHokusaiMaterialProfileId, Float64Array>();

function powderCoefficientForProfile(profile: StudioHokusaiMaterialProfileId): number {
  return profile === "charcoal" ? 0.55 : profile === "chalk" ? 0.48 : profile === "pastel" ? 0.38 : profile === "crayon" ? 0.22 : 0;
}

function computeMaterialCoverage(alpha: number, materialProfileId: StudioHokusaiMaterialProfileId): number {
  const normalized = alpha / 255;
  switch (materialProfileId) {
    case "pencil": return Math.min(1, normalized ** 0.72 * 1.35);
    case "charcoal": return Math.min(1, normalized ** 0.86 * 1.28);
    case "chalk": return Math.min(1, normalized ** 0.78 * 1.28);
    case "crayon": return Math.min(1, normalized ** 0.9 * 1.2);
    case "pastel": return Math.min(1, normalized ** 0.8 * 1.24);
    case "oil-pastel": return Math.min(1, normalized ** 0.94 * 1.18);
    case "oil": return Math.min(1, normalized ** 0.94 * 1.16);
    case "acrylic": return Math.min(1, normalized ** 1.0 * 1.2);
    case "gouache": return Math.min(1, normalized ** 0.9 * 1.18);
    case "painterly": return Math.min(1, normalized ** 0.98 * 1.18);
    case "calligraphy":
    case "marker": return normalized;
  }
}

function materialCoverageLut(profile: StudioHokusaiMaterialProfileId): Float64Array {
  let lut = COVERAGE_LUT_CACHE.get(profile);
  if (!lut) {
    lut = new Float64Array(256);
    for (let a = 0; a < 256; a += 1) lut[a] = computeMaterialCoverage(a, profile);
    COVERAGE_LUT_CACHE.set(profile, lut);
  }
  return lut;
}

function materialPowderExpLut(profile: StudioHokusaiMaterialProfileId): Float64Array | null {
  const coeff = powderCoefficientForProfile(profile);
  if (coeff <= 0) return null;
  let lut = POWDER_EXP_LUT_CACHE.get(profile);
  if (!lut) {
    const cov = materialCoverageLut(profile);
    lut = new Float64Array(256);
    for (let a = 0; a < 256; a += 1) lut[a] = 1 + (1 - cov[a]!) * coeff;
    POWDER_EXP_LUT_CACHE.set(profile, lut);
  }
  return lut;
}

function materialTexture(
  materialProfileId: StudioHokusaiMaterialProfileId,
  x: number,
  y: number,
  seed: number,
  directionRadians: number,
  out: { alpha: number; color: number; lift: number },
  diagnostics?: NoiseEvaluationDiagnostics,
): MaterialTextureSample {
  switch (materialProfileId) {
    case "pencil": return pencilTexture(x, y, seed, diagnostics);
    case "charcoal": return charcoalTexture(x, y, seed, diagnostics);
    case "chalk": return chalkTexture(x, y, seed, diagnostics);
    case "crayon": return crayonTexture(x, y, seed, directionRadians, out, diagnostics);
    case "pastel": return pastelTexture(x, y, seed, out, diagnostics);
    case "oil-pastel": return oilPastelTexture(x, y, seed, directionRadians, out, diagnostics);
    case "oil": return oilTexture(x, y, seed, directionRadians, out, diagnostics);
    case "acrylic": return acrylicTexture(x, y, seed, directionRadians, out, diagnostics);
    case "gouache": return gouacheTexture(x, y, seed, out, diagnostics);
    case "painterly": return painterlyTexture(x, y, seed, directionRadians, out, diagnostics);
    case "calligraphy":
    case "marker":
      out.alpha = 1; out.color = 1; out.lift = 0;
      return out;
  }
}

export function studioHokusaiMaterialProfileNoiseEvaluationCount(
  materialProfileId: StudioHokusaiMaterialProfileId,
): number {
  const diagnostics: NoiseEvaluationDiagnostics = { count: 0 };
  materialTexture(materialProfileId, 37.25, 19.75, 0x1234_5678, Math.PI / 7, { alpha: 1, color: 1, lift: 0 }, diagnostics);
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
  const profileId = plan.materialProfileId;
  const coverageLut = materialCoverageLut(profileId);
  const powderExpLut = materialPowderExpLut(profileId);
  const resolveDir = localMaterialDirection ? localMaterialDirection.resolve : null;
  const scratchSample = { alpha: 1, color: 1, lift: 0 };
  const seed = plan.seed;
  const originX = plan.logicalBounds.x;
  const originY = plan.logicalBounds.y;
  const dirtyEndX = dirtyX + dirtyWidth;
  const dirtyEndY = dirtyY + dirtyHeight;
  for (let y = dirtyY; y < dirtyEndY; y += 1) {
    const documentY = originY + y * inverseScale;
    let index = ((y - frameY) * frameWidth + dirtyX - frameX) * 4;
    for (let x = dirtyX; x < dirtyEndX; x += 1, index += 4) {
      const alpha = pixels[index + 3] ?? 0;
      if (alpha <= 0) continue;
      visiblePixels += 1;
      const documentX = originX + x * inverseScale;
      const texture = materialTexture(
        profileId,
        documentX,
        documentY,
        seed,
        resolveDir ? resolveDir(x, y) : directionRadians,
        scratchSample,
      );
      const coverage = coverageLut[alpha]!;
      const materialAlpha = powderExpLut ? texture.alpha ** powderExpLut[alpha]! : texture.alpha;
      const texturedAlpha = Math.max(1, clampByte(255 * coverage * materialAlpha));
      if (texturedAlpha !== alpha) alphaChangedPixels += 1;
      pixels[index + 3] = texturedAlpha;

      const s0 = pixels[index] ?? 0;
      const s1 = pixels[index + 1] ?? 0;
      const s2 = pixels[index + 2] ?? 0;
      const t0 = clampByte(studioOssApplyMaterialColorChannel(s0, texture.color, texture.lift, colorMode));
      const t1 = clampByte(studioOssApplyMaterialColorChannel(s1, texture.color, texture.lift, colorMode));
      const t2 = clampByte(studioOssApplyMaterialColorChannel(s2, texture.color, texture.lift, colorMode));
      if (t0 !== s0) colorChangedPixels += 1;
      if (t1 !== s1) colorChangedPixels += 1;
      if (t2 !== s2) colorChangedPixels += 1;
      pixels[index] = t0;
      pixels[index + 1] = t1;
      pixels[index + 2] = t2;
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
