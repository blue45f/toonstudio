import { isStudioBg3dDistanceLineFields, isStudioBg3dDistanceToneFields } from "../contracts/studio-bg3d-distance-style";
import { isStudioBg3dDepthProjection } from "./studio-bg3d-depth-projection";
import { assertStudioBg3dDistanceRaster, interpolateStudioBg3dDistance, studioBg3dLtPixelMeters, type StudioBg3dDistanceRaster } from "./studio-bg3d-lt-distance-style";
import { studioBg3dToneNeedsDepth } from "./studio-bg3d-line-output-rules";
import { assertStudioBg3dRasterWindow } from "./studio-bg3d-tile-plan";
import type { StudioBg3dRasterWindow } from "./studio-bg3d-tile-plan";
import {
  HALFTONE_ROT_FLAG_ALPHA_MASK,
  HALFTONE_ROT_PATTERN_CIRCLE,
  HALFTONE_ROT_PATTERN_CROSS,
  HALFTONE_ROT_PATTERN_LINE,
  tryWasmExtractLtLineartFromGbuffer,
  tryWasmGaussianBlurRgba,
  tryWasmHairlineDarkRidgeBinarizeU8,
  tryWasmHalftoneRotScreenU8,
  tryWasmKuwaharaInkSmoothRgba,
} from "../wasm64/runtime-bridge/studio-wasm64-hotpath-accelerators";
/**
 * Deterministic, browser-neutral raster stage for Studio's 3D line-and-tone (LT) output.
 *
 * The engine/capture boundary owns color and optional normalized depth pixels. This module owns
 * only bounded typed-array processing: it never reaches the DOM, creates a canvas, decodes an
 * asset, or mutates caller-owned buffers. The caller can encode each returned RGBA layer as PNG.
 *
 * A captured image contains visible surfaces only, so no occluded geometry can ever be drawn at this
 * boundary. `hiddenLineRemoval` therefore means something narrower and image-based: when a depth
 * capture is available it removes the line responses of the far side of an occlusion boundary (the
 * surface hidden behind a nearer one), which otherwise doubles the contour. Without depth it changes
 * nothing. A requested vector line layer is deliberately rasterized here; vector tracing is a
 * separate post-process and must not be inferred from pixels by this trust boundary.
 *
 * Line geometry (ridge thinning, continuous stroke width, interior suppression) lives in
 * `studio-bg3d-lt-line-response.ts`; see docs/features/bg3d-lineart-quality.md.
 */

import { STUDIO_BG3D_LT_DEPTH_EDGE_MAX_PIXELS } from "./studio-bg3d-lt-depth-edges";
import { renderStudioBg3dLtLineResponses } from "./studio-bg3d-lt-line-response";
import { byteAt, clamp01, hasLtTransparency } from "./studio-bg3d-lt-raster-math";
import {
  tryWasmDecodeThreeRgbaDepthAndLuma,
  tryWasmExtractPackedGbufferLiveInk,
  tryWasmRenderCelOrScreentone,
} from "./studio-bg3d-lt-wasm-pass";
import {
  assembleStudioBg3dSixPassLtLayers,
  assertStudioBg3dSixPassLtInput,
  multiplyStudioBg3dByteRounded,
} from "./studio-bg3d-six-pass-lt-render";
import type { StudioBg3dSixPassLtSettings } from "./studio-bg3d-scene-document-types";

import type {
  StudioBg3dLineOutputSettings,
  StudioBg3dToneOutputSettings,
} from "./studio-bg3d-scene-document";
import type { StudioBg3dLtRasterLayerRole } from "../scene-3d/studio-3d-insert-contract";

export const STUDIO_BG3D_LT_RENDER_MAX_PIXELS = STUDIO_BG3D_LT_DEPTH_EDGE_MAX_PIXELS;

export type { StudioBg3dLtRasterLayerRole } from "../scene-3d/studio-3d-insert-contract";

export interface StudioBg3dLtRasterInput extends StudioBg3dDistanceRaster {
  /** Optional bounded tile origin; pattern phase and scale-aware thresholds use the whole frame. */
  readonly window?: StudioBg3dRasterWindow;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array | Uint8ClampedArray;
  /** Optional linear or device depth normalized to [0, 1], one value per pixel. */
  readonly depth?: Float32Array;
  readonly normalRgba?: Uint8Array | Uint8ClampedArray;
  readonly flatColorRgba?: Uint8Array | Uint8ClampedArray;
  readonly shadowRgba?: Uint8Array | Uint8ClampedArray;
  /** 카메라 near/far 사이를 선형화한 깊이. 기존 device depth와 구분한다. */
  readonly linearDepth?: Float32Array;
  readonly linearDepthNearMeters?: number;
  readonly linearDepthFarMeters?: number;
}

export interface StudioBg3dThreeRgbaDepthInput {
  readonly width: number;
  readonly height: number;
  /** Tightly packed RGBA8 bytes emitted by Three's RGBADepthPacking shader. */
  readonly rgba: Uint8Array | Uint8ClampedArray;
  /** Set for WebGL readPixels data whose first row is the framebuffer's bottom row. */
  readonly flipY?: boolean;
}

export interface StudioBg3dLtRenderSettings {
  readonly line: StudioBg3dLineOutputSettings;
  readonly tone: StudioBg3dToneOutputSettings;
  readonly sixPassLt?: StudioBg3dSixPassLtSettings;
  /** 3D 배경 텍스처 노이즈를 엣지 보존 Kuwahara 필터로 사전 정돈할지 여부(기본 false). */
  readonly cleanPlateSmoothing?: boolean;
  /** Kuwahara 사전 평활 반경(1..8px, 기본 2). */
  readonly cleanPlateRadiusPx?: number;
  /** G-Buffer 선화 · 세선 이진화 · 회전 망점에 Rust WASM 고속 패스를 우선 적용할지 여부(기본 false). */
  readonly useWasmAcceleratedPasses?: boolean;
}

export interface StudioBg3dLtRasterLayer {
  readonly role: StudioBg3dLtRasterLayerRole;
  readonly width: number;
  readonly height: number;
  /** Fresh, tightly packed, non-premultiplied RGBA bytes. */
  readonly data: Uint8ClampedArray;
  readonly blendMode?: "normal" | "multiply" | "screen" | "soft-light";
  readonly opacity?: number;
  readonly visible?: boolean;
}

export interface StudioBg3dLtRenderResult {
  readonly width: number;
  readonly height: number;
  /** Stable paint order. Empty/disabled layers are omitted. */
  readonly layers: readonly StudioBg3dLtRasterLayer[];
  readonly sixPassLtVersion?: 1;
}

interface ValidatedInput extends StudioBg3dDistanceRaster {
  readonly window?: StudioBg3dRasterWindow;
  readonly width: number;
  readonly height: number;
  readonly pixelCount: number;
  readonly rgba: Uint8Array | Uint8ClampedArray;
  readonly depth?: Float32Array;
  readonly normalRgba?: Uint8Array | Uint8ClampedArray;
}

interface ValidatedRgbaShape {
  readonly width: number;
  readonly height: number;
  readonly pixelCount: number;
  readonly rgba: Uint8Array | Uint8ClampedArray;
}

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/u;
const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 0x04;
const LINE_LAYER_TYPE_SET = new Set(["raster", "vector"]);
const TONE_MODE_SET = new Set(["none", "flat", "cel", "screentone"]);
const TONE_TYPE_SET = new Set(["color", "grayscale", "pattern"]);
const TONE_PATTERN_SET = new Set(["dot", "line", "crosshatch", "noise"]);

function isByteArray(value: unknown): value is Uint8Array | Uint8ClampedArray {
  return value instanceof Uint8Array || value instanceof Uint8ClampedArray;
}

function assertFiniteRange(
  value: unknown,
  minimum: number,
  maximum: number,
  label: string
): asserts value is number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) {
    throw new RangeError(`${label} must be a finite number in [${minimum}, ${maximum}].`);
  }
}

function assertBoolean(value: unknown, label: string): asserts value is boolean {
  if (typeof value !== "boolean") throw new TypeError(`${label} must be a boolean.`);
}

function validateRgbaShape(
  width: unknown,
  height: unknown,
  rgba: unknown,
  label: string
): ValidatedRgbaShape {
  if (typeof width !== "number" || !Number.isSafeInteger(width) || width < 1) {
    throw new RangeError(`${label} width must be a positive safe integer.`);
  }
  if (typeof height !== "number" || !Number.isSafeInteger(height) || height < 1) {
    throw new RangeError(`${label} height must be a positive safe integer.`);
  }
  const pixelCount = width * height;
  if (!Number.isSafeInteger(pixelCount) || pixelCount > STUDIO_BG3D_LT_RENDER_MAX_PIXELS) {
    throw new RangeError(
      `${label} exceeds the ${STUDIO_BG3D_LT_RENDER_MAX_PIXELS}-pixel budget.`
    );
  }
  if (!isByteArray(rgba)) {
    throw new TypeError(`${label} rgba must be a Uint8Array or Uint8ClampedArray.`);
  }
  if (rgba.length !== pixelCount * 4) {
    throw new RangeError(`${label} rgba length must equal width * height * 4.`);
  }
  return { width, height, pixelCount, rgba };
}

function validateInput(input: StudioBg3dLtRasterInput): ValidatedInput {
  if (typeof input !== "object" || input === null) {
    throw new TypeError("LT raster input must be an object.");
  }
  const { depth } = input;
  const shape = validateRgbaShape(input.width, input.height, input.rgba, "LT raster input");
  if (depth !== undefined) {
    if (!(depth instanceof Float32Array)) {
      throw new TypeError("LT raster depth must be a Float32Array when provided.");
    }
    if (depth.length !== shape.pixelCount) {
      throw new RangeError("LT raster depth length must equal width * height.");
    }
    for (let index = 0; index < depth.length; index += 1) {
      const value = depth[index];
      if (!Number.isFinite(value) || value < 0 || value > 1) {
        throw new RangeError("LT raster depth values must be finite and normalized to [0, 1].");
      }
    }
  }
  const normalRgba = input.normalRgba;
  if (normalRgba !== undefined && (!depth || !isByteArray(normalRgba) || normalRgba.length !== shape.pixelCount * 4)) {
    throw new TypeError("LT normals require packed RGBA8 and matching depth.");
  }
  const window = input.window;
  if (window !== undefined) {
    assertStudioBg3dRasterWindow(window);
    if (window.width !== shape.width || window.height !== shape.height) throw new RangeError("LT tile and raster dimensions differ.");
  }
  if (input.depthProjection !== undefined && (!depth || !isStudioBg3dDepthProjection(input.depthProjection))) throw new TypeError("잘못된 깊이 카메라 정보예요.");
  return { ...shape, ...(input.depthProjection ? { depthProjection: input.depthProjection } : {}),
    ...(input.linearDepth ? { linearDepth: input.linearDepth, linearDepthNearMeters: input.linearDepthNearMeters, linearDepthFarMeters: input.linearDepthFarMeters } : {}), ...(depth ? { depth } : {}), ...(normalRgba ? { normalRgba } : {}), ...(window ? { window } : {}) };
}

function validateLineSettings(line: StudioBg3dLineOutputSettings): void {
  if (typeof line !== "object" || line === null) {
    throw new TypeError("LT line settings must be an object.");
  }
  if (!isStudioBg3dDistanceLineFields({ ...line })) throw new RangeError("거리 선 설정이 올바르지 않아요.");
  assertBoolean(line.enabled, "line.enabled");
  if (!LINE_LAYER_TYPE_SET.has(line.layerType)) {
    throw new RangeError("line.layerType must be raster or vector.");
  }
  if (typeof line.color !== "string" || !HEX_COLOR_PATTERN.test(line.color)) {
    throw new RangeError("line.color must be a canonical lowercase #rrggbb color.");
  }
  assertFiniteRange(line.widthPx, 0.25, 8, "line.widthPx");
  assertFiniteRange(line.strength, 0, 1, "line.strength");
  assertFiniteRange(line.accuracy, 0, 1, "line.accuracy");
  assertBoolean(line.scaleAwareAccuracy, "line.scaleAwareAccuracy");
  assertFiniteRange(line.exteriorOutlineStrength, 0, 2, "line.exteriorOutlineStrength");
  assertBoolean(line.depthEnabled, "line.depthEnabled");
  assertFiniteRange(line.depthStrength, 0, 1, "line.depthStrength");
  assertBoolean(line.depthOutlineOnly, "line.depthOutlineOnly");
  assertFiniteRange(line.smoothing, 0, 1, "line.smoothing");
  assertBoolean(line.textureLineEnabled, "line.textureLineEnabled");
  assertFiniteRange(line.textureLineStrength, 0, 1, "line.textureLineStrength");
  assertFiniteRange(line.creaseAngleDegrees, 0, 180, "line.creaseAngleDegrees");
  assertBoolean(line.hiddenLineRemoval, "line.hiddenLineRemoval");
  // 선택 필드(이전 문서에는 없다). 없으면 꺼짐으로 해석한다.
  if (line.interiorSuppressionEnabled !== undefined) {
    assertBoolean(line.interiorSuppressionEnabled, "line.interiorSuppressionEnabled");
  }
  if (line.interiorSuppressionStrength !== undefined) {
    assertFiniteRange(line.interiorSuppressionStrength, 0, 1, "line.interiorSuppressionStrength");
  }
}

function validateToneSettings(tone: StudioBg3dToneOutputSettings): void {
  if (typeof tone !== "object" || tone === null) {
    throw new TypeError("LT tone settings must be an object.");
  }
  if (!isStudioBg3dDistanceToneFields({ ...tone })) throw new RangeError("거리 톤 설정이 올바르지 않아요.");
  if (!TONE_MODE_SET.has(tone.mode)) {
    throw new RangeError("tone.mode is not supported.");
  }
  if (!TONE_TYPE_SET.has(tone.type)) {
    throw new RangeError("tone.type is not supported.");
  }
  if (!TONE_PATTERN_SET.has(tone.pattern)) {
    throw new RangeError("tone.pattern is not supported.");
  }
  if (!Number.isSafeInteger(tone.levels) || tone.levels < 2 || tone.levels > 8) {
    throw new RangeError("tone.levels must be an integer in [2, 8].");
  }
  assertFiniteRange(tone.opacity, 0, 1, "tone.opacity");
  assertFiniteRange(tone.frequency, 1, 200, "tone.frequency");
  assertFiniteRange(tone.angleDegrees, -180, 180, "tone.angleDegrees");
}

/*
 * Mirrors Three r184's packing.glsl UnpackFactors4 exactly:
 *   vec4(255/256, 255/65536, 255/16777216, 1/16777216)
 * sampled RGBA8 channels are first normalized by 255, which reduces to the byte factors below.
 */
const THREE_RGBA_DEPTH_RED_FACTOR = 1 / 256;
const THREE_RGBA_DEPTH_GREEN_FACTOR = 1 / 65_536;
const THREE_RGBA_DEPTH_BLUE_FACTOR = 1 / 16_777_216;
const THREE_RGBA_DEPTH_ALPHA_FACTOR = 1 / (255 * 16_777_216);

/**
 * Decodes Three.js `RGBADepthPacking` RGBA8 pixels to normalized depth samples.
 *
 * The returned top-down Float32Array never aliases or modifies the packed input. `flipY` converts
 * the bottom-up row order produced by WebGL `readPixels` while leaving horizontal order intact.
 */
export function decodeStudioBg3dThreeRgbaDepth(
  packedInput: StudioBg3dThreeRgbaDepthInput
): Float32Array {
  if (typeof packedInput !== "object" || packedInput === null) {
    throw new TypeError("Three RGBA depth input must be an object.");
  }
  const shape = validateRgbaShape(
    packedInput.width,
    packedInput.height,
    packedInput.rgba,
    "Three RGBA depth input"
  );
  if (packedInput.flipY !== undefined && typeof packedInput.flipY !== "boolean") {
    throw new TypeError("Three RGBA depth flipY must be a boolean when provided.");
  }
  const wasmDecoded = tryWasmDecodeThreeRgbaDepthAndLuma({
    width: shape.width,
    height: shape.height,
    depthRgba: shape.rgba,
    flipDepthY: packedInput.flipY === true,
  });
  if (wasmDecoded?.depth) return wasmDecoded.depth;
  const depth = new Float32Array(shape.pixelCount);
  for (let targetY = 0; targetY < shape.height; targetY += 1) {
    const sourceY = packedInput.flipY ? shape.height - 1 - targetY : targetY;
    for (let x = 0; x < shape.width; x += 1) {
      const sourceOffset = (sourceY * shape.width + x) * 4;
      const value =
        shape.rgba[sourceOffset] * THREE_RGBA_DEPTH_RED_FACTOR +
        shape.rgba[sourceOffset + 1] * THREE_RGBA_DEPTH_GREEN_FACTOR +
        shape.rgba[sourceOffset + 2] * THREE_RGBA_DEPTH_BLUE_FACTOR +
        shape.rgba[sourceOffset + 3] * THREE_RGBA_DEPTH_ALPHA_FACTOR;
      depth[targetY * shape.width + x] = clamp01(value);
    }
  }
  return depth;
}

/** 기본 컬러 컷은 휘도나 톤 양자화 없이 원래 색을 보존한다. 완전히 투명한 픽셀의 RGB는 일반 합성과 같이 비운다. */
function renderFlatColor({ width, height, rgba }: ValidatedInput): StudioBg3dLtRenderResult {
  const data = new Uint8ClampedArray(rgba);
  let visible = false;
  for (let alpha = 3; alpha < data.length; alpha += 4) {
    if (data[alpha] === 0) {
      data[alpha - 3] = 0;
      data[alpha - 2] = 0;
      data[alpha - 1] = 0;
    } else {
      visible = true;
    }
  }
  return { width, height, layers: visible ? [{ role: "color", width, height, data }] : [] };
}

function buildLuminance(input: ValidatedInput): Float32Array {
  const wasmDecoded = tryWasmDecodeThreeRgbaDepthAndLuma({
    width: input.width,
    height: input.height,
    colorRgba: input.rgba,
  });
  if (wasmDecoded?.luma) return wasmDecoded.luma;
  const luminance = new Float32Array(input.pixelCount);
  for (let index = 0; index < input.pixelCount; index += 1) {
    const red = byteAt(input.rgba, index, 0);
    const green = byteAt(input.rgba, index, 1);
    const blue = byteAt(input.rgba, index, 2);
    luminance[index] = (red * 0.2126 + green * 0.7152 + blue * 0.0722) / 255;
  }
  return luminance;
}

function parseColor(color: string): readonly [number, number, number] {
  return [
    Number.parseInt(color.slice(1, 3), 16),
    Number.parseInt(color.slice(3, 5), 16),
    Number.parseInt(color.slice(5, 7), 16),
  ];
}

function inkLayerFromResponse(
  role: "main-line" | "texture-line",
  response: Uint8ClampedArray,
  input: ValidatedInput,
  color: readonly [number, number, number]
): StudioBg3dLtRasterLayer | null {
  const pixelCount = input.pixelCount;
  const rgba = input.rgba;
  const data = new Uint8ClampedArray(pixelCount * 4);
  const red = color[0];
  const green = color[1];
  const blue = color[2];
  let hasInk = false;
  if (IS_LITTLE_ENDIAN) {
    const data32 = new Uint32Array(data.buffer);
    const rgbPacked = red | (green << 8) | (blue << 16);
    for (let index = 0; index < pixelCount; index += 1) {
      const resp = response[index];
      if (!resp) continue;
      const sourceAlpha = rgba[index * 4 + 3];
      if (!sourceAlpha) continue;
      const alpha = multiplyStudioBg3dByteRounded(resp, sourceAlpha);
      if (alpha === 0) continue;
      data32[index] = (rgbPacked | (alpha << 24)) >>> 0;
      hasInk = true;
    }
  } else {
    for (let index = 0; index < pixelCount; index += 1) {
      const resp = response[index];
      if (!resp) continue;
      const sourceAlpha = rgba[index * 4 + 3];
      if (!sourceAlpha) continue;
      const alpha = multiplyStudioBg3dByteRounded(resp, sourceAlpha);
      if (alpha === 0) continue;
      const offset = index * 4;
      data[offset] = red;
      data[offset + 1] = green;
      data[offset + 2] = blue;
      data[offset + 3] = alpha;
      hasInk = true;
    }
  }
  return hasInk ? { role, width: input.width, height: input.height, data } : null;
}

function quantizedLuminance(value: number, tone: StudioBg3dToneOutputSettings): number {
  const adjusted = tone.mode === "cel" ? clamp01((value - 0.5) * 1.35 + 0.5) : value;
  const steps = tone.levels - 1;
  return Math.round(adjusted * steps) / steps;
}

function fractional(value: number): number {
  return value - Math.floor(value);
}

function noiseRank(cellX: number, cellY: number): number {
  let hash = Math.imul(cellX, 374_761_393) ^ Math.imul(cellY, 668_265_263);
  hash = Math.imul(hash ^ (hash >>> 13), 1_274_126_177);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4_294_967_296;
}

function patternRank(
  pattern: StudioBg3dToneOutputSettings["pattern"],
  x: number,
  y: number,
  period: number,
  cosine: number,
  sine: number,
  waveAmount = 0
): number {
  const horizontal = (x + 0.5) * cosine + (y + 0.5) * sine;
  const vertical = -(x + 0.5) * sine + (y + 0.5) * cosine
    + Math.sin(horizontal * Math.PI / (period * 2)) * waveAmount * period * 0.5;
  const u = fractional(horizontal / period);
  const v = fractional(vertical / period);
  const lineU = Math.min(1, Math.abs(u - 0.5) * 2);
  const lineV = Math.min(1, Math.abs(v - 0.5) * 2);
  if (pattern === "line") return lineV;
  if (pattern === "crosshatch") return Math.min(lineU, lineV);
  if (pattern === "noise") return noiseRank(Math.floor(horizontal / period), Math.floor(vertical / period));
  const dx = u - 0.5;
  const dy = v - 0.5;
  return Math.min(1, Math.PI * (dx * dx + dy * dy));
}

function renderFillLayer(
  input: ValidatedInput,
  luminance: Float32Array,
  tone: StudioBg3dToneOutputSettings
): StudioBg3dLtRasterLayer | null {
  if (tone.mode === "none" || tone.opacity <= 0) return null;
  const wasmTone = tryWasmRenderCelOrScreentone({
    width: input.width,
    height: input.height,
    colorRgba: input.rgba,
    luma: luminance,
    tone,
    ...(input.window ? { window: input.window } : {}),
  });
  if (wasmTone) {
    return wasmTone.visiblePixels > 0
      ? { role: wasmTone.role, width: input.width, height: input.height, data: wasmTone.data }
      : null;
  }
  const data = new Uint8ClampedArray(input.pixelCount * 4);
  const angle = (tone.angleDegrees * Math.PI) / 180;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const fixedPeriod = Math.min(256, Math.max(2, 600 / tone.frequency));
  let hasTone = false;

  for (let y = 0; y < input.height; y += 1) {
    for (let x = 0; x < input.width; x += 1) {
      const index = y * input.width + x;
      const sourceAlpha = byteAt(input.rgba, index, 3);
      if (sourceAlpha === 0) continue;
      const gray = quantizedLuminance(luminance[index], tone);
      const offset = index * 4;
      if (tone.type === "color") {
        const alpha = Math.round(sourceAlpha * tone.opacity);
        if (alpha < 1) continue;
        if (tone.mode === "cel") {
          // Quantize lightness while retaining the captured material hue. Scaling all channels by
          // the same factor avoids the RGB channel posterization that tends to create false hues.
          const sourceLuminance = Math.max(1 / 255, luminance[index]);
          const lightnessScale = gray / sourceLuminance;
          data[offset] = Math.round(clamp01((byteAt(input.rgba, index, 0) / 255) * lightnessScale) * 255);
          data[offset + 1] = Math.round(clamp01((byteAt(input.rgba, index, 1) / 255) * lightnessScale) * 255);
          data[offset + 2] = Math.round(clamp01((byteAt(input.rgba, index, 2) / 255) * lightnessScale) * 255);
        } else {
          data[offset] = byteAt(input.rgba, index, 0);
          data[offset + 1] = byteAt(input.rgba, index, 1);
          data[offset + 2] = byteAt(input.rgba, index, 2);
        }
        data[offset + 3] = alpha;
        hasTone = true;
        continue;
      }
      if (tone.type === "grayscale") {
        const grayByte = Math.round(gray * 255);
        const alpha = Math.round(sourceAlpha * tone.opacity);
        if (alpha < 1) continue;
        data[offset] = grayByte;
        data[offset + 1] = grayByte;
        data[offset + 2] = grayByte;
        data[offset + 3] = alpha;
        hasTone = true;
        continue;
      }

      let coverage = 1 - gray;
      if (tone.mode === "screentone") coverage = Math.pow(coverage, 0.85);
      const density = tone.distanceDensity;
      const period = density ? Math.min(256, Math.max(2, 600 / interpolateStudioBg3dDistance(
        density.nearFrequency, density.farFrequency, studioBg3dLtPixelMeters(input, index), density.referenceMeters))) : fixedPeriod;
      const antialiasWidth = Math.min(0.2, Math.max(0.03, 1 / period));
      const rank = patternRank(tone.pattern, x + (input.window?.x ?? 0), y + (input.window?.y ?? 0), period, cosine, sine, tone.waveAmount);
      const ink = clamp01((coverage - rank) / antialiasWidth + 0.5);
      const alpha = Math.round(sourceAlpha * tone.opacity * (tone.inkStrength ?? 1) * ink);
      if (alpha < 1) continue;
      data[offset + 3] = alpha;
      hasTone = true;
    }
  }
  return hasTone
    ? { role: tone.type === "color" ? "color" : "tone", width: input.width, height: input.height, data }
    : null;
}

/** 캡처 전·타일 초기화 때 픽셀 버퍼를 만들지 않고 동일한 설정 계약을 확인한다. */
export function validateStudioBg3dLtRenderSettings(settings: StudioBg3dLtRenderSettings): void {
  if (typeof settings !== "object" || settings === null) throw new TypeError("LT render settings must be an object.");
  validateLineSettings(settings.line);
  validateToneSettings(settings.tone);
}

/** 원본만 출력할 때도 타일 좌표와 깊이·법선, 출력 설정을 동일하게 검사한다. 픽셀은 복사하지 않는다. */
export function validateStudioBg3dLtRenderInput(
  rasterInput: StudioBg3dLtRasterInput,
  settings: StudioBg3dLtRenderSettings
): ValidatedInput {
  if (typeof settings !== "object" || settings === null) {
    throw new TypeError("LT render settings must be an object.");
  }
  const rawInput = validateInput(rasterInput);
  validateStudioBg3dLtRenderSettings(settings);
  if (settings.sixPassLt !== undefined) assertStudioBg3dSixPassLtInput(rasterInput, settings.sixPassLt);
  if ((settings.line.enabled && settings.line.distanceWidth) || studioBg3dToneNeedsDepth(settings.tone)) {
    assertStudioBg3dDistanceRaster(rawInput, rawInput.pixelCount);
  }
  return rawInput;
}

/** 원본과 버퍼를 공유하지 않는 선화·톤 레이어를 그리기 순서대로 만든다. */
export function renderStudioBg3dLtLayers(
  rasterInput: StudioBg3dLtRasterInput,
  settings: StudioBg3dLtRenderSettings
): StudioBg3dLtRenderResult {
  const rawInput = validateStudioBg3dLtRenderInput(rasterInput, settings);
  if (!settings.line.enabled && settings.tone.mode === "flat" && settings.tone.type === "color"
    && settings.tone.opacity === 1 && settings.sixPassLt === undefined && !settings.cleanPlateSmoothing
    && !settings.useWasmAcceleratedPasses) {
    return renderFlatColor(rawInput);
  }
  let input = rawInput;
  if (settings.cleanPlateSmoothing) {
    const r = Math.max(1, Math.min(8, Math.round(settings.cleanPlateRadiusPx ?? 2)));
    const smoothed =
      tryWasmKuwaharaInkSmoothRgba(rawInput.rgba, rawInput.width, rawInput.height, r)
      ?? (settings.line.smoothing > 0
        ? tryWasmGaussianBlurRgba(rawInput.rgba, rawInput.width, rawInput.height, Math.max(0.5, settings.line.smoothing * 2))
        : null);
    if (smoothed) input = { ...rawInput, rgba: smoothed };
  }
  const luminance = buildLuminance(input);
  let mainLayer: StudioBg3dLtRasterLayer | null = null;
  let textureLayer: StudioBg3dLtRasterLayer | null = null;

  if (settings.line.enabled && settings.line.strength > 0) {
    const color = parseColor(settings.line.color);
    const masked = hasLtTransparency(input.rgba);
    // The fixed WASM line kernels receive neither coverage nor projection metadata.
    const useFastLines = settings.useWasmAcceleratedPasses && !settings.line.distanceWidth
      && !settings.line.widthReferenceHeight && !masked && input.depthProjection?.kind !== "orthographic";
    if (useFastLines && input.depth && input.normalRgba) {
      const packedLiveInk = tryWasmExtractPackedGbufferLiveInk({
        width: input.width,
        height: input.height,
        depth: input.depth,
        normalRgba: input.normalRgba,
        luma: luminance,
        line: settings.line,
        ...(input.window ? { window: input.window } : {}),
      });
      if (packedLiveInk) {
        mainLayer = inkLayerFromResponse("main-line", packedLiveInk.response, input, color);
      } else {
        const normXyz = new Float32Array(input.pixelCount * 3);
        for (let i = 0; i < input.pixelCount; i += 1) {
          normXyz[i * 3] = (input.normalRgba[i * 4]! / 255) * 2 - 1;
          normXyz[i * 3 + 1] = (input.normalRgba[i * 4 + 1]! / 255) * 2 - 1;
          normXyz[i * 3 + 2] = (input.normalRgba[i * 4 + 2]! / 255) * 2 - 1;
        }
        const gbuf = tryWasmExtractLtLineartFromGbuffer(normXyz, input.depth, input.width, input.height);
        if (gbuf) {
          mainLayer = inkLayerFromResponse("main-line", new Uint8ClampedArray(gbuf.alpha), input, color);
        }
      }
    }
    if (!mainLayer) {
      const responses = renderStudioBg3dLtLineResponses(input, luminance, settings.line, masked);
      mainLayer = inkLayerFromResponse("main-line", responses.main, input, color);
      if (responses.texture) {
        textureLayer = inkLayerFromResponse("texture-line", responses.texture, input, color);
      }
    }
    if (useFastLines && settings.line.textureLineEnabled && !textureLayer) {
      const gray = new Uint8Array(input.pixelCount);
      for (let i = 0; i < input.pixelCount; i += 1) gray[i] = Math.round(luminance[i]! * 255);
      const hair = tryWasmHairlineDarkRidgeBinarizeU8(gray, input.width, input.height, 140, 14);
      if (hair) {
        const resp = new Uint8ClampedArray(input.pixelCount);
        const s = Math.round(settings.line.textureLineStrength * 255);
        for (let i = 0; i < input.pixelCount; i += 1) if (hair[i] === 1) resp[i] = s;
        textureLayer = inkLayerFromResponse("texture-line", resp, input, color);
      }
    }
  }

  let fillLayer: StudioBg3dLtRasterLayer | null = null;
  let handledEmptyWasmTone = false;
  if (settings.tone.mode !== "none" && settings.tone.opacity > 0) {
    const wasmTone = tryWasmRenderCelOrScreentone({
      width: input.width,
      height: input.height,
      colorRgba: input.rgba,
      luma: luminance,
      tone: settings.tone,
      ...(input.window ? { window: input.window } : {}),
    });
    if (wasmTone) {
      if (wasmTone.visiblePixels > 0) {
        fillLayer = { role: wasmTone.role, width: input.width, height: input.height, data: wasmTone.data };
      } else {
        handledEmptyWasmTone = true;
      }
    }
  }
  if (
    !fillLayer && !handledEmptyWasmTone
    && settings.useWasmAcceleratedPasses
    && !settings.tone.distanceDensity && !settings.tone.waveAmount && (settings.tone.inkStrength ?? 1) === 1
    && settings.tone.type === "pattern"
    && settings.tone.mode === "screentone"
    && settings.tone.pattern !== "noise"
    && settings.tone.opacity > 0
  ) {
    const patCode =
      settings.tone.pattern === "line" ? HALFTONE_ROT_PATTERN_LINE
        : settings.tone.pattern === "crosshatch" ? HALFTONE_ROT_PATTERN_CROSS
        : HALFTONE_ROT_PATTERN_CIRCLE;
    const cellPx = Math.max(2, Math.min(16, Math.round(600 / settings.tone.frequency)));
    const ht = tryWasmHalftoneRotScreenU8(
      input.rgba, input.width, input.height, cellPx, settings.tone.angleDegrees, 100, patCode | HALFTONE_ROT_FLAG_ALPHA_MASK,
    );
    if (ht) {
      if (settings.tone.opacity < 1) {
        for (let i = 3; i < ht.length; i += 4) ht[i] = Math.round(ht[i]! * settings.tone.opacity);
      }
      fillLayer = { role: "tone", width: input.width, height: input.height, data: ht };
    }
  }
  if (!handledEmptyWasmTone) fillLayer ??= renderFillLayer(input, luminance, settings.tone);
  const layers: StudioBg3dLtRasterLayer[] = [];
  // The base render is always the backmost layer. A color output deliberately uses its own role so
  // Studio can classify it as editable color rather than misleadingly labelling it as screentone.
  if (fillLayer) layers.push(fillLayer);
  if (textureLayer) layers.push(textureLayer);
  if (mainLayer) layers.push(mainLayer);
  if (settings.sixPassLt !== undefined) {
    const toneInput = { ...input, rgba: rasterInput.flatColorRgba ?? input.rgba };
    const toneLayer = renderFillLayer(toneInput, buildLuminance(toneInput), { ...settings.tone, mode: "screentone", type: "pattern", opacity: 1 });
    return {
      width: input.width,
      height: input.height,
      sixPassLtVersion: 1,
      layers: assembleStudioBg3dSixPassLtLayers(rasterInput, settings.sixPassLt, { mainLayer, textureLayer, toneLayer }),
    };
  }
  return { width: input.width, height: input.height, layers };
}
