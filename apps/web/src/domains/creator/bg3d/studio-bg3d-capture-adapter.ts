import { isStudioBg3dDepthProjection, type StudioBg3dDepthProjection } from "./studio-bg3d-depth-projection";
import type { StudioBg3dTiledCaptureSession } from "./studio-bg3d-tiled-session";
/**
 * Renderer-neutral asynchronous capture boundary for Studio's 3D line-and-tone pipeline.
 *
 * Engine adapters own rendering and GPU/DOM readback. This module owns the bounded request/result
 * contract so WebGL and a future WebGPU adapter must produce the same top-down RGBA/depth raster.
 */

import { assertStudioBg3dCaptureBudget } from "./studio-bg3d-capture-budget";
import { acquireStudioBg3dCaptureEnvironmentForAdapter } from "./studio-bg3d-capture-environment-adapter";
import { attachStudioBg3dCaptureEnvironmentReceipt, type StudioBg3dCaptureEnvironmentReceipt } from "./studio-bg3d-capture-environment-receipt";

export type StudioBg3dCaptureEngineId =
  | "three"
  | "babylon"
  | "playcanvas"
  | "filament"
  | "cesium";
export type StudioBg3dCaptureGraphicsApi = "webgl2" | "webgpu";
export type StudioBg3dCaptureBackend =
  | "three-webgl"
  | "three-webgpu"
  | "babylon-webgl"
  | "babylon-webgpu"
  | "playcanvas-webgl"
  | "playcanvas-webgpu"
  | "filament-webgl"
  | "filament-webgpu"
  | "cesium-webgl"
  | "cesium-webgpu";

/**
 * Portable capture semantics used by batch-plan identity and engine conformance tests.
 * Increment the profile when color transfer, alpha ownership, depth meaning, or row order changes.
 */
export const STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1 =
  "studio-rgba8-straight-srgb-topdown-depth-f32-v1";
/** App-owned revision; bump when adapter orchestration/shaders/readback change independently. */
export const STUDIO_BG3D_THREE_WEBGL_CAPTURE_IMPLEMENTATION_V1 =
  "studio-three-webgl-capture-adapter-v1";

/** Optional additive surface-normal output; RGB encodes view-space normals, alpha is coverage. */
export const STUDIO_BG3D_CAPTURE_NORMAL_PROFILE_V1 = "studio-view-normal-rgba8-topdown-v1";
/** 조명 없는 밑색, 실제 그림자 가림률, 선형 카메라 깊이를 함께 캡처한다. */
export const STUDIO_BG3D_CAPTURE_SIX_PASS_PROFILE_V1 = "studio-albedo-shadow-rgba8-depth-linear-v1";

export interface StudioBg3dCaptureSize {
  readonly width: number;
  readonly height: number;
}

export interface StudioBg3dCaptureRequest extends StudioBg3dCaptureSize {
  readonly background: {
    readonly color: string;
    readonly alpha: number;
  };
  readonly includeDepth: boolean;
  /** Requires depth and an adapter with the normalProfile capability. */
  readonly includeNormals?: boolean;
  readonly includeSixPass?: boolean;
  readonly measureFrozenCast?: boolean;
  /** 원고 삽입 시 번들 배우의 색상 패스에만 적용한다. */
  readonly manuscriptCastInk?: boolean;
}

export interface StudioBg3dCapturedRaster extends StudioBg3dCaptureSize {
  readonly depthProjection?: StudioBg3dDepthProjection;
  /** Fresh, tightly packed, top-down, non-premultiplied RGBA bytes. */
  readonly rgba: Uint8Array | Uint8ClampedArray;
  /** 화면 효과를 적용하기 전 표시 색. LT 추출에는 이 원본을 우선하며 beauty와 alpha가 같다. */
  readonly unprocessedRgba?: Uint8Array | Uint8ClampedArray;
  /** Fresh top-down normalized depth samples. Required when includeDepth is true. */
  readonly depth?: Float32Array;
  /** View-space interpolated vertex normals, [-1,1] mapped to RGB8; alpha=0 means no surface. */
  readonly normalRgba?: Uint8Array | Uint8ClampedArray;
  /** 조명·그림자가 곱해지지 않은 sRGB 밑색. */
  readonly flatColorRgba?: Uint8Array | Uint8ClampedArray;
  /** 검정 RGB, alpha=실제 광원 shadow map의 가림률. */
  readonly shadowRgba?: Uint8Array | Uint8ClampedArray;
  /** near/far 사이의 선형 거리. 기존 depth의 장치 깊이 의미는 유지한다. */
  readonly frozenCastPixels?: readonly import("./studio-bg3d-six-pass-cast").StudioBg3dSixPassActorPixels[];
  readonly linearDepth?: Float32Array;
  readonly linearDepthNearMeters?: number;
  readonly linearDepthFarMeters?: number;
}

export type StudioBg3dBandProgress = (completed: number, total: number) => void;

export interface StudioBg3dCaptureAdapter {
  readonly backend: StudioBg3dCaptureBackend;
  readonly engineId: StudioBg3dCaptureEngineId;
  readonly engineVersion: string;
  readonly implementationRevision: string;
  readonly graphicsApi: StudioBg3dCaptureGraphicsApi;
  readonly profileId: typeof STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1;
  readonly normalProfile?: typeof STUDIO_BG3D_CAPTURE_NORMAL_PROFILE_V1;
  readonly sixPassProfile?: typeof STUDIO_BG3D_CAPTURE_SIX_PASS_PROFILE_V1;
  /** Explicit same-renderer tile capability; session freezes the current projection. */
  createTiledCapture?(): StudioBg3dTiledCaptureSession;
  /** 큰 원고를 소프트웨어로 그릴 때만 사용한다. 각 구간 사이에 취소 상태를 확인한다. */
  captureSoftwareManuscript?(
    request: StudioBg3dCaptureRequest, checkpoint: () => void, report?: StudioBg3dBandProgress,
  ): Promise<StudioBg3dCapturedRaster>;
  getSourceSize(): StudioBg3dCaptureSize;
  capture(request: StudioBg3dCaptureRequest): Promise<StudioBg3dCapturedRaster>;
  /** Release cached capture resources; active GPU work retains its lease until settlement. */
  dispose?(): void;
}

export interface StudioBg3dCaptureOperationOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  /** 환경 준비와 별도로 GPU 출력에 적용할 상한이다. */
  readonly rasterTimeoutMs?: number;
  /** 캡처 host가 동결한 정본 요청을 실제 적용 세대와 대조한다. */
  readonly expectedEnvironmentFingerprint?: string;
  /** 환경 준비가 끝난 직후, 첫 렌더 제출과 같은 호출 스택에서 구도를 확인한다. */
  readonly beforeSubmit?: (environment: StudioBg3dCaptureEnvironmentReceipt | undefined) => void;
}

export interface AcquireStudioBg3dCaptureAdapterAfterViewTransitionInput {
  /** Reads the adapter owned by the View that is current after React commits the transition. */
  readonly readAdapter: () => StudioBg3dCaptureAdapter | null;
  /** Returns false when the editor session closed while the transition was settling. */
  readonly isActive: () => boolean;
  /** One browser paint boundary; two are required for R3F View teardown and passive effects. */
  readonly waitForPaintFrame: () => Promise<void>;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/iu;
function frozenBackendIdentity(
  engineId: StudioBg3dCaptureEngineId,
  graphicsApi: StudioBg3dCaptureGraphicsApi,
): readonly [StudioBg3dCaptureEngineId, StudioBg3dCaptureGraphicsApi] {
  return Object.freeze([engineId, graphicsApi]);
}

const BACKEND_IDENTITY = new Map<StudioBg3dCaptureBackend, readonly [
  StudioBg3dCaptureEngineId,
  StudioBg3dCaptureGraphicsApi,
]>([
  ["three-webgl", frozenBackendIdentity("three", "webgl2")],
  ["three-webgpu", frozenBackendIdentity("three", "webgpu")],
  ["babylon-webgl", frozenBackendIdentity("babylon", "webgl2")],
  ["babylon-webgpu", frozenBackendIdentity("babylon", "webgpu")],
  ["playcanvas-webgl", frozenBackendIdentity("playcanvas", "webgl2")],
  ["playcanvas-webgpu", frozenBackendIdentity("playcanvas", "webgpu")],
  ["filament-webgl", frozenBackendIdentity("filament", "webgl2")],
  ["filament-webgpu", frozenBackendIdentity("filament", "webgpu")],
  ["cesium-webgl", frozenBackendIdentity("cesium", "webgl2")],
  ["cesium-webgpu", frozenBackendIdentity("cesium", "webgpu")],
]);
const PROFILE_SET = new Set([STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1]);
const IDENTITY_PATTERN = /^[a-z0-9][a-z0-9._-]{0,159}$/u;
const CAPTURE_ADAPTER_STABLE_SAMPLES = 3;
const CAPTURE_ADAPTER_MAX_SETTLE_SAMPLES = 12;

export function getStudioBg3dCaptureBackendIdentity(
  backend: StudioBg3dCaptureBackend,
): readonly [StudioBg3dCaptureEngineId, StudioBg3dCaptureGraphicsApi] | null {
  return BACKEND_IDENTITY.get(backend) ?? null;
}

function captureOperationError(name: "AbortError" | "TimeoutError"): Error {
  const error = new Error(
    name === "AbortError" ? "3D 캡처를 취소했어요." : "3D 캡처 제한 시간이 초과됐어요.",
  );
  error.name = name;
  return error;
}

function throwIfCaptureOperationAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw captureOperationError("AbortError");
}

/** Stops waiting on a paint/GPU/encoding phase so the editor can always release its capture lease. */
export function waitForStudioBg3dCapturePhase<Value>(
  phase: PromiseLike<Value>,
  options: StudioBg3dCaptureOperationOptions = {},
): Promise<Value> {
  if (options.signal?.aborted) return Promise.reject(captureOperationError("AbortError"));
  const timeoutMs = options.timeoutMs === undefined
    ? null
    : Math.max(250, Math.min(120_000, Math.floor(options.timeoutMs)));
  return new Promise<Value>((resolve, reject) => {
    let settled = false;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    const cleanup = () => {
      if (timeout !== null) clearTimeout(timeout);
      options.signal?.removeEventListener("abort", abort);
    };
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback();
    };
    const abort = () => finish(() => reject(captureOperationError("AbortError")));
    options.signal?.addEventListener("abort", abort, { once: true });
    if (timeoutMs !== null) {
      timeout = setTimeout(
        () => finish(() => reject(captureOperationError("TimeoutError"))),
        timeoutMs,
      );
    }
    void Promise.resolve(phase).then(
      (value) => finish(() => resolve(value)),
      (error: unknown) => finish(() => reject(error)),
    );
  });
}

function assertSize(size: unknown, label: string, enforcePixelBudget: boolean): asserts size is StudioBg3dCaptureSize {
  if (!size || typeof size !== "object") throw new TypeError(`${label} must be an object.`);
  const { width, height } = size as Partial<StudioBg3dCaptureSize>;
  if (!Number.isSafeInteger(width) || (width ?? 0) < 1) {
    throw new RangeError(`${label} width must be a positive safe integer.`);
  }
  if (!Number.isSafeInteger(height) || (height ?? 0) < 1) {
    throw new RangeError(`${label} height must be a positive safe integer.`);
  }
  const pixels = width! * height!;
  if (!Number.isSafeInteger(pixels)) throw new RangeError(`${label} pixel count is unsafe.`);
  if (enforcePixelBudget) assertStudioBg3dCaptureBudget({ width: width!, height: height!, includeDepth: false });
}

function assertAdapter(adapter: unknown): asserts adapter is StudioBg3dCaptureAdapter {
  if (!adapter || typeof adapter !== "object") {
    throw new TypeError("3D capture adapter must be an object.");
  }
  const candidate = adapter as Partial<StudioBg3dCaptureAdapter>;
  const expectedIdentity = BACKEND_IDENTITY.get(candidate.backend as StudioBg3dCaptureBackend);
  if (!expectedIdentity) {
    throw new TypeError("3D capture adapter backend is unsupported.");
  }
  if (candidate.engineId !== expectedIdentity[0] || candidate.graphicsApi !== expectedIdentity[1] ||
    typeof candidate.engineVersion !== "string" ||
    !IDENTITY_PATTERN.test(candidate.engineVersion) ||
    typeof candidate.implementationRevision !== "string" ||
    !IDENTITY_PATTERN.test(candidate.implementationRevision)) {
    throw new TypeError("3D capture adapter engine identity is unsupported or inconsistent.");
  }
  if (!PROFILE_SET.has(candidate.profileId as typeof STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1)) {
    throw new TypeError("3D capture adapter profile is unsupported.");
  }
  if (typeof candidate.getSourceSize !== "function" || typeof candidate.capture !== "function") {
    throw new TypeError("3D capture adapter methods are unavailable.");
  }
}

/**
 * A quad-to-single capture transition replaces every R3F View and therefore its capture adapter.
 * Never retain the pre-transition adapter: wait for the replacement View to commit, then require
 * the same adapter and framebuffer dimensions across consecutive paints. ResizeObserver and R3F's
 * renderer resize can trail the React commit by more than two frames on a first lazy mount.
 */
export async function acquireStudioBg3dCaptureAdapterAfterViewTransition(
  input: AcquireStudioBg3dCaptureAdapterAfterViewTransitionInput
): Promise<StudioBg3dCaptureAdapter | null> {
  if (
    !input ||
    typeof input !== "object" ||
    typeof input.readAdapter !== "function" ||
    typeof input.isActive !== "function" ||
    typeof input.waitForPaintFrame !== "function"
  ) {
    throw new TypeError("3D capture View transition callbacks are required.");
  }
  throwIfCaptureOperationAborted(input.signal);
  await waitForStudioBg3dCapturePhase(input.waitForPaintFrame(), input);
  throwIfCaptureOperationAborted(input.signal);
  await waitForStudioBg3dCapturePhase(input.waitForPaintFrame(), input);
  let previousAdapter: StudioBg3dCaptureAdapter | null = null;
  let previousSize: StudioBg3dCaptureSize | null = null;
  let stableSamples = 0;
  for (let sample = 0; sample < CAPTURE_ADAPTER_MAX_SETTLE_SAMPLES; sample += 1) {
    throwIfCaptureOperationAborted(input.signal);
    if (!input.isActive()) return null;
    const adapter = input.readAdapter();
    if (adapter) {
      assertAdapter(adapter);
      const size = adapter.getSourceSize();
      assertSize(size, "3D capture source", false);
      if (
        adapter === previousAdapter &&
        previousSize?.width === size.width &&
        previousSize.height === size.height
      ) {
        stableSamples += 1;
      } else {
        previousAdapter = adapter;
        previousSize = { width: size.width, height: size.height };
        stableSamples = 1;
      }
      if (stableSamples >= CAPTURE_ADAPTER_STABLE_SAMPLES) return adapter;
    } else {
      previousAdapter = null;
      previousSize = null;
      stableSamples = 0;
    }
    if (sample + 1 < CAPTURE_ADAPTER_MAX_SETTLE_SAMPLES) {
      await waitForStudioBg3dCapturePhase(input.waitForPaintFrame(), input);
    }
  }
  return null;
}

export function assertStudioBg3dCaptureRequest(request: unknown): asserts request is StudioBg3dCaptureRequest {
  assertSize(request, "3D capture request", true);
  const candidate = request as Partial<StudioBg3dCaptureRequest>;
  if (typeof candidate.includeDepth !== "boolean") {
    throw new TypeError("3D capture includeDepth must be a boolean.");
  }
  if (candidate.includeNormals !== undefined && typeof candidate.includeNormals !== "boolean") {
    throw new TypeError("3D capture includeNormals must be a boolean.");
  }
  if (candidate.includeNormals && !candidate.includeDepth) {
    throw new TypeError("3D surface normals require the matching depth raster.");
  }
  if (candidate.includeSixPass !== undefined && typeof candidate.includeSixPass !== "boolean") {
    throw new TypeError("3D capture includeSixPass must be a boolean.");
  }
  if (candidate.measureFrozenCast !== undefined && (typeof candidate.measureFrozenCast !== "boolean" || !candidate.includeSixPass)) {
    throw new TypeError("고정 배우 픽셀은 6패스 캡처에서만 확인할 수 있어요.");
  }
  if (candidate.manuscriptCastInk !== undefined && typeof candidate.manuscriptCastInk !== "boolean") {
    throw new TypeError("원고 캐릭터 외곽선 설정은 불리언이어야 해요.");
  }
  if (candidate.includeSixPass && !candidate.includeDepth) {
    throw new TypeError("6패스 LT에는 일치하는 깊이 캡처가 필요해요.");
  }
  assertStudioBg3dCaptureBudget({ width: request.width, height: request.height,
    includeDepth: candidate.includeDepth, includeNormals: candidate.includeNormals,
    includeSixPass: candidate.includeSixPass });
  if (!candidate.background || typeof candidate.background !== "object") {
    throw new TypeError("3D capture background must be an object.");
  }
  if (typeof candidate.background.color !== "string" || !HEX_COLOR_PATTERN.test(candidate.background.color)) {
    throw new TypeError("3D capture background color must be a six-digit hex color.");
  }
  if (
    typeof candidate.background.alpha !== "number" ||
    !Number.isFinite(candidate.background.alpha) ||
    candidate.background.alpha < 0 ||
    candidate.background.alpha > 1
  ) {
    throw new RangeError("3D capture background alpha must be in [0, 1].");
  }
}

function assertCapturedRaster(
  raster: unknown,
  request: StudioBg3dCaptureRequest
): asserts raster is StudioBg3dCapturedRaster {
  assertSize(raster, "3D captured raster", true);
  const candidate = raster as Partial<StudioBg3dCapturedRaster>;
  if (candidate.width !== request.width || candidate.height !== request.height) {
    throw new RangeError("3D captured raster dimensions must match the request.");
  }
  if (!(candidate.rgba instanceof Uint8Array || candidate.rgba instanceof Uint8ClampedArray)) {
    throw new TypeError("3D captured raster RGBA must be an 8-bit typed array.");
  }
  const pixels = request.width * request.height;
  if (candidate.rgba.length !== pixels * 4) {
    throw new RangeError("3D captured raster RGBA length must equal width * height * 4.");
  }
  if (candidate.unprocessedRgba !== undefined && (!(candidate.unprocessedRgba instanceof Uint8Array || candidate.unprocessedRgba instanceof Uint8ClampedArray)
    || candidate.unprocessedRgba.length !== pixels * 4)) throw new TypeError("화면 효과 전 원본 RGBA의 길이 또는 형식이 올바르지 않아요.");
  if (candidate.unprocessedRgba) for (let index = 3; index < pixels * 4; index += 4) {
    if (candidate.unprocessedRgba[index] !== candidate.rgba[index]) throw new TypeError("화면 효과가 원본 alpha를 바꿔 캡처를 사용하지 않았어요.");
  }
  if (request.includeDepth && !(candidate.depth instanceof Float32Array)) {
    throw new TypeError("3D captured raster depth is required when requested.");
  }
  if (!request.includeDepth && candidate.depth !== undefined) {
    throw new TypeError("3D captured raster returned unrequested depth.");
  }
  if (request.includeNormals) {
    if (!(candidate.normalRgba instanceof Uint8Array || candidate.normalRgba instanceof Uint8ClampedArray)
      || candidate.normalRgba.length !== pixels * 4) {
      throw new TypeError("3D capture must return the requested packed normal raster.");
    }
  } else if (candidate.normalRgba !== undefined) {
    throw new TypeError("3D capture returned unrequested surface normals.");
  }
  if (candidate.depthProjection !== undefined && (!candidate.depth || !isStudioBg3dDepthProjection(candidate.depthProjection))) {
    throw new TypeError("3D capture returned invalid depth projection metadata.");
  }
  if (candidate.depth) {
    if (candidate.depth.length !== pixels) {
      throw new RangeError("3D captured raster depth length must equal width * height.");
    }
    for (const value of candidate.depth) {
      if (!Number.isFinite(value) || value < 0 || value > 1) {
        throw new RangeError("3D captured raster depth values must be finite and normalized.");
      }
    }
  }
  const cast = candidate.frozenCastPixels;
  if (request.measureFrozenCast ? !Array.isArray(cast) || cast.length > 12 || cast.some(actor => !actor
    || typeof actor.elementId !== "string" || typeof actor.sourceHash !== "string" || typeof actor.placementHash !== "string"
    || !Number.isSafeInteger(actor.pixels) || actor.pixels < 0 || actor.pixels > pixels) : cast !== undefined) {
    throw new TypeError("고정 배우의 픽셀 수를 확인할 수 없어요.");
  }
  const sixPassArrays = [candidate.flatColorRgba, candidate.shadowRgba];
  if (request.includeSixPass) {
    if (sixPassArrays.some((value) => !(value instanceof Uint8Array || value instanceof Uint8ClampedArray)
      || value.length !== pixels * 4)) throw new TypeError("6패스 밑색·그림자 캡처가 필요해요.");
    if (!(candidate.linearDepth instanceof Float32Array) || candidate.linearDepth.length !== pixels
      || candidate.linearDepth.some((value) => !Number.isFinite(value) || value < 0 || value > 1)
      || typeof candidate.linearDepthNearMeters !== "number" || !Number.isFinite(candidate.linearDepthNearMeters)
      || candidate.linearDepthNearMeters < 0 || typeof candidate.linearDepthFarMeters !== "number"
      || !Number.isFinite(candidate.linearDepthFarMeters) || candidate.linearDepthFarMeters <= candidate.linearDepthNearMeters) {
      throw new TypeError("6패스 선형 깊이와 카메라 near/far가 필요해요.");
    }
  } else if (sixPassArrays.some((value) => value !== undefined) || candidate.linearDepth !== undefined
    || candidate.linearDepthNearMeters !== undefined || candidate.linearDepthFarMeters !== undefined) {
    throw new TypeError("요청하지 않은 6패스 캡처가 반환됐어요.");
  }
}

export function getStudioBg3dCaptureSourceSize(adapter: StudioBg3dCaptureAdapter): StudioBg3dCaptureSize {
  assertAdapter(adapter);
  const size = adapter.getSourceSize();
  assertSize(size, "3D capture source", false);
  return Object.freeze({ width: size.width, height: size.height });
}

export async function captureStudioBg3dRaster(
  adapter: StudioBg3dCaptureAdapter,
  request: StudioBg3dCaptureRequest,
  options: StudioBg3dCaptureOperationOptions = {},
): Promise<StudioBg3dCapturedRaster> {
  assertAdapter(adapter);
  assertStudioBg3dCaptureRequest(request);
  if (request.includeNormals && adapter.normalProfile !== STUDIO_BG3D_CAPTURE_NORMAL_PROFILE_V1) {
    throw new TypeError("3D capture adapter does not support the requested normal profile.");
  }
  if (request.includeSixPass && adapter.sixPassProfile !== STUDIO_BG3D_CAPTURE_SIX_PASS_PROFILE_V1) {
    throw new TypeError("현재 렌더 엔진은 6패스 LT 캡처를 지원하지 않아요. Three WebGL2를 선택해 주세요.");
  }
  const requestSnapshot = Object.freeze({
    width: request.width,
    height: request.height,
    includeDepth: request.includeDepth,
    ...(request.includeNormals !== undefined ? { includeNormals: request.includeNormals } : {}),
    ...(request.includeSixPass !== undefined ? { includeSixPass: request.includeSixPass } : {}),
    ...(request.measureFrozenCast ? { measureFrozenCast: true } : {}),
    ...(request.manuscriptCastInk && !request.includeSixPass ? { manuscriptCastInk: true } : {}),
    background: Object.freeze({ ...request.background }),
  });
  throwIfCaptureOperationAborted(options.signal);
  const environmentReady = acquireStudioBg3dCaptureEnvironmentForAdapter(adapter, options);
  const environmentReceipt = environmentReady ? await environmentReady : undefined;
  throwIfCaptureOperationAborted(options.signal);
  environmentReceipt?.assertCurrent(options.expectedEnvironmentFingerprint);
  options.beforeSubmit?.(environmentReceipt);
  const captured = await waitForStudioBg3dCapturePhase(
    adapter.capture(requestSnapshot),
    options.rasterTimeoutMs === undefined ? options : { ...options, timeoutMs: options.rasterTimeoutMs },
  );
  assertCapturedRaster(captured, requestSnapshot);
  environmentReceipt?.assertCurrent(options.expectedEnvironmentFingerprint);

  // WebGPU mapped buffers and renderer pools may be recycled after the adapter Promise settles.
  // Own both arrays at this boundary so later engine work cannot mutate LT input behind Studio.
  const owned = Object.freeze({
    width: captured.width,
    height: captured.height,
    rgba: new Uint8ClampedArray(captured.rgba),
    ...(captured.unprocessedRgba ? { unprocessedRgba: new Uint8ClampedArray(captured.unprocessedRgba) } : {}),
    ...(captured.depth ? { depth: new Float32Array(captured.depth) } : {}),
    ...(captured.depthProjection ? { depthProjection: Object.freeze({ ...captured.depthProjection }) } : {}),
    ...(captured.normalRgba ? { normalRgba: new Uint8ClampedArray(captured.normalRgba) } : {}),
    ...(captured.frozenCastPixels ? { frozenCastPixels: Object.freeze(captured.frozenCastPixels.map(actor => Object.freeze({ ...actor }))) } : {}),
    ...(captured.flatColorRgba ? { flatColorRgba: new Uint8ClampedArray(captured.flatColorRgba) } : {}),
    ...(captured.shadowRgba ? { shadowRgba: new Uint8ClampedArray(captured.shadowRgba) } : {}),
    ...(captured.linearDepth ? { linearDepth: new Float32Array(captured.linearDepth),
      linearDepthNearMeters: captured.linearDepthNearMeters,
      linearDepthFarMeters: captured.linearDepthFarMeters } : {}),
  });
  if (environmentReceipt) attachStudioBg3dCaptureEnvironmentReceipt(owned, environmentReceipt);
  return owned;
}
