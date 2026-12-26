/**
 * Verified-kernel dab tips for the five core dry-media brushes (T1 de-polygon path).
 *
 * New crayon/chalk/charcoal/pastel/oil-pastel strokes no longer flow through the self-made
 * polygon-union carrier. They stay on the shared dynamic-dabs coverage planner (ellipse/alpha-map
 * primitives, Canvas and SVG consume the same marks) and receive their material texture from the
 * verified OSS tip kernels instead:
 * - crayon  → Klecks directional wax scrape (MIT DNA, `studioStampOssTipCoverage("crayon")`)
 * - chalk   → Klecks genBrushAlpha01 multi-octave powder (MIT)
 * - charcoal→ libmypaint charcoal.myb grit × Klecks powder (ISC/MIT)
 * - pastel  → soft velvet shoulder × Klecks powder (MIT)
 * - oil-pastel → occlusive wax film composed from the same verified wax kernel primitives
 *   (wider pressed plateau, weaker scrape reveal than crayon — mirrors the smoother union-era
 *   oil-pastel grain policy without any polygon transport).
 *
 * Routing discipline (provider pinning, fail-safe to the legacy byte authority):
 * - This kernel dab path owns ONLY strokes whose dynamics carry the explicit
 *   `dryMediaKernelProgram` marker (minted exclusively by the authored core dry-media preset
 *   snapshots, so pointer start embeds it in every freshly authored element), on a causal deposit
 *   pipeline, without a `dryMediaUnionProgram` pin.
 * - Every other eligible stroke — every persisted pre-wave document (causal or legacy), every
 *   pinned element, and any snapshot of unknown provenance — stays on the union carrier so its
 *   replay is byte-identical to the pre-flip output.
 * The two owners are mutually exclusive and cover the eligible material set exactly: the union
 * carrier is defined as the complement of this owner over eligible materials.
 */
import {
  STUDIO_OSS_TIP_WAX_LATTICE_SCALE,
  studioOssDirectionalWaxSampleWithTrigInto,
  studioOssValueNoise2d,
  type StudioOssDirectionalWaxScratch,
} from "../studio-oss-brush-kernels";
import {
  isStudioDryMediaKernelDabProgramPin,
  isStudioDryMediaUnionComposableProgramPin,
  isStudioDynamicBrushCausalDepositPipeline,
  studioBrushDynamicsSettingsForBrushId,
  type NormalizedStudioBrushDynamicsSettings,
} from "./studio-brush-dynamics";
import { studioStampOssTipCoverage } from "./studio-brush-stamp-engine";
import {
  bakeSeparableKernelTipAlphas,
  resetKernelTipBaseFieldCache,
} from "./studio-dry-media-kernel-base-field";
import {
  ASPECT_BAND_UPPER_BOUNDS,
  CORE_DRY_MEDIA_ID_SET,
  KERNEL_NATIVE_LANE_COUNT,
  KERNEL_STROKE_TOOTH,
  KERNEL_TIP_CACHE_LIMIT,
  KERNEL_TIP_COLD_PREWARM_ORDER,
  KERNEL_TIP_SHAPING,
  STROKE_TOOTH_SALT,
  STUDIO_DRY_MEDIA_CORE_TIP_SHAPES,
  STUDIO_DRY_MEDIA_KERNEL_TIP_ASPECT_BAND_REPRESENTATIVES,
  STUDIO_DRY_MEDIA_KERNEL_TIP_MAP_SIZE,
  STUDIO_DRY_MEDIA_KERNEL_TIP_VARIANT_COUNT,
  STUDIO_DRY_MEDIA_KERNEL_TIP_VERSION,
  STUDIO_DRY_MEDIA_KERNEL_TIP_WIDTH_STEPS,
  clampKernelTip01,
  kernelTipSeed,
  type StudioDryMediaCoreId,
} from "./studio-dry-media-kernel-tip-config";
import type {
  NormalizedStudioBrushTipSettings,
  StudioBrushTipAlphaMap,
} from "./studio-brush-tip-stamp";
import type { StudioDynamicBrushMaterialIdentity } from "./studio-dry-media-dynamic-bridge";

export {
  STUDIO_DRY_MEDIA_CORE_IDS,
  STUDIO_DRY_MEDIA_CORE_TIP_SHAPES,
  STUDIO_DRY_MEDIA_KERNEL_TIP_ASPECT_BAND_REPRESENTATIVES,
  STUDIO_DRY_MEDIA_KERNEL_TIP_MAP_SIZE,
  STUDIO_DRY_MEDIA_KERNEL_TIP_VARIANT_COUNT,
  STUDIO_DRY_MEDIA_KERNEL_TIP_VERSION,
  STUDIO_DRY_MEDIA_KERNEL_TIP_WIDTH_STEPS,
} from "./studio-dry-media-kernel-tip-config";
export type { StudioDryMediaCoreId } from "./studio-dry-media-kernel-tip-config";

const clamp01 = clampKernelTip01;

/**
 * Maps a stamp's roundness (radiusY/radiusX ∈ (0, 1]) to its aspect-band index.
 * Missing/non-finite roundness resolves to the middle band — the statistical centre of the
 * powder materials' real λ range — so legacy callers still get a stable, representative bake.
 */
export function studioDryMediaKernelTipAspectBand(
  materialId: StudioDryMediaCoreId,
  roundness: number | undefined,
): number {
  if (KERNEL_TIP_SHAPING[materialId].band) return 0;
  if (
    typeof roundness !== "number"
    || !Number.isFinite(roundness)
    || roundness <= 0
  ) {
    return 0;
  }
  const stretch = 1 / Math.min(1, roundness);
  if (stretch < ASPECT_BAND_UPPER_BOUNDS[0]) return 0;
  return stretch < ASPECT_BAND_UPPER_BOUNDS[1] ? 1 : 2;
}

/**
 * Exact material-eligibility contract shared by the union carrier and the kernel dab path.
 * This is the historical `studioDryMediaUnionRibbonCarrierOwnsMaterial` body minus routing:
 * routing (pin/pipeline) is layered on top by the two owners below.
 */
export function resolveStudioDryMediaKernelTipMaterial(
  materialIdentity: StudioDynamicBrushMaterialIdentity | undefined,
  dynamics: NormalizedStudioBrushDynamicsSettings,
): StudioDryMediaCoreId | null {
  if (
    materialIdentity?.brushCatalogId === "paint-roller"
    || materialIdentity?.brushCatalogId?.includes("pencil")
    || materialIdentity?.brushId?.includes("pencil")
    || materialIdentity?.dryMediaPresetId?.includes("pencil")
  ) return null;
  const brushId = materialIdentity?.brushId;
  const catalogId = materialIdentity?.brushCatalogId;
  const targetId = typeof brushId === "string" && CORE_DRY_MEDIA_ID_SET.has(brushId)
    ? brushId as StudioDryMediaCoreId
    : typeof catalogId === "string" && CORE_DRY_MEDIA_ID_SET.has(catalogId)
      ? catalogId as StudioDryMediaCoreId
      : null;
  if (!targetId) return null;
  const expectedShape = STUDIO_DRY_MEDIA_CORE_TIP_SHAPES[targetId];
  if (dynamics.tip.shape !== expectedShape) return null;
  const color = dynamics.colorDynamics;
  return dynamics.tipLayers.length === 0
    && dynamics.dualBrush?.enabled !== true
    && color.backgroundColor === null
    && color.foregroundBackgroundMix === 0
    && color.foregroundBackgroundJitter === 0
    && color.hueJitter === 0
    && color.saturationJitter === 0
    && color.valueJitter === 0
    ? targetId
    : null;
}

/**
 * Kernel dab path ownership: eligible material carrying the explicit `dryMediaKernelProgram`
 * marker on a causal pipeline, without a legacy union program pin. The marker is minted only by
 * the authored core dry-media preset snapshots, so every persisted pre-wave stroke (whose
 * dynamics cannot carry it) fails this gate and replays through the union carrier byte-identically.
 * Returns the owned material id so planners can resolve tips without re-deriving identity.
 */
export function studioDryMediaKernelDabPathOwnsMaterial(
  materialIdentity: StudioDynamicBrushMaterialIdentity | undefined,
  dynamics: NormalizedStudioBrushDynamicsSettings,
): StudioDryMediaCoreId | null {
  const material = resolveStudioDryMediaKernelTipMaterial(
    materialIdentity,
    dynamics,
  );
  if (
    !material
    || !isStudioDryMediaKernelDabProgramPin(dynamics.dryMediaKernelProgram)
    || isStudioDryMediaUnionComposableProgramPin(dynamics.dryMediaUnionProgram)
    || !isStudioDynamicBrushCausalDepositPipeline(dynamics.depositPipeline)
  ) return null;
  return material;
}

/** Fixed tip-local stroke axis — same convention as the stamp engine's cached OSS tips. */
const KERNEL_TIP_DIRECTION_RADIANS = -Math.PI / 5;
const KERNEL_TIP_DIR_COS = Math.cos(KERNEL_TIP_DIRECTION_RADIANS);
const KERNEL_TIP_DIR_SIN = Math.sin(KERNEL_TIP_DIRECTION_RADIANS);
const KERNEL_TIP_WAX_SCRATCH: StudioOssDirectionalWaxScratch = { wax: 0, scrape: 0, grit: 0 };

/**
 * Pure per-texel coverage for one core dry medium (`grainStretch` pre-compensates anisotropic
 * stamping along map X while keeping every envelope term on unwarped coordinates).
 */
export function studioDryMediaKernelTipCoverage(
  materialId: StudioDryMediaCoreId,
  normalizedX: number,
  normalizedY: number,
  seed: number,
  hardness: number,
  grainStretch: number = 1,
): number {
  if (materialId !== "oil-pastel") {
    return studioStampOssTipCoverage(
      materialId, normalizedX, normalizedY, seed, hardness, grainStretch,
    );
  }
  const hard = clamp01(hardness);
  const radial = Math.hypot(normalizedX, normalizedY);
  const wax = studioOssDirectionalWaxSampleWithTrigInto(
    normalizedX * STUDIO_OSS_TIP_WAX_LATTICE_SCALE * grainStretch,
    normalizedY * STUDIO_OSS_TIP_WAX_LATTICE_SCALE,
    KERNEL_TIP_DIR_COS,
    KERNEL_TIP_DIR_SIN,
    seed ^ 0x6f,
    1,
    KERNEL_TIP_WAX_SCRATCH,
  );
  const rimWobble = (wax.wax - 0.5) * 0.16;
  const plateau = 0.55 + hard * 0.26;
  const shoulderWidth = Math.max(0.12, 1 - plateau);
  const disk = clamp01(1 - (radial + rimWobble - plateau) / shoulderWidth);
  return clamp01(disk * (0.62 + 0.38 * wax.wax) * (1 - wax.scrape * 0.28));
}

/**
 * Pressure-resolved dab alpha → kernel-lane deposition alpha. Pure and monotonic: harder presses
 * still deposit more, zero stays zero, and the same dab produces the same alpha in live suffixes,
 * pointer-up replay and SVG export.
 */
export function linearizeStudioDryMediaKernelDepositionAlpha(
  materialId: StudioDryMediaCoreId,
  alpha: number,
): number {
  const bounded = clamp01(alpha);
  if (bounded <= 0) return 0;
  return clamp01(
    1 - (1 - bounded) ** KERNEL_TIP_SHAPING[materialId].depositionLinearize,
  );
}

/** 무할당 스칼라 stroke-tooth 배수 계산기(오브젝트 래퍼와 비트 단위로 동일한 산술식). */
export function studioDryMediaKernelStrokeToothMultiplierAt(
  materialId: StudioDryMediaCoreId,
  dabIndex: number,
  dabX: number,
  dabY: number,
  distanceFromStrokeStart: number | undefined,
  strokeOriginX: number,
  strokeOriginY: number,
  strokeSeed: number,
  sheetSeed?: number,
  depositionAlpha = 0,
): number {
  const tooth = KERNEL_STROKE_TOOTH[materialId];
  const seed = (strokeSeed ^ STROKE_TOOTH_SALT[materialId]) >>> 0;
  if (
    tooth.space === "arc-lane"
    && typeof distanceFromStrokeStart === "number"
    && Number.isFinite(distanceFromStrokeStart)
    && Number.isSafeInteger(dabIndex)
  ) {
    const laneCount = KERNEL_NATIVE_LANE_COUNT[materialId];
    const laneOrdinal = ((dabIndex % laneCount) + laneCount) % laneCount;
    const noise = studioOssValueNoise2d(distanceFromStrokeStart / tooth.scale, laneOrdinal + 0.5, seed);
    const edgeLane = laneOrdinal === 0 || laneOrdinal === laneCount - 1;
    const laneThreshold = edgeLane ? tooth.threshold * (tooth.railThresholdRatio ?? 1) : tooth.threshold;
    const pore = clamp01((laneThreshold - noise) / tooth.width + 0.5);
    return 1 - tooth.depth * pore;
  }
  const sheetContact = sheetSeed !== undefined && tooth.space === "stroke-world";
  const noise = sheetContact
    ? studioOssValueNoise2d(dabX / 3.2, dabY / 1.85, sheetSeed)
    : studioOssValueNoise2d((dabX - strokeOriginX) / tooth.scale, (dabY - strokeOriginY) / tooth.scale, seed);
  const fill = sheetContact ? clamp01(depositionAlpha) ** 2 : 0;
  const threshold = tooth.threshold - fill * 0.10;
  const pore = clamp01((threshold - noise) / tooth.width + 0.5);
  const contact = 1 - tooth.depth * (1 - 0.28 * fill) * pore;
  const patch = tooth.patch;
  if (!patch) return contact;
  const patchNoise = studioOssValueNoise2d(
    (dabX - strokeOriginX) / patch.scale + patch.saltX,
    (dabY - strokeOriginY) / patch.scale + patch.saltY,
    seed ^ 0x51c4_e9d5,
  );
  return contact * clamp01(1 + (patchNoise - 0.5) * 2 * patch.depth);
}

export function studioDryMediaKernelStrokeToothMultiplier(
  materialId: StudioDryMediaCoreId,
  dab: Readonly<{ readonly index: number; readonly x: number; readonly y: number; readonly distanceFromStrokeStart?: number }>,
  strokeOriginX: number,
  strokeOriginY: number,
  strokeSeed: number,
  sheetSeed?: number,
  depositionAlpha = 0,
): number {
  return studioDryMediaKernelStrokeToothMultiplierAt(
    materialId, dab.index, dab.x, dab.y, dab.distanceFromStrokeStart,
    strokeOriginX, strokeOriginY, strokeSeed, sheetSeed, depositionAlpha,
  );
}

/**
 * The union carrier encoded pressure as fibre WIDTH (`coverageHalfWidth`:
 * `radiusY × (0.52 + √alpha × 0.48)`), not as translucency. Banded wax materials reproduce that
 * response by selecting a band width from the quantized deposition alpha, so a light graze leaves
 * a narrow striated line and full pressure a broad one — with hard edges at every pressure.
 */
export function studioDryMediaKernelTipWidthStep(
  materialId: StudioDryMediaCoreId,
  depositionAlpha: number,
): number {
  if (!KERNEL_TIP_SHAPING[materialId].band) return STUDIO_DRY_MEDIA_KERNEL_TIP_WIDTH_STEPS;
  return Math.round(
    Math.sqrt(clamp01(depositionAlpha)) * STUDIO_DRY_MEDIA_KERNEL_TIP_WIDTH_STEPS,
  );
}

export function shapeStudioDryMediaKernelTipCoverage(
  materialId: StudioDryMediaCoreId,
  rawCoverage: number,
  normalizedX: number,
  normalizedY: number,
  widthStep: number = STUDIO_DRY_MEDIA_KERNEL_TIP_WIDTH_STEPS,
): number {
  const shaping = KERNEL_TIP_SHAPING[materialId];
  if (!(rawCoverage > shaping.cut)) return 0;
  const radial = Math.hypot(normalizedX, normalizedY);
  const rim = clamp01((1 - radial) / shaping.rimShoulder);
  const rimEnvelope = rim * rim * (3 - 2 * rim);
  let bandEnvelope = 1;
  if (shaping.band) {
    const widthRatio = 0.52 + 0.48 * clamp01(
      widthStep / STUDIO_DRY_MEDIA_KERNEL_TIP_WIDTH_STEPS,
    );
    const band = clamp01(
      (shaping.band.zeroAt * widthRatio - Math.abs(normalizedY))
        / shaping.band.shoulder,
    );
    const envelope = band * band * (3 - 2 * band);
    // `floor` keeps pigment between fibre lanes instead of paper. Oil pastel's bed is one
    // occlusive wax film with subtle ridges; a hard-zero band turned the inter-lane gaps into
    // clean white cables, which no real oil stick produces. Crayon keeps floor 0 — its
    // separated wax ridges are the material's identity.
    bandEnvelope = shaping.band.floor
      ? shaping.band.floor + (1 - shaping.band.floor) * envelope
      : envelope;
  }
  return clamp01(rawCoverage ** shaping.gamma * shaping.gain)
    * rimEnvelope
    * bandEnvelope;
}

const KERNEL_TIP_MATERIAL_ORDINAL: Readonly<Record<StudioDryMediaCoreId, number>> = { crayon: 0, chalk: 1, charcoal: 2, pastel: 3, "oil-pastel": 4 };
const KERNEL_TIP_SLOT_COUNT = 5 * 4 * 21 * 9 * 3;
const kernelTipSlotMaps = new Array<StudioBrushTipAlphaMap | undefined>(KERNEL_TIP_SLOT_COUNT);
const kernelTipSlotKeys = new Array<string | undefined>(KERNEL_TIP_SLOT_COUNT);
const kernelTipLruPrev = new Int16Array(KERNEL_TIP_SLOT_COUNT).fill(-1);
const kernelTipLruNext = new Int16Array(KERNEL_TIP_SLOT_COUNT).fill(-1);
let kernelTipLruHead = -1, kernelTipLruTail = -1, kernelTipLruSize = 0;

function bakeKernelTipAlphaMap(
  materialId: StudioDryMediaCoreId,
  variant: number,
  hardnessStep: number,
  widthStep: number,
  aspectBand: number,
  cacheKey: string,
  grainStretch: number = 1,
): StudioBrushTipAlphaMap {
  const size = STUDIO_DRY_MEDIA_KERNEL_TIP_MAP_SIZE;
  const seed = kernelTipSeed(
    `${STUDIO_DRY_MEDIA_KERNEL_TIP_VERSION}:${materialId}:${variant}:${hardnessStep}`,
  );
  const hardness = hardnessStep / 20;
  const alphas = bakeSeparableKernelTipAlphas(
    materialId,
    KERNEL_TIP_MATERIAL_ORDINAL[materialId],
    variant,
    hardnessStep,
    widthStep,
    STUDIO_DRY_MEDIA_KERNEL_TIP_WIDTH_STEPS,
    aspectBand,
    seed,
    hardness,
    grainStretch,
    KERNEL_TIP_SHAPING[materialId],
    studioDryMediaKernelTipCoverage,
  );
  return Object.freeze({
    size,
    alphas,
    shape: STUDIO_DRY_MEDIA_CORE_TIP_SHAPES[materialId],
    softness: clamp01(1 - hardness),
    custom: false,
    revision: cacheKey,
  });
}

/**
 * Resolves the immutable kernel tip map for one dab. `dabIndex` is the stable causal dab index
 * (the bridge's expanded station-lane index), so an arbitrary live suffix and a full pointer-up
 * replay pick the same variant for the same physical fibre.
 *
 * `roundness` (radiusY/radiusX of the stamp this map will be stretched onto) selects the
 * aspect-compensated grain bake for powder media; omitting it resolves to the middle band so
 * legacy callers stay deterministic. Banded wax ignores it by contract.
 */
export function resolveStudioDryMediaKernelTipAlphaMap(
  materialId: StudioDryMediaCoreId,
  tip: NormalizedStudioBrushTipSettings,
  dabIndex: number,
  depositionAlpha = 1,
  roundness?: number,
): StudioBrushTipAlphaMap {
  const boundedIndex = Number.isSafeInteger(dabIndex) ? dabIndex : 0;
  // Wax sticks drag a persistent crystal surface: three consecutive stations share one variant so
  // their overlap keeps the map's own grain (powder media decorrelate every dab instead).
  const variantBasis = KERNEL_TIP_SHAPING[materialId].band
    ? Math.floor(
        Math.floor(boundedIndex / KERNEL_NATIVE_LANE_COUNT[materialId]) / 3,
      )
    : boundedIndex;
  const variant = (
    (variantBasis % STUDIO_DRY_MEDIA_KERNEL_TIP_VARIANT_COUNT)
    + STUDIO_DRY_MEDIA_KERNEL_TIP_VARIANT_COUNT
  ) % STUDIO_DRY_MEDIA_KERNEL_TIP_VARIANT_COUNT;
  // Quantize like the stamp engine's tip cache: 1/20 hardness steps bound the bake count while
  // keeping the softness slider connected to the material response.
  const hardnessStep = Math.round(clamp01(1 - tip.softness) * 20);
  const widthStep = studioDryMediaKernelTipWidthStep(materialId, depositionAlpha);
  const aspectBand = studioDryMediaKernelTipAspectBand(materialId, roundness);
  return resolveKernelTipMapForSteps(
    materialId,
    variant,
    hardnessStep,
    widthStep,
    aspectBand,
  );
}

/**
 * Interned cache-key strings (2026-08-14 hot-path allocation fix): the per-dab
 * cache-hit path used to build this template literal for every dab. The key
 * space is tiny and closed — ≤5 materials × 4 variants × 21 hardness steps ×
 * 9 width steps — so keys intern behind a numeric composite. Byte layout of
 * the produced string (and therefore every baked map's content-stable
 * `revision`) is unchanged.
 *
 * The 2026-08-22 aspect dimension appends `:a{band}` for powder media bands 1-2. Band 0 omits
 * the suffix (the historical byte layout), and banded wax is forced to band 0 — so banded wax
 * keys/revisions keep their exact historical bytes and the three powder bands can never collide.
 */
function kernelTipSlotIndex(materialId: StudioDryMediaCoreId, variant: number, hardnessStep: number, widthStep: number, aspectBand: number): number {
  return (((KERNEL_TIP_MATERIAL_ORDINAL[materialId] * 4 + variant) * 21 + hardnessStep) * 9 + widthStep) * 3 + aspectBand;
}

function kernelTipHasSteps(materialId: StudioDryMediaCoreId, variant: number, hardnessStep: number, widthStep: number, aspectBand = 0): boolean {
  return kernelTipSlotMaps[kernelTipSlotIndex(materialId, variant, hardnessStep, widthStep, aspectBand)] !== undefined;
}

function resolveKernelTipMapForSteps(
  materialId: StudioDryMediaCoreId,
  variant: number,
  hardnessStep: number,
  widthStep: number,
  aspectBand: number = 0,
): StudioBrushTipAlphaMap {
  const slot = kernelTipSlotIndex(materialId, variant, hardnessStep, widthStep, aspectBand);
  const cached = kernelTipSlotMaps[slot];
  if (cached !== undefined) {
    if (slot !== kernelTipLruTail) {
      const prev = kernelTipLruPrev[slot]!, next = kernelTipLruNext[slot]!;
      if (prev >= 0) kernelTipLruNext[prev] = next;
      else kernelTipLruHead = next;
      if (next >= 0) kernelTipLruPrev[next] = prev;
      kernelTipLruPrev[slot] = kernelTipLruTail;
      kernelTipLruNext[slot] = -1;
      if (kernelTipLruTail >= 0) kernelTipLruNext[kernelTipLruTail] = slot;
      else kernelTipLruHead = slot;
      kernelTipLruTail = slot;
    }
    return cached;
  }
  let cacheKey = kernelTipSlotKeys[slot];
  if (cacheKey === undefined) {
    cacheKey = `${STUDIO_DRY_MEDIA_KERNEL_TIP_VERSION}:${materialId}:${variant}:${hardnessStep}:${widthStep}`
      + (aspectBand > 0 ? `:a${aspectBand}` : "");
    kernelTipSlotKeys[slot] = cacheKey;
  }
  const baked = bakeKernelTipAlphaMap(
    materialId, variant, hardnessStep, widthStep, aspectBand, cacheKey,
    STUDIO_DRY_MEDIA_KERNEL_TIP_ASPECT_BAND_REPRESENTATIVES[aspectBand] ?? 1,
  );
  if (kernelTipLruSize >= KERNEL_TIP_CACHE_LIMIT && kernelTipLruHead >= 0) {
    const oldest = kernelTipLruHead, nextHead = kernelTipLruNext[oldest]!;
    kernelTipSlotMaps[oldest] = undefined;
    kernelTipLruPrev[oldest] = -1;
    kernelTipLruNext[oldest] = -1;
    kernelTipLruHead = nextHead;
    if (nextHead >= 0) kernelTipLruPrev[nextHead] = -1;
    else kernelTipLruTail = -1;
    kernelTipLruSize -= 1;
  }
  kernelTipSlotMaps[slot] = baked;
  kernelTipLruPrev[slot] = kernelTipLruTail;
  kernelTipLruNext[slot] = -1;
  if (kernelTipLruTail >= 0) kernelTipLruNext[kernelTipLruTail] = slot;
  else kernelTipLruHead = slot;
  kernelTipLruTail = slot;
  kernelTipLruSize += 1;
  return baked;
}

// ---------------------------------------------------------------------------
// Cold-start prewarm (2026-08-14 fix for the measured cold first-chunk class)
//
// Adversarial review measured the FIRST dry-media chunk of a session at
// 28-54ms on this path (crayon 53.8ms, charcoal 51.1ms, oil-pastel 40.8ms
// fresh-process vs ~2ms warm; the pre-wave union path showed the same class
// at 75.8ms) — over the 33ms main-thread freeze budget. The dominant cost is
// kernel tip cache misses (1.6-5.4ms per 128×128 bake, up to the full banded
// working set on the first pressure ramp): with tips prewarmed the same first
// chunk measures ~6-8ms. The working set below is enumerated exactly like the
// resolver's key derivation, and an idle-time pump bakes it one map per idle
// slice so no prewarm slice can exceed a single bake (≤ ~5.4ms).
// ---------------------------------------------------------------------------

/**
 * Deterministic (variant × width-step × aspect-band) working set for one material at one
 * softness: banded wax sticks bake 4 variants × 9 width steps at the single forced aspect band
 * (≤36 keys, the whole pressure ramp, unchanged), powder media 4 variants × the single
 * non-banded width step × 3 aspect bands (12 keys).
 */
export function studioDryMediaKernelTipWorkingSet(
  materialId: StudioDryMediaCoreId,
  softness: number,
): ReadonlyArray<{
  readonly variant: number;
  readonly hardnessStep: number;
  readonly widthStep: number;
  readonly aspectBand: number;
}> {
  const hardnessStep = Math.round(clamp01(1 - clamp01(softness)) * 20);
  const widthSteps = KERNEL_TIP_SHAPING[materialId].band
    ? Array.from(
        { length: STUDIO_DRY_MEDIA_KERNEL_TIP_WIDTH_STEPS + 1 },
        (_, step) => step,
      )
    : [STUDIO_DRY_MEDIA_KERNEL_TIP_WIDTH_STEPS];
  // Powder media prewarm all three aspect bands; banded wax is forced to band 0.
  const aspectBands = KERNEL_TIP_SHAPING[materialId].band
    ? [0]
    : STUDIO_DRY_MEDIA_KERNEL_TIP_ASPECT_BAND_REPRESENTATIVES.map((_, band) => band);
  const keys: Array<{
    variant: number;
    hardnessStep: number;
    widthStep: number;
    aspectBand: number;
  }> = [];
  for (
    let variant = 0;
    variant < STUDIO_DRY_MEDIA_KERNEL_TIP_VARIANT_COUNT;
    variant += 1
  ) {
    for (const widthStep of widthSteps) {
      for (const aspectBand of aspectBands) {
        keys.push({ variant, hardnessStep, widthStep, aspectBand });
      }
    }
  }
  return keys;
}

/**
 * Synchronously bakes every missing working-set map for `materialId` at the
 * given softness. Returns the number of maps actually baked (cache misses
 * filled). Bakes are pure, so prewarming can never change planned bytes —
 * only when the bake cost is paid.
 */
export function prewarmStudioDryMediaKernelTipMaps(
  materialId: StudioDryMediaCoreId,
  softness: number,
): number {
  let baked = 0;
  for (const key of studioDryMediaKernelTipWorkingSet(materialId, softness)) {
    if (kernelTipHasSteps(materialId, key.variant, key.hardnessStep, key.widthStep, key.aspectBand)) continue;
    resolveKernelTipMapForSteps(materialId, key.variant, key.hardnessStep, key.widthStep, key.aspectBand);
    baked += 1;
  }
  return baked;
}

type KernelTipPrewarmUnit = Readonly<{
  materialId: StudioDryMediaCoreId;
  variant: number;
  hardnessStep: number;
  widthStep: number;
  aspectBand: number;
}>;

let kernelTipIdlePrewarmScheduled = false;

export function ensureStudioDryMediaKernelTipIdlePrewarm(
  listMaterials: () => ReadonlyArray<{ readonly materialId: StudioDryMediaCoreId; readonly softness: number }>,
  scheduleIdle: ((pump: () => void) => void) | null = typeof globalThis.requestIdleCallback === "function"
    ? (pump) => globalThis.requestIdleCallback(pump)
    : null,
): boolean {
  if (kernelTipIdlePrewarmScheduled || !scheduleIdle) return false;
  kernelTipIdlePrewarmScheduled = true;
  let queue: KernelTipPrewarmUnit[] | null = null;
  let cursor = 0;
  const pump = (): void => {
    if (queue === null) {
      queue = [];
      for (const { materialId, softness } of listMaterials()) {
        for (const key of studioDryMediaKernelTipWorkingSet(materialId, softness)) {
          queue.push({ materialId, ...key });
        }
      }
    }
    while (cursor < queue.length) {
      const unit = queue[cursor] as KernelTipPrewarmUnit;
      cursor += 1;
      if (kernelTipHasSteps(unit.materialId, unit.variant, unit.hardnessStep, unit.widthStep, unit.aspectBand)) continue;
      resolveKernelTipMapForSteps(unit.materialId, unit.variant, unit.hardnessStep, unit.widthStep, unit.aspectBand);
      break;
    }
    if (cursor < queue.length) scheduleIdle(pump);
  };
  scheduleIdle(pump);
  return true;
}

/** Test-only isolation hooks for the forced-cold first-chunk gate. */
export function resetStudioDryMediaKernelTipCacheForTests(): void {
  let cursor = kernelTipLruHead;
  while (cursor >= 0) {
    const next = kernelTipLruNext[cursor]!;
    kernelTipSlotMaps[cursor] = undefined;
    kernelTipLruPrev[cursor] = -1;
    kernelTipLruNext[cursor] = -1;
    cursor = next;
  }
  kernelTipLruHead = -1;
  kernelTipLruTail = -1;
  kernelTipLruSize = 0;
  kernelTipIdlePrewarmScheduled = false;
  resetKernelTipBaseFieldCache();
}

export function studioDryMediaKernelTipCacheSizeForTests(): number {
  return kernelTipLruSize;
}

/** Authored default softness per core material (the shelf's cold-start state). */
function authoredKernelTipPrewarmMaterials(): ReadonlyArray<{
  readonly materialId: StudioDryMediaCoreId;
  readonly softness: number;
}> {
  return KERNEL_TIP_COLD_PREWARM_ORDER.map((materialId) => {
    const softness = studioBrushDynamicsSettingsForBrushId(materialId)?.tip.softness;
    return {
      materialId,
      softness: typeof softness === "number" && Number.isFinite(softness)
        ? clamp01(softness)
        : 0.5,
    };
  });
}

// Module-load wiring: the studio route statically carries this module, so the
// cold working set starts baking during browser idle time before the user's
// first dry-media stroke (no-op in Node/jsdom, where requestIdleCallback is
// absent — tests drive prewarm explicitly through the exported functions).
ensureStudioDryMediaKernelTipIdlePrewarm(authoredKernelTipPrewarmMaterials);
