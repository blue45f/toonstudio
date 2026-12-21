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
import { STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1 } from "./studio-dry-media-anisotropic-grain";
import {
  bakeSeparableKernelTipAlphas,
  resetKernelTipBaseFieldCache,
} from "./studio-dry-media-kernel-base-field";
import type {
  NormalizedStudioBrushTipSettings,
  StudioBrushTipAlphaMap,
} from "./studio-brush-tip-stamp";
import type { StudioDynamicBrushMaterialIdentity } from "./studio-dry-media-dynamic-bridge";

export const STUDIO_DRY_MEDIA_KERNEL_TIP_VERSION =
  "dry-media-kernel-tip-v2" as const;

export const STUDIO_DRY_MEDIA_CORE_IDS = [
  "crayon",
  "chalk",
  "charcoal",
  "pastel",
  "oil-pastel",
] as const;

export type StudioDryMediaCoreId = (typeof STUDIO_DRY_MEDIA_CORE_IDS)[number];

const CORE_DRY_MEDIA_ID_SET: ReadonlySet<string> = new Set(
  STUDIO_DRY_MEDIA_CORE_IDS,
);

/**
 * Authored primary tip shape per core dry medium. A user who re-shapes the tip has left the
 * catalogue material, so both the union carrier and this kernel path release ownership and the
 * generic dynamics pipeline keeps its existing byte-identical output.
 */
export const STUDIO_DRY_MEDIA_CORE_TIP_SHAPES = Object.freeze({
  crayon: "hard",
  chalk: "sponge",
  charcoal: "bristle",
  pastel: "sponge",
  "oil-pastel": "bristle",
} as const);

/**
 * Deterministic per-material texture variants. Successive dabs rotate through this fixed set via
 * their stable causal index, so live suffixes, pointer-up replay and SVG export select identical
 * maps while adjacent stations never tile one identical grain orientation.
 */
export const STUDIO_DRY_MEDIA_KERNEL_TIP_VARIANT_COUNT = 4;
export const STUDIO_DRY_MEDIA_KERNEL_TIP_MAP_SIZE = 128;
const KERNEL_TIP_CACHE_LIMIT = 128;

/**
 * Aspect-compensated grain baking (streak-defect fix).
 *
 * The bridge deposits every fibre as an ellipse with radiusX ≫ radiusY (roundness
 * 0.08–1, realistically 0.11–0.53 for these materials). A round-grain tip map stamped onto that
 * ellipse stretches its speckle into λ:1 streaks aligned with travel — the "combed" interior the
 * contact sheet reported on powder media. Baking the tip with its noise coordinates compressed
 * λ× along map X makes the stretched stamp land isotropic grain instead.
 *
 * λ varies continuously per station (halfThickness/halfLength are both random), so it is
 * quantized into three bands with fixed representatives. Residual anisotropy within a band is
 * ≤ ~1.3× — below the threshold where a stretched speckle reads as a streak. Only the powder
 * media (chalk/charcoal/pastel) take the aspect dimension: their identity is isotropic pigment
 * granularity. The banded wax sticks (crayon/oil-pastel) keep aspect step 0 AND a byte-identical
 * cache-key layout (no suffix), so their baked content and revisions are unchanged.
 */
export const STUDIO_DRY_MEDIA_KERNEL_TIP_ASPECT_BAND_REPRESENTATIVES = Object.freeze([
  2.15,
  3.4,
  5.2,
] as const);

/** Upper bounds of aspect bands 0 and 1; band 2 is everything above. */
const ASPECT_BAND_UPPER_BOUNDS: readonly [number, number] = [2.75, 4.25];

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

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** FNV-1a over the cache identity — the only seed source, so baking is fully deterministic. */
function kernelTipSeed(key: string): number {
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

// 룩업 상수는 재질마다 한 번만 계산한다. 획 안쪽에서 매 자국마다 문자열을 해시하지 않는다.
const STROKE_TOOTH_SALT: Readonly<Record<StudioDryMediaCoreId, number>> = {
  crayon: kernelTipSeed("stroke-tooth:crayon"),
  chalk: kernelTipSeed("stroke-tooth:chalk"),
  charcoal: kernelTipSeed("stroke-tooth:charcoal"),
  pastel: kernelTipSeed("stroke-tooth:pastel"),
  "oil-pastel": kernelTipSeed("stroke-tooth:oil-pastel"),
};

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
 * Dynamic-lane deposition shaping over the verified kernels.
 *
 * The OSS kernels were tuned for the stamp walker's full-size circular dabs. The dynamic dry-media
 * lane deposits the same kernels through the anisotropic bridge's narrow fibre ellipses, which
 * reads several times lighter and softer than the retired union bed at identical brush settings.
 * Shaping restores the bed's optical density without inventing texture:
 * - `cut` turns the deepest kernel valleys into true zero pores (paper tooth stays full-contrast),
 * - `gamma < 1` lifts midtone pigment (structure-preserving, zeros stay zero),
 * - `gain` saturates the pressed body so aggregate stroke edges stay as tight as the union edge.
 * Constants are per material and fixed — they are part of the deterministic bake identity.
 */
interface KernelTipShaping {
  readonly cut: number;
  readonly gamma: number;
  readonly gain: number;
  /**
   * Radial width of the hard rim shoulder; long soft skirts read blurrier than the union edge.
   * It only bites where the kernel still has coverage at `radial > 1 - rimShoulder`. Materials
   * whose kernel already falls to zero inside that radius (crayon reaches 0 by radial 0.85) are
   * unaffected by it at any value in that range — their outer falloff is set by `cut`, `gain` and
   * the `band` envelope instead, so tune those rather than this.
   */
  readonly rimShoulder: number;
  /**
   * Optional minor-axis fibre band (wax sticks only). The union carrier drew each fibre at
   * ~52–100% of its ellipse half-width, keeping visible striation grooves between lanes; a full
   * plateau disk merges the lanes into one flat slab. `zeroAt` is the |ny| where coverage ends,
   * `shoulder` its transition width.
   */
  readonly band?: Readonly<{ zeroAt: number; shoulder: number; floor?: number }>;
  /**
   * Deposition linearization exponent (libmypaint `opaque_linearize` DNA, ISC): the stroke-level
   * pigment target is reached through overlapping fibre dabs, so the per-dab source-over alpha is
   * lifted as `1 − (1 − a)^k`. The retired union bed painted every lane at full alpha; without
   * this lift the sparse outer lanes read as a wide half-tone fringe instead of a dry stick edge.
   */
  readonly depositionLinearize: number;
}

// Annotated (not `satisfies`-narrowed) so the optional `band` member is readable on the indexed
// union — the per-material literal values are internal and never re-exported (typecheck fix,
// runtime-identical).
const KERNEL_TIP_SHAPING: Readonly<Record<StudioDryMediaCoreId, KernelTipShaping>> = Object.freeze({
  crayon: Object.freeze({
    cut: 0.3,
    gamma: 1,
    // Unlike every sibling, this bake never reaches full pigment anywhere: 0% of its live texels,
    // body mean 0.68, against 100% for chalk/charcoal/pastel and 74% for oil-pastel. The bed
    // reaches its density through overlapping fibres and `depositionLinearize` instead. Raising
    // this tightens the silhouette further (1.8 measured halo 702 -> 525 px, interior mean
    // 0.623 -> 0.651) but trades measured tooth variance away for it, so it stays at 1.5 while
    // the edge gate is met.
    gain: 1.5,
    rimShoulder: 0.1,
    band: Object.freeze({ zeroAt: 0.72, shoulder: 0.14 }),
    // Five wax fibres deposit less pigment each than the three widely-spaced lanes did, so at
    // `2` the outer fibres landed in the 0.1–0.5 half-tone band and read as a haze instead of a
    // stick edge. `3` carries the same fibres over the solid threshold: measured halo area falls
    // 1130 -> 702 px and interior mean rises 0.538 -> 0.623 against the three-lane bed.
    depositionLinearize: 3,
  }),
  chalk: Object.freeze({
    cut: 0.24,
    gamma: 0.4,
    gain: 6,
    rimShoulder: 0.08,
    depositionLinearize: 6,
  }),
  charcoal: Object.freeze({
    cut: 0.14,
    gamma: 0.45,
    gain: 5,
    rimShoulder: 0.08,
    depositionLinearize: 5,
  }),
  pastel: Object.freeze({
    // 0.14 against a raw kernel denser than its siblings' left this tip near-binary at 51% true
    // pores and 49% FULL coverage, where chalk sits at 66/34 and charcoal at 72/28. A tip that
    // lays full coverage over half its disc saturates the moment lanes overlap, which is why a
    // light pastel touch measured 66.9% already at full black. `cut` is what turns kernel valleys
    // into true zero pores, and pastel needs more of it than charcoal precisely because its raw
    // kernel is denser (mean 0.212 against 0.102) — the same cut does not buy the same tooth.
    cut: 0.22,
    gamma: 0.45,
    gain: 5,
    rimShoulder: 0.08,
    depositionLinearize: 6.5,
  }),
  "oil-pastel": Object.freeze({
    cut: 0.12,
    gamma: 0.8,
    gain: 2.2,
    rimShoulder: 0.08,
    band: Object.freeze({ zeroAt: 0.72, shoulder: 0.14, floor: 0.3 }),
    depositionLinearize: 4,
  }),
});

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

interface KernelStrokeTooth {
  readonly depth: number;
  readonly threshold: number;
  readonly width: number;
  readonly scale: number;
  /** 밀랍의 긁힘은 섬유의 이동 거리에, 가루의 기공은 표면 좌표에 놓인다. */
  readonly space: "stroke-world" | "arc-lane";
  readonly railThresholdRatio?: number;
  /** 탄봉에 묻은 안료가 고르지 않아 남는 큰 얼룩은 획에 고정한다. */
  readonly patch?: Readonly<{ scale: number; depth: number; saltX: number; saltY: number }>;
}

const KERNEL_STROKE_TOOTH: Readonly<Record<StudioDryMediaCoreId, KernelStrokeTooth>> = Object.freeze({
  crayon: Object.freeze({
    depth: 1,
    threshold: 0.6,
    width: 0.21,
    scale: 4.2,
    space: "arc-lane",
    railThresholdRatio: 0.73,
  }),
  chalk: Object.freeze({
    depth: 0.95,
    threshold: 0.38,
    width: 0.08,
    scale: 2.8,
    space: "stroke-world",
    // No broad patch field: measured A/B showed the Klecks powder body already carries
    // multi-scale granularity, and the added low-frequency modulation split its bed into
    // readable bands at high zoom instead of catching/skipping organically.
  }),
  charcoal: Object.freeze({
    depth: 0.95,
    threshold: 0.35,
    width: 0.08,
    scale: 2,
    space: "stroke-world",
    patch: Object.freeze({ scale: 14, depth: 0.32, saltX: 23.9, saltY: -41.1 }),
  }),
  pastel: Object.freeze({
    depth: 0.95,
    threshold: 0.38,
    width: 0.08,
    scale: 2.6,
    space: "stroke-world",
    patch: Object.freeze({ scale: 18, depth: 0.26, saltX: 47.3, saltY: -11.7 }),
  }),
  "oil-pastel": Object.freeze({
    depth: 0.95,
    threshold: 0.5,
    width: 0.12,
    scale: 3.6,
    space: "arc-lane",
    railThresholdRatio: 0.6,
  }),
});

/** Native kernel lane count per material (the bridge's expanded-index modulus). */
const KERNEL_NATIVE_LANE_COUNT = Object.freeze({
  crayon: STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1.crayon.laneCount,
  chalk: STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1.chalk.laneCount,
  charcoal: STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1.charcoal.laneCount,
  pastel: STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1.pastel.laneCount,
  "oil-pastel": STUDIO_DRY_MEDIA_ANISOTROPIC_PRESETS_V1.pastel.laneCount,
} as const satisfies Readonly<Record<StudioDryMediaCoreId, number>>);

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

export const STUDIO_DRY_MEDIA_KERNEL_TIP_WIDTH_STEPS = 8;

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

/**
 * Idle-prewarm order: banded wax sticks first — they own the deepest cold
 * working sets (36 keys) and measured the worst cold first chunks.
 */
const KERNEL_TIP_COLD_PREWARM_ORDER: readonly StudioDryMediaCoreId[] = [
  "crayon",
  "oil-pastel",
  "charcoal",
  "chalk",
  "pastel",
];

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
