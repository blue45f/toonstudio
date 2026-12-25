/**
 * Pointer boundary constants, runtime envelope interfaces, and pure protocol/CSS helpers for
 * the Studio engine worker runtime.
 */

import {
  STUDIO_ENGINE_WORKER_BUDGETS,
  type StudioEngineCommandMessage,
  type StudioEngineHelloAckMessage,
  type StudioEngineToolCommand,
  type StudioEngineWorkerMessage,
} from "./studio-engine-worker-protocol";

export const STUDIO_ENGINE_POINTER_FLAG_BEGIN = 1;
export const STUDIO_ENGINE_POINTER_FLAG_END = 1 << 1;
export const STUDIO_ENGINE_POINTER_FLAG_CANCEL = 1 << 2;
export const STUDIO_ENGINE_POINTER_BOUNDARY_MASK =
  STUDIO_ENGINE_POINTER_FLAG_BEGIN
  | STUDIO_ENGINE_POINTER_FLAG_END
  | STUDIO_ENGINE_POINTER_FLAG_CANCEL;

export interface StudioEngineTransientContext2d {
  globalAlpha: number;
  globalCompositeOperation: string;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  lineWidth: number;
  strokeStyle: string;
  beginPath(): void;
  clearRect(x: number, y: number, width: number, height: number): void;
  lineTo(x: number, y: number): void;
  moveTo(x: number, y: number): void;
  stroke(): void;
}

export interface StudioEngineOffscreenSurface {
  width: number;
  height: number;
  getContext(
    contextId: "2d",
    options?: { alpha?: boolean; colorSpace?: PredefinedColorSpace },
  ): StudioEngineTransientContext2d | null;
}

export interface StudioEngineRuntimeSurfaceTransfer {
  readonly kind: "offscreen-canvas";
  readonly slot: number;
  readonly surface: StudioEngineOffscreenSurface;
}

export interface StudioEngineRuntimeCommandEnvelope {
  readonly type: "studio-engine/runtime-command";
  readonly message: StudioEngineCommandMessage;
  readonly runtimeTransfers: readonly StudioEngineRuntimeSurfaceTransfer[];
}

export type StudioEngineRuntimeOutboundMessage =
  | StudioEngineHelloAckMessage
  | StudioEngineWorkerMessage;

export interface StudioEngineWorkerRuntimeOptions {
  readonly postMessage: (message: StudioEngineRuntimeOutboundMessage) => void;
  readonly engineBuild?: string;
  readonly now?: () => number;
  readonly schedule?: (callback: () => void) => void;
  readonly schedulePoll?: (callback: () => void, milliseconds: number) => unknown;
  readonly cancelPoll?: (handle: unknown) => void;
  readonly ringDrainBudget?: number;
  readonly ringPollMilliseconds?: number;
}

export interface StudioEngineWorkerRuntimeSnapshot {
  readonly phase: "awaiting-hello" | "ready" | "failed" | "disposed";
  readonly sessionEpoch: number | null;
  readonly acceptedThroughCommandSequence: number;
  readonly acceptedAuthoritativeSampleSequence: number | null;
  readonly lastObservedSampleSequence: number | null;
  readonly activeStroke: boolean;
  readonly authoritativeSamplesInActiveStroke: number;
  readonly predictedSamplesPresented: number;
  readonly frames: number;
}

export interface StudioEngineWorkerRuntime {
  handleMessage(input: unknown): void;
  pollPointerRing(): void;
  failDevice(
    backend: "webgpu",
    reason: string,
    recoverable?: boolean,
  ): void;
  snapshot(): StudioEngineWorkerRuntimeSnapshot;
  dispose(): void;
}

export const DEFAULT_TOOL: StudioEngineToolCommand = Object.freeze({
  kind: "set-tool",
  toolRevision: 1,
  toolId: "engine-transient-pen",
  brushSize: 4,
  opacity: 1,
  flow: 1,
  hardness: 1,
  spacing: 0.1,
  colorRgba: Object.freeze([0, 0, 0, 1] as const),
  blendMode: "source-over",
  stabilizer: 0,
});

export function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isRuntimeSurface(value: unknown): value is StudioEngineOffscreenSurface {
  return (
    typeof value === "object"
    && value !== null
    && "getContext" in value
    && typeof (value as { getContext?: unknown }).getContext === "function"
    && "width" in value
    && "height" in value
  );
}

export function parseRuntimeEnvelope(
  input: unknown,
): {
  readonly message: unknown;
  readonly runtimeTransfers: readonly StudioEngineRuntimeSurfaceTransfer[];
} | null {
  if (
    !isRecord(input)
    || input.type !== "studio-engine/runtime-command"
    || !Object.keys(input).every((key) =>
      key === "type" || key === "message" || key === "runtimeTransfers")
    || !Array.isArray(input.runtimeTransfers)
    || input.runtimeTransfers.length > 1
  ) {
    return null;
  }
  const transfers: StudioEngineRuntimeSurfaceTransfer[] = [];
  for (const transfer of input.runtimeTransfers) {
    if (
      !isRecord(transfer)
      || !Object.keys(transfer).every((key) =>
        key === "kind" || key === "slot" || key === "surface")
      || transfer.kind !== "offscreen-canvas"
      || !Number.isSafeInteger(transfer.slot)
      || (transfer.slot as number) < 0
      || (transfer.slot as number) > 15
      || !isRuntimeSurface(transfer.surface)
    ) {
      return null;
    }
    transfers.push(transfer as unknown as StudioEngineRuntimeSurfaceTransfer);
  }
  return { message: input.message, runtimeTransfers: transfers };
}

export function colorToCss(
  color: readonly [number, number, number, number],
): string {
  const [red, green, blue, alpha] = color;
  return `rgba(${Math.round(red * 255)}, ${Math.round(green * 255)}, ${Math.round(blue * 255)}, ${alpha})`;
}

export function pressureLevel(
  queuedCommands: number,
  queuedPointerSamples: number,
): "none" | "soft" | "hard" {
  if (
    queuedCommands >= STUDIO_ENGINE_WORKER_BUDGETS.maxInFlightCommands
    || queuedPointerSamples >= STUDIO_ENGINE_WORKER_BUDGETS.maxQueuedPointerSamples
  ) {
    return "hard";
  }
  if (
    queuedCommands >= STUDIO_ENGINE_WORKER_BUDGETS.maxInFlightCommands * 0.75
    || queuedPointerSamples >= STUDIO_ENGINE_WORKER_BUDGETS.maxQueuedPointerSamples * 0.75
  ) {
    return "soft";
  }
  return "none";
}
