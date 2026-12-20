/**
 * ToonStudio V10 극한 성능·품질 웹툰 실전 브러시 프리셋 3종 카탈로그 바인딩
 * (`WASM64 1-Euro C2 원심 스플라인` + `유한층 2-플럭스 38-밴드 K-M` + `64KB CoW 워시 아레나`)
 *
 * 1. `v10-extreme-razor-gpen-ink`: 극한 칼선 G펜 잉크 (90° 만화 코너 1.000 보존 + C2 원심 스플라인)
 * 2. `v10-extreme-watercolor-clean-wash`: 극한 수채화 클린 워시 (D05 자기 교차 알파 이중 누적 방지 + 유한층 38-밴드 K-M)
 * 3. `v10-extreme-palette-knife-impasto`: 극한 나이프 임파스토 (T19 무그을음 습식 픽업 + 16x16 공유 메모리 2.5D 소벨 양감)
 *
 * 또한 4096x4096 대면적 갱신(`> 65%`) 및 GPU 타임스탬프 p99(`> 6.50 ms`) 도달 시 38-밴드 풀 스펙트럼에서
 * 8-밴드 가우스 구적 고속 경로로 자동 전환하는 런타임 폴백 판별기(`resolveExtremeKmSpectralBandTier`)를 함께 제공한다.
 */

import type { StabilizerGraphIR } from "@toonstudio/studio-project-model";

import type {
  BrushStudioV6InputPolicy,
  BrushStudioV6QualityGoal,
  BrushStudioV6Slots,
  BrushStudioV6Tuning,
} from "./brush-studio-engine";
import {
  defineBrushStudioV6RecipeSeed,
  type BrushStudioV6RecipeSeed,
} from "./brush-studio-recipe-types";

export const EXTREME_KM38_DECISION_FLIP_COVERAGE_RATIO = 0.65 as const;
export const EXTREME_KM38_DECISION_FLIP_GPU_P99_MS = 6.5 as const;
export const EXTREME_KM38_RECOVERY_COVERAGE_RATIO = 0.5 as const;
export const EXTREME_KM38_RECOVERY_GPU_P99_MS = 5.0 as const;

export interface ExtremeKm38EngineContract {
  readonly stabilizerKind: "one-euro";
  readonly stabilizerStrength01: number;
  readonly maxSplineChordErrorPx: number;
  readonly cornerRetention90DegMin: number;
  readonly spectralBands: 38;
  readonly finiteLayerGlaze: boolean;
  readonly strokeIsolatedCowWash64K: boolean;
  readonly zeroTransparentSootPickupGate: boolean;
  readonly sharedHaloImpastoSobel: boolean;
  readonly worldLockedDualPaperGrain: boolean;
}

export interface BrushStudioV10ExtremeKm38PresetSpec {
  readonly id:
    | "v10-extreme-razor-gpen-ink"
    | "v10-extreme-watercolor-clean-wash"
    | "v10-extreme-palette-knife-impasto";
  readonly labelKo: string;
  readonly labelEn: string;
  readonly group: string;
  readonly descriptionKo: string;
  readonly descriptionEn: string;
  readonly qualityGoal: BrushStudioV6QualityGoal;
  readonly slots: Partial<BrushStudioV6Slots>;
  readonly input?: Partial<BrushStudioV6InputPolicy>;
  readonly tuning: Partial<BrushStudioV6Tuning>;
  readonly extremeContract: ExtremeKm38EngineContract;
}

export const BRUSH_STUDIO_V10_EXTREME_KM38_SPECS: readonly BrushStudioV10ExtremeKm38PresetSpec[] =
  Object.freeze([
    Object.freeze({
      id: "v10-extreme-razor-gpen-ink",
      labelKo: "칼선 G펜 잉크 · 1-Euro C2 원심",
      labelEn: "Extreme Razor G-Pen Ink · 1-Euro C2 Centripetal",
      group: "극한 K-M · C2 실전",
      descriptionKo:
        "WASM64 영위상 등방성 1-Euro 필터로 느린 손떨림 곡률 변동 에너지를 감쇠하면서 빠른 90도 만화 펜선 꺾임은 100% 날카롭게 보존하는 주력 칼선 G펜.",
      descriptionEn:
        "Flagship comic G-Pen powered by WASM64 zero-phase isotropic 1-Euro filtering, macro-chord 90-degree corner clamping, and sub-0.025px C2 centripetal subdivision.",
      qualityGoal: "responsive",
      slots: {
        motion: "motion-direct",
        carrier: "carrier-webgpu-centerline",
        tip: "tip-round-sdf",
        surface: "surface-v7-vellum",
        deposition: "deposit-ink",
        pickup: "pickup-none",
        pigment: "pigment-km7-spectral",
        physics: [
          "physics-centripetal-adaptive-stamp",
          "physics-nib-split-pooling",
          "physics-dual-mask-boolean",
        ],
        pattern: "pattern-none",
        finish: ["finish-subpixel-sdf-aa"],
        output: "output-contact-canvas-svg",
      },
      input: {
        pressureOnset: 0.015,
        pressureSaturation: 0.92,
        pressureGamma: 0.72,
        pressureHysteresis: 0.012,
        tiltEnabled: false,
        film: "paperlike-fine" as const,
      },
      tuning: {
        size: 8,
        opacity: 1,
        flow: 0.98,
        spacing: 0.045,
        stabilization: 0.72,
        surfaceTooth: 0.08,
        granulation: 0.04,
        primaryColor: "#0f172a",
        secondaryColor: "#1e293b",
      },
      extremeContract: Object.freeze({
        stabilizerKind: "one-euro",
        stabilizerStrength01: 0.72,
        maxSplineChordErrorPx: 0.025,
        cornerRetention90DegMin: 0.95,
        spectralBands: 38,
        finiteLayerGlaze: false,
        strokeIsolatedCowWash64K: false,
        zeroTransparentSootPickupGate: true,
        sharedHaloImpastoSobel: false,
        worldLockedDualPaperGrain: false,
      }),
    }),
    Object.freeze({
      id: "v10-extreme-watercolor-clean-wash",
      labelKo: "수채화 클린 워시 · 38밴드 K-M CoW",
      labelEn: "Extreme Watercolor Clean Wash · 38-Band K-M CoW",
      group: "극한 K-M · C2 실전",
      descriptionKo:
        "64KB Copy-on-Write 스트로크 격리 워시 버퍼로 자기 교차 구간의 알파 이중 누적을 차단하고 유한층 2-플럭스 38-밴드 Kubelka-Munk 투과로 맑은 수채 색면을 올리는 워시 브러시.",
      descriptionEn:
        "Clean-wash watercolor brush pairing 64KB CoW stroke-isolated wash clamping with 2-flux finite-layer 38-band Kubelka-Munk glazing and world-locked paper grain.",
      qualityGoal: "material",
      slots: {
        motion: "motion-spring",
        carrier: "carrier-hokusai-dabs",
        tip: "tip-round-sdf",
        surface: "surface-v7-rough-watercolor",
        deposition: "deposit-watercolor",
        pickup: "pickup-none",
        pigment: "pigment-km7-spectral",
        physics: [
          "physics-porous-paper",
          "physics-backrun-capillary",
          "physics-pigment-sedimentation",
        ],
        pattern: "pattern-none",
        finish: ["finish-edge-bloom", "finish-grain"],
        output: "output-contact-canvas-svg",
      },
      input: {
        pressureOnset: 0.02,
        pressureSaturation: 0.94,
        pressureGamma: 0.86,
        tiltEnabled: true,
        tiltSmoothing: 0.2,
      },
      tuning: {
        size: 52,
        opacity: 0.72,
        flow: 0.62,
        spacing: 0.09,
        stabilization: 0.64,
        surfaceTooth: 0.74,
        absorbency: 0.76,
        granulation: 0.82,
        edgeDarkening: 0.58,
        wetness: 0.86,
        diffusion: 0.8,
        advection: 0.52,
        evaporation: 0.64,
        gloss: 0.18,
        primaryColor: "#0284c7",
        secondaryColor: "#fde047",
      },
      extremeContract: Object.freeze({
        stabilizerKind: "one-euro",
        stabilizerStrength01: 0.64,
        maxSplineChordErrorPx: 0.025,
        cornerRetention90DegMin: 0.92,
        spectralBands: 38,
        finiteLayerGlaze: true,
        strokeIsolatedCowWash64K: true,
        zeroTransparentSootPickupGate: true,
        sharedHaloImpastoSobel: false,
        worldLockedDualPaperGrain: true,
      }),
    }),
    Object.freeze({
      id: "v10-extreme-palette-knife-impasto",
      labelKo: "두꺼운 나이프 임파스토 · 38밴드 K-M 소벨",
      labelEn: "Extreme Palette-Knife Impasto · 38-Band K-M Sobel",
      group: "극한 K-M · C2 실전",
      descriptionKo:
        "광학 도막 두께 게이트로 투명 바탕 검은 그을음 오염을 원천 차단하고 38-밴드 K-M 감산 혼색(청+황 3.41배 채도 보존)과 16x16 헤일로 소벨 양감을 결합한 나이프 유화 브러시.",
      descriptionEn:
        "Heavy palette-knife impasto brush combining optical-thickness zero-soot wet pickup, 38-band K-M subtractive pigment mixing, and 16x16 workgroup halo Sobel relief.",
      qualityGoal: "material",
      slots: {
        motion: "motion-brush-inertia",
        carrier: "carrier-webgpu-ribbon",
        tip: "tip-chisel-sdf",
        surface: "surface-linen",
        deposition: "deposit-oil",
        pickup: "pickup-pigment-reservoir",
        pigment: "pigment-km7-spectral",
        physics: [
          "physics-bristle",
          "physics-bristle-split-merge",
          "physics-centrifugal-bristle-turn",
          "physics-height",
        ],
        pattern: "pattern-none",
        finish: ["finish-relief", "finish-directional-relief", "finish-grain"],
        output: "output-contact-canvas-svg",
      },
      input: {
        pressureOnset: 0.025,
        pressureSaturation: 0.95,
        pressureGamma: 0.88,
        tiltEnabled: true,
        tiltSmoothing: 0.18,
      },
      tuning: {
        size: 46,
        opacity: 0.98,
        flow: 0.92,
        spacing: 0.07,
        stabilization: 0.58,
        pickup: 0.72,
        reservoir: 0.88,
        wetness: 0.62,
        viscosity: 0.88,
        plasticity: 0.78,
        surfaceTooth: 0.56,
        bristleStrands: 84,
        bristleIterations: 5,
        relief: 0.86,
        gloss: 0.56,
        primaryColor: "#003594",
        secondaryColor: "#ffd200",
      },
      extremeContract: Object.freeze({
        stabilizerKind: "one-euro",
        stabilizerStrength01: 0.58,
        maxSplineChordErrorPx: 0.025,
        cornerRetention90DegMin: 0.92,
        spectralBands: 38,
        finiteLayerGlaze: false,
        strokeIsolatedCowWash64K: true,
        zeroTransparentSootPickupGate: true,
        sharedHaloImpastoSobel: true,
        worldLockedDualPaperGrain: true,
      }),
    }),
  ]);

const EXTREME_SPEC_BY_ID = new Map<string, BrushStudioV10ExtremeKm38PresetSpec>(
  BRUSH_STUDIO_V10_EXTREME_KM38_SPECS.map((spec) => [spec.id, spec]),
);

export function findBrushStudioExtremeKm38PresetSpec(
  brushOrRecipeId: unknown,
): BrushStudioV10ExtremeKm38PresetSpec | null {
  if (typeof brushOrRecipeId !== "string" || brushOrRecipeId.length === 0) return null;
  const normalized = brushOrRecipeId.startsWith("v6:")
    ? brushOrRecipeId.slice(3)
    : brushOrRecipeId;
  return EXTREME_SPEC_BY_ID.get(normalized) ?? null;
}

/**
 * 선택한 브러시가 V10 극한 프리셋일 경우 `"one-euro"` WASM64 원심 스플라인 `StabilizerGraphIR`를 반환한다.
 */
export function resolveExtremeBrushStabilizerGraph(
  brushOrRecipeId: unknown,
): StabilizerGraphIR | null {
  const spec = findBrushStudioExtremeKm38PresetSpec(brushOrRecipeId);
  if (!spec) return null;
  return {
    kind: spec.extremeContract.stabilizerKind,
    strength: spec.extremeContract.stabilizerStrength01,
    predictionMs: 0,
  };
}

export interface ExtremeKmSpectralTierTelemetry {
  /** 현재 프레임에서 갱신된 더티 타일 수 (`256x256` 타일 기준). */
  readonly dirtyTileCount: number;
  /** 전체 캔버스 타일 수 (기본 `4096x4096` = `256`개 `256x256` 타일). */
  readonly totalCanvasTiles?: number;
  /** 최근 윈도우에서 측정된 GPU 패스 타임스탬프 p99 지연(`ms`). */
  readonly gpuTimestampP99Ms: number;
  /** 직전 프레임에 활성화된 분광 밴드 티어 (`38` = 풀 스펙트럼, `8` = 가우스 구적 고속 폴백). */
  readonly currentTier?: 38 | 8;
}

export interface ExtremeKmSpectralTierDecision {
  readonly spectralBands: 38 | 8;
  readonly dirtyCoverageRatio01: number;
  readonly fallbackTriggered: boolean;
  readonly reason: "full-38band-km" | "decision-flip-8band-fast-fallback" | "hysteresis-hold-8band";
}

/**
 * 자문단 결론 반전 임계치(`Decision-Flip Threshold`):
 * `4096x4096` 캔버스 대비 더티 타일 갱신 면적이 `65%`를 초과하고 GPU 타임스탬프 p99가 `6.50 ms`를 넘을 때
 * 38-밴드 풀 K-M 대신 8-밴드 가우스 구적 고속 경로(`mixSpectral8BandFastSrgb`)로 자동 폴백한다.
 */
export function resolveExtremeKmSpectralBandTier(
  telemetry: ExtremeKmSpectralTierTelemetry,
): ExtremeKmSpectralTierDecision {
  const totalTiles = Math.max(1, Math.trunc(telemetry.totalCanvasTiles ?? 256));
  const dirtyCoverageRatio01 = Math.min(
    1,
    Math.max(0, telemetry.dirtyTileCount / totalTiles),
  );
  const p99 = Number.isFinite(telemetry.gpuTimestampP99Ms) ? telemetry.gpuTimestampP99Ms : 0;

  if (
    dirtyCoverageRatio01 > EXTREME_KM38_DECISION_FLIP_COVERAGE_RATIO &&
    p99 > EXTREME_KM38_DECISION_FLIP_GPU_P99_MS
  ) {
    return {
      spectralBands: 8,
      dirtyCoverageRatio01,
      fallbackTriggered: true,
      reason: "decision-flip-8band-fast-fallback",
    };
  }

  if (
    telemetry.currentTier === 8 &&
    (dirtyCoverageRatio01 > EXTREME_KM38_RECOVERY_COVERAGE_RATIO ||
      p99 > EXTREME_KM38_RECOVERY_GPU_P99_MS)
  ) {
    return {
      spectralBands: 8,
      dirtyCoverageRatio01,
      fallbackTriggered: true,
      reason: "hysteresis-hold-8band",
    };
  }

  return {
    spectralBands: 38,
    dirtyCoverageRatio01,
    fallbackTriggered: false,
    reason: "full-38band-km",
  };
}

export const BRUSH_STUDIO_V10_EXTREME_KM38_RECIPE_SEEDS: readonly BrushStudioV6RecipeSeed[] =
  Object.freeze(
    BRUSH_STUDIO_V10_EXTREME_KM38_SPECS.map((spec) =>
      defineBrushStudioV6RecipeSeed(spec.id, spec.labelKo, spec.group, spec.descriptionKo, {
        qualityGoal: spec.qualityGoal,
        ...(spec.input ? { input: spec.input } : {}),
        slots: spec.slots,
        tuning: spec.tuning,
      }),
    ),
  );
