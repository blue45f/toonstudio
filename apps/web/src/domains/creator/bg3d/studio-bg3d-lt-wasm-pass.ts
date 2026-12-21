/**
 * 3D 배경 Live Ink · LT 파이프라인 전용 Rust WASM64(Memory64) / WASM32 고속 패스 브리지.
 *
 * - `scene3d-wasm64-loader.ts`의 동기 싱글턴 커널(`getReadyScene3dWasmKernel`)을 사용해
 *   ① Three `RGBADepthPacking` + Rec.709 휘도 단일 패스 디코드,
 *   ② packed `normalRgba` 직접 소비(`Float32Array(pixelCount * 3)` 복사 제거) G-Buffer 선화 추출,
 *   ③ 채도 보존 셀 양자화 및 타일 위상(`window`) 유지 회전 망점(`dot/line/crosshatch/noise`)을 가속한다.
 * - 커널 미로딩·입력 불일치·예외 시 예외를 전파하지 않고 `null`을 반환(Fail-Closed)한다.
 */

import {
  getReadyScene3dWasmKernel,
  preloadScene3dWasmKernel,
  SCENE3D_SCREENTONE_PATTERN,
  SCENE3D_TONE_MODE,
  type PreloadScene3dWasmOptions,
  type Scene3dRgbaBytes,
  type Scene3dScreentonePatternCode,
  type Scene3dToneModeCode,
  type Scene3dWasmBackend,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import { STUDIO_BG3D_LT_DEPTH_EDGE_MAX_PIXELS } from "./studio-bg3d-lt-depth-edges";
import type {
  StudioBg3dLineOutputSettings,
  StudioBg3dToneOutputSettings,
} from "./studio-bg3d-scene-document";
import type { StudioBg3dRasterWindow } from "./studio-bg3d-tile-plan";

export interface StudioBg3dLtWasmKernelStatus {
  readonly ready: boolean;
  readonly backend: Scene3dWasmBackend | "unloaded";
  readonly addressBits: 64 | 32 | 0;
  readonly memory64Active: boolean;
}

export interface StudioBg3dWasmDecodeDepthAndLumaInput {
  readonly width: number;
  readonly height: number;
  readonly depthRgba?: Scene3dRgbaBytes;
  readonly colorRgba?: Scene3dRgbaBytes;
  readonly flipDepthY?: boolean;
  readonly flipColorY?: boolean;
  /** 사전 확보한 깊이 출력 버퍼를 재사용해 프레임별 임시 Float32Array 재할당을 줄인다. */
  readonly outDepth?: Float32Array;
  /** 사전 확보한 휘도 출력 버퍼를 재사용해 프레임별 임시 Float32Array 재할당을 줄인다. */
  readonly outLuma?: Float32Array;
}

export interface StudioBg3dWasmDecodeDepthAndLumaResult {
  readonly depth: Float32Array | null;
  readonly luma: Float32Array | null;
  readonly pixelCount: number;
  readonly backend: Scene3dWasmBackend;
}

export interface StudioBg3dWasmExtractPackedGbufferInput {
  readonly width: number;
  readonly height: number;
  readonly depth: Float32Array;
  /** packed RGBA8 노멀 버퍼 — 별도 `Float32Array(pixelCount * 3)` 변환·복사 없이 WASM 커널에 직접 전달한다. */
  readonly normalRgba: Scene3dRgbaBytes;
  readonly luma?: Float32Array;
  readonly line: StudioBg3dLineOutputSettings;
  readonly window?: StudioBg3dRasterWindow;
  /** 휘도 Sobel 엣지 가중치 오버라이드(기본값: `luma` 제공 && `!depthOutlineOnly` 시 1, 아니면 0). */
  readonly lumaWeight?: number;
  /** 근거리 선폭(px) 직접 오버라이드. */
  readonly nearWidthPx?: number;
  /** 원거리 선폭(px) 직접 오버라이드. */
  readonly farWidthPx?: number;
}

export interface StudioBg3dWasmExtractPackedGbufferResult {
  readonly response: Uint8ClampedArray;
  readonly activePixels: number;
  readonly backend: Scene3dWasmBackend;
}

export interface StudioBg3dWasmRenderToneInput {
  readonly width: number;
  readonly height: number;
  readonly colorRgba: Scene3dRgbaBytes;
  readonly luma: Float32Array;
  readonly tone: StudioBg3dToneOutputSettings;
  readonly window?: StudioBg3dRasterWindow;
}

export interface StudioBg3dWasmRenderToneResult {
  readonly role: "color" | "tone";
  readonly data: Uint8ClampedArray;
  readonly visiblePixels: number;
  readonly backend: Scene3dWasmBackend;
}

function isValidDimensions(width: number, height: number): number | null {
  if (
    !Number.isSafeInteger(width) ||
    width < 1 ||
    !Number.isSafeInteger(height) ||
    height < 1
  ) {
    return null;
  }
  const pixelCount = width * height;
  if (!Number.isSafeInteger(pixelCount) || pixelCount > STUDIO_BG3D_LT_DEPTH_EDGE_MAX_PIXELS) {
    return null;
  }
  return pixelCount;
}

function isRgbaBytes(value: unknown, expectedBytes: number): value is Scene3dRgbaBytes {
  return (
    (value instanceof Uint8Array || value instanceof Uint8ClampedArray) &&
    value.length === expectedBytes
  );
}

function resolveActiveKernel(kernel?: Scene3dWasmKernel | null): Scene3dWasmKernel | null {
  return kernel === undefined ? getReadyScene3dWasmKernel() : kernel;
}

function clampStrokeWidth(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(8, Math.max(0.25, value));
}

function mapToneModeForWasm(tone: StudioBg3dToneOutputSettings): Scene3dToneModeCode | null {
  if (tone.mode === "none" || tone.opacity <= 0) return null;
  if (tone.type === "color") {
    return tone.mode === "cel" ? SCENE3D_TONE_MODE.CelColor : SCENE3D_TONE_MODE.FlatColor;
  }
  if (tone.type === "grayscale") {
    // Rust GrayscaleCel 커널은 1.35 셀 대비 곡선 없이 선형 휘도 양자화를 수행한다.
    // cel+grayscale 조합은 JS 정본과 동일 계약을 유지하기 위해 WASM 경로에서 제외한다.
    if (tone.mode === "cel") return null;
    return SCENE3D_TONE_MODE.GrayscaleCel;
  }
  // pattern 타입은 distanceDensity가 없는 screentone 모드에서만 Rust 커널과 수식이 일치한다.
  if (tone.mode === "screentone" && !tone.distanceDensity) {
    return SCENE3D_TONE_MODE.Screentone;
  }
  return null;
}

function mapScreentonePattern(
  pattern: StudioBg3dToneOutputSettings["pattern"],
): Scene3dScreentonePatternCode {
  switch (pattern) {
    case "line":
      return SCENE3D_SCREENTONE_PATTERN.Line;
    case "crosshatch":
      return SCENE3D_SCREENTONE_PATTERN.Crosshatch;
    case "noise":
      return SCENE3D_SCREENTONE_PATTERN.Noise;
    case "dot":
    default:
      return SCENE3D_SCREENTONE_PATTERN.Dot;
  }
}

/** `scene3d-wasm64-loader`의 Memory64/WASM32 커널을 사전 로드한다. */
export function preloadStudioBg3dLtWasmKernel(
  options?: PreloadScene3dWasmOptions,
): Promise<Scene3dWasmKernel | null> {
  return preloadScene3dWasmKernel(options);
}

/** 현재 준비된 3D WASM LT 가속 커널 상태를 동기 조회한다. */
export function getStudioBg3dLtWasmKernelStatus(): StudioBg3dLtWasmKernelStatus {
  const kernel = getReadyScene3dWasmKernel();
  if (!kernel) {
    return Object.freeze({
      ready: false,
      backend: "unloaded",
      addressBits: 0,
      memory64Active: false,
    });
  }
  return Object.freeze({
    ready: true,
    backend: kernel.backend,
    addressBits: kernel.addressBits,
    memory64Active: kernel.memory64Active,
  });
}

/**
 * Three `RGBADepthPacking` 깊이 디코드와 Rec.709 휘도 추출을 단일 Rust WASM64/WASM32 패스로 수행한다.
 *
 * `depthRgba`·`colorRgba` 중 하나 또는 둘 다 전달할 수 있으며, `outDepth`/`outLuma`를 지정하면
 * 호출자가 보유한 `Float32Array`에 직접 기록해 프레임당 임시 버퍼 재할당을 줄인다.
 */
export function tryWasmDecodeThreeRgbaDepthAndLuma(
  input: StudioBg3dWasmDecodeDepthAndLumaInput,
  kernel?: Scene3dWasmKernel | null,
): StudioBg3dWasmDecodeDepthAndLumaResult | null {
  const activeKernel = resolveActiveKernel(kernel);
  if (!activeKernel) return null;

  const pixelCount = isValidDimensions(input.width, input.height);
  if (pixelCount === null) return null;
  if (!input.depthRgba && !input.colorRgba) return null;

  const rgbaBytes = pixelCount * 4;
  if (input.depthRgba && !isRgbaBytes(input.depthRgba, rgbaBytes)) return null;
  if (input.colorRgba && !isRgbaBytes(input.colorRgba, rgbaBytes)) return null;
  if (input.outDepth && (!(input.outDepth instanceof Float32Array) || input.outDepth.length !== pixelCount)) {
    return null;
  }
  if (input.outLuma && (!(input.outLuma instanceof Float32Array) || input.outLuma.length !== pixelCount)) {
    return null;
  }

  try {
    const decoded = activeKernel.decodeThreeRgbaDepthAndLuma({
      width: input.width,
      height: input.height,
      ...(input.depthRgba ? { depthRgba: input.depthRgba } : {}),
      ...(input.colorRgba ? { colorRgba: input.colorRgba } : {}),
      flipDepthY: input.flipDepthY === true,
      flipColorY: input.flipColorY === true,
    });

    let depth = decoded.depth;
    if (depth && input.outDepth) {
      input.outDepth.set(depth);
      depth = input.outDepth;
    }

    let luma = decoded.luma;
    if (luma && input.outLuma) {
      input.outLuma.set(luma);
      luma = input.outLuma;
    }

    return {
      depth,
      luma,
      pixelCount: decoded.pixelCount,
      backend: activeKernel.backend,
    };
  } catch {
    return null;
  }
}

/**
 * packed `normalRgba`를 `Float32Array(pixelCount * 3)`로 복사·언팩하지 않고 Rust WASM64 커널에
 * 직접 전달해 은선 제거 실루엣 + 법선 크리즈 + 거리 비례 선폭 선화 응답(`0..255`)을 추출한다.
 */
export function tryWasmExtractPackedGbufferLiveInk(
  input: StudioBg3dWasmExtractPackedGbufferInput,
  kernel?: Scene3dWasmKernel | null,
): StudioBg3dWasmExtractPackedGbufferResult | null {
  const activeKernel = resolveActiveKernel(kernel);
  if (!activeKernel) return null;

  const pixelCount = isValidDimensions(input.width, input.height);
  if (pixelCount === null) return null;
  if (!(input.depth instanceof Float32Array) || input.depth.length !== pixelCount) return null;
  if (!isRgbaBytes(input.normalRgba, pixelCount * 4)) return null;
  if (input.luma && (!(input.luma instanceof Float32Array) || input.luma.length !== pixelCount)) {
    return null;
  }

  const { line, window: rasterWindow } = input;
  if (!line.enabled || line.strength <= 0) return null;

  const fullWidth = rasterWindow?.fullWidth ?? input.width;
  const fullHeight = rasterWindow?.fullHeight ?? input.height;
  const maxDimension = Math.max(fullWidth, fullHeight);
  const scaleFactor = line.scaleAwareAccuracy
    ? Math.min(1.35, Math.max(0.65, Math.sqrt(640 / maxDimension)))
    : 1;
  const threshold = (0.16 - line.accuracy * 0.12) * scaleFactor;
  const softness = 0.22 - line.accuracy * 0.1;
  const depthThreshold = threshold * 0.5;
  const creaseCos = line.depthOutlineOnly
    ? -1
    : Math.cos((line.creaseAngleDegrees * Math.PI) / 180);
  const lineStrength = line.depthEnabled ? line.strength * line.depthStrength : line.strength;
  const widthScale = line.widthReferenceHeight ? fullHeight / line.widthReferenceHeight : 1;
  const nearWidthPx = clampStrokeWidth(
    input.nearWidthPx ?? (line.distanceWidth ? line.distanceWidth.nearPx : line.widthPx) * widthScale,
  );
  const farWidthPx = clampStrokeWidth(
    input.farWidthPx ?? (line.distanceWidth ? line.distanceWidth.farPx : line.widthPx) * widthScale,
  );
  const lumaWeight = input.lumaWeight ?? (input.luma && !line.depthOutlineOnly ? 1 : 0);

  try {
    const extracted = activeKernel.extractGbufferLiveInk({
      width: input.width,
      height: input.height,
      depth: input.depth,
      normalRgba: input.normalRgba,
      ...(input.luma && lumaWeight > 0 ? { luma: input.luma } : {}),
      depthThreshold,
      depthSoftness: softness,
      creaseCos,
      lineStrength,
      nearWidthPx,
      farWidthPx,
      lumaWeight,
      hiddenLineRemoval: line.hiddenLineRemoval,
    });
    const response = new Uint8ClampedArray(
      extracted.ink.buffer,
      extracted.ink.byteOffset,
      extracted.ink.byteLength,
    );
    return {
      response,
      activePixels: extracted.activePixels,
      backend: activeKernel.backend,
    };
  } catch {
    return null;
  }
}

/**
 * Rust WASM64 커널로 채도 보존 셀 양자화(`cel`)·플랫 컬러·그레이스케일·회전 망점(`dot/line/crosshatch/noise`,
 * 타일 `window` 오프셋 포함) RGBA 레이어를 생성한다.
 */
export function tryWasmRenderCelOrScreentone(
  input: StudioBg3dWasmRenderToneInput,
  kernel?: Scene3dWasmKernel | null,
): StudioBg3dWasmRenderToneResult | null {
  const activeKernel = resolveActiveKernel(kernel);
  if (!activeKernel) return null;

  const pixelCount = isValidDimensions(input.width, input.height);
  if (pixelCount === null) return null;
  if (!isRgbaBytes(input.colorRgba, pixelCount * 4)) return null;
  if (!(input.luma instanceof Float32Array) || input.luma.length !== pixelCount) return null;

  const modeCode = mapToneModeForWasm(input.tone);
  if (modeCode === null) return null;

  const windowX = input.window?.x ?? 0;
  const windowY = input.window?.y ?? 0;
  if (
    !Number.isSafeInteger(windowX) ||
    windowX < 0 ||
    !Number.isSafeInteger(windowY) ||
    windowY < 0
  ) {
    return null;
  }

  try {
    const rendered = activeKernel.renderCelAndScreentone({
      width: input.width,
      height: input.height,
      colorRgba: input.colorRgba,
      luma: input.luma,
      mode: modeCode,
      pattern: mapScreentonePattern(input.tone.pattern),
      levels: input.tone.levels,
      opacity: input.tone.opacity,
      frequency: input.tone.frequency,
      angleDegrees: input.tone.angleDegrees,
      waveAmount: input.tone.waveAmount ?? 0,
      inkStrength: input.tone.inkStrength ?? 1,
      windowX,
      windowY,
    });
    return {
      role: input.tone.type === "color" ? "color" : "tone",
      data: rendered.rgba,
      visiblePixels: rendered.visiblePixels,
      backend: activeKernel.backend,
    };
  } catch {
    return null;
  }
}
