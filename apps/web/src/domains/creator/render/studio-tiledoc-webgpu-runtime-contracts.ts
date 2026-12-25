import type {
  StudioTileDocWebGpuBridge,
  StudioTileDocWebGpuBridgeStats,
  StudioTileDocWebGpuPresentResult,
} from "./studio-tiledoc-webgpu-bridge";
import type {
  StudioTileDocWebGpuCompositeConsumer,
  StudioTileDocWebGpuCompositeConsumerOptions,
  StudioTileDocWebGpuCompositeConsumerStats,
  StudioTileDocWebGpuValidationReadback,
} from "./studio-tiledoc-webgpu-composite-consumer";
import type { StudioTileDocCompositeLayer } from "./studio-tiledoc-composite-plan";
import type { StudioTileDocRect } from "./studio-tiledoc-geometry";
import type { StudioTiledDocumentStore } from "./studio-tiledoc-store";

export const STUDIO_TILEDOC_WEBGPU_RUNTIME_MAX_DPR = 8;
export const STUDIO_TILEDOC_WEBGPU_RUNTIME_MAX_BACKING_DIMENSION = 16_384;
export const STUDIO_TILEDOC_WEBGPU_RUNTIME_MAX_BACKING_PIXELS = 64 * 1_024 * 1_024;
export const STUDIO_TILEDOC_WEBGPU_RUNTIME_DEFAULT_DEVICE_RECOVERY_ATTEMPTS = 3;

export type StudioTileDocWebGpuRuntimeStatus =
  | "disposed"
  | "idle"
  | "paused"
  | "presenting"
  | "ready"
  | "recovering"
  | "scheduled"
  | "unavailable";

export interface StudioTileDocWebGpuRuntimeResize {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly devicePixelRatio?: number;
}

export type StudioTileDocWebGpuRuntimeResizeResult =
  | {
      readonly status: "resized";
      readonly cssWidth: number;
      readonly cssHeight: number;
      readonly devicePixelRatio: number;
      readonly backingWidth: number;
      readonly backingHeight: number;
    }
  | {
      readonly status: "rejected";
      readonly reason: "backing-size-limit" | "invalid-resize";
    };

export interface StudioTileDocWebGpuRuntimeFrameRequest {
  readonly frameId: string;
  readonly viewport: StudioTileDocRect;
  readonly layers: readonly StudioTileDocCompositeLayer[];
}

export interface StudioTileDocWebGpuUnavailable {
  readonly kind: "studio-tiledoc-webgpu-unavailable";
  readonly reason:
    | "device-recovery-exhausted"
    | "invalid-resize"
    | "presentation-rejected"
    | "runtime-error";
  readonly requestSequence: number;
  readonly frameId: string | null;
  readonly recoverable: boolean;
  readonly bridgeReason?: string;
  readonly consumerReason?: string;
}

export type StudioTileDocWebGpuRuntimeFrameResult =
  | {
      readonly status: "ready";
      readonly requestSequence: number;
      readonly frameId: string;
      readonly presentation: Extract<StudioTileDocWebGpuPresentResult, { status: "ready" }>;
    }
  | {
      readonly status: "unavailable";
      readonly requestSequence: number;
      readonly frameId: string;
      readonly failure: StudioTileDocWebGpuUnavailable;
    }
  | {
      readonly status: "rejected";
      readonly requestSequence: number;
      readonly frameId: string | null;
      readonly reason: "disposed" | "invalid-frame" | "revision-exhausted";
    }
  | {
      readonly status: "superseded";
      readonly requestSequence: number;
      readonly frameId: string;
    };

export interface StudioTileDocWebGpuRuntimeStats {
  readonly status: StudioTileDocWebGpuRuntimeStatus;
  readonly visible: boolean;
  readonly unavailableActive: boolean;
  readonly requestSequence: number;
  readonly pendingFrameId: string | null;
  readonly activeFrameId: string | null;
  readonly lastFrameId: string | null;
  readonly scheduledFrames: number;
  readonly presentedFrames: number;
  readonly coalescedFrames: number;
  readonly unavailableCount: number;
  readonly deviceLossCount: number;
  readonly recoveryAttempts: number;
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly devicePixelRatio: number;
  readonly backingWidth: number;
  readonly backingHeight: number;
  readonly bridge: StudioTileDocWebGpuBridgeStats | null;
  readonly consumer: StudioTileDocWebGpuCompositeConsumerStats | null;
}

export interface StudioTileDocWebGpuRuntimeCallbacks {
  readonly onStatusChange?: (status: StudioTileDocWebGpuRuntimeStatus) => void;
  readonly onFrameReady?: (
    frameId: string,
    result: Extract<StudioTileDocWebGpuPresentResult, { status: "ready" }>
  ) => void;
  readonly onUnavailable?: (failure: StudioTileDocWebGpuUnavailable) => void;
  readonly onDeviceLost?: (info: GPUDeviceLostInfo) => void;
}

export interface RuntimeConsumer {
  readonly supportedBlendModes: readonly string[];
  present: StudioTileDocWebGpuCompositeConsumer["present"];
  stats(): StudioTileDocWebGpuCompositeConsumerStats;
  invalidate(): void;
  dispose(): void;
  readbackRetainedTileForValidation?(
    tileId: string
  ): Promise<StudioTileDocWebGpuValidationReadback | null>;
}

export interface RuntimeBridge {
  present: StudioTileDocWebGpuBridge["present"];
  stats(): StudioTileDocWebGpuBridgeStats;
  invalidate(): void;
  dispose(): void;
}

export interface StudioTileDocWebGpuRuntimeFactoryContext {
  readonly canvas: HTMLCanvasElement;
  readonly gpu?: GPU | null;
  readonly onDeviceLost: (info: GPUDeviceLostInfo) => void;
  readonly consumerOptions?: Omit<
    StudioTileDocWebGpuCompositeConsumerOptions,
    "canvas" | "gpu" | "onDeviceLost"
  >;
}

export interface StudioTileDocWebGpuRuntimeOptions extends StudioTileDocWebGpuRuntimeCallbacks {
  readonly canvas: HTMLCanvasElement;
  readonly store: StudioTiledDocumentStore;
  readonly gpu?: GPU | null;
  readonly consumerOptions?: Omit<
    StudioTileDocWebGpuCompositeConsumerOptions,
    "canvas" | "gpu" | "onDeviceLost"
  >;
  readonly maxDeviceRecoveryAttempts?: number;
  readonly requestAnimationFrame?: (callback: FrameRequestCallback) => number;
  readonly cancelAnimationFrame?: (handle: number) => void;
  /** Test/host seam; production callers should use the defaults. */
  readonly createConsumer?: (context: StudioTileDocWebGpuRuntimeFactoryContext) => RuntimeConsumer;
  /** Test/host seam; production callers should use the defaults. */
  readonly createBridge?: (
    store: StudioTiledDocumentStore,
    consumer: RuntimeConsumer
  ) => RuntimeBridge;
}

export interface QueuedFrame {
  readonly requestSequence: number;
  readonly request: StudioTileDocWebGpuRuntimeFrameRequest;
  readonly resolve: ((result: StudioTileDocWebGpuRuntimeFrameResult) => void) | null;
  settled: boolean;
}

export function finitePositive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function finiteRect(rect: StudioTileDocRect): boolean {
  return typeof rect.x === "number"
    && Number.isFinite(rect.x)
    && typeof rect.y === "number"
    && Number.isFinite(rect.y)
    && typeof rect.width === "number"
    && Number.isFinite(rect.width)
    && rect.width >= 0
    && typeof rect.height === "number"
    && Number.isFinite(rect.height)
    && rect.height >= 0;
}

function validFrameId(frameId: unknown): frameId is string {
  return typeof frameId === "string" && frameId.length > 0 && frameId.length <= 1_024;
}

export function cloneFrameRequest(
  request: StudioTileDocWebGpuRuntimeFrameRequest
): StudioTileDocWebGpuRuntimeFrameRequest | null {
  if (
    !request
    || typeof request !== "object"
    || !validFrameId(request.frameId)
    || !finiteRect(request.viewport)
    || !Array.isArray(request.layers)
  ) {
    return null;
  }
  const layers = request.layers.map((layer) => Object.freeze({
    id: layer.id,
    visible: layer.visible,
    opacity: layer.opacity,
    blendMode: layer.blendMode,
  }));
  return Object.freeze({
    frameId: request.frameId,
    viewport: Object.freeze({
      x: request.viewport.x,
      y: request.viewport.y,
      width: request.viewport.width,
      height: request.viewport.height,
    }),
    layers: Object.freeze(layers),
  });
}

export function nextSequence(value: number): number | null {
  return value < Number.MAX_SAFE_INTEGER ? value + 1 : null;
}

export function defaultRequestAnimationFrame(callback: FrameRequestCallback): number {
  if (typeof requestAnimationFrame === "function") return requestAnimationFrame(callback);
  return globalThis.setTimeout(
    () => callback(performance.now()),
    16
  ) as unknown as number;
}

export function defaultCancelAnimationFrame(handle: number): void {
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(handle);
  else globalThis.clearTimeout(handle);
}

export function positiveRecoveryAttempts(value: number | undefined): number {
  if (value === undefined) return STUDIO_TILEDOC_WEBGPU_RUNTIME_DEFAULT_DEVICE_RECOVERY_ATTEMPTS;
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}
