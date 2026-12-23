import type { STUDIO_HOKUSAI_RUNTIME_VERSION } from "./studio-hokusai-natural-media-contract";
import type { StudioHokusaiNaturalMediaRenderPlan } from "./studio-hokusai-natural-media-plan";

export const STUDIO_HOKUSAI_WORKER_PROTOCOL_VERSION = 3 as const;
export const STUDIO_HOKUSAI_WORKER_ADAPTER_VERSION =
  "0.3.0-packed-dirty-frame-adapter.3-profile-routing" as const;

export interface StudioHokusaiWorkerReadyMessage {
  readonly type: "studio-hokusai/ready";
  readonly version: typeof STUDIO_HOKUSAI_WORKER_PROTOCOL_VERSION;
  readonly runtime: Readonly<{
    readonly engine: "reearth-hokusai";
    readonly version: typeof STUDIO_HOKUSAI_RUNTIME_VERSION;
    readonly adapterVersion: typeof STUDIO_HOKUSAI_WORKER_ADAPTER_VERSION;
    readonly wasm: true;
    readonly dedicatedWorker: true;
    readonly transparentRgba: true;
    readonly dirtyTiles: true;
    readonly packedDirtyFrame: true;
    readonly mainThreadFallback: false;
  }>;
}

export interface StudioHokusaiWorkerReceipt {
  readonly kind: "studio-hokusai/receipt";
  readonly version: typeof STUDIO_HOKUSAI_WORKER_PROTOCOL_VERSION;
  readonly requestId: number;
  readonly engineEpoch: number;
  readonly sourceElementId: string;
  readonly presetId: StudioHokusaiNaturalMediaRenderPlan["presetId"];
  readonly materialProfileId: StudioHokusaiNaturalMediaRenderPlan["materialProfileId"];
  readonly seed: number;
  readonly rasterWidth: number;
  readonly rasterHeight: number;
  readonly outputRasterWidth: number;
  readonly outputRasterHeight: number;
  readonly dirtyBounds: readonly [number, number, number, number];
  readonly pixelLayout: "packed-dirty-rgba8";
  readonly inputHash: `sha256:${string}`;
  readonly pixelHash: `sha256:${string}`;
  readonly pngHash: `sha256:${string}`;
  readonly adapterVersion: typeof STUDIO_HOKUSAI_WORKER_ADAPTER_VERSION;
  readonly execution: "dedicated-worker-wasm-packed-dirty-frame";
  readonly complete: true;
}

export interface StudioHokusaiWorkerResultMessage {
  readonly type: "studio-hokusai/result";
  readonly version: typeof STUDIO_HOKUSAI_WORKER_PROTOCOL_VERSION;
  readonly requestId: number;
  readonly engineEpoch: number;
  readonly pngBytes: ArrayBuffer;
  readonly receipt: StudioHokusaiWorkerReceipt;
}

export interface StudioHokusaiWorkerFailureMessage {
  readonly type: "studio-hokusai/failure";
  readonly version: typeof STUDIO_HOKUSAI_WORKER_PROTOCOL_VERSION;
  readonly requestId: number | null;
  readonly reason:
    | "invalid-message"
    | "runtime-unavailable"
    | "budget-exceeded"
    | "render-failed"
    | "blank-output"
    | "png-failed";
  readonly detail: string;
}

export type StudioHokusaiWorkerOutboundMessage =
  | StudioHokusaiWorkerReadyMessage
  | StudioHokusaiWorkerResultMessage
  | StudioHokusaiWorkerFailureMessage;
