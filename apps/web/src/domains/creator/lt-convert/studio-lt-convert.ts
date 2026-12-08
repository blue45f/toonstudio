/**
 * LT 변환(선화 + 톤 분리) 이미지 파이프라인.
 *
 * Clip Studio Paint의 LT 변환을 벤치마킹한 기능으로, 3D 뷰 렌더 캡처나 이미지
 * 레이어 픽셀(`ImageData`)을 입력받아 두 개의 레이어로 분리한다.
 *
 * - 선화 레이어: 휘도 → 가우시안 블러 → Sobel 엣지 → 임계값 → 팽창(dilation).
 *   검은색 선(RGB 0) + 투명 배경으로 출력된다.
 * - 톤 레이어: 휘도 → `toneDensity` 단계 포스터라이즈 양자화.
 *   `screentone`이 꺼져 있으면 불투명 회색조, 켜져 있으면 도트 스크린톤
 *   (검은 도트 + 투명 배경, Bayer 4x4 하프톤)으로 출력된다.
 *
 * 이 모듈은 순수 함수로만 구성된다(DOM 의존은 `ImageData` 생성뿐). 테스트는
 * `studio-lt-convert.test.ts`를 참고한다.
 *
 * three-mesh-bvh 가속 활용 검토는
 * `./studio-lt-convert-bvh-review.md`에 기록되어 있다. 결론만 요약하면,
 * 1차 경로는 이미지 기반 Sobel이며 BVH는 소스 메시가 있을 때의
 * hidden-line 제거 가속(향후 과제)으로만 의미가 있다.
 */

import {
  HALFTONE_ROT_FLAG_ALPHA_MASK,
  HALFTONE_ROT_FLAG_INVERT,
  tryWasmExtractLtLineartFromGbuffer,
  tryWasmGaussianBlurRgba,
  tryWasmHairlineDarkRidgeBinarizeU8,
  tryWasmHalftoneRotScreenU8,
  tryWasmKuwaharaInkSmoothRgba,
} from "../wasm64-runtime-bridge/studio-wasm64-hotpath-accelerators";
import {
  LT_ALPHA_CUTOUT_THRESHOLD_RANGE,
  LT_DEPTH_ATTENUATION_PRESETS,
  LT_DEPTH_PRESET_LIST,
  LT_DEPTH_STANDARD_WIDTHS_PX,
  classifyLtDepthBand,
  computeDepthAttenuatedLineWidthPx,
  normalizeAlphaCutoutThreshold,
  normalizeCameraDepthValue,
  normalizeLtDepthPresetId,
  renderDepthAttenuatedLineBuffer,
  separateAlphaCutoutMaskPass,
  type AlphaCutoutMaskSeparationOptions,
  type AlphaCutoutMaskSeparationResult,
  type LtDepthAttenuationPreset,
  type LtDepthAttenuationPresetId,
  type LtDepthAttenuationReport,
  type LtDepthBandId,
} from "./studio-lt-depth-attenuation";
import {
  LT_SIX_PASS_ORDER,
  buildLtSixPassLayerGroup,
  evaluateSixPassParallaxOffset,
  type LtSixPassCode,
  type LtSixPassId,
  type SixPassLtLayerEntry,
  type SixPassLtLayerGroup,
  type SixPassParallaxBandBinding,
  type SixPassParallaxBandOffset,
  type SixPassParallaxBindingContract,
  type SixPassParallaxCameraInput,
  type SixPassParallaxEvaluation,
} from "./studio-lt-six-pass-parallax";

export {
  LT_ALPHA_CUTOUT_THRESHOLD_RANGE,
  LT_DEPTH_ATTENUATION_PRESETS,
  LT_DEPTH_PRESET_LIST,
  LT_DEPTH_STANDARD_WIDTHS_PX,
  LT_SIX_PASS_ORDER,
  buildLtSixPassLayerGroup,
  classifyLtDepthBand,
  computeDepthAttenuatedLineWidthPx,
  evaluateSixPassParallaxOffset,
  normalizeAlphaCutoutThreshold,
  normalizeCameraDepthValue,
  normalizeLtDepthPresetId,
  renderDepthAttenuatedLineBuffer,
  separateAlphaCutoutMaskPass,
  type AlphaCutoutMaskSeparationOptions,
  type AlphaCutoutMaskSeparationResult,
  type LtDepthAttenuationPreset,
  type LtDepthAttenuationPresetId,
  type LtDepthAttenuationReport,
  type LtDepthBandId,
  type SixPassLtLayerEntry,
  type SixPassLtLayerGroup,
  type SixPassParallaxBandBinding,
  type SixPassParallaxBandOffset,
  type SixPassParallaxBindingContract,
  type SixPassParallaxCameraInput,
  type SixPassParallaxEvaluation,
  type LtSixPassCode,
  type LtSixPassId,
};

export const STUDIO_LT_CONVERT_MAX_PIXELS = 16_000_000 as const;

/** 톤 농도(포스터라이즈 단계 수) 허용 범위. */
export const STUDIO_LT_CONVERT_TONE_DENSITY_RANGE = Object.freeze({
  min: 2,
  max: 8,
} as const);

/** 선 굵기(px) 허용 범위. */
export const STUDIO_LT_CONVERT_LINE_THICKNESS_RANGE = Object.freeze({
  min: 1,
  max: 5,
} as const);

/** 선 임계값(0~1) 허용 범위. */
export const STUDIO_LT_CONVERT_LINE_THRESHOLD_RANGE = Object.freeze({
  min: 0,
  max: 1,
} as const);

/** 먹베타(암부 단색 채움) 임계값(0~0.5) 허용 범위. */
export const STUDIO_LT_CONVERT_BLACK_FILL_THRESHOLD_RANGE = Object.freeze({
  min: 0,
  max: 0.5,
} as const);

export const STUDIO_LT_CONVERT_DEFAULT_OPTIONS = Object.freeze({
  toneDensity: 4,
  lineThickness: 2,
  lineThreshold: 0.25,
  screentone: false,
  edgeThinning: false,
  extractBlackFill: false,
  blackFillThreshold: 0.15,
} as const);

export type StudioLtConvertErrorCode = "invalid-input" | "budget-exceeded";

export class StudioLtConvertError extends Error {
  constructor(
    readonly code: StudioLtConvertErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "StudioLtConvertError";
  }
}

export interface StudioLtConvertOptions {
  /** 톤 농도: 포스터라이즈 양자화 단계 수 (2~8, 범위 밖은 clamp). */
  readonly toneDensity: number;
  /** 선 굵기(px, 1~5, 범위 밖은 clamp). */
  readonly lineThickness: number;
  /** 선 임계값 (0~1, 범위 밖은 clamp). */
  readonly lineThreshold: number;
  /** 도트 스크린톤 패턴 사용 여부 (기본값 false). */
  readonly screentone?: boolean;
  /** Canny 스타일 그래디언트 비최대 억제(NMS) 세선화 사용 여부 (기본값 false). */
  readonly edgeThinning?: boolean;
  /** 어두운 암부를 선화 레이어에 먹베타(검은 단색)로 추출할지 여부 (기본값 false). */
  readonly extractBlackFill?: boolean;
  /** 먹베타 추출 휘도 임계값 (0~0.5, 기본값 0.15). */
  readonly blackFillThreshold?: number;
  /** Z-Depth 깊이 감쇠 선화(근경 1.8px · 중경 1.1px · 원경 0.5px) 활성화 여부. */
  readonly enableDepthAttenuation?: boolean;
  /** Z-Depth 프리셋(`character-focus` 인물 집중 / `architecture-emphasis` 건축 강조). */
  readonly depthPreset?: LtDepthAttenuationPresetId;
  /** 선택적 카메라 Z-Depth 버퍼(Float32 0..1 또는 Uint8 0..255, width*height). */
  readonly depthBuffer?: Float32Array | Uint8Array;
  /** 선택적 표면 노멀 버퍼(RGBA8, width*height*4). */
  readonly normalBuffer?: Uint8Array | Uint8ClampedArray;
  /** 유리/철망 알파 컷아웃 마스크 패스 분리 활성화 여부. */
  readonly separateAlphaCutoutMask?: boolean;
  /** 알파 컷아웃(Alpha-Test) 임계값 (0.05~0.95, 기본 0.5). */
  readonly alphaCutoutThreshold?: number;
  /** 픽셀별 알파 컷아웃 머티리얼 마스크(1=유리/철망, 0=일반). */
  readonly alphaCutoutMaterialMask?: Uint8Array;
  /** 엣지 보존 Kuwahara(또는 가우시안) 전처리 평활화 활성화 여부(기본 false). */
  readonly cleanPlateSmoothing?: boolean;
  /** 전처리 Kuwahara 평활 반경(1..8px, 기본 2). */
  readonly cleanPlateRadiusPx?: number;
  /** 600DPI 세선 어두운 능선 이진화 보강 활성화 여부(기본 false). */
  readonly hairlineRidgeBinarize?: boolean;
  /** 회전 격자 1px AA 스크린톤 옵션(지정 시 WASM 회전 망점 커널 사용). */
  readonly rotationalScreentone?: {
    readonly dotSize?: number;
    readonly angle?: number;
    readonly pattern?: 0 | 1 | 2 | 3 | 4;
    readonly invert?: boolean;
  };
  /** G-Buffer(노멀+깊이) WASM 직결 선화 추출 활성화 여부(기본 false). */
  readonly useWasmGbufferLineart?: boolean;
}

export interface NormalizedStudioLtConvertOptions {
  readonly toneDensity: number;
  readonly lineThickness: number;
  readonly lineThreshold: number;
  readonly screentone: boolean;
  readonly edgeThinning: boolean;
  readonly extractBlackFill: boolean;
  readonly blackFillThreshold: number;
  readonly enableDepthAttenuation: boolean;
  readonly depthPreset: LtDepthAttenuationPresetId;
  readonly separateAlphaCutoutMask: boolean;
  readonly alphaCutoutThreshold: number;
}

export interface StudioLtConvertResult {
  /** 검은색 선 + 투명 배경. */
  readonly lineLayer: ImageData;
  /** 양자화된 명암 톤 (screentone 여부에 따라 회색조/도트). */
  readonly toneLayer: ImageData;
  /** 알파 컷아웃(유리/철망) 노멀 보호 마스크 패스 (활성화 시 제공). */
  readonly alphaCutoutMaskLayer?: ImageData;
  /** Z-Depth 깊이 감쇠 및 알파 컷아웃 억제 리포트 (활성화 시 제공). */
  readonly depthAttenuationReport?: LtDepthAttenuationReport;
  /** 6패스(선화·음영·원색·깊이·노멀·마스크) 자동 그룹화 및 시차 바인딩 계약. */
  readonly sixPassGroup?: SixPassLtLayerGroup;
}

export interface StudioLtSixPassResult extends StudioLtConvertResult {
  readonly albedoLayer: ImageData;
  readonly depthLayer: ImageData;
  readonly normalLayer: ImageData;
  readonly maskLayer: ImageData;
  readonly sixPassGroup: SixPassLtLayerGroup;
  readonly depthAttenuationReport: LtDepthAttenuationReport;
}

/**
 * 엔진이 실제로 읽는 최소 입력 형태. `ImageData`는 이 형태를 만족하므로
 * 그대로 전달하면 된다. `data`는 RGBA 클램프 버퍼이며, NaN/비유한 채널은
 * 0으로 취급한다.
 */
export interface StudioLtConvertPixelSource {
  readonly width: number;
  readonly height: number;
  readonly data: ArrayLike<number>;
}

function clampFinite(
  value: number,
  min: number,
  max: number,
  fallback: number,
): number {
  if (!Number.isFinite(value)) return fallback;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * 슬라이더/외부 입력을 엔진이 보장하는 범위로 정규화한다.
 * 정수가 필요한 값은 반올림 후 clamp한다.
 */
export function normalizeStudioLtConvertOptions(
  options: StudioLtConvertOptions,
): NormalizedStudioLtConvertOptions {
  if (!options || typeof options !== "object") {
    throw new StudioLtConvertError(
      "invalid-input",
      "LT 변환 옵션이 필요해요.",
    );
  }
  return {
    toneDensity: Math.round(
      clampFinite(
        options.toneDensity,
        STUDIO_LT_CONVERT_TONE_DENSITY_RANGE.min,
        STUDIO_LT_CONVERT_TONE_DENSITY_RANGE.max,
        STUDIO_LT_CONVERT_DEFAULT_OPTIONS.toneDensity,
      ),
    ),
    lineThickness: Math.round(
      clampFinite(
        options.lineThickness,
        STUDIO_LT_CONVERT_LINE_THICKNESS_RANGE.min,
        STUDIO_LT_CONVERT_LINE_THICKNESS_RANGE.max,
        STUDIO_LT_CONVERT_DEFAULT_OPTIONS.lineThickness,
      ),
    ),
    lineThreshold: clampFinite(
      options.lineThreshold,
      STUDIO_LT_CONVERT_LINE_THRESHOLD_RANGE.min,
      STUDIO_LT_CONVERT_LINE_THRESHOLD_RANGE.max,
      STUDIO_LT_CONVERT_DEFAULT_OPTIONS.lineThreshold,
    ),
    screentone: options.screentone === true,
    edgeThinning: options.edgeThinning === true,
    extractBlackFill: options.extractBlackFill === true,
    blackFillThreshold: clampFinite(
      options.blackFillThreshold ?? STUDIO_LT_CONVERT_DEFAULT_OPTIONS.blackFillThreshold,
      STUDIO_LT_CONVERT_BLACK_FILL_THRESHOLD_RANGE.min,
      STUDIO_LT_CONVERT_BLACK_FILL_THRESHOLD_RANGE.max,
      STUDIO_LT_CONVERT_DEFAULT_OPTIONS.blackFillThreshold,
    ),
    enableDepthAttenuation: options.enableDepthAttenuation === true || options.depthBuffer !== undefined,
    depthPreset: normalizeLtDepthPresetId(options.depthPreset),
    separateAlphaCutoutMask:
      options.separateAlphaCutoutMask === true || options.alphaCutoutMaterialMask !== undefined,
    alphaCutoutThreshold: normalizeAlphaCutoutThreshold(options.alphaCutoutThreshold),
  };
}

function validateSource(image: StudioLtConvertPixelSource): {
  readonly width: number;
  readonly height: number;
  readonly pixels: number;
} {
  if (!image || typeof image !== "object") {
    throw new StudioLtConvertError(
      "invalid-input",
      "LT 변환 입력 이미지가 필요해요.",
    );
  }
  const width = image.width;
  const height = image.height;
  if (
    !Number.isSafeInteger(width)
    || !Number.isSafeInteger(height)
    || width < 1
    || height < 1
  ) {
    throw new StudioLtConvertError(
      "invalid-input",
      `LT 변환 입력 크기가 올바르지 않아요(${String(width)}x${String(height)}).`,
    );
  }
  const pixels = width * height;
  if (pixels > STUDIO_LT_CONVERT_MAX_PIXELS) {
    throw new StudioLtConvertError(
      "budget-exceeded",
      `LT 변환 이미지 예산을 초과했어요(${pixels.toLocaleString("ko-KR")}px > ${STUDIO_LT_CONVERT_MAX_PIXELS.toLocaleString("ko-KR")}px).`,
    );
  }
  const data = image.data;
  if (
    !data
    || typeof data.length !== "number"
    || data.length < pixels * 4
  ) {
    throw new StudioLtConvertError(
      "invalid-input",
      "LT 변환 입력 픽셀 버퍼가 올바르지 않아요.",
    );
  }
  return { width, height, pixels };
}

/** Rec.709 휘도. NaN/비유한 채널은 0으로 취급한다. */
function luminanceOf(
  data: ArrayLike<number>,
  offset: number,
): number {
  const r = data[offset] ?? 0;
  const g = data[offset + 1] ?? 0;
  const b = data[offset + 2] ?? 0;
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return 0;
  }
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * 3x3 가우시안([1,2,1]/4 분리형, 경계 복제) 블러.
 * Sobel 전에 노이즈성 엣지를 줄이기 위한 전처리다.
 */
function gaussianBlur3x3(
  source: Float32Array,
  width: number,
  height: number,
): Float32Array {
  const horizontal = new Float32Array(source.length);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const left = source[row + Math.max(0, x - 1)] ?? 0;
      const center = source[row + x] ?? 0;
      const right = source[row + Math.min(width - 1, x + 1)] ?? 0;
      horizontal[row + x] = (left + 2 * center + right) / 4;
    }
  }
  const output = new Float32Array(source.length);
  for (let y = 0; y < height; y += 1) {
    const up = Math.max(0, y - 1) * width;
    const row = y * width;
    const down = Math.min(height - 1, y + 1) * width;
    for (let x = 0; x < width; x += 1) {
      output[row + x] =
        ((horizontal[up + x] ?? 0)
          + 2 * (horizontal[row + x] ?? 0)
          + (horizontal[down + x] ?? 0)) / 4;
    }
  }
  return output;
}

/**
 * Sobel 그래디언트 방향(라디안)을 4개 주축(0°: 0, 45°: 1, 90°: 2, 135°: 3)으로 양자화한다.
 */
function quantizeGradientSector(gx: number, gy: number): 0 | 1 | 2 | 3 {
  let angleDeg = (Math.atan2(gy, gx) * 180) / Math.PI;
  if (angleDeg < 0) angleDeg += 180;
  if (angleDeg < 22.5 || angleDeg >= 157.5) return 0;
  if (angleDeg < 67.5) return 1;
  if (angleDeg < 112.5) return 2;
  return 3;
}

/**
 * Sobel 그래디언트 크기(0~1 정규화) → (선택적 NMS 세선화) → 임계값 → 정사각 팽창으로 선 마스크 생성.
 * 정규화 분모는 Sobel 커널의 이론적 최대값(4·√2·255)이다.
 */
function buildLineMask(
  blurred: Float32Array,
  width: number,
  height: number,
  threshold: number,
  thickness: number,
  edgeThinning = false,
): Uint8Array {
  const sobelMax = 4 * Math.SQRT2 * 255;
  const magnitudes = edgeThinning ? new Float32Array(blurred.length) : null;
  const sectors = edgeThinning ? new Uint8Array(blurred.length) : null;
  const edge = new Uint8Array(blurred.length);
  for (let y = 0; y < height; y += 1) {
    const up = Math.max(0, y - 1) * width;
    const row = y * width;
    const down = Math.min(height - 1, y + 1) * width;
    for (let x = 0; x < width; x += 1) {
      const left = Math.max(0, x - 1);
      const right = Math.min(width - 1, x + 1);
      const gx =
        -(blurred[up + left] ?? 0)
        + (blurred[up + right] ?? 0)
        - 2 * (blurred[row + left] ?? 0)
        + 2 * (blurred[row + right] ?? 0)
        - (blurred[down + left] ?? 0)
        + (blurred[down + right] ?? 0);
      const gy =
        -(blurred[up + left] ?? 0)
        - 2 * (blurred[up + x] ?? 0)
        - (blurred[up + right] ?? 0)
        + (blurred[down + left] ?? 0)
        + 2 * (blurred[down + x] ?? 0)
        + (blurred[down + right] ?? 0);
      const magnitude = Math.hypot(gx, gy) / sobelMax;
      if (magnitudes && sectors) {
        magnitudes[row + x] = magnitude;
        sectors[row + x] = quantizeGradientSector(gx, gy);
      } else {
        edge[row + x] = magnitude >= threshold ? 1 : 0;
      }
    }
  }

  if (magnitudes && sectors) {
    for (let y = 0; y < height; y += 1) {
      const row = y * width;
      for (let x = 0; x < width; x += 1) {
        const mag = magnitudes[row + x] ?? 0;
        if (mag < threshold) continue;
        const sector = sectors[row + x] ?? 0;
        let n1: number;
        let n2: number;
        if (sector === 0) {
          n1 = x > 0 ? (magnitudes[row + x - 1] ?? 0) : 0;
          n2 = x < width - 1 ? (magnitudes[row + x + 1] ?? 0) : 0;
        } else if (sector === 1) {
          n1 = x > 0 && y > 0 ? (magnitudes[(y - 1) * width + (x - 1)] ?? 0) : 0;
          n2 =
            x < width - 1 && y < height - 1
              ? (magnitudes[(y + 1) * width + (x + 1)] ?? 0)
              : 0;
        } else if (sector === 2) {
          n1 = y > 0 ? (magnitudes[(y - 1) * width + x] ?? 0) : 0;
          n2 = y < height - 1 ? (magnitudes[(y + 1) * width + x] ?? 0) : 0;
        } else {
          n1 =
            x < width - 1 && y > 0
              ? (magnitudes[(y - 1) * width + (x + 1)] ?? 0)
              : 0;
          n2 =
            x > 0 && y < height - 1
              ? (magnitudes[(y + 1) * width + (x - 1)] ?? 0)
              : 0;
        }
        if (mag >= n1 && mag >= n2) {
          edge[row + x] = 1;
        }
      }
    }
  }
  const radius = Math.floor(thickness / 2);
  if (radius <= 0) return edge;
  // 정사각 팽창: 반경 내 엣지 픽셀이 하나라도 있으면 선으로 취급.
  const dilated = new Uint8Array(edge.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let hit = 0;
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(height - 1, y + radius);
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      for (let ny = y0; ny <= y1 && hit === 0; ny += 1) {
        const nrow = ny * width;
        for (let nx = x0; nx <= x1; nx += 1) {
          if (edge[nrow + nx] === 1) {
            hit = 1;
            break;
          }
        }
      }
      dilated[y * width + x] = hit;
    }
  }
  return dilated;
}

/** Bayer 4x4 순서 디더 행렬. */
const BAYER_4X4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/**
 * 3D 뷰 렌더 캡처 또는 이미지 레이어 픽셀을 선화/톤 2개 레이어로 분리한다.
 * `source`에는 `ImageData`를 그대로 전달하면 된다.
 *
 * @throws {StudioLtConvertError} 입력이 비었거나 예산을 초과하면 발생.
 */
export function convertStudioLtImage(
  source: StudioLtConvertPixelSource,
  options: StudioLtConvertOptions,
): StudioLtConvertResult {
  const { width, height, pixels } = validateSource(source);
  const normalized = normalizeStudioLtConvertOptions(options);

  let sourceData: ArrayLike<number> = source.data;
  if (options.cleanPlateSmoothing) {
    const rgbaCopy = sourceData instanceof Uint8ClampedArray || sourceData instanceof Uint8Array
      ? sourceData
      : Uint8ClampedArray.from(sourceData);
    const radius = Math.max(1, Math.min(8, Math.round(options.cleanPlateRadiusPx ?? 2)));
    const smoothed =
      tryWasmKuwaharaInkSmoothRgba(rgbaCopy, width, height, radius)
      ?? tryWasmGaussianBlurRgba(rgbaCopy, width, height, Math.max(0.5, radius * 0.6));
    if (smoothed) sourceData = smoothed;
  }

  const luminance = new Float32Array(pixels);
  for (let index = 0; index < pixels; index += 1) {
    const offset = index * 4;
    const alpha = (sourceData[offset + 3] ?? 255) / 255;
    luminance[index] = 255 + (luminanceOf(sourceData, offset) - 255) * alpha;
  }

  const blurred = gaussianBlur3x3(luminance, width, height);
  const useDepthOrCutout =
    normalized.enableDepthAttenuation
    || normalized.separateAlphaCutoutMask
    || options.normalBuffer !== undefined;

  let lineData: Uint8ClampedArray<ArrayBuffer>;
  let alphaCutoutMaskLayer: ImageData | undefined;
  let depthAttenuationReport: LtDepthAttenuationReport | undefined;
  let sixPassGroup: SixPassLtLayerGroup | undefined;

  if (useDepthOrCutout) {
    const baseThinMask = buildLineMask(
      blurred,
      width,
      height,
      normalized.lineThreshold,
      1,
      normalized.edgeThinning,
    );
    const preset = LT_DEPTH_ATTENUATION_PRESETS[normalized.depthPreset];
    const alphaCutout = normalized.separateAlphaCutoutMask
      ? separateAlphaCutoutMaskPass(sourceData, width, height, {
          alphaThreshold: normalized.alphaCutoutThreshold,
          materialMask: options.alphaCutoutMaterialMask,
          normalBuffer: options.normalBuffer,
          normalAngleThresholdDeg: preset.normalCreaseThresholdDeg,
        })
      : null;

    const kernelResult = renderDepthAttenuatedLineBuffer({
      baseEdgeMask: baseThinMask,
      width,
      height,
      depthBuffer: options.depthBuffer,
      normalBuffer: options.normalBuffer,
      sourceRgba: sourceData,
      presetId: normalized.depthPreset,
      alphaCutout,
    });
    lineData = kernelResult.lineRgba;
    depthAttenuationReport = kernelResult.report;
    if (alphaCutout) {
      alphaCutoutMaskLayer = new ImageData(alphaCutout.maskRgba, width, height);
    }
    sixPassGroup = buildLtSixPassLayerGroup({
      presetId: normalized.depthPreset,
      width,
      height,
      alphaCutoutSeparated: alphaCutout !== null,
      alphaCutoutThreshold: normalized.alphaCutoutThreshold,
    });

    const blackFillLumaMax = normalized.blackFillThreshold * 255;
    if (normalized.extractBlackFill) {
      for (let index = 0; index < pixels; index += 1) {
        if ((luminance[index] ?? 255) <= blackFillLumaMax) {
          lineData[index * 4 + 3] = Math.max(
            lineData[index * 4 + 3] ?? 0,
            sourceData[index * 4 + 3] ?? 255,
          );
        }
      }
    }
  } else {
    const lineMask = buildLineMask(
      blurred,
      width,
      height,
      normalized.lineThreshold,
      normalized.lineThickness,
      normalized.edgeThinning,
    );

    const blackFillLumaMax = normalized.blackFillThreshold * 255;
    lineData = new Uint8ClampedArray(pixels * 4);
    for (let index = 0; index < pixels; index += 1) {
      const isBlackFill =
        normalized.extractBlackFill && (luminance[index] ?? 255) <= blackFillLumaMax;
      if (lineMask[index] === 1 || isBlackFill) {
        lineData[index * 4 + 3] = sourceData[index * 4 + 3] ?? 255;
      }
    }
  }
  if (options.useWasmGbufferLineart && options.normalBuffer && options.depthBuffer && options.normalBuffer.length >= pixels * 4 && options.depthBuffer.length >= pixels) {
    const normXyz = new Float32Array(pixels * 3);
    const depthF32 = options.depthBuffer instanceof Float32Array ? options.depthBuffer : Float32Array.from(options.depthBuffer, (v) => v / 255);
    for (let i = 0; i < pixels; i += 1) {
      normXyz[i * 3] = ((options.normalBuffer[i * 4] ?? 128) / 255) * 2 - 1;
      normXyz[i * 3 + 1] = ((options.normalBuffer[i * 4 + 1] ?? 128) / 255) * 2 - 1;
      normXyz[i * 3 + 2] = ((options.normalBuffer[i * 4 + 2] ?? 255) / 255) * 2 - 1;
    }
    const gbuf = tryWasmExtractLtLineartFromGbuffer(normXyz, depthF32, width, height);
    if (gbuf) {
      for (let i = 0; i < pixels; i += 1) {
        if ((gbuf.alpha[i] ?? 0) > (lineData[i * 4 + 3] ?? 0)) lineData[i * 4 + 3] = gbuf.alpha[i]!;
      }
    }
  }
  if (options.hairlineRidgeBinarize) {
    const gray = new Uint8Array(pixels);
    for (let i = 0; i < pixels; i += 1) gray[i] = Math.max(0, Math.min(255, Math.round(luminance[i] ?? 255)));
    const hair = tryWasmHairlineDarkRidgeBinarizeU8(gray, width, height, Math.round((1 - normalized.lineThreshold) * 200), 14);
    if (hair) {
      for (let i = 0; i < pixels; i += 1) {
        if (hair[i] === 1) lineData[i * 4 + 3] = Math.max(lineData[i * 4 + 3] ?? 0, sourceData[i * 4 + 3] ?? 255);
      }
    }
  }
  const lineLayer = new ImageData(lineData, width, height);

  if (normalized.screentone && options.rotationalScreentone) {
    const rs = options.rotationalScreentone;
    const rgbaBytes = sourceData instanceof Uint8ClampedArray || sourceData instanceof Uint8Array
      ? sourceData
      : Uint8ClampedArray.from(sourceData);
    const flags = (rs.pattern ?? 0) | HALFTONE_ROT_FLAG_ALPHA_MASK | (rs.invert ? HALFTONE_ROT_FLAG_INVERT : 0);
    const wasmTone = tryWasmHalftoneRotScreenU8(rgbaBytes, width, height, rs.dotSize ?? 4, rs.angle ?? 45, 100, flags);
    if (wasmTone) {
      return {
        lineLayer,
        toneLayer: new ImageData(wasmTone, width, height),
        ...(alphaCutoutMaskLayer ? { alphaCutoutMaskLayer } : {}),
        ...(depthAttenuationReport ? { depthAttenuationReport } : {}),
        ...(sixPassGroup ? { sixPassGroup } : {}),
      };
    }
  }

  const toneData = new Uint8ClampedArray(pixels * 4);
  const levels = normalized.toneDensity;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const offset = index * 4;
      const level = Math.min(levels - 1, Math.floor(luminanceOf(sourceData, offset) / 255 * levels));
      if (normalized.screentone) {
        // 하프톤: 어두울수록 도트 밀도가 높아진다. 밝은 영역은 투명.
        const coverage = 1 - level / (levels - 1);
        const bayerRow = BAYER_4X4[y % 4];
        const threshold = (((bayerRow?.[x % 4] ?? 0) + 0.5) / 16);
        if (coverage > threshold) {
          toneData[offset + 3] = sourceData[offset + 3] ?? 255;
        }
      } else {
        const value = Math.round((level / (levels - 1)) * 255);
        toneData[offset] = value;
        toneData[offset + 1] = value;
        toneData[offset + 2] = value;
        toneData[offset + 3] = sourceData[offset + 3] ?? 255;
      }
    }
  }
  const toneLayer = new ImageData(toneData, width, height);

  return {
    lineLayer,
    toneLayer,
    ...(alphaCutoutMaskLayer ? { alphaCutoutMaskLayer } : {}),
    ...(depthAttenuationReport ? { depthAttenuationReport } : {}),
    ...(sixPassGroup ? { sixPassGroup } : {}),
  };
}

/**
 * 6패스(선화·음영·원색·깊이·노멀·마스크) 분리 ImageData 번들과 자동 그룹화/시차 계약을 일괄 생성한다.
 */
export function convertStudioLtSixPass(
  source: StudioLtConvertPixelSource,
  options: StudioLtConvertOptions,
): StudioLtSixPassResult {
  const { width, height, pixels } = validateSource(source);
  const converted = convertStudioLtImage(source, {
    ...options,
    enableDepthAttenuation: true,
    separateAlphaCutoutMask: true,
  });

  const albedoData = new Uint8ClampedArray(pixels * 4);
  const depthData = new Uint8ClampedArray(pixels * 4);
  const normalData = new Uint8ClampedArray(pixels * 4);
  const isUint8Depth = options.depthBuffer instanceof Uint8Array;

  for (let i = 0; i < pixels; i += 1) {
    const o = i * 4;
    albedoData[o] = source.data[o] ?? 0;
    albedoData[o + 1] = source.data[o + 1] ?? 0;
    albedoData[o + 2] = source.data[o + 2] ?? 0;
    albedoData[o + 3] = source.data[o + 3] ?? 255;

    const zNorm = options.depthBuffer && options.depthBuffer.length >= pixels
      ? normalizeCameraDepthValue(options.depthBuffer[i] ?? 0.5, { isUint8: isUint8Depth })
      : 0.5;
    const zByte = Math.round(zNorm * 255);
    depthData[o] = zByte;
    depthData[o + 1] = zByte;
    depthData[o + 2] = zByte;
    depthData[o + 3] = 255;

    if (options.normalBuffer && options.normalBuffer.length >= pixels * 4) {
      normalData[o] = options.normalBuffer[o] ?? 128;
      normalData[o + 1] = options.normalBuffer[o + 1] ?? 128;
      normalData[o + 2] = options.normalBuffer[o + 2] ?? 255;
      normalData[o + 3] = 255;
    } else {
      normalData[o] = 128;
      normalData[o + 1] = 128;
      normalData[o + 2] = 255;
      normalData[o + 3] = 255;
    }
  }

  const maskLayer = converted.alphaCutoutMaskLayer
    ?? new ImageData(new Uint8ClampedArray(pixels * 4).fill(255), width, height);

  return {
    ...converted,
    albedoLayer: new ImageData(albedoData, width, height),
    depthLayer: new ImageData(depthData, width, height),
    normalLayer: new ImageData(normalData, width, height),
    maskLayer,
    sixPassGroup: converted.sixPassGroup ?? buildLtSixPassLayerGroup({
      presetId: normalizeLtDepthPresetId(options.depthPreset),
      width,
      height,
      alphaCutoutSeparated: true,
      alphaCutoutThreshold: normalizeAlphaCutoutThreshold(options.alphaCutoutThreshold),
    }),
    depthAttenuationReport: converted.depthAttenuationReport ?? {
      presetId: normalizeLtDepthPresetId(options.depthPreset),
      presetLabelKo: LT_DEPTH_ATTENUATION_PRESETS[normalizeLtDepthPresetId(options.depthPreset)].labelKo,
      targetWidthsPx: { near: 1.8, mid: 1.1, far: 0.5 },
      bandEdgeCounts: { foreground: 0, midground: 0, background: 0 },
      meanEffectiveWidthPxByBand: { foreground: 0, midground: 0, background: 0 },
      alphaCutoutSeparated: true,
      alphaCutoutThreshold: normalizeAlphaCutoutThreshold(options.alphaCutoutThreshold),
      suppressedNormalArtifactCount: 0,
      cutoutContourEdgeCount: 0,
    },
  };
}
