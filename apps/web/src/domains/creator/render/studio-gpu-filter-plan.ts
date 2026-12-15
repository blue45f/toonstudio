/**
 * Studio GPU Filter Chain Planning & Eligibility Gate.
 *
 * 보정 필드 → GPU 커널 체인 계획(plan)과 경량 후보 판정을 담당한다.
 * 실행·표시 레이어(`studio-gpu-filter-apply.ts`)에서 이 모듈의 공개 API를 재내보낸다.
 */

import {
  isIdentityStudioConvolution,
  isIdentityStudioMorphology,
  normalizeStudioConvolution,
  normalizeStudioMorphology,
} from "../studio-advanced-pixel-filters";
import { isIdentityBlurFx, normalizeBlurFx } from "../studio-blur";
import { isIdentityColorBalance, normalizeColorBalance } from "../studio-color-balance";
import { isIdentityCurve, isIdentityCurveChannels, normalizeCurve } from "../workspace/curves";
import { isIdentityLevels, isIdentityLevelsChannels, normalizeLevels } from "../workspace/levels";

import {
  composeStudioGpuLut3,
  packStudioGpuBrightnessContrastLut,
  packStudioGpuColorBalanceParams,
  packStudioGpuCurvesLut,
  packStudioGpuHslParams,
  packStudioGpuInvertLut,
  packStudioGpuLevelsLut,
  packStudioGpuLut3Uniform,
} from "./studio-gpu-filter-kernels";
import {
  packStudioGpuConvolutionParams,
  packStudioGpuGaussianResolveParams,
  packStudioGpuMorphologyParams,
  packStudioGpuSpatialParams,
  studioGpuGaussianBoxRadii,
} from "./studio-gpu-filter-spatial-kernels";
import { hasActiveImageFilters } from "./studio-konva-filter-fields";

import type { StudioGpuFilterKernelId } from "./studio-gpu-filter-kernels";
import type { StudioGpuSpatialFilterKernelId } from "./studio-gpu-filter-spatial-kernels";
import type { ImageFilterFields } from "./studio-konva-filter-fields";

/** GPU 경로가 담당하는 보정 필드(이 외의 활성 필드가 있으면 작업 전에 다른 provider 선택). */
export const STUDIO_GPU_FILTER_SUPPORTED_FIELDS = [
  "brightness",
  "contrast",
  "saturation",
  "hue",
  "levelsBlack",
  "levelsWhite",
  "levelsGamma",
  "levelsOutBlack",
  "levelsOutWhite",
  "levelsCh",
  "curve",
  "curveCh",
  "colorBalance",
  "invert",
  "blurFx",
  "morphology",
  "convolution",
] as const satisfies readonly (keyof ImageFilterFields)[];

export type StudioGpuFilterPlanKernelId =
  | StudioGpuFilterKernelId
  | StudioGpuSpatialFilterKernelId;

export interface StudioGpuFilterPlanStep {
  readonly kernelId: StudioGpuFilterPlanKernelId;
  /** offset 0 은 pixelCount 자리표시자 — apply 가 이미지별로 패치한다. */
  readonly uniform: ArrayBuffer;
  readonly lut?: Uint32Array;
  /**
   * "lut-fused" 스텝에만 존재 — 이 스텝으로 합성된 원본 LUT 커널들의 체인 순서.
   * 순차 실행과의 동치는 LUT 합성(composeStudioGpuLut3)이 보장한다.
   */
  readonly fusedKernelIds?: readonly StudioGpuFilterPlanKernelId[];
}

export type StudioGpuFilterPlan = readonly StudioGpuFilterPlanStep[];

// buildImageFilters 의 isActiveNumber 복제(비공개 함수).
function isActiveNumber(value: number | undefined): boolean {
  return typeof value === "number" && Number.isFinite(value) && value !== 0;
}

// buildImageFilters 의 levelsParamsOf / hasActiveLevels 와 동일한 판정.
function hasActiveLevelsFields(el: ImageFilterFields): boolean {
  const master = normalizeLevels({
    blackPoint: el.levelsBlack,
    whitePoint: el.levelsWhite,
    gamma: el.levelsGamma,
    outBlack: el.levelsOutBlack,
    outWhite: el.levelsOutWhite,
  });
  if (!isIdentityLevels(master)) return true;
  return !!el.levelsCh && !isIdentityLevelsChannels(el.levelsCh);
}

// buildImageFilters 의 hasActiveCurve 와 동일한 판정.
function hasActiveCurveFields(el: ImageFilterFields): boolean {
  if (el.curve && !isIdentityCurve(normalizeCurve(el.curve))) return true;
  return !!el.curveCh && !isIdentityCurveChannels(el.curveCh);
}

// buildImageFilters 의 hasActiveColorBalance 와 동일한 판정.
function hasActiveColorBalanceFields(el: ImageFilterFields): boolean {
  return !!el.colorBalance && !isIdentityColorBalance(normalizeColorBalance(el.colorBalance));
}

function activeGaussianBlurFx(el: ImageFilterFields) {
  if (!el.blurFx) return null;
  const normalized = normalizeBlurFx(el.blurFx);
  return !isIdentityBlurFx(normalized) && normalized.type === "gaussian" ? normalized : null;
}

function hasUnsupportedActiveBlurFx(el: ImageFilterFields): boolean {
  if (!el.blurFx) return false;
  const normalized = normalizeBlurFx(el.blurFx);
  return !isIdentityBlurFx(normalized) && normalized.type !== "gaussian";
}

function activeMorphology(el: ImageFilterFields) {
  if (!el.morphology) return null;
  const normalized = normalizeStudioMorphology(el.morphology);
  return isIdentityStudioMorphology(normalized) ? null : normalized;
}

function activeConvolution(el: ImageFilterFields) {
  if (!el.convolution) return null;
  const normalized = normalizeStudioConvolution(el.convolution);
  return isIdentityStudioConvolution(normalized) ? null : normalized;
}

/**
 * 지원 필드를 제거한 사본에 활성 보정이 남아 있으면 true — 즉 GPU 체인이 감당 못 하는
 * 필터가 켜져 있다. 경량 후보 판정(hasActiveImageFilters)은 엔진 판정보다 넓어서, 애매한
 * 값(정규화하면 항등인 객체 등)도 "활성"으로 보고 GPU 후보에서 제외한다 — 안전한 방향의
 * 오탐이며, 다른 provider 선택은 작업 시작 전에만 이루어진다.
 */
function hasUnsupportedActiveFilters(el: ImageFilterFields): boolean {
  // blurFx is a tagged union: only its premultiplied Gaussian variant has a GPU kernel.
  // Delete the field below only after rejecting the other active variants.
  if (hasUnsupportedActiveBlurFx(el)) return true;
  const rest: ImageFilterFields = { ...el };
  for (const field of STUDIO_GPU_FILTER_SUPPORTED_FIELDS) {
    delete rest[field];
  }
  return hasActiveImageFilters(rest);
}

/**
 * 인접한 lut3 스텝들을 한 디스패치로 융합한다 — 바이트→바이트 LUT 사상의 합성은 순차
 * 실행과 비트 동일하다(각 LUT 출력이 이미 스테이지 경계 양자화를 거친 바이트이므로 추가
 * 반올림이 없다). 사이에 수식 커널(HSL/컬러밸런스)이 끼면 체인 순서 보존을 위해 융합하지
 * 않는다.
 */
function fuseAdjacentLutSteps(steps: readonly StudioGpuFilterPlanStep[]): StudioGpuFilterPlanStep[] {
  const fused: StudioGpuFilterPlanStep[] = [];
  for (const step of steps) {
    const previous = fused[fused.length - 1];
    if (previous?.lut && step.lut) {
      fused[fused.length - 1] = {
        kernelId: "lut-fused",
        uniform: packStudioGpuLut3Uniform(),
        lut: composeStudioGpuLut3(previous.lut, step.lut),
        fusedKernelIds: [
          ...(previous.fusedKernelIds ?? [previous.kernelId]),
          ...(step.fusedKernelIds ?? [step.kernelId]),
        ],
      };
      continue;
    }
    fused.push(step);
  }
  return fused;
}

/**
 * 보정 필드 → GPU 커널 체인 계획. buildImageFilters 가 같은 필드를 태우는 순서와 동일한
 * 순서로 스텝을 만들고, 인접한 LUT 스텝(밝기대비/레벨/커브)은 한 lut3 디스패치로 융합해
 * 돌려준다(fusedKernelIds 가 원본 순서를 보존). 다음의 경우 null(호출부는 CPU 경로):
 *  - 지원 필드 중 활성이 하나도 없음
 *  - 지원 외 보정이 하나라도 활성
 */
export function planStudioGpuFilterChain(el: ImageFilterFields): StudioGpuFilterPlan | null {
  if (hasUnsupportedActiveFilters(el)) return null;

  const steps: StudioGpuFilterPlanStep[] = [];
  const gaussian = activeGaussianBlurFx(el);
  if (gaussian) {
    steps.push({
      kernelId: "gaussian-decode",
      uniform: new ArrayBuffer(16),
    });
    for (const radius of studioGpuGaussianBoxRadii(gaussian.radius)) {
      if (radius <= 0) continue;
      steps.push({
        kernelId: "gaussian-box-horizontal",
        uniform: packStudioGpuSpatialParams({
          width: 0,
          height: 0,
          radius,
          direction: "horizontal",
        }),
      });
      steps.push({
        kernelId: "gaussian-box-vertical",
        uniform: packStudioGpuSpatialParams({
          width: 0,
          height: 0,
          radius,
          direction: "vertical",
        }),
      });
    }
    steps.push({
      kernelId: "gaussian-resolve",
      uniform: packStudioGpuGaussianResolveParams(gaussian.strength),
    });
  }
  const morphology = activeMorphology(el);
  if (morphology) {
    steps.push({
      kernelId: "morphology-horizontal",
      uniform: packStudioGpuMorphologyParams(0, 0, morphology, "horizontal"),
    });
    steps.push({
      kernelId: "morphology-vertical",
      uniform: packStudioGpuMorphologyParams(0, 0, morphology, "vertical"),
    });
  }
  const convolution = activeConvolution(el);
  if (convolution) {
    steps.push({
      kernelId: "convolution-3x3",
      uniform: packStudioGpuConvolutionParams(0, 0, convolution),
    });
  }
  if (isActiveNumber(el.brightness) || isActiveNumber(el.contrast)) {
    steps.push({
      kernelId: "brightness-contrast",
      uniform: packStudioGpuLut3Uniform(),
      lut: packStudioGpuBrightnessContrastLut({
        brightness: el.brightness,
        contrast: el.contrast,
      }),
    });
  }
  if (isActiveNumber(el.saturation) || isActiveNumber(el.hue)) {
    steps.push({
      kernelId: "hsl",
      uniform: packStudioGpuHslParams({ saturation: el.saturation, hue: el.hue }),
    });
  }
  if (hasActiveLevelsFields(el)) {
    steps.push({
      kernelId: "levels",
      uniform: packStudioGpuLut3Uniform(),
      lut: packStudioGpuLevelsLut({
        master: {
          blackPoint: el.levelsBlack,
          whitePoint: el.levelsWhite,
          gamma: el.levelsGamma,
          outBlack: el.levelsOutBlack,
          outWhite: el.levelsOutWhite,
        },
        channels: el.levelsCh,
      }),
    });
  }
  if (hasActiveCurveFields(el)) {
    steps.push({
      kernelId: "curves",
      uniform: packStudioGpuLut3Uniform(),
      lut: packStudioGpuCurvesLut({ master: el.curve, channels: el.curveCh }),
    });
  }
  if (hasActiveColorBalanceFields(el)) {
    steps.push({
      kernelId: "color-balance",
      uniform: packStudioGpuColorBalanceParams(el.colorBalance),
    });
  }
  if (el.invert) {
    steps.push({
      kernelId: "invert",
      uniform: packStudioGpuLut3Uniform(),
      lut: packStudioGpuInvertLut(),
    });
  }
  return steps.length > 0 ? fuseAdjacentLutSteps(steps) : null;
}

/** 통합 게이트용 — 이 보정 프로그램을 GPU 체인이 통째로 담당할 수 있는지. */
export function isStudioGpuFilterChainEligible(el: ImageFilterFields): boolean {
  // Eligibility is queried immediately before apply by the interactive image node. Building the
  // full plan here used to generate every 768-entry LUT twice per slider tick (once for this gate,
  // once again inside applyGpuFilterChain). Keep the gate allocation-light and leave LUT packing
  // to the actual execution path.
  if (hasUnsupportedActiveFilters(el)) return false;
  return (
    isActiveNumber(el.brightness)
    || isActiveNumber(el.contrast)
    || isActiveNumber(el.saturation)
    || isActiveNumber(el.hue)
    || hasActiveLevelsFields(el)
    || hasActiveCurveFields(el)
    || hasActiveColorBalanceFields(el)
    || el.invert === true
    || activeGaussianBlurFx(el) !== null
    || activeMorphology(el) !== null
    || activeConvolution(el) !== null
  );
}
