import { isStudioBg3dDepthProjection, type StudioBg3dDepthProjection } from "./studio-bg3d-depth-projection";
import { isStudioBg3dDistanceLineFields, isStudioBg3dDistanceToneFields } from "../contracts/studio-bg3d-distance-style";
import { parseStudioBg3dSixPassLtSettings } from "../contracts/studio-bg3d-six-pass-settings";
import { STUDIO_BG3D_LT_RENDER_MAX_PIXELS } from "./studio-bg3d-lt-render";

import type {
  StudioBg3dLtRasterLayerRole,
  StudioBg3dLtRenderSettings,
} from "./studio-bg3d-lt-render";

/** The wire schema is intentionally versioned independently from the persisted 3D document. */
export const STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION = 2 as const;
export const STUDIO_BG3D_LT_RENDER_WORKER_MAX_LAYERS = 3;

export interface StudioBg3dLtRenderWorkerInput {
  readonly depthProjection?: StudioBg3dDepthProjection;
  readonly width: number;
  readonly height: number;
  /** Fresh, tightly packed RGBA8 storage owned by this request. SharedArrayBuffer is forbidden. */
  readonly rgbaBuffer: ArrayBuffer;
  /** Optional normalized Float32 depth storage owned by this request. */
  readonly depthBuffer?: ArrayBuffer;
  readonly normalBuffer?: ArrayBuffer;
  readonly flatColorBuffer?: ArrayBuffer;
  readonly shadowBuffer?: ArrayBuffer;
  readonly linearDepthBuffer?: ArrayBuffer;
  readonly linearDepthNearMeters?: number;
  readonly linearDepthFarMeters?: number;
}

export interface StudioBg3dLtRenderWorkerRequest {
  readonly version: typeof STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION;
  readonly kind: "render";
  readonly requestId: number;
  readonly input: StudioBg3dLtRenderWorkerInput;
  readonly settings: StudioBg3dLtRenderSettings;
  /** true이면 단일 요청 후에도 워커와 WASM64 아레나를 재사용 대기 상태로 유지한다(기본 false). */
  readonly keepAlive?: boolean;
}

export interface StudioBg3dLtRenderWorkerLayer {
  readonly role: StudioBg3dLtRasterLayerRole;
  readonly width: number;
  readonly height: number;
  /** Fresh, tightly packed RGBA8 storage. SharedArrayBuffer is forbidden. */
  readonly dataBuffer: ArrayBuffer;
  readonly blendMode?: "normal" | "multiply" | "screen" | "soft-light";
  readonly opacity?: number;
  readonly visible?: boolean;
}

export type StudioBg3dLtRenderWorkerResponse =
  | {
      readonly version: typeof STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION;
      readonly kind: "result";
      readonly requestId: number;
      readonly width: number;
      readonly height: number;
      readonly layers: readonly StudioBg3dLtRenderWorkerLayer[];
      readonly sixPassLtVersion?: 1;
    }
  | {
      readonly version: typeof STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION;
      readonly kind: "error";
      readonly requestId: number;
      readonly code: "protocol" | "render-failed";
    };

const REQUEST_KEYS = ["version", "kind", "requestId", "input", "settings"] as const;
const REQUEST_OPTIONAL_KEYS = ["keepAlive"] as const;
const INPUT_KEYS = ["width", "height", "rgbaBuffer"] as const;
const INPUT_OPTIONAL_KEYS = ["depthProjection", "depthBuffer", "normalBuffer", "flatColorBuffer", "shadowBuffer", "linearDepthBuffer", "linearDepthNearMeters", "linearDepthFarMeters"] as const;
const SETTINGS_KEYS = ["line", "tone"] as const;
const LINE_KEYS = [
  "enabled",
  "layerType",
  "color",
  "widthPx",
  "strength",
  "accuracy",
  "scaleAwareAccuracy",
  "exteriorOutlineStrength",
  "depthEnabled",
  "depthStrength",
  "depthOutlineOnly",
  "smoothing",
  "textureLineEnabled",
  "textureLineStrength",
  "creaseAngleDegrees",
  "hiddenLineRemoval",
] as const;
/** 선택 필드: 이전 문서에는 없다. 있으면 형식을 검사하고, 없으면 꺼짐(기본값)으로 해석한다. */
const LINE_OPTIONAL_KEYS = ["interiorSuppressionEnabled", "interiorSuppressionStrength", "distanceWidth", "widthReferenceHeight"] as const;
const TONE_KEYS = [
  "mode",
  "type",
  "pattern",
  "levels",
  "opacity",
  "frequency",
  "angleDegrees",
] as const;
const RESULT_KEYS = ["version", "kind", "requestId", "width", "height", "layers"] as const;
const ERROR_KEYS = ["version", "kind", "requestId", "code"] as const;
const LAYER_KEYS = ["role", "width", "height", "dataBuffer"] as const;

const LINE_LAYER_TYPES = new Set(["raster", "vector"]);
const TONE_MODES = new Set(["none", "flat", "cel", "screentone"]);
const TONE_TYPES = new Set(["color", "grayscale", "pattern"]);
const TONE_PATTERNS = new Set(["dot", "line", "crosshatch", "noise"]);
const LAYER_ROLE_ORDER: Readonly<Record<StudioBg3dLtRasterLayerRole, number>> = {
  color: 0,
  tone: 1,
  shadow: 2,
  depth: 3,
  "texture-line": 4,
  "main-line": 5,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(value: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function hasExactKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const keys = Object.keys(value);
  if (keys.length < required.length || keys.length > required.length + optional.length) return false;
  return required.every((key) => hasOwn(value, key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key));
}

function isRequestId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isFiniteRange(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum;
}

function dimensions(value: Record<string, unknown>): { width: number; height: number; pixels: number } | null {
  const width = value.width;
  const height = value.height;
  if (
    typeof width !== "number" || !Number.isSafeInteger(width) || width < 1 ||
    typeof height !== "number" || !Number.isSafeInteger(height) || height < 1
  ) return null;
  const pixels = width * height;
  return Number.isSafeInteger(pixels) && pixels <= STUDIO_BG3D_LT_RENDER_MAX_PIXELS
    ? { width, height, pixels }
    : null;
}

function isOwnedArrayBuffer(value: unknown, byteLength: number): value is ArrayBuffer {
  // `instanceof ArrayBuffer` deliberately rejects SharedArrayBuffer-backed payloads.
  return value instanceof ArrayBuffer && value.byteLength === byteLength;
}

function isLineSettings(value: unknown): boolean {
  if (!isRecord(value) || !hasExactKeys(value, LINE_KEYS, LINE_OPTIONAL_KEYS) || !isStudioBg3dDistanceLineFields(value)) return false;
  if (
    hasOwn(value, "interiorSuppressionEnabled") &&
    typeof value.interiorSuppressionEnabled !== "boolean"
  ) return false;
  if (
    hasOwn(value, "interiorSuppressionStrength") &&
    !isFiniteRange(value.interiorSuppressionStrength, 0, 1)
  ) return false;
  return typeof value.enabled === "boolean" &&
    LINE_LAYER_TYPES.has(value.layerType as string) &&
    typeof value.color === "string" && /^#[0-9a-f]{6}$/u.test(value.color) &&
    isFiniteRange(value.widthPx, 0.25, 8) &&
    isFiniteRange(value.strength, 0, 1) &&
    isFiniteRange(value.accuracy, 0, 1) &&
    typeof value.scaleAwareAccuracy === "boolean" &&
    isFiniteRange(value.exteriorOutlineStrength, 0, 2) &&
    typeof value.depthEnabled === "boolean" &&
    isFiniteRange(value.depthStrength, 0, 1) &&
    typeof value.depthOutlineOnly === "boolean" &&
    isFiniteRange(value.smoothing, 0, 1) &&
    typeof value.textureLineEnabled === "boolean" &&
    isFiniteRange(value.textureLineStrength, 0, 1) &&
    isFiniteRange(value.creaseAngleDegrees, 0, 180) &&
    typeof value.hiddenLineRemoval === "boolean";
}

function isToneSettings(value: unknown): boolean {
  if (!isRecord(value) || !hasExactKeys(value, TONE_KEYS, ["distanceDensity", "waveAmount", "inkStrength"]) || !isStudioBg3dDistanceToneFields(value)) return false;
  return TONE_MODES.has(value.mode as string) &&
    TONE_TYPES.has(value.type as string) &&
    TONE_PATTERNS.has(value.pattern as string) &&
    typeof value.levels === "number" && Number.isSafeInteger(value.levels) &&
    value.levels >= 2 && value.levels <= 8 &&
    isFiniteRange(value.opacity, 0, 1) &&
    isFiniteRange(value.frequency, 1, 200) &&
    isFiniteRange(value.angleDegrees, -180, 180);
}

function isSettings(value: unknown): value is StudioBg3dLtRenderSettings {
  return isRecord(value) && hasExactKeys(value, SETTINGS_KEYS, ["sixPassLt"]) &&
    (!hasOwn(value, "sixPassLt") || parseStudioBg3dSixPassLtSettings(value.sixPassLt) !== null) &&
    isLineSettings(value.line) && isToneSettings(value.tone);
}

function isWorkerInput(
  value: unknown,
  validateDepthSamples: boolean,
): value is StudioBg3dLtRenderWorkerInput {
  if (!isRecord(value) || !hasExactKeys(value, INPUT_KEYS, INPUT_OPTIONAL_KEYS)) return false;
  const shape = dimensions(value);
  if (!shape || !isOwnedArrayBuffer(value.rgbaBuffer, shape.pixels * 4)) return false;
  if (hasOwn(value, "normalBuffer") && (!hasOwn(value, "depthBuffer")
    || !isOwnedArrayBuffer(value.normalBuffer, shape.pixels * 4))) return false;
  if (hasOwn(value, "depthProjection") && (!hasOwn(value, "depthBuffer") || !isStudioBg3dDepthProjection(value.depthProjection))) return false;
  if (!hasOwn(value, "depthBuffer")) return true;
  if (!isOwnedArrayBuffer(
    value.depthBuffer,
    shape.pixels * Float32Array.BYTES_PER_ELEMENT,
  )) return false;
  if (!validateDepthSamples) return true;
  const depth = new Float32Array(value.depthBuffer);
  for (let index = 0; index < depth.length; index += 1) {
    const sample = depth[index];
    if (!Number.isFinite(sample) || sample < 0 || sample > 1) return false;
  }
  return true;
}

function isSixPassInput(value: StudioBg3dLtRenderWorkerInput, enabled: boolean, scan: boolean): boolean {
  const extra = [value.flatColorBuffer, value.shadowBuffer, value.linearDepthBuffer, value.linearDepthNearMeters, value.linearDepthFarMeters];
  if (!enabled) return extra.every((field) => field === undefined);
  const pixels = value.width * value.height;
  if (!isOwnedArrayBuffer(value.flatColorBuffer, pixels * 4) || !isOwnedArrayBuffer(value.shadowBuffer, pixels * 4)
    || !isOwnedArrayBuffer(value.linearDepthBuffer, pixels * 4)
    || !isFiniteRange(value.linearDepthNearMeters, 0, 100_000)
    || !isFiniteRange(value.linearDepthFarMeters, 0, 100_000) || value.linearDepthFarMeters <= value.linearDepthNearMeters) return false;
  if (scan) for (const sample of new Float32Array(value.linearDepthBuffer)) {
    if (!Number.isFinite(sample) || sample < 0 || sample > 1) return false;
  }
  return true;
}

function isWorkerRequest(
  value: unknown,
  validateDepthSamples: boolean,
): value is StudioBg3dLtRenderWorkerRequest {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, REQUEST_KEYS, REQUEST_OPTIONAL_KEYS) ||
    value.version !== STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION ||
    value.kind !== "render" ||
    !isRequestId(value.requestId)
  ) {
    return false;
  }
  if (hasOwn(value, "keepAlive") && typeof value.keepAlive !== "boolean") {
    return false;
  }
  return isWorkerInput(value.input, validateDepthSamples) && isSettings(value.settings)
    && isSixPassInput(value.input, value.settings.sixPassLt !== undefined, validateDepthSamples);
}

/**
 * Main-thread admission checks exact keys, dimensions, byte lengths, settings, and ownership without
 * walking every depth sample. The dedicated Worker performs the full value scan after transfer.
 */
export function isStudioBg3dLtRenderWorkerRequestEnvelope(
  value: unknown,
): value is StudioBg3dLtRenderWorkerRequest {
  try {
    return isWorkerRequest(value, false);
  } catch {
    return false;
  }
}

/** Strict Worker-side admission, including a full normalized finite-depth scan. */
export function isStudioBg3dLtRenderWorkerRequest(
  value: unknown,
): value is StudioBg3dLtRenderWorkerRequest {
  try {
    return isWorkerRequest(value, true);
  } catch {
    return false;
  }
}

function isLayer(value: unknown, resultWidth: number, resultHeight: number): value is StudioBg3dLtRenderWorkerLayer {
  if (!isRecord(value) || !hasExactKeys(value, LAYER_KEYS, ["blendMode", "opacity", "visible"])) return false;
  if (hasOwn(value, "blendMode") && !["normal", "multiply", "screen", "soft-light"].includes(value.blendMode as string)) return false;
  if (hasOwn(value, "opacity") && !isFiniteRange(value.opacity, 0, 1)) return false;
  if (hasOwn(value, "visible") && typeof value.visible !== "boolean") return false;
  const role = value.role;
  return typeof role === "string" && hasOwn(LAYER_ROLE_ORDER, role) &&
    value.width === resultWidth && value.height === resultHeight &&
    isOwnedArrayBuffer(value.dataBuffer, resultWidth * resultHeight * 4);
}

/**
 * Validates dimensions, stable role ordering, unique roles, and exact RGBA byte lengths. Because
 * layer storage is admitted only as ArrayBuffer and rehydrated as Uint8ClampedArray, every sample
 * is intrinsically a finite integer in [0, 255].
 */
export function isStudioBg3dLtRenderWorkerResponse(
  value: unknown,
): value is StudioBg3dLtRenderWorkerResponse {
  try {
    if (
      !isRecord(value) ||
      value.version !== STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION ||
      !isRequestId(value.requestId)
    ) return false;
    if (value.kind === "error") {
      return hasExactKeys(value, ERROR_KEYS) &&
        (value.code === "protocol" || value.code === "render-failed");
    }
    if (value.kind !== "result" || !hasExactKeys(value, RESULT_KEYS, ["sixPassLtVersion"])) return false;
    if (hasOwn(value, "sixPassLtVersion") && value.sixPassLtVersion !== 1) return false;
    const sixPass = value.sixPassLtVersion === 1;
    const shape = dimensions(value);
    if (!shape || !Array.isArray(value.layers) || value.layers.length > (sixPass ? 6 : STUDIO_BG3D_LT_RENDER_WORKER_MAX_LAYERS)) {
      return false;
    }
    if (sixPass && value.layers.length !== 6) return false;
    let previousRoleOrder = -1;
    const roles = new Set<StudioBg3dLtRasterLayerRole>();
    for (const layer of value.layers) {
      if (!isLayer(layer, shape.width, shape.height)) return false;
      if (sixPass ? layer.blendMode === undefined || layer.opacity === undefined || layer.visible === undefined
        : layer.blendMode !== undefined || layer.opacity !== undefined || layer.visible !== undefined) return false;
      if (roles.has(layer.role)) return false;
      if (!sixPass && (["shadow", "depth"].includes(layer.role)
        || (layer.role === "tone" && roles.has("color")))) return false;
      const order = LAYER_ROLE_ORDER[layer.role];
      if (order <= previousRoleOrder) return false;
      roles.add(layer.role);
      previousRoleOrder = order;
    }
    return true;
  } catch {
    return false;
  }
}

export function studioBg3dLtRenderWorkerRequestTransfers(
  request: StudioBg3dLtRenderWorkerRequest,
): Transferable[] {
  return [request.input.rgbaBuffer,
    ...(request.input.depthBuffer ? [request.input.depthBuffer] : []),
    ...(request.input.normalBuffer ? [request.input.normalBuffer] : []),
    ...(request.input.flatColorBuffer ? [request.input.flatColorBuffer] : []),
    ...(request.input.shadowBuffer ? [request.input.shadowBuffer] : []),
    ...(request.input.linearDepthBuffer ? [request.input.linearDepthBuffer] : [])];
}

export function studioBg3dLtRenderWorkerResponseTransfers(
  response: StudioBg3dLtRenderWorkerResponse,
): Transferable[] {
  return response.kind === "result"
    ? response.layers.map((layer) => layer.dataBuffer)
    : [];
}

/** LT 워커 풀의 버퍼 전송 모드. `auto`는 격리 환경에서만 공유 슬랩 제로카피를 사용한다. */
export type StudioBg3dLtWorkerTransportMode = "auto" | "shared" | "transfer";

export interface StudioBg3dLtSharedBufferSlice {
  readonly byteOffset: number;
  readonly byteLength: number;
}

export interface StudioBg3dLtSharedSlabLayout {
  readonly buffer: SharedArrayBuffer;
  readonly width: number;
  readonly height: number;
  readonly rgba: StudioBg3dLtSharedBufferSlice;
  readonly depth?: StudioBg3dLtSharedBufferSlice;
  readonly normal?: StudioBg3dLtSharedBufferSlice;
  readonly flatColor?: StudioBg3dLtSharedBufferSlice;
  readonly shadow?: StudioBg3dLtSharedBufferSlice;
  readonly linearDepth?: StudioBg3dLtSharedBufferSlice;
  readonly linearDepthNearMeters?: number;
  readonly linearDepthFarMeters?: number;
  readonly depthProjection?: StudioBg3dDepthProjection;
  readonly outputSlots: readonly StudioBg3dLtSharedBufferSlice[];
}

export interface StudioBg3dLtRenderWorkerSharedRequest {
  readonly version: typeof STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION;
  readonly kind: "render-shared";
  readonly requestId: number;
  readonly shared: StudioBg3dLtSharedSlabLayout;
  readonly settings: StudioBg3dLtRenderSettings;
  readonly keepAlive?: boolean;
}

export interface StudioBg3dLtRenderWorkerSharedLayer {
  readonly role: StudioBg3dLtRasterLayerRole;
  readonly width: number;
  readonly height: number;
  readonly slotIndex: number;
  readonly byteOffset: number;
  readonly byteLength: number;
  readonly blendMode?: "normal" | "multiply" | "screen" | "soft-light";
  readonly opacity?: number;
  readonly visible?: boolean;
}

export type StudioBg3dLtRenderWorkerSharedResponse =
  | {
      readonly version: typeof STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION;
      readonly kind: "result-shared";
      readonly requestId: number;
      readonly width: number;
      readonly height: number;
      readonly layers: readonly StudioBg3dLtRenderWorkerSharedLayer[];
      readonly sixPassLtVersion?: 1;
    }
  | {
      readonly version: typeof STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION;
      readonly kind: "error";
      readonly requestId: number;
      readonly code: "protocol" | "render-failed";
    };

const SHARED_REQUEST_KEYS = ["version", "kind", "requestId", "shared", "settings"] as const;
const SHARED_SLAB_KEYS = ["buffer", "width", "height", "rgba", "outputSlots"] as const;
const SHARED_SLAB_OPTIONAL_KEYS = [
  "depth",
  "normal",
  "flatColor",
  "shadow",
  "linearDepth",
  "linearDepthNearMeters",
  "linearDepthFarMeters",
  "depthProjection",
] as const;
const SHARED_SLICE_KEYS = ["byteOffset", "byteLength"] as const;
const SHARED_LAYER_KEYS = ["role", "width", "height", "slotIndex", "byteOffset", "byteLength"] as const;

/** 현재 실행 환경이 `postMessage` 기반 `SharedArrayBuffer` 제로카피를 허용하는지 확인한다. */
export function isStudioBg3dLtSharedTransportSupported(): boolean {
  return typeof SharedArrayBuffer === "function"
    && typeof globalThis === "object"
    && globalThis !== null
    && (globalThis as { readonly crossOriginIsolated?: unknown }).crossOriginIsolated === true;
}

function isSharedArrayBuffer(value: unknown): value is SharedArrayBuffer {
  return typeof SharedArrayBuffer === "function" && value instanceof SharedArrayBuffer;
}

function isAlignedSharedSlice(
  value: unknown,
  expectedByteLength: number,
  bufferByteLength: number,
): value is StudioBg3dLtSharedBufferSlice {
  if (!isRecord(value) || !hasExactKeys(value, SHARED_SLICE_KEYS)) return false;
  const offset = value.byteOffset;
  const length = value.byteLength;
  return typeof offset === "number"
    && Number.isSafeInteger(offset)
    && offset >= 0
    && (offset & 3) === 0
    && length === expectedByteLength
    && offset + length <= bufferByteLength;
}

function slicesAreDisjoint(ranges: readonly StudioBg3dLtSharedBufferSlice[]): boolean {
  const ordered = [...ranges].sort((a, b) => a.byteOffset - b.byteOffset);
  for (let i = 1; i < ordered.length; i += 1) {
    const prev = ordered[i - 1]!;
    const curr = ordered[i]!;
    if (prev.byteOffset + prev.byteLength > curr.byteOffset) return false;
  }
  return true;
}

function isSharedSlabLayout(
  value: unknown,
  sixPass: boolean,
  validateDepthSamples: boolean,
): value is StudioBg3dLtSharedSlabLayout {
  if (!isRecord(value) || !hasExactKeys(value, SHARED_SLAB_KEYS, SHARED_SLAB_OPTIONAL_KEYS)) return false;
  if (!isSharedArrayBuffer(value.buffer)) return false;
  const shape = dimensions(value);
  if (!shape) return false;
  const byteLength = shape.pixels * 4;
  const totalBytes = value.buffer.byteLength;
  if (!isAlignedSharedSlice(value.rgba, byteLength, totalBytes)) return false;
  const ranges: StudioBg3dLtSharedBufferSlice[] = [value.rgba];

  if (hasOwn(value, "normal") && (!hasOwn(value, "depth") || !isAlignedSharedSlice(value.normal, byteLength, totalBytes))) {
    return false;
  }
  if (hasOwn(value, "depthProjection") && (!hasOwn(value, "depth") || !isStudioBg3dDepthProjection(value.depthProjection))) {
    return false;
  }
  if (hasOwn(value, "depth")) {
    if (!isAlignedSharedSlice(value.depth, byteLength, totalBytes)) return false;
    ranges.push(value.depth);
    if (validateDepthSamples) {
      const depth = new Float32Array(value.buffer, value.depth.byteOffset, shape.pixels);
      for (let i = 0; i < depth.length; i += 1) {
        const sample = depth[i];
        if (!Number.isFinite(sample) || sample < 0 || sample > 1) return false;
      }
    }
  }
  if (hasOwn(value, "normal")) ranges.push(value.normal as StudioBg3dLtSharedBufferSlice);

  const extra = [
    value.flatColor,
    value.shadow,
    value.linearDepth,
    value.linearDepthNearMeters,
    value.linearDepthFarMeters,
  ];
  if (!sixPass) {
    if (extra.some((field) => field !== undefined)) return false;
  } else {
    if (
      !isAlignedSharedSlice(value.flatColor, byteLength, totalBytes)
      || !isAlignedSharedSlice(value.shadow, byteLength, totalBytes)
      || !isAlignedSharedSlice(value.linearDepth, byteLength, totalBytes)
      || !isFiniteRange(value.linearDepthNearMeters, 0, 100_000)
      || !isFiniteRange(value.linearDepthFarMeters, 0, 100_000)
      || value.linearDepthFarMeters <= value.linearDepthNearMeters
    ) {
      return false;
    }
    ranges.push(value.flatColor, value.shadow, value.linearDepth);
    if (validateDepthSamples) {
      const linear = new Float32Array(value.buffer, value.linearDepth.byteOffset, shape.pixels);
      for (let i = 0; i < linear.length; i += 1) {
        const sample = linear[i];
        if (!Number.isFinite(sample) || sample < 0 || sample > 1) return false;
      }
    }
  }

  const expectedSlots = sixPass ? 6 : STUDIO_BG3D_LT_RENDER_WORKER_MAX_LAYERS;
  if (!Array.isArray(value.outputSlots) || value.outputSlots.length !== expectedSlots) return false;
  for (const slot of value.outputSlots) {
    if (!isAlignedSharedSlice(slot, byteLength, totalBytes)) return false;
    ranges.push(slot);
  }
  return slicesAreDisjoint(ranges);
}

function isSharedWorkerRequest(
  value: unknown,
  validateDepthSamples: boolean,
): value is StudioBg3dLtRenderWorkerSharedRequest {
  if (
    !isRecord(value)
    || !hasExactKeys(value, SHARED_REQUEST_KEYS, REQUEST_OPTIONAL_KEYS)
    || value.version !== STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION
    || value.kind !== "render-shared"
    || !isRequestId(value.requestId)
  ) {
    return false;
  }
  if (hasOwn(value, "keepAlive") && typeof value.keepAlive !== "boolean") return false;
  if (!isSettings(value.settings)) return false;
  return isSharedSlabLayout(value.shared, value.settings.sixPassLt !== undefined, validateDepthSamples);
}

/** 메인 스레드 공유 슬랩 요청 봉투 검증(깊이 샘플 전체 스캔은 워커 측에서 수행). */
export function isStudioBg3dLtRenderWorkerSharedRequestEnvelope(
  value: unknown,
): value is StudioBg3dLtRenderWorkerSharedRequest {
  try {
    return isSharedWorkerRequest(value, false);
  } catch {
    return false;
  }
}

/** 워커 측 공유 슬랩 요청 엄격 검증(정렬·비중첩 슬라이스·유한 깊이 샘플 포함). */
export function isStudioBg3dLtRenderWorkerSharedRequest(
  value: unknown,
): value is StudioBg3dLtRenderWorkerSharedRequest {
  try {
    return isSharedWorkerRequest(value, true);
  } catch {
    return false;
  }
}

function isSharedLayer(
  value: unknown,
  resultWidth: number,
  resultHeight: number,
  maxSlots: number,
): value is StudioBg3dLtRenderWorkerSharedLayer {
  if (!isRecord(value) || !hasExactKeys(value, SHARED_LAYER_KEYS, ["blendMode", "opacity", "visible"])) return false;
  if (hasOwn(value, "blendMode") && !["normal", "multiply", "screen", "soft-light"].includes(value.blendMode as string)) return false;
  if (hasOwn(value, "opacity") && !isFiniteRange(value.opacity, 0, 1)) return false;
  if (hasOwn(value, "visible") && typeof value.visible !== "boolean") return false;
  const role = value.role;
  const byteLength = resultWidth * resultHeight * 4;
  return typeof role === "string"
    && hasOwn(LAYER_ROLE_ORDER, role)
    && value.width === resultWidth
    && value.height === resultHeight
    && typeof value.slotIndex === "number"
    && Number.isSafeInteger(value.slotIndex)
    && value.slotIndex >= 0
    && value.slotIndex < maxSlots
    && typeof value.byteOffset === "number"
    && Number.isSafeInteger(value.byteOffset)
    && value.byteOffset >= 0
    && (value.byteOffset & 3) === 0
    && value.byteLength === byteLength;
}

/** 공유 슬랩 제로카피 워커 응답 검증. */
export function isStudioBg3dLtRenderWorkerSharedResponse(
  value: unknown,
): value is StudioBg3dLtRenderWorkerSharedResponse {
  try {
    if (
      !isRecord(value)
      || value.version !== STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION
      || !isRequestId(value.requestId)
    ) return false;
    if (value.kind === "error") {
      return hasExactKeys(value, ERROR_KEYS)
        && (value.code === "protocol" || value.code === "render-failed");
    }
    if (value.kind !== "result-shared" || !hasExactKeys(value, RESULT_KEYS, ["sixPassLtVersion"])) return false;
    if (hasOwn(value, "sixPassLtVersion") && value.sixPassLtVersion !== 1) return false;
    const sixPass = value.sixPassLtVersion === 1;
    const maxSlots = sixPass ? 6 : STUDIO_BG3D_LT_RENDER_WORKER_MAX_LAYERS;
    const shape = dimensions(value);
    if (!shape || !Array.isArray(value.layers) || value.layers.length > maxSlots) return false;
    if (sixPass && value.layers.length !== 6) return false;
    let previousRoleOrder = -1;
    const roles = new Set<StudioBg3dLtRasterLayerRole>();
    const usedSlots = new Set<number>();
    for (const layer of value.layers) {
      if (!isSharedLayer(layer, shape.width, shape.height, maxSlots)) return false;
      if (sixPass ? layer.blendMode === undefined || layer.opacity === undefined || layer.visible === undefined
        : layer.blendMode !== undefined || layer.opacity !== undefined || layer.visible !== undefined) return false;
      if (roles.has(layer.role) || usedSlots.has(layer.slotIndex)) return false;
      if (!sixPass && (["shadow", "depth"].includes(layer.role)
        || (layer.role === "tone" && roles.has("color")))) return false;
      const order = LAYER_ROLE_ORDER[layer.role];
      if (order <= previousRoleOrder) return false;
      roles.add(layer.role);
      usedSlots.add(layer.slotIndex);
      previousRoleOrder = order;
    }
    return true;
  } catch {
    return false;
  }
}
