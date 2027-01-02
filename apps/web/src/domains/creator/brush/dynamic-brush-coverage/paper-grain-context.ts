/**
 * Paper granulation sampling, dry-media kernel tip visibility, sampled tip-map emission, and
 * single-dab coverage mark generation for dynamic brushes.
 */

import {
  STUDIO_BRUSH_GOLDEN_RATIO_RECIPROCAL,
  STUDIO_BRUSH_R2_ALPHA_X,
  STUDIO_BRUSH_R2_ALPHA_Y,
  resolveStudioBrushR2BlueNoiseOriginInto,
} from "../studio-brush-antigrid-parity";
import {
  STUDIO_DRY_MEDIA_KERNEL_PROGRAM_VERSION,
  type NormalizedStudioBrushDynamicsSettings,
} from "../studio-brush-dynamics";
import {
  evaluateStudioBrushFootprintGrainKernel,
  evaluateStudioBrushPointGrainAtAnchor,
  resolveStudioBrushGrainKernelDabAnchorInto,
  type StudioBrushFootprintGrainKernel,
} from "../studio-brush-footprint-grain-kernel";
import type { StudioBrushGrainTileTexels } from "../studio-brush-grain-tile";
import { deferStudioBrushGrainTileAlphaMap } from "../studio-brush-grain-tile-composition";
import {
  composeStudioBrushR8TipPaperAlphaMap,
  type StudioBrushR8GrainSampler,
} from "../studio-brush-r8-grain-runtime";
import { studioBrushTextureAlphaMapIsValid } from "../studio-brush-textured-stamp";
import type { StudioBrushComposableDab } from "../studio-brush-tip-composition";
import { flipStudioBrushTipAlphaMap } from "../studio-brush-tip-flip";
import {
  resolveStudioBrushTipStampPackedUnitSamples,
  studioBrushTipUsesSolidEllipse,
  type NormalizedStudioBrushTipSettings,
  type StudioBrushTipAlphaMap,
} from "../studio-brush-tip-stamp";
import {
  linearizeStudioDryMediaKernelDepositionAlpha,
  resolveStudioDryMediaKernelTipAlphaMap,
  studioDryMediaKernelStrokeToothMultiplierAt,
  type StudioDryMediaCoreId,
} from "../studio-dry-media-kernel-tip";
import {
  acquireStudioPaperGranulationTile,
  createStudioPaperContactToothDabKernel,
  prepareStudioPaperContactToothDabKernel,
  resolveStudioDocumentPaperSurface,
  resolveStudioPaperGranulationAlphaMultiplierAt,
  sampleStudioPaperContactToothDabKernelAt,
  studioPaperGranulationIsActive,
  type StudioPaperContactToothDabKernel,
  type StudioPaperGranulationTile,
} from "../studio-paper-granulation-runtime";
import type { StudioPaperMediumV1 } from "../studio-paper-media-profile";
import {
  STUDIO_PAPER_SUBSTRATE_FALLBACK_PRESSURE,
  studioPaperReachesStrokeEnd,
  studioPaperUsesContactTooth,
  type StudioPaperSubstrateModel,
} from "../studio-paper-substrate-model";
import {
  composeStudioPaperTipAlphaMap,
  STUDIO_PAPER_TIP_COMPOSITION_BYTE_BUDGET,
} from "../studio-paper-tip-composition";
import { deferStudioPaperTipAlphaMap } from "../studio-paper-tip-map";
import type { getPhysicalMediaBridgeRuntime } from "../studio-watercolor-and-bristle-enhancements";
import {
  COVERAGE_TAU,
  clampAlpha,
  finitePositive,
  markIsValid,
  type StudioDynamicBrushCoverageMark,
  type StudioDynamicBrushCoverageMarkPlanInput,
} from "./contracts";

/**
 * 커널 팁 가시성 상수 — 커널 텍스처가 서브픽셀 반경에서도 알파를 남기는 최소 스탬프 크기.
 * dab 크기만의 순수 함수로 적용된다(위 주석).
 */
export const STUDIO_KERNEL_TIP_MIN_VISIBLE_SIZE = 2.2;
/**
 * 커널 팁 마크의 최소 가시 알파 — 선형화 침착 × stroke tooth 조합이 단일 dab(탭)에서
 * 0.03 수준으로 내려가 저장 문서에서 획이 사라지는 것을 막는다(ADR 0010).
 */
const STUDIO_KERNEL_TIP_MIN_VISIBLE_ALPHA = 0.12;
/**
 * 하한 전액이 유지되는 획 시작 램프 길이(arc px). 탭과 빠른 짧은 터치는 이 안에서 끝나므로
 * ADR 0010의 "저장 문서에서 획이 사라지지 않는다"가 그대로 성립하고, 이 너머의 완전 pore는
 * 하한이 tooth 배율로 줄어 종이로 읽힌다(위 상수의 사용처 주석 참조).
 */
const STUDIO_KERNEL_TIP_TAP_FLOOR_REACH_PX = 8;

/**
 * dab 안에 종이 결이 "보일" 최소 크기(종이 텍셀 수).
 *
 * 가장 성긴 프리셋(황목)의 최저 옥타브 셀이 128px 타일에서 16텍셀이고 가장 조밀한 것(세목)이
 * 4텍셀이라, 8텍셀이면 어떤 종이에서도 마루-골이 최소 한 번은 dab 안에 들어온다. 그보다 작은
 * dab은 종이 위에서 사실상 한 점이라 캐리어 스칼라와 결과가 같다.
 */
export const STUDIO_PAPER_MIN_FOOTPRINT_TEXELS = 8;

/**
 * 종이 합성 맵 하나의 바이트(기본 128² Float32 = 64 KiB).
 *
 * 실제 팁 맵 크기가 아니라 고정 상수를 쓴다 — 한도가 팁 해상도에 따라 흔들리면 같은 획이
 * 브러시 설정에 따라 다른 dab에서 잘리게 되고, 무엇보다 라이브/재생 간 결정이 갈릴 수 있다.
 */
const PAPER_TIP_MAP_BYTES_ESTIMATE = 128 * 128 * 4;

/**
 * 종이 결을 캐리어 하나에 적분하는 사분면 표(단위 반지름, 가중치).
 *
 * `studio-brush-material-dynamics`의 `STUDIO_BRUSH_GRAIN_FOOTPRINT_SAMPLES`와 같은 배치다 —
 * 중심에 무게를 더 주고, 축 어깨가 방향성 결을 살리고, 대각이 캐리어 전체 맥동을 죽인다.
 */
const STUDIO_PAPER_FOOTPRINT_QUADRATURE = Object.freeze([
  [0, 0, 4],
  [-0.46, 0, 1],
  [0.46, 0, 1],
  [0, -0.46, 1],
  [0, 0.46, 1],
  [-0.32, -0.32, 0.75],
  [0.32, -0.32, 0.75],
  [-0.32, 0.32, 0.75],
  [0.32, 0.32, 0.75],
] as const);

const ALPHA_MAP_MARK_TEXTURE_CACHE = new WeakMap<
  StudioBrushTipAlphaMap,
  Readonly<{ readonly kind: "alpha-map"; readonly alphaMap: StudioBrushTipAlphaMap }>
>();

function cachedAlphaMapMarkTexture(
  alphaMap: StudioBrushTipAlphaMap,
): Readonly<{ readonly kind: "alpha-map"; readonly alphaMap: StudioBrushTipAlphaMap }> {
  let wrapper = ALPHA_MAP_MARK_TEXTURE_CACHE.get(alphaMap);
  if (!wrapper) {
    wrapper = { kind: "alpha-map", alphaMap };
    ALPHA_MAP_MARK_TEXTURE_CACHE.set(alphaMap, wrapper);
  }
  return wrapper;
}

export interface CoveragePaperContext {
  readonly paperTile: StudioPaperGranulationTile | null;
  readonly paperScale: number;
  readonly paperModel: StudioPaperSubstrateModel | undefined;
  readonly paperMedium: StudioPaperMediumV1 | null;
  readonly sheetContactSeed: number | undefined;
  readonly contactToothKernel: StudioPaperContactToothDabKernel | null;
  readonly kernelTipPaperGainFloor: number;
  readonly paperTipCompositionDabCeiling: number;
  paperContactPressure: number;
  preparedContactPressure: number;
  readonly paperMultiplierAt: (x: number, y: number) => number;
  readonly paperGainFor: (x: number, y: number) => number;
  readonly paperAcrossFootprintWithTrig: (
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    cosine: number,
    sine: number,
  ) => number;
}

export function createCoveragePaperContext(
  input: StudioDynamicBrushCoverageMarkPlanInput,
  dryMediaKernelTipMaterial: StudioDryMediaCoreId | null,
): CoveragePaperContext {
  /*
   * 종이 결 침착 — 획 전체에 타일 하나. dab마다 노이즈를 만들지 않는다.
   *
   * 타일과 그 정착 이득은 (종이, 강도)당 한 번 계산되어 FIFO 캐시에 남고, 이 아래의 샘플
   * 루프는 문서 좌표에서 바이리니어 4-탭 조회만 한다. 비활성 브러시(잉크·기술펜)는 타일이
   * 아예 null이라 `resolveStudioPaperGranulationAlphaMultiplierAt`가 즉시 1을 돌려주고,
   * 마크 알파는 배선 전과 비트 단위로 같다.
   */
  const paperResponse = input.paper?.response;
  const paperModel = input.paper?.model;
  const paperSurface = input.paper?.surface ?? resolveStudioDocumentPaperSurface();
  const sheetContactSeed = dryMediaKernelTipMaterial !== null
    && input.dynamics.dryMediaKernelProgram?.version === STUDIO_DRY_MEDIA_KERNEL_PROGRAM_VERSION
    ? paperSurface.seed
    : undefined;
  const paperTile: StudioPaperGranulationTile | null =
    paperResponse && studioPaperGranulationIsActive(paperResponse)
      ? acquireStudioPaperGranulationTile(
          paperSurface,
          paperResponse,
          paperModel,
        )
      : null;
  const paperScale = paperResponse?.scale ?? 1;
  /**
   * 이 획이 교정된 substrate를 타는가. 키가 없으면 아래 조회는 **예전 함수 그대로**라
   * 기존 문서의 픽셀이 한 비트도 바뀌지 않는다.
   */
  const paperContactTooth = studioPaperUsesContactTooth(paperModel) && paperTile !== null;
  const paperMedium = paperContactTooth ? input.paper?.medium ?? null : null;
  const contactToothKernel = paperContactTooth ? createStudioPaperContactToothDabKernel() : null;
  const kernelTipPaperGainFloor = dryMediaKernelTipMaterial !== null ? 0.35 : 0;
  const paperTipCompositionDabCeiling = paperTile
    ? Math.floor(STUDIO_PAPER_TIP_COMPOSITION_BYTE_BUDGET / PAPER_TIP_MAP_BYTES_ESTIMATE)
    : 0;

  const ctx: CoveragePaperContext = {
    paperTile,
    paperScale,
    paperModel,
    paperMedium,
    sheetContactSeed,
    contactToothKernel,
    kernelTipPaperGainFloor,
    paperTipCompositionDabCeiling,
    paperContactPressure: STUDIO_PAPER_SUBSTRATE_FALLBACK_PRESSURE,
    preparedContactPressure: Number.NaN,
    paperMultiplierAt(x: number, y: number): number {
      if (!paperContactTooth) {
        return resolveStudioPaperGranulationAlphaMultiplierAt(paperTile, x, y, paperScale);
      }
      if (ctx.paperContactPressure !== ctx.preparedContactPressure) {
        ctx.preparedContactPressure = ctx.paperContactPressure;
        prepareStudioPaperContactToothDabKernel(
          paperTile,
          paperScale,
          paperMedium,
          ctx.paperContactPressure,
          contactToothKernel!,
        );
      }
      return contactToothKernel!.active
        ? sampleStudioPaperContactToothDabKernelAt(contactToothKernel!, x, y)
        : 1;
    },
    paperGainFor(x: number, y: number): number {
      return Math.max(ctx.paperMultiplierAt(x, y), kernelTipPaperGainFloor);
    },
    paperAcrossFootprintWithTrig(
      x: number,
      y: number,
      radiusX: number,
      radiusY: number,
      cosine: number,
      sine: number,
    ): number {
      if (!paperTile) return 1;
      let weighted = 0;
      let totalWeight = 0;
      for (let qIdx = 0; qIdx < STUDIO_PAPER_FOOTPRINT_QUADRATURE.length; qIdx += 1) {
        const tap = STUDIO_PAPER_FOOTPRINT_QUADRATURE[qIdx]!;
        const localX = tap[0] * radiusX;
        const localY = tap[1] * radiusY;
        weighted += ctx.paperMultiplierAt(
          x + localX * cosine - localY * sine,
          y + localX * sine + localY * cosine,
        ) * tap[2];
        totalWeight += tap[2];
      }
      return Math.max(weighted / totalWeight, kernelTipPaperGainFloor);
    },
  };
  return ctx;
}

export interface DecomposedLegacyScreenDual {
  readonly settings: NonNullable<NormalizedStudioBrushDynamicsSettings["dualBrush"]>;
  readonly tip: NormalizedStudioBrushTipSettings;
  readonly alphaMap: StudioBrushTipAlphaMap;
}

export interface VariationTipDabContext {
  readonly marks: StudioDynamicBrushCoverageMark[];
  readonly boundedMarkBudget: number;
  readonly dynamics: NormalizedStudioBrushDynamicsSettings;
  readonly dynamicSeed: number;
  readonly stroke: string;
  readonly strokeColorValid: boolean;
  readonly erasing: boolean;
  readonly strokeOriginX: number;
  readonly strokeOriginY: number;
  readonly fullTextureAuthority: boolean;
  readonly dryMediaKernelTipMaterial: StudioDryMediaCoreId | null;
  readonly r8GrainSampler: StudioBrushR8GrainSampler | null;
  readonly grainTile: StudioBrushGrainTileTexels | null;
  readonly tipAlphaMaps: readonly (StudioBrushTipAlphaMap | null)[];
  readonly tipUsesEllipse: readonly boolean[];
  readonly tipUsesAnalyticFalloff: readonly boolean[];
  readonly tipAnalyticFalloffs: readonly (StudioDynamicBrushCoverageMark["falloff"] | null)[];
  readonly decomposedLegacyScreenDual: DecomposedLegacyScreenDual | null;
  readonly secondaryScreenDualAnalytic: boolean;
  readonly secondaryScreenDualFalloff: StudioDynamicBrushCoverageMark["falloff"] | null;
  readonly paper: CoveragePaperContext;
  readonly proceduralGrainActive: boolean;
  readonly footprintGrainKernel: StudioBrushFootprintGrainKernel | null;
  readonly grainAcrossFootprint: (
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    angleRadians: number,
  ) => number;
  readonly physicalMediaId: string;
  readonly physicalMediaRuntime: ReturnType<typeof getPhysicalMediaBridgeRuntime>;
  readonly physicalMediaAlphaThreshold01: number;
  readonly r2OriginsByChannel: Map<number, Float64Array>;
  readonly dabAnchorScratch: Float64Array;
  readonly oddStampGrid: number;
  readonly oddStampHalf: number;
  readonly antiHalfGrid: number;
  dabGrain: NormalizedStudioBrushDynamicsSettings["grain"];
  paperCompositionDabIndex: number;
}

function appendMark(
  marks: StudioDynamicBrushCoverageMark[],
  boundedMarkBudget: number,
  mark: StudioDynamicBrushCoverageMark,
): boolean {
  if (mark.alpha <= 0) return true;
  if (marks.length >= boundedMarkBudget) return false;
  marks.push(mark);
  return true;
}

function appendSampledTipMapMark(
  ctx: VariationTipDabContext,
  sampledDab: StudioBrushComposableDab,
  alphaMap: StudioBrushTipAlphaMap,
  tipChannel: number,
  dabOrdinal: number,
  depositionAlpha: number,
  dabColor: string,
): "ok" | "invalid-mark" | "mark-budget" {
  const {
    marks,
    boundedMarkBudget,
    stroke,
    strokeColorValid,
    dynamicSeed,
    r2OriginsByChannel,
    dabAnchorScratch,
    oddStampGrid,
    oddStampHalf,
    antiHalfGrid,
    proceduralGrainActive,
    footprintGrainKernel,
    paper,
  } = ctx;
  const colorOk = dabColor === stroke ? strokeColorValid : typeof dabColor === "string" && dabColor.length > 0;
  let r2Origin = r2OriginsByChannel.get(tipChannel);
  if (!r2Origin) {
    r2Origin = new Float64Array(3);
    resolveStudioBrushR2BlueNoiseOriginInto(dynamicSeed, tipChannel, r2Origin);
    r2OriginsByChannel.set(tipChannel, r2Origin);
  }
  const u0 = r2Origin[0]!;
  const v0 = r2Origin[1]!;
  const w0 = r2Origin[2]!;
  const safeDabOrdinal = Number.isFinite(dabOrdinal) ? Math.max(0, Math.trunc(dabOrdinal)) : 0;
  const dabBaseStep = safeDabOrdinal * 67 + 1;
  const safeSize = Number.isFinite(sampledDab.size) ? sampledDab.size : 1;
  const radius = Math.max(0.25, safeSize / 2);
  const safeRound = Number.isFinite(sampledDab.roundness) ? sampledDab.roundness : 1;
  const roundness = Math.min(1, Math.max(0.08, safeRound));
  const angleRad = (Number.isFinite(sampledDab.angle) ? sampledDab.angle : 0) * Math.PI / 180;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const cell = radius / Math.max(1, oddStampHalf);
  const packed = resolveStudioBrushTipStampPackedUnitSamples(alphaMap, oddStampGrid);
  const baseSampleRadius = packed.fallback ? Math.max(0.25, radius * 0.35) : Math.max(0.2, cell * 0.72);
  const antiHalfRadius = Math.max(0.25, sampledDab.size * 0.5);
  const antiMinorHalf = antiHalfRadius * Math.min(1, Math.max(0.08, sampledDab.roundness));
  const dabJitterCeiling = Math.min((antiHalfRadius / antiHalfGrid) * 0.38, Math.max(0.35, antiMinorHalf * 0.36));
  let dabAnchorX = 0;
  let dabAnchorY = 0;
  if (proceduralGrainActive && footprintGrainKernel) {
    resolveStudioBrushGrainKernelDabAnchorInto(footprintGrainKernel, sampledDab.x, sampledDab.y, dabAnchorScratch);
    dabAnchorX = dabAnchorScratch[0]!;
    dabAnchorY = dabAnchorScratch[1]!;
  }
  const data = packed.data;
  const count = packed.count;
  const dabX = sampledDab.x;
  const dabY = sampledDab.y;
  const radRound = radius * roundness;
  const dabSafeFinite =
    colorOk && Math.abs(dabX) < 1e200 && Math.abs(dabY) < 1e200
    && radius < 1e100 && Number.isFinite(dabJitterCeiling) && Number.isFinite(depositionAlpha);
  const grainMode = !proceduralGrainActive ? (paper.paperTile ? 2 : 0) : (paper.paperTile ? 3 : 1);
  for (let s = 0; s < count; s += 1) {
    const base = s * 4;
    const sx = data[base]! * radius;
    const sy = data[base + 1]! * radRound;
    const dx = sx * cos - sy * sin;
    const dy = sx * sin + sy * cos;
    const sAlpha = data[base + 2]!;
    const sRad = baseSampleRadius * data[base + 3]!;
    const step = dabBaseStep + s;
    const rawU = u0 + STUDIO_BRUSH_R2_ALPHA_X * step;
    const u = rawU - Math.floor(rawU);
    const rawV = v0 + STUDIO_BRUSH_R2_ALPHA_Y * step;
    const v = rawV - Math.floor(rawV);
    const rawW = w0 + STUDIO_BRUSH_GOLDEN_RATIO_RECIPROCAL * step;
    const w = rawW - Math.floor(rawW);
    const maxJit = Math.min(sRad * 0.42, dabJitterCeiling);
    const radial = Math.sqrt(u) * maxJit;
    const theta = v * COVERAGE_TAU;
    const sampleX = dabX + dx + Math.cos(theta) * radial;
    const sampleY = dabY + dy + Math.sin(theta) * radial;
    const jRad = Math.max(0.2, sRad * (0.94 + w * 0.12));
    const grain = grainMode === 0
      ? 1
      : grainMode === 1
        ? evaluateStudioBrushPointGrainAtAnchor(footprintGrainKernel!, sampleX, sampleY, dabAnchorX, dabAnchorY, 0)
        : grainMode === 2
          ? paper.paperGainFor(sampleX, sampleY)
          : evaluateStudioBrushPointGrainAtAnchor(footprintGrainKernel!, sampleX, sampleY, dabAnchorX, dabAnchorY, 0) * paper.paperGainFor(sampleX, sampleY);
    const markAlpha = clampAlpha(depositionAlpha * sAlpha * grain);
    if (!dabSafeFinite && (!colorOk || !Number.isFinite(sampleX) || !Number.isFinite(sampleY) || !(jRad > 0) || !Number.isFinite(jRad) || !Number.isFinite(markAlpha))) {
      return "invalid-mark";
    }
    if (markAlpha <= 0) continue;
    if (marks.length >= boundedMarkBudget) return "mark-budget";
    marks.push({ x: sampleX, y: sampleY, radiusX: jRad, radiusY: jRad, angleRadians: 0, alpha: markAlpha, color: dabColor });
  }
  return "ok";
}

export function appendCoverageTipDab(
  ctx: VariationTipDabContext,
  composedDab: StudioBrushComposableDab & Readonly<{
    index?: number;
    distanceFromStrokeStart?: number;
  }>,
  tipIndex: number,
  dabColor: string,
): "ok" | "invalid-mark" | "mark-budget" {
  const {
    marks,
    boundedMarkBudget,
    dynamics,
    dynamicSeed,
    stroke,
    strokeColorValid,
    erasing,
    strokeOriginX,
    strokeOriginY,
    fullTextureAuthority,
    dryMediaKernelTipMaterial,
    r8GrainSampler,
    grainTile,
    tipAlphaMaps,
    tipUsesEllipse,
    tipUsesAnalyticFalloff,
    tipAnalyticFalloffs,
    decomposedLegacyScreenDual,
    secondaryScreenDualAnalytic,
    secondaryScreenDualFalloff,
    paper,
    footprintGrainKernel,
    grainAcrossFootprint,
    physicalMediaId,
    physicalMediaRuntime,
    physicalMediaAlphaThreshold01,
  } = ctx;
  const kernelTipMaterial = tipIndex === 0 ? dryMediaKernelTipMaterial : null;
  const rawPressureAlpha = clampAlpha(composedDab.opacity * composedDab.flow);
  paper.paperContactPressure = rawPressureAlpha;
  let depositionAlpha = kernelTipMaterial
    ? clampAlpha(linearizeStudioDryMediaKernelDepositionAlpha(kernelTipMaterial, composedDab.opacity * composedDab.flow))
    : rawPressureAlpha;
  if (physicalMediaRuntime) {
    const mod = physicalMediaRuntime.evaluatePhysicalMediaDabModulation({ brushId: physicalMediaId, dabIndex: composedDab.index ?? 0, worldX: composedDab.x, worldY: composedDab.y, strokeDistancePx: composedDab.distanceFromStrokeStart ?? 0, diameterPx: composedDab.size, pressure: depositionAlpha, seed: dynamicSeed });
    const rawA = clampAlpha(depositionAlpha * mod.alphaMultiplier);
    if (physicalMediaAlphaThreshold01 > 0) {
      const e0 = Math.max(0, physicalMediaAlphaThreshold01 - 0.04), e1 = Math.min(1, physicalMediaAlphaThreshold01 + 0.04);
      const t = e1 > e0 ? clampAlpha((rawA - e0) / (e1 - e0)) : rawA >= physicalMediaAlphaThreshold01 ? 1 : 0;
      depositionAlpha = clampAlpha(rawA * (t * t * (3 - 2 * t)));
    } else {
      depositionAlpha = rawA;
    }
  }
  if (depositionAlpha <= 0) return "ok";
  const baseTipMap = kernelTipMaterial
    ? resolveStudioDryMediaKernelTipAlphaMap(
        kernelTipMaterial, dynamics.tip, composedDab.index ?? 0, rawPressureAlpha, composedDab.roundness,
      )
    : tipAlphaMaps[tipIndex] ?? null;
  const tipAlphaMap = composedDab.flipX || composedDab.flipY
    ? flipStudioBrushTipAlphaMap(baseTipMap, composedDab)
    : baseTipMap;
  if (r8GrainSampler || grainTile) {
    if (!tipAlphaMap) return "invalid-mark";
    const radiusX = Math.max(0.25, composedDab.size / 2);
    const radiusY = radiusX * composedDab.roundness;
    const angleRadians = composedDab.angle * Math.PI / 180;
    const texturedDab = {
      tip: tipAlphaMap, grain: ctx.dabGrain,
      centerX: composedDab.x, centerY: composedDab.y, radiusX, radiusY, angleRadians,
      strokeOriginX, strokeOriginY, strokeSeed: dynamicSeed, erasing,
    };
    const composedAlphaMap = r8GrainSampler
      ? composeStudioBrushR8TipPaperAlphaMap({ ...texturedDab, sampler: r8GrainSampler })
      : deferStudioBrushGrainTileAlphaMap({ ...texturedDab, tile: grainTile! });
    if (!composedAlphaMap) return "invalid-mark";
    const mark: StudioDynamicBrushCoverageMark = {
      x: composedDab.x, y: composedDab.y, radiusX, radiusY, angleRadians,
      alpha: depositionAlpha, color: dabColor,
      texture: { kind: "alpha-map", alphaMap: composedAlphaMap },
    };
    if (!markIsValid(mark)) return "invalid-mark";
    return appendMark(marks, boundedMarkBudget, mark) ? "ok" : "mark-budget";
  }
  if (
    !tipAlphaMap
    || (
      !kernelTipMaterial
      && (tipUsesEllipse[tipIndex] || tipUsesAnalyticFalloff[tipIndex])
    )
  ) {
    const radiusX = Math.max(0.25, composedDab.size / 2);
    const radiusY = radiusX * composedDab.roundness;
    const angleRadians = composedDab.angle * Math.PI / 180;
    const colorOk = dabColor === stroke ? strokeColorValid : typeof dabColor === "string" && dabColor.length > 0;
    const useFalloff = Boolean(tipUsesAnalyticFalloff[tipIndex]);
    const prebuiltFalloff = useFalloff ? tipAnalyticFalloffs[tipIndex] ?? null : null;
    const markAlpha = clampAlpha(
      depositionAlpha * grainAcrossFootprint(composedDab.x, composedDab.y, radiusX, radiusY, angleRadians),
    );
    if (
      !colorOk || !Number.isFinite(composedDab.x) || !Number.isFinite(composedDab.y)
      || !finitePositive(radiusX) || !finitePositive(radiusY)
      || !Number.isFinite(angleRadians) || !Number.isFinite(markAlpha)
      || (useFalloff && prebuiltFalloff === null)
    ) {
      return "invalid-mark";
    }
    if (markAlpha > 0) {
      if (marks.length >= boundedMarkBudget) return "mark-budget";
      marks.push(
        prebuiltFalloff !== null
          ? { x: composedDab.x, y: composedDab.y, radiusX, radiusY, angleRadians, alpha: markAlpha, color: dabColor, falloff: prebuiltFalloff }
          : { x: composedDab.x, y: composedDab.y, radiusX, radiusY, angleRadians, alpha: markAlpha, color: dabColor },
      );
    }
    if (tipIndex !== 0 || !decomposedLegacyScreenDual) return "ok";

    const secondarySize = Math.max(0.05, composedDab.size * decomposedLegacyScreenDual.settings.sizeRatio);
    const secondaryTip = decomposedLegacyScreenDual.tip;
    if (secondaryScreenDualAnalytic || studioBrushTipUsesSolidEllipse(secondaryTip)) {
      const secondaryRadiusX = Math.max(0.25, secondarySize / 2);
      const secondaryRadiusY = secondaryRadiusX * composedDab.roundness;
      const secondaryAlpha = clampAlpha(
        depositionAlpha * grainAcrossFootprint(composedDab.x, composedDab.y, secondaryRadiusX, secondaryRadiusY, angleRadians),
      );
      if (
        !finitePositive(secondaryRadiusX) || !finitePositive(secondaryRadiusY)
        || !Number.isFinite(secondaryAlpha)
        || (secondaryScreenDualAnalytic && secondaryScreenDualFalloff === null)
      ) {
        return "invalid-mark";
      }
      if (secondaryAlpha <= 0) return "ok";
      if (marks.length >= boundedMarkBudget) return "mark-budget";
      marks.push(
        secondaryScreenDualFalloff !== null
          ? { x: composedDab.x, y: composedDab.y, radiusX: secondaryRadiusX, radiusY: secondaryRadiusY, angleRadians, alpha: secondaryAlpha, color: dabColor, falloff: secondaryScreenDualFalloff }
          : { x: composedDab.x, y: composedDab.y, radiusX: secondaryRadiusX, radiusY: secondaryRadiusY, angleRadians, alpha: secondaryAlpha, color: dabColor },
      );
      return "ok";
    }
    return appendSampledTipMapMark(
      ctx,
      { ...composedDab, size: secondarySize },
      decomposedLegacyScreenDual.alphaMap,
      tipIndex + 16,
      composedDab.index ?? ctx.paperCompositionDabIndex,
      depositionAlpha,
      dabColor,
    );
  }

  if (!fullTextureAuthority) {
    return appendSampledTipMapMark(
      ctx,
      composedDab,
      tipAlphaMap,
      tipIndex,
      composedDab.index ?? ctx.paperCompositionDabIndex,
      depositionAlpha,
      dabColor,
    );
  }

  const radiusX = Math.max(0.25, composedDab.size / 2);
  const radiusY = radiusX * composedDab.roundness;
  const angleRadians = composedDab.angle * Math.PI / 180;
  const geometryAndMapValid = Number.isFinite(composedDab.x) && Number.isFinite(composedDab.y)
    && finitePositive(radiusX) && finitePositive(radiusY) && Number.isFinite(angleRadians)
    && (dabColor === stroke ? strokeColorValid : typeof dabColor === "string" && dabColor.length > 0)
    && (kernelTipMaterial !== null || studioBrushTextureAlphaMapIsValid(tipAlphaMap));
  if (!geometryAndMapValid) return "invalid-mark";
  const strokeToothMultiplier = kernelTipMaterial
    ? studioDryMediaKernelStrokeToothMultiplierAt(
        kernelTipMaterial, composedDab.index ?? 0, composedDab.x, composedDab.y,
        composedDab.distanceFromStrokeStart, strokeOriginX, strokeOriginY,
        dynamicSeed, paper.sheetContactSeed, depositionAlpha,
      )
    : 1;
  const minVisibleFloor = kernelTipMaterial
    ? STUDIO_KERNEL_TIP_MIN_VISIBLE_ALPHA * Math.max(
        strokeToothMultiplier,
        1 - (composedDab.distanceFromStrokeStart ?? 0) / STUDIO_KERNEL_TIP_TAP_FLOOR_REACH_PX,
      )
    : 0;
  if (strokeToothMultiplier <= 0 && minVisibleFloor <= 0) return "ok";
  let texturedAlphaMap = tipAlphaMap;
  const paperFitsInsideDab = paper.paperTile !== null
    && 2 * Math.min(radiusX, radiusY) >= STUDIO_PAPER_MIN_FOOTPRINT_TEXELS * paper.paperScale;
  if (paper.paperTile && paperFitsInsideDab && paper.paperMedium && studioPaperReachesStrokeEnd(paper.paperModel)) {
    texturedAlphaMap = deferStudioPaperTipAlphaMap({
      tip: tipAlphaMap, tile: paper.paperTile, scale: paper.paperScale, medium: paper.paperMedium,
      pressure: paper.paperContactPressure, gainFloor: paper.kernelTipPaperGainFloor,
      centerX: composedDab.x, centerY: composedDab.y, radiusX, radiusY, angleRadians,
    });
  } else if (paper.paperTile && paperFitsInsideDab && ctx.paperCompositionDabIndex < paper.paperTipCompositionDabCeiling) {
    const composed = composeStudioPaperTipAlphaMap({
      tip: tipAlphaMap, tile: paper.paperTile, scale: paper.paperScale,
      centerX: composedDab.x, centerY: composedDab.y, radiusX, radiusY, angleRadians,
      medium: paper.paperMedium, pressure: paper.paperContactPressure, gainFloor: paper.kernelTipPaperGainFloor,
    });
    if (composed) {
      if (!studioBrushTextureAlphaMapIsValid(composed)) return "invalid-mark";
      texturedAlphaMap = composed;
    }
  }
  const footprintGrain = paperFitsInsideDab && (paper.sheetContactSeed === undefined || texturedAlphaMap !== tipAlphaMap)
    ? (footprintGrainKernel
        ? evaluateStudioBrushFootprintGrainKernel(
            footprintGrainKernel, composedDab.x, composedDab.y, radiusX, radiusY, angleRadians,
          )
        : 1)
    : grainAcrossFootprint(composedDab.x, composedDab.y, radiusX, radiusY, angleRadians);
  const texturedMarkAlpha = clampAlpha(
    Math.max(depositionAlpha * footprintGrain * strokeToothMultiplier, minVisibleFloor),
  );
  if (!Number.isFinite(texturedMarkAlpha)) return "invalid-mark";
  if (texturedMarkAlpha <= 0) return "ok";
  if (marks.length >= boundedMarkBudget) return "mark-budget";
  marks.push({
    x: composedDab.x,
    y: composedDab.y,
    radiusX,
    radiusY,
    angleRadians,
    alpha: texturedMarkAlpha,
    color: dabColor,
    texture: cachedAlphaMapMarkTexture(texturedAlphaMap),
  });
  return "ok";
}
