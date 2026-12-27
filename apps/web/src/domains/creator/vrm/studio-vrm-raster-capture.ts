import * as THREE from "three";

import { STUDIO_BG3D_LT_RENDER_MAX_PIXELS } from "../bg3d/studio-bg3d-lt-render";
import { STUDIO_BG3D_SHOT_BATCH_MAX_DIMENSION } from "../bg3d/studio-bg3d-shot-batch-limits";
import { createStudioBg3dStraightAlphaOutputPass } from "../bg3d/studio-bg3d-straight-alpha-output-pass";

import { encodeStudioVrmPngInWorker } from "./studio-vrm-png-worker-client";
import { STUDIO_VRM_PNG_MAX_OUTPUT_BYTES, STUDIO_VRM_PNG_MAX_PIXELS } from "./studio-vrm-png-worker-protocol";

import type { StudioVrmPngWorkerSession } from "./studio-vrm-png-worker-session";
import { captureNotice } from "./studio-vrm-capture-notice-i18n";
import type { StudioBg3dLtRasterLayer } from "../bg3d/studio-bg3d-lt-render";
import type { MToonMaterial } from "@pixiv/three-vrm";

// Only the dedicated single-image Worker accepts 4K. Explicit main-thread encoding retains its
// previous 8MP budget and is never selected automatically after a Worker request fails.
const STUDIO_VRM_CAPTURE_MAIN_THREAD_MAX_PIXELS = STUDIO_BG3D_LT_RENDER_MAX_PIXELS;
// A 4096-square scene at 4x MSAA would allocate hundreds of MB of GPU attachments. Render its
// exact pixels through bounded sub-frusta instead; the LT/PSD multi-layer budget stays at 8MP.
const STUDIO_VRM_CAPTURE_TILE_EDGE = 1024;

export type StudioVrmRasterPngEncoderBackend = "worker" | "main-thread";

export interface StudioVrmRasterCaptureDimensions {
  readonly width: number;
  readonly height: number;
}

/** Optional clear intent for subject-only (alpha 0) vs opaque character inserts. */
export interface StudioVrmRasterCaptureBackground {
  /** CSS hex `#rrggbb` or CSS color accepted by THREE.Color. Defaults to black. */
  readonly color?: string;
  /** Clear alpha in [0, 1]. Defaults to 0 (transparent subject cutout). */
  readonly alpha?: number;
}

export interface StudioVrmRasterCaptureOptions {
  readonly session?: StudioVrmPngWorkerSession;
  readonly shareStartupBudget?: boolean;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  /** Selected once before encoding starts. Omission selects the product Worker backend. */
  readonly encoderBackend?: StudioVrmRasterPngEncoderBackend;
}

export interface StudioVrmCaptureProgress {
  readonly completedTiles: number;
  readonly totalTiles: number;
}

export interface StudioVrmCooperativeCaptureOptions {
  /** Full-frame crop correction, restored before every event-loop yield. */
  readonly screenOutlineScale?: number;
  readonly signal?: AbortSignal;
  /** The caller owns the frozen scene and must reject a changed model/pose/appearance. */
  readonly assertCurrent?: () => void;
  readonly onProgress?: (progress: StudioVrmCaptureProgress) => void;
  /** Synchronous per-tile scene scope. Return its undo; roll back internally if setup throws. */
  readonly prepareTile?: () => (() => void);
}

export interface StudioVrmRasterCaptureDependencies {
  readonly encodePngInWorker: (
    layers: readonly StudioBg3dLtRasterLayer[],
    options: StudioVrmRasterCaptureOptions,
  ) => Promise<Blob>;
  readonly encodePngOnMainThread: (
    rgba: Uint8ClampedArray,
    dimensions: StudioVrmRasterCaptureDimensions,
    options: StudioVrmRasterCaptureOptions,
  ) => Promise<Blob>;
  readonly blobToDataUrl: (
    blob: Blob,
    options: StudioVrmRasterCaptureOptions,
  ) => Promise<string>;
}

function abortError(message = captureNotice("canceled")): Error {
  const error = new Error(message);
  error.name = "AbortError";
  return error;
}

function timeoutError(message: string): Error {
  const error = new Error(message);
  error.name = "TimeoutError";
  return error;
}

function boundedTimeoutMs(value: number | undefined): number {
  if (!Number.isFinite(value)) return 20_000;
  return Math.max(100, Math.min(120_000, Math.floor(value ?? 0)));
}

function assertDimensions(
  dimensions: StudioVrmRasterCaptureDimensions,
): StudioVrmRasterCaptureDimensions {
  const { width, height } = dimensions;
  if (
    !Number.isSafeInteger(width) || width < 1 || width > STUDIO_BG3D_SHOT_BATCH_MAX_DIMENSION ||
    !Number.isSafeInteger(height) || height < 1 || height > STUDIO_BG3D_SHOT_BATCH_MAX_DIMENSION
  ) {
    throw new RangeError(captureNotice("sizeOutOfRange"));
  }
  const pixels = width * height;
  if (!Number.isSafeInteger(pixels) || pixels > STUDIO_VRM_PNG_MAX_PIXELS) {
    throw new RangeError(captureNotice("tooManyPixels"));
  }
  return dimensions;
}

function assertRgba(
  rgba: Uint8ClampedArray,
  dimensions: StudioVrmRasterCaptureDimensions,
): void {
  assertDimensions(dimensions);
  if (
    !(rgba instanceof Uint8ClampedArray) ||
    !(rgba.buffer instanceof ArrayBuffer) ||
    rgba.byteLength !== dimensions.width * dimensions.height * 4
  ) {
    throw new TypeError(captureNotice("pixelsInvalid"));
  }
}

/**
 * WebGL readback is bottom-up. Return a fresh, tightly packed top-down RGBA8 snapshot so the
 * caller can transfer/cancel the encoder without detaching or mutating renderer-owned storage.
 */
export function flipStudioVrmCaptureRows(
  source: Uint8Array,
  dimensions: StudioVrmRasterCaptureDimensions,
): Uint8ClampedArray {
  assertDimensions(dimensions);
  const { width, height } = dimensions;
  const rowBytes = width * 4;
  if (
    !(source instanceof Uint8Array) ||
    !(source.buffer instanceof ArrayBuffer) ||
    source.byteLength !== rowBytes * height
  ) {
    throw new TypeError(captureNotice("readbackInvalid"));
  }

  const output = new Uint8ClampedArray(source.byteLength);
  for (let outputRow = 0; outputRow < height; outputRow += 1) {
    const sourceRow = height - outputRow - 1;
    output.set(
      source.subarray(sourceRow * rowBytes, (sourceRow + 1) * rowBytes),
      outputRow * rowBytes,
    );
  }
  return output;
}

/**
 * Render into explicit targets and read only the raw pixels. PNG compression
 * happens later in a Worker. Using render targets makes capture independent of the browser's
 * default-framebuffer preservation policy, so the interactive Canvas need not opt into
 * `preserveDrawingBuffer`.
 *
 * Two passes are required for color parity with the live viewport: WebGLRenderer deliberately
 * skips material tone mapping and the output color-space transfer when a normal render target is
 * active, so a single-target readback would return linear, un-tone-mapped (and premultiplied)
 * bytes that look dark and washed out next to the preview. The MSAA scene target holds Three's
 * linear pass; the straight-alpha OutputPass then unpremultiplies and recreates the renderer's
 * active tone mapping + output color space into an RGBA8 target suitable for readback — the same
 * contract as the bg3d capture adapter.
 */
function* captureStudioVrmRgbaTiles(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  dimensions: StudioVrmRasterCaptureDimensions,
  background: StudioVrmRasterCaptureBackground = {},
  options: Pick<StudioVrmCooperativeCaptureOptions, "prepareTile" | "screenOutlineScale"> & {
    cooperative?: boolean;
    preview?: boolean;
  } = {},
): Generator<StudioVrmCaptureProgress & { readback?: Promise<unknown> }, Uint8ClampedArray | undefined, void> {
  const { cooperative, prepareTile, screenOutlineScale = 1, preview } = options;
  const { width, height } = assertDimensions(dimensions);
  const clearAlpha = typeof background.alpha === "number" && Number.isFinite(background.alpha)
    ? Math.min(1, Math.max(0, background.alpha))
    : 0;
  const clearColor = new THREE.Color(
    typeof background.color === "string" && background.color.length > 0
      ? background.color
      : 0x000000,
  );
  const tiled = cooperative || width * height > STUDIO_BG3D_LT_RENDER_MAX_PIXELS;
  const tileWidth = tiled ? Math.min(width, STUDIO_VRM_CAPTURE_TILE_EDGE) : width;
  const tileHeight = tiled ? Math.min(height, STUDIO_VRM_CAPTURE_TILE_EDGE) : height;
  const originalProjection = tiled ? camera.projectionMatrix.clone() : null;
  const originalProjectionInverse = tiled ? camera.projectionMatrixInverse.clone() : null;
  const screenOutlineFactors = new Map<MToonMaterial, number>();
  if (tiled) {
    scene.traverse((object) => {
      const source = (object as THREE.Mesh).material;
      for (const material of Array.isArray(source) ? source : source ? [source] : []) {
        const mtoon = material as MToonMaterial;
        if (mtoon.isMToonMaterial && mtoon.outlineWidthMode === "screenCoordinates" && Number.isFinite(mtoon.outlineWidthFactor)) {
          screenOutlineFactors.set(mtoon, mtoon.outlineWidthFactor);
        }
      }
    });
  }
  const cropProjection = new THREE.Matrix4();
  const sceneTarget = new THREE.WebGLRenderTarget(tileWidth, tileHeight, {
    depthBuffer: true,
    format: THREE.RGBAFormat,
    generateMipmaps: false,
    magFilter: THREE.LinearFilter,
    minFilter: THREE.LinearFilter,
    samples: Math.min(4, Math.max(0, Math.floor(renderer.capabilities.maxSamples))),
    stencilBuffer: false,
    type: THREE.UnsignedByteType,
  });
  // Intermediate working-color buffer: the straight-alpha output pass owns the one explicit
  // tone-map/sRGB transfer, so this texture must not declare an output color space of its own.
  sceneTarget.texture.colorSpace = THREE.NoColorSpace;
  const outputTarget = new THREE.WebGLRenderTarget(tileWidth, tileHeight, {
    depthBuffer: false,
    format: THREE.RGBAFormat,
    generateMipmaps: false,
    magFilter: THREE.NearestFilter,
    minFilter: THREE.NearestFilter,
    stencilBuffer: false,
    type: THREE.UnsignedByteType,
  });
  outputTarget.texture.colorSpace = THREE.NoColorSpace;
  const outputPass = createStudioBg3dStraightAlphaOutputPass();
  const bottomUp = new Uint8Array(tileWidth * tileHeight * 4);
  const output = new Uint8ClampedArray(width * height * 4);
  const totalTiles = Math.ceil(width / tileWidth) * Math.ceil(height / tileHeight);
  let completedTiles = 0;

  try {
    for (let top = 0; top < height; top += tileHeight) {
      for (let left = 0; left < width; left += tileWidth) {
        // Restore before yielding: R3F can draw another frame while the next tile is waiting.
        // Read the current renderer state per tile instead of overwriting a later frame's state.
        const previousRenderTarget = renderer.getRenderTarget();
        const previousActiveCubeFace = renderer.getActiveCubeFace();
        const previousActiveMipmapLevel = renderer.getActiveMipmapLevel();
        const previousClearColor = renderer.getClearColor(new THREE.Color()).clone();
        const previousClearAlpha = renderer.getClearAlpha();
        const previousSceneBackground = scene.background;
        let restoreTile: (() => void) | undefined;
        const w = Math.min(tileWidth, width - left);
        const h = Math.min(tileHeight, height - top);
        const pixels = bottomUp.subarray(0, w * h * 4);
        let readback: Promise<unknown> | undefined;
        try {
          restoreTile = prepareTile?.();
          sceneTarget.setSize(w, h);
          outputTarget.setSize(w, h);
          if (originalProjection) {
            // Crop the existing clip window, including perspective/orthographic zoom and lens
            // shift. Multiplying its projection preserves the exact full-frame camera aspect.
            const scaleX = width / w;
            const scaleY = height / h;
            cropProjection.set(
              scaleX, 0, 0, (width - 2 * left - w) / w,
              0, scaleY, 0, (2 * top + h - height) / h,
              0, 0, 1, 0,
              0, 0, 0, 1,
            );
            camera.projectionMatrix.multiplyMatrices(cropProjection, originalProjection);
            camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
            // MToon's screen outline divides its world extrusion by projectionMatrix[1].y.
            // Compensate the tile's vertical crop scale so the assembled full-frame line keeps
            // its original width, including the final partial tile. Material.update(0) retains
            // this public uniform value; no shader or persistent preset is replaced.
            for (const [material, factor] of screenOutlineFactors) {
              material.outlineWidthFactor = factor * scaleY * screenOutlineScale;
              material.uniformsNeedUpdate = true;
            }
          }
          renderer.setRenderTarget(sceneTarget);
          // Pass a numeric hex so adapters can distinguish capture clear from color restoration.
          renderer.setClearColor(clearColor.getHex(), clearAlpha);
          if (clearAlpha === 0) scene.background = null;
          renderer.clear(true, true, true);
          renderer.render(scene, camera);
          outputPass.render(renderer, outputTarget, sceneTarget, 0, false);
          if (preview && typeof renderer.readRenderTargetPixelsAsync === "function") {
            // 작은 미리보기는 GPU에 복사 명령만 제출하고, 화면과 카메라를 돌려준 뒤 버퍼를 읽는다.
            readback = renderer.readRenderTargetPixelsAsync(outputTarget, 0, 0, w, h, pixels);
          } else {
            renderer.readRenderTargetPixels(outputTarget, 0, 0, w, h, pixels);
          }
        } finally {
          try {
            for (const [material, factor] of screenOutlineFactors) {
              material.outlineWidthFactor = factor;
              material.uniformsNeedUpdate = true;
            }
            if (originalProjection && originalProjectionInverse) {
              camera.projectionMatrix.copy(originalProjection);
              camera.projectionMatrixInverse.copy(originalProjectionInverse);
            }
            renderer.setRenderTarget(previousRenderTarget, previousActiveCubeFace, previousActiveMipmapLevel);
            renderer.setClearColor(previousClearColor, previousClearAlpha);
            scene.background = previousSceneBackground;
          } finally {
            restoreTile?.();
          }
        }
        if (readback) yield { completedTiles, totalTiles, readback };
        // WebGL은 맨 아래 행부터 읽는다. 타일을 담은 버퍼는 다음 타일을 시작하기 전에 복사한다.
        for (let row = 0; row < h; row += 1) {
          const sourceOffset = (h - row - 1) * w * 4;
          output.set(pixels.subarray(sourceOffset, sourceOffset + w * 4), ((top + row) * width + left) * 4);
        }
        completedTiles += 1;
        yield { completedTiles, totalTiles };
      }
    }
  } finally {
    // OutputPass owns a module-shared fullscreen geometry, so dispose only its per-capture
    // material. Chain nested try/finally so a single dispose failure never leaks GPU render targets.
    try {
      outputPass.material.dispose();
    } finally {
      try {
        sceneTarget.dispose();
      } finally {
        outputTarget.dispose();
      }
    }
  }

  return output;
}

/** Synchronous compatibility boundary for short captures and semantic PSD material scopes. */
export function captureStudioVrmRgba(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  dimensions: StudioVrmRasterCaptureDimensions,
  background: StudioVrmRasterCaptureBackground = {},
): Uint8ClampedArray {
  const tiles = captureStudioVrmRgbaTiles(renderer, scene, camera, dimensions, background);
  let step = tiles.next();
  while (!step.done) step = tiles.next();
  if (!step.value) throw new Error(captureNotice("unfinished"));
  return step.value;
}

/**
 * 전신 카드 한 장만 제출한다. 첫 대기 전에 렌더러·장면 상태를 복구하고, 읽기가 끝나면
 * 성공·실패에 관계없이 전용 렌더 타깃을 해제한다. 다중 타일 원고는 별도의 취소·진행 경로를 쓴다.
 */
export async function captureStudioVrmPreviewRgba(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  dimensions: StudioVrmRasterCaptureDimensions,
  background: StudioVrmRasterCaptureBackground = {},
): Promise<Uint8ClampedArray> {
  const { width, height } = assertDimensions(dimensions);
  if (Math.max(width, height) > STUDIO_VRM_CAPTURE_TILE_EDGE) throw new RangeError("미리보기 한 장의 크기를 넘었습니다.");
  const tiles = captureStudioVrmRgbaTiles(renderer, scene, camera, dimensions, background, { preview: true });
  try {
    for (;;) {
      const next = tiles.next();
      if (next.done) {
        if (!next.value) throw new Error(captureNotice("unfinished"));
        return next.value;
      }
      if (next.value.readback) await next.value.readback;
    }
  } finally {
    tiles.return(undefined);
  }
}

function yieldStudioVrmCapture(signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = () => {
      signal?.removeEventListener("abort", cancel);
      resolve();
    };
    const timer = setTimeout(finish, 0);
    const cancel = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      reject(abortError());
    };
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) cancel();
  });
}

/**
 * Cooperative PNG capture. Each render/readback remains synchronous, but is at most 1024²;
 * actual tasks between tiles let input, progress and cancellation run. No asynchronous GPU
 * job survives cancellation. Temporary camera/material/renderer state is restored before
 * every yield. The caller must hold the scene capture lease until this promise settles.
 * Semantic material changes must use prepareTile, which is undone before progress and every
 * yield. Never keep a temporary material scope open across this promise.
 */
export async function captureStudioVrmRgbaCooperatively(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  dimensions: StudioVrmRasterCaptureDimensions,
  background: StudioVrmRasterCaptureBackground = {},
  options: StudioVrmCooperativeCaptureOptions = {},
): Promise<Uint8ClampedArray> {
  assertDimensions(dimensions);
  const outlineScale = options.screenOutlineScale ?? 1;
  if (!Number.isFinite(outlineScale) || outlineScale <= 0 || outlineScale > 100) {
    throw new RangeError(captureNotice("lineScaleInvalid"));
  }
  const assertCurrent = () => {
    if (options.signal?.aborted) throw abortError();
    options.assertCurrent?.();
    if (renderer.getContext?.().isContextLost()) {
      throw new Error(captureNotice("viewLost"));
    }
  };
  assertCurrent();
  await yieldStudioVrmCapture(options.signal);
  const tiles = captureStudioVrmRgbaTiles(renderer, scene, camera, dimensions, background, {
    cooperative: true, prepareTile: options.prepareTile, screenOutlineScale: outlineScale,
  });
  try {
    for (;;) {
      assertCurrent();
      const step = tiles.next();
      assertCurrent();
      if (step.done) {
        if (!step.value) throw new Error(captureNotice("unfinished"));
        return step.value;
      }
      options.onProgress?.(step.value);
      if (step.value.completedTiles < step.value.totalTiles) await yieldStudioVrmCapture(options.signal);
    }
  } finally {
    tiles.return(undefined);
  }
}

async function validatePngBlob(
  png: Blob,
  dimensions: StudioVrmRasterCaptureDimensions,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) throw abortError();
  if (
    png.type !== "image/png" || png.size < 24 ||
    png.size > STUDIO_VRM_PNG_MAX_OUTPUT_BYTES
  ) {
    throw new TypeError(captureNotice("pngInvalid"));
  }
  const header = new Uint8Array(await png.slice(0, 24).arrayBuffer());
  if (signal?.aborted) throw abortError();
  const signature = [137, 80, 78, 71, 13, 10, 26, 10] as const;
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (
    !signature.every((value, index) => header[index] === value) ||
    view.getUint32(8, false) !== 13 ||
    header[12] !== 0x49 || header[13] !== 0x48 ||
    header[14] !== 0x44 || header[15] !== 0x52 ||
    view.getUint32(16, false) !== dimensions.width ||
    view.getUint32(20, false) !== dimensions.height
  ) {
    throw new TypeError(captureNotice("pngSizeMismatch"));
  }
}

/** Explicit main-thread PNG backend. Callers must select it before encoding starts. */
export async function encodeStudioVrmCapturePngOnMainThread(
  rgba: Uint8ClampedArray,
  dimensions: StudioVrmRasterCaptureDimensions,
  options: StudioVrmRasterCaptureOptions = {},
): Promise<Blob> {
  assertRgba(rgba, dimensions);
  if (options.signal?.aborted) throw abortError();
  if (dimensions.width * dimensions.height > STUDIO_VRM_CAPTURE_MAIN_THREAD_MAX_PIXELS) {
    throw new RangeError(captureNotice("encoderTooManyPixels"));
  }
  if (typeof document === "undefined") {
    throw new Error(captureNotice("encoderUnavailable"));
  }

  const canvas = document.createElement("canvas");
  canvas.width = dimensions.width;
  canvas.height = dimensions.height;
  const context = canvas.getContext("2d");
  if (!context || typeof canvas.toBlob !== "function") {
    canvas.width = 1;
    canvas.height = 1;
    throw new Error(captureNotice("encoderUnready"));
  }

  try {
    const imageData = context.createImageData(dimensions.width, dimensions.height);
    imageData.data.set(rgba);
    context.putImageData(imageData, 0, 0);
    const png = await new Promise<Blob>((resolve, reject) => {
      let settled = false;
      const timeoutMs = boundedTimeoutMs(options.timeoutMs);
      const finish = (callback: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        options.signal?.removeEventListener("abort", handleAbort);
        callback();
      };
      const handleAbort = () => finish(() => reject(abortError()));
      const timeoutId = setTimeout(() => finish(() => reject(
        timeoutError(captureNotice("encoderTimeout")),
      )), timeoutMs);
      options.signal?.addEventListener("abort", handleAbort, { once: true });
      canvas.toBlob((result) => {
        if (options.signal?.aborted) finish(() => reject(abortError()));
        else if (result) finish(() => resolve(result));
        else finish(() => reject(new Error(captureNotice("encoderFailed"))));
      }, "image/png");
    });
    await validatePngBlob(png, dimensions, options.signal);
    return png;
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}

export function readStudioVrmPngBlobAsDataUrl(
  png: Blob,
  options: StudioVrmRasterCaptureOptions = {},
): Promise<string> {
  const { signal } = options;
  if (signal?.aborted) return Promise.reject(abortError());
  if (
    png.type !== "image/png" || png.size < 24 ||
    png.size > STUDIO_VRM_PNG_MAX_OUTPUT_BYTES
  ) {
    return Promise.reject(new TypeError(captureNotice("pngInvalid")));
  }
  if (typeof FileReader !== "function") {
    return Promise.reject(new Error(captureNotice("serializeUnsupported")));
  }

  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    let settled = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const cleanup = () => {
      if (timeoutId !== null) clearTimeout(timeoutId);
      signal?.removeEventListener("abort", handleAbort);
      reader.onload = null;
      reader.onerror = null;
      reader.onabort = null;
    };
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback();
    };
    const abortReader = () => {
      try {
        reader.abort();
      } catch {
        // Some host shims throw after the read has already completed.
      }
    };
    const handleAbort = () => finish(() => {
      abortReader();
      reject(abortError());
    });
    const handleTimeout = () => finish(() => {
      abortReader();
      reject(timeoutError(captureNotice("serializeTimeout")));
    });
    reader.onload = () => {
      const value = reader.result;
      if (typeof value !== "string" || !value.startsWith("data:image/png;base64,")) {
        finish(() => reject(new TypeError(captureNotice("dataUrlInvalid"))));
        return;
      }
      finish(() => resolve(value));
    };
    reader.onerror = () => finish(() => reject(new Error(captureNotice("serializeFailed"))));
    reader.onabort = () => finish(() => reject(abortError()));
    signal?.addEventListener("abort", handleAbort, { once: true });
    if (signal?.aborted) handleAbort();
    else {
      timeoutId = setTimeout(handleTimeout, boundedTimeoutMs(options.timeoutMs));
      reader.readAsDataURL(png);
    }
  });
}

const DEFAULT_DEPENDENCIES: StudioVrmRasterCaptureDependencies = {
  encodePngInWorker: encodeStudioVrmPngInWorker,
  encodePngOnMainThread: encodeStudioVrmCapturePngOnMainThread,
  blobToDataUrl: readStudioVrmPngBlobAsDataUrl,
};

/**
 * Encode a top-down RGBA snapshot off-main and retain the verified PNG Blob. Surface-paint
 * persistence uses this boundary so compressed bytes can be hashed and stored without first
 * inflating them into a data URL.
 * The backend is selected once before execution. Worker failures are terminal and never rerun on
 * the main thread. Product callers omit `encoderBackend`, selecting Worker.
 */
export async function encodeStudioVrmCapturePngBlob(
  rgba: Uint8ClampedArray,
  dimensions: StudioVrmRasterCaptureDimensions,
  options: StudioVrmRasterCaptureOptions = {},
  dependencies: StudioVrmRasterCaptureDependencies = DEFAULT_DEPENDENCIES,
): Promise<Blob> {
  assertRgba(rgba, dimensions);
  if (options.signal?.aborted) throw abortError();
  const layer: StudioBg3dLtRasterLayer = {
    role: "color",
    width: dimensions.width,
    height: dimensions.height,
    data: rgba,
  };
  const encoderBackend = options.encoderBackend ?? "worker";
  if (encoderBackend !== "worker" && encoderBackend !== "main-thread") {
    throw new TypeError(captureNotice("backendInvalid"));
  }
  const png = encoderBackend === "main-thread"
    ? await dependencies.encodePngOnMainThread(rgba, dimensions, options)
    : await dependencies.encodePngInWorker([layer], options);
  await validatePngBlob(png, dimensions, options.signal);
  return png;
}

/** Encode off-main, then serialize only the already-compressed and verified PNG Blob. */
export async function encodeStudioVrmCapturePngDataUrl(
  rgba: Uint8ClampedArray,
  dimensions: StudioVrmRasterCaptureDimensions,
  options: StudioVrmRasterCaptureOptions = {},
  dependencies: StudioVrmRasterCaptureDependencies = DEFAULT_DEPENDENCIES,
): Promise<string> {
  const png = await encodeStudioVrmCapturePngBlob(
    rgba,
    dimensions,
    options,
    dependencies,
  );
  return dependencies.blobToDataUrl(png, options);
}
