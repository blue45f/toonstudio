/**
 * Pure interfaces, validators, error constructors, and hashing helpers for
 * `studio-hokusai-live-brush-runtime.ts`.
 */

import { STUDIO_HOKUSAI_LIVE_ADAPTER_VERSION } from "./studio-hokusai-live-brush-protocol";
import type { StudioHokusaiLiveBrushCapabilities, StudioHokusaiLiveCanonicalReceipt } from "./studio-hokusai-live-brush-messages";
import { STUDIO_HOKUSAI_WORKER_ADAPTER_VERSION } from "./studio-hokusai-natural-media-worker-protocol";

export const STUDIO_HOKUSAI_LIVE_STARTUP_TIMEOUT_MS = 30_000 as const;
export const STUDIO_HOKUSAI_LIVE_FINISH_TIMEOUT_MS = 60_000 as const;

export interface StudioHokusaiLiveFrame {
  readonly sequence: number;
  readonly phase: "canonical" | "live" | "settle-tail";
  readonly segmentIndex: number;
  readonly dirtyBounds: readonly [number, number, number, number];
  readonly logicalPlacement: Readonly<{
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  }>;
  /** Ownership was transferred from the Worker; no main-thread full-frame copy is made. */
  readonly pixels: Uint8Array;
  readonly pixelHash: `sha256:${string}`;
}

export interface StudioHokusaiLiveCanonicalResult {
  readonly finalFrame: StudioHokusaiLiveFrame;
  readonly pngBytes: ArrayBuffer;
  readonly receipt: StudioHokusaiLiveCanonicalReceipt;
}

export interface StudioHokusaiLiveWorkerLike {
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  addEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
  addEventListener(type: "messageerror", listener: (event: MessageEvent<unknown>) => void): void;
  removeEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
  removeEventListener(type: "messageerror", listener: (event: MessageEvent<unknown>) => void): void;
  postMessage(message: unknown, transfer?: readonly Transferable[]): void;
  terminate(): void;
}

export interface StudioHokusaiLiveBrushProviderOptions {
  readonly workerFactory?: () => StudioHokusaiLiveWorkerLike;
  readonly startupTimeoutMs?: number;
  readonly finishTimeoutMs?: number;
}

export interface StudioHokusaiLiveStrokeOptions {
  readonly strokeId: string;
  readonly signal: AbortSignal;
  readonly onFrame: (frame: StudioHokusaiLiveFrame) => void;
}

export type ProviderState = "failed" | "idle" | "loading" | "ready" | "unavailable";

export interface MessageRecord extends Record<string, unknown> {
  readonly type: string;
  readonly version: number;
}

export interface StudioHokusaiLivePrewarmAttempt {
  readonly generation: number;
  readonly worker: StudioHokusaiLiveWorkerLike;
  cancel(cause: Error): void;
}

export function isRecord(value: unknown): value is MessageRecord {
  return typeof value === "object"
    && value !== null
    && !Array.isArray(value)
    && typeof (value as { type?: unknown }).type === "string"
    && typeof (value as { version?: unknown }).version === "number";
}

export function arrayBuffer(value: unknown): value is ArrayBuffer {
  return typeof value === "object"
    && value !== null
    && Object.prototype.toString.call(value) === "[object ArrayBuffer]";
}

export function integer(value: unknown, minimum = 1): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;
}

export function validBounds(
  value: unknown,
  width: number,
  height: number,
): value is readonly [number, number, number, number] {
  if (!Array.isArray(value) || value.length !== 4) return false;
  const [x, y, dirtyWidth, dirtyHeight] = value;
  return integer(x, 0)
    && integer(y, 0)
    && integer(dirtyWidth)
    && integer(dirtyHeight)
    && x + dirtyWidth <= width
    && y + dirtyHeight <= height;
}

export function validPlacement(value: unknown): value is StudioHokusaiLiveFrame["logicalPlacement"] {
  if (typeof value !== "object" || value === null) return false;
  const placement = value as Partial<StudioHokusaiLiveFrame["logicalPlacement"]>;
  return [placement.x, placement.y, placement.width, placement.height]
    .every((entry) => typeof entry === "number" && Number.isFinite(entry))
    && (placement.width ?? 0) > 0
    && (placement.height ?? 0) > 0;
}

export function abortError(): Error {
  if (typeof DOMException === "function") {
    return new DOMException("Hokusai live stroke was aborted.", "AbortError");
  }
  const error = new Error("Hokusai live stroke was aborted.");
  error.name = "AbortError";
  return error;
}

export function prewarmClosedError(): Error {
  if (typeof DOMException === "function") {
    return new DOMException(
      "Hokusai live Worker prewarm was cancelled because the provider closed.",
      "AbortError",
    );
  }
  const error = new Error(
    "Hokusai live Worker prewarm was cancelled because the provider closed.",
  );
  error.name = "AbortError";
  return error;
}

export function smoothstep(value: number): number {
  const normalized = Math.max(0, Math.min(1, value));
  return normalized * normalized * (3 - 2 * normalized);
}

function bytesToHex(bytes: Uint8Array): string {
  let result = "";
  for (const byte of bytes) result += byte.toString(16).padStart(2, "0");
  return result;
}

export async function sha256(buffer: ArrayBuffer): Promise<`sha256:${string}`> {
  if (typeof globalThis.crypto?.subtle?.digest !== "function") {
    throw new Error("Web Crypto is unavailable for canonical Hokusai validation.");
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", buffer);
  return `sha256:${bytesToHex(new Uint8Array(digest))}`;
}

export function readyCapabilities(value: unknown): StudioHokusaiLiveBrushCapabilities | null {
  if (!isRecord(value) || value.type !== "studio-hokusai-live/ready") return null;
  const capabilities = value.capabilities;
  if (typeof capabilities !== "object" || capabilities === null) return null;
  const candidate = capabilities as Partial<StudioHokusaiLiveBrushCapabilities>;
  return candidate.engine === "reearth-hokusai"
    && candidate.engineVersion === "0.3.0"
    && candidate.surfaceAdapterVersion === STUDIO_HOKUSAI_WORKER_ADAPTER_VERSION
    && candidate.liveAdapterVersion === STUDIO_HOKUSAI_LIVE_ADAPTER_VERSION
    && candidate.wasm === true
    && candidate.dedicatedWorker === true
    && candidate.packedDirtyFrames === true
    && candidate.transferableFrames === true
    && candidate.epochCancellation === true
    && candidate.canonicalPng === true
    && candidate.liveCommitParityReceipt === true
    && candidate.materialTexture === "studio-hokusai-material-texture-v2"
    && candidate.materialProfileRouting === "identity-profile-v1"
    && candidate.endpointPolicy === "tapered-start-no-dab-carrier-v1"
    && candidate.mainThreadFullFrameCopy === false
    ? candidate as StudioHokusaiLiveBrushCapabilities
    : null;
}
