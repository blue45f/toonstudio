import type * as THREE from "three";

import type { StudioVrmSurfacePaintSettings } from "../studio-vrm-scene-document";
import type { StudioVrmTextureFillRequest, StudioVrmTextureFillScope } from "../studio-vrm-texture-fill";
import type { StudioVrmTextureFillWorkerClientOptions, StudioVrmTextureFillWorkerClientResult } from "../studio-vrm-texture-fill-worker-client";
import type {
  StudioVrmTextureGeometryIndex,
  StudioVrmTextureGeometryLike,
  StudioVrmTextureGeometryPrecomputeOptions,
} from "../studio-vrm-texture-geometry-index";
import type { StudioVrmPaintMaterialView } from "../studio-vrm-paint-material-view";
import type { StudioVrmTexturePaintBindingDescriptor } from "../studio-vrm-texture-paint-binding";
import type { StudioVrmTexturePaintChannel } from "../studio-vrm-texture-paint-channel";
import type { createStudioVrmOpRectScratch } from "../studio-vrm-texture-paint-fill-bake";
import type {
  createStudioVrmTexturePaintDirtyRectSync,
  StudioVrmTexturePaintGpuDeviceLike,
  StudioVrmTexturePaintGpuTextureLike,
  StudioVrmTexturePaintRendererLike,
} from "../studio-vrm-texture-paint-gpu-upload";
import type {
  FillHistoryRecordBase,
  HistoryCheckpointState,
  HistoryStackState,
  StrokeHistoryRecordBase,
  StudioVrmTexturePaintRuntimeError,
  StudioVrmTexturePaintRuntimeGuidance,
  StudioVrmTexturePaintRuntimeSnapshot,
} from "../studio-vrm-texture-paint-history-snapshot";
import type { StudioVrmTexturePaintMaterialChannels } from "../studio-vrm-texture-paint-material";
import type { BaseColorMaterial } from "../studio-vrm-texture-paint-material-bindings";
import type {
  StudioVrmTexturePaintApplyOptions,
  StudioVrmTexturePaintOp,
} from "../studio-vrm-texture-paint-ops";
import type { StudioVrmPaintPresentation } from "../studio-vrm-texture-paint-presentation";
import type {
  StudioVrmTexturePaintCanvasFactory,
  StudioVrmTexturePaintImageReader,
  StudioVrmTexturePaintReadableImage,
  StudioVrmTexturePaintSurfaceProjection,
  TextureSamplingSignature,
} from "../studio-vrm-texture-paint-projection";
import type {
  StudioVrmTextureStrokePlanOptions,
  StudioVrmTextureStrokeSample,
  StudioVrmTextureStrokeStyle,
} from "../studio-vrm-texture-stroke";
import type { StudioVrmTextureStrokeWalker } from "../studio-vrm-texture-stroke-walker";
import type { StudioVrmTextureUndoRecorder } from "../studio-vrm-texture-undo";
import type {
  StudioVrmTextureSize,
  StudioVrmTextureWrapMode,
  StudioVrmUvPoint,
} from "../studio-vrm-texture-uv";

export type PresentedLease = NonNullable<ReturnType<StudioVrmPaintPresentation["release"]>>;

export interface StudioVrmTexturePaintRayHit {
  readonly object: THREE.Object3D;
  readonly uv?: THREE.Vector2 | Readonly<{ x: number; y: number }>;
  readonly uv1?: THREE.Vector2 | Readonly<{ x: number; y: number }>;
  readonly face?: Readonly<{ materialIndex: number }> | null;
  /** Raycaster가 제공하는 geometry triangle index. */
  readonly faceIndex?: number | null;
  readonly point?: THREE.Vector3 | Readonly<{ x: number; y: number; z: number }>;
}

/**
 * Opaque lease for one externally planned surface-brush transaction.
 *
 * The runtime validates object identity, not only these diagnostic fields, so
 * callers cannot forge a lease and mutate an unrelated texture target.
 */
export interface StudioVrmTexturePaintSurfaceSession {
  readonly id: string;
  readonly targetId: string;
  readonly width: number;
  readonly height: number;
  readonly wrapU: StudioVrmTextureWrapMode;
  readonly wrapV: StudioVrmTextureWrapMode;
}

export interface StudioVrmTexturePaintSurfacePrepareInput {
  readonly hit: StudioVrmTexturePaintRayHit;
  readonly pressure?: number;
  readonly signal?: AbortSignal;
}

export interface StudioVrmTexturePaintPreparedSurface {
  readonly session: StudioVrmTexturePaintSurfaceSession;
  readonly projection: StudioVrmTexturePaintSurfaceProjection;
}

export interface StudioVrmTexturePaintSurfaceCommitInput {
  readonly operations: readonly StudioVrmTexturePaintOp[];
  readonly signal?: AbortSignal;
}

export interface StudioVrmTexturePaintSurfaceCommitReceipt {
  readonly appliedOperations: number;
  readonly changedTexels: number;
  readonly revision: number;
}

export interface StudioVrmTexturePaintStrokeBegin {
  readonly pointerId: number;
  readonly hit: StudioVrmTexturePaintRayHit;
  readonly pressure?: number;
  readonly style: StudioVrmTextureStrokeStyle;
  readonly planOptions?: Omit<
    StudioVrmTextureStrokePlanOptions,
    "flipV" | "wrapU" | "wrapV"
  >;
}

export interface StudioVrmTexturePaintStrokeMove {
  readonly pointerId: number;
  readonly hit: StudioVrmTexturePaintRayHit;
  readonly pressure?: number;
}

export interface StudioVrmTexturePaintColorSampleInput {
  readonly hit: StudioVrmTexturePaintRayHit;
  readonly signal?: AbortSignal;
}

export interface StudioVrmTexturePaintFillInput {
  readonly hit: StudioVrmTexturePaintRayHit;
  readonly color: string;
  readonly tolerance: number;
  readonly scope: StudioVrmTextureFillScope;
  readonly signal?: AbortSignal;
}

export interface StudioVrmTexturePaintExportTarget {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  /**
   * Caller-owned RGBA8 copy. The runtime never transfers or mutates this buffer after return.
   * Exporters should encode one target at a time and release the buffer promptly.
   */
  readonly pixels: Uint8ClampedArray;
  readonly bindings: readonly StudioVrmTexturePaintBindingDescriptor[];
}

export interface StudioVrmTexturePaintRehydrateTarget {
  readonly binding: StudioVrmTexturePaintBindingDescriptor;
  /** Ownership of the RGBA buffer is transferred for the duration of this call. */
  readonly image: StudioVrmTexturePaintReadableImage;
  readonly signal?: AbortSignal;
}

export type StudioVrmTexturePaintGeometryPrecomputer = (
  geometry: StudioVrmTextureGeometryLike,
  options: StudioVrmTextureGeometryPrecomputeOptions,
) => Promise<StudioVrmTextureGeometryIndex>;

export type StudioVrmTextureFillRunner = (
  request: StudioVrmTextureFillRequest,
  options?: StudioVrmTextureFillWorkerClientOptions,
) => Promise<StudioVrmTextureFillWorkerClientResult>;

export interface CreateStudioVrmTexturePaintRuntimeOptions {
  /**
   * Conservative resident footprint per target: original RGBA, editable ImageData,
   * Canvas backing store, and GPU texture backing.
   */
  readonly maxTargetResidentBytes?: number;
  /** Prepared target resident bytes plus the reserved undo-history budget. */
  readonly maxAggregateResidentBytes?: number;
  /**
   * Worker UV-island indexing hard cap. Pointer input consumes only a completed Worker cache and
   * otherwise keeps the face-local identity; it never rebuilds topology synchronously.
   */
  readonly maxGeometryIndexTriangles?: number;
  /** @deprecated Logical RGBA compatibility alias. Prefer maxTargetResidentBytes. */
  readonly maxTargetRgbaBytes?: number;
  /** @deprecated Logical RGBA compatibility alias. Prefer maxAggregateResidentBytes. */
  readonly maxAggregateRgbaBytes?: number;
  /** Hard cap for concurrently unsettled source-image reads. One read per source is always enforced. */
  readonly maxConcurrentReads?: number;
  readonly maxHistoryEntries?: number;
  readonly maxHistoryBytes?: number;
  /** Hard cap for samples retained by one pointer stroke after duplicate coalescing. */
  readonly maxStrokeSamples?: number;
  readonly undoTileSize?: number;
  readonly createCanvas?: StudioVrmTexturePaintCanvasFactory;
  readonly readTextureImage?: StudioVrmTexturePaintImageReader;
  /** Test/host integration seam. Production uses the fail-closed one-shot module Worker. */
  readonly runTextureFill?: StudioVrmTextureFillRunner;
  /** Test/host integration seam. The default uses the browser module Worker implementation. */
  readonly precomputeGeometryIndex?: StudioVrmTexturePaintGeometryPrecomputer;
  readonly renderer?: StudioVrmTexturePaintRendererLike | null;
  readonly gpuDevice?: StudioVrmTexturePaintGpuDeviceLike | null;
  readonly resolveGpuTexture?: (texture: THREE.Texture) => StudioVrmTexturePaintGpuTextureLike | null | undefined;
}

export type StudioVrmTexturePaintRuntimeListener = (
  snapshot: StudioVrmTexturePaintRuntimeSnapshot,
) => void;

export interface MaterialBinding {
  readonly material: BaseColorMaterial;
  readonly originalMap: THREE.Texture | null;
  readonly descriptor: StudioVrmTexturePaintBindingDescriptor;
}

export interface PaintTarget {
  readonly channel: StudioVrmTexturePaintChannel;
  readonly id: string;
  readonly originalTexture: THREE.Texture;
  readonly paintedTexture: THREE.CanvasTexture;
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  readonly imageData: ImageData;
  readonly originalPixels: Uint8ClampedArray;
  readonly size: StudioVrmTextureSize;
  readonly rgbaBytes: number;
  readonly residentBytes: number;
  readonly bindings: Map<BaseColorMaterial, MaterialBinding>;
  valid: boolean;
  invalidReason: "canvas-unavailable" | null;
}

export interface ResolvedBaseColorHit {
  readonly material: BaseColorMaterial;
  readonly sourceTexture: THREE.Texture;
  readonly effectiveTexture: THREE.Texture;
  readonly target: PaintTarget | null;
  readonly uv: StudioVrmUvPoint;
  readonly wrapU: StudioVrmTextureWrapMode;
  readonly wrapV: StudioVrmTextureWrapMode;
  /** Captured only for asynchronous color sampling stale checks, never for hot brush moves. */
  readonly samplingSignature: TextureSamplingSignature | null;
}

export interface ResolvedPaintHit extends ResolvedBaseColorHit {
  readonly sample: StudioVrmTextureStrokeSample;
  readonly paintWrap: StudioVrmTexturePaintApplyOptions;
}

export interface PendingStroke {
  readonly pointerId: number;
  readonly channel: StudioVrmTexturePaintChannel;
  readonly originMaterial: BaseColorMaterial;
  readonly sourceTexture: THREE.Texture;
  readonly style: StudioVrmTextureStrokeStyle;
  readonly planOptions: Omit<
    StudioVrmTextureStrokePlanOptions,
    "flipV" | "wrapU" | "wrapV"
  >;
  readonly samples: StudioVrmTextureStrokeSample[];
  readonly wrapU: StudioVrmTextureWrapMode;
  readonly wrapV: StudioVrmTextureWrapMode;
  readonly paintWrap: StudioVrmTexturePaintApplyOptions;
  readonly readController: AbortController | null;
  target: PaintTarget | null;
  terminal: "commit" | null;
}

export interface ActiveStroke {
  readonly pointerId: number;
  readonly target: PaintTarget;
  readonly paintWrap: StudioVrmTexturePaintApplyOptions;
  readonly paintOptions: StudioVrmTexturePaintApplyOptions;
  readonly recorder: StudioVrmTextureUndoRecorder;
  readonly walker: StudioVrmTextureStrokeWalker;
  lastSample: StudioVrmTextureStrokeSample | null;
  sampleCount: number;
  changedTexels: number;
}

export interface SurfacePaintSessionState {
  readonly id: string;
  readonly channel: StudioVrmTexturePaintChannel;
  readonly originMaterial: BaseColorMaterial;
  readonly sourceTexture: THREE.Texture;
  readonly paintWrap: StudioVrmTexturePaintApplyOptions;
  readonly controller: AbortController | null;
  target: PaintTarget | null;
  token: StudioVrmTexturePaintSurfaceSession | null;
}

export interface PendingColorSample {
  readonly controller: AbortController;
}

export interface PendingFill {
  readonly controller: AbortController;
}

export type StrokeHistoryRecord = StrokeHistoryRecordBase<PaintTarget>;
export type FillHistoryRecord = FillHistoryRecordBase<PaintTarget>;
export type HistoryRecord = StrokeHistoryRecord | FillHistoryRecord;
export type HistoryCheckpoint = HistoryCheckpointState<HistoryRecord>;

export interface NormalizedRuntimeOptions {
  readonly maxTargetResidentBytes: number;
  readonly maxAggregateResidentBytes: number;
  readonly maxGeometryIndexTriangles: number;
  readonly maxConcurrentReads: number;
  readonly maxHistoryEntries: number;
  readonly maxHistoryBytes: number;
  readonly maxStrokeSamples: number;
  readonly undoTileSize: number;
  readonly createCanvas: StudioVrmTexturePaintCanvasFactory;
  readonly readTextureImage: StudioVrmTexturePaintImageReader;
  readonly runTextureFill: StudioVrmTextureFillRunner;
  readonly precomputeGeometryIndex: StudioVrmTexturePaintGeometryPrecomputer;
  readonly renderer: StudioVrmTexturePaintRendererLike | null;
  readonly gpuDevice: StudioVrmTexturePaintGpuDeviceLike | null;
  readonly resolveGpuTexture: ((texture: THREE.Texture) => StudioVrmTexturePaintGpuTextureLike | null | undefined) | null;
}

export interface RuntimeState {
  readonly scene: THREE.Object3D;
  readonly materialChannels: StudioVrmTexturePaintMaterialChannels;
  selectedChannel: StudioVrmTexturePaintChannel;
  readonly supportedPaintChannels: readonly StudioVrmTexturePaintChannel[];
  readonly options: NormalizedRuntimeOptions;
  readonly dirtyRectSync: ReturnType<typeof createStudioVrmTexturePaintDirtyRectSync>;
  readonly opRectScratch: ReturnType<typeof createStudioVrmOpRectScratch>;
  presentation: StudioVrmPaintPresentation | null;
  restoredPaint: StudioVrmSurfacePaintSettings | null;
  readonly promotedBindings: Set<string>;
  readonly promoting: Map<THREE.Texture, PresentedLease>;
  readonly targetsByOriginal: Map<THREE.Texture, PaintTarget>;
  readonly targetsByPainted: Map<THREE.Texture, PaintTarget>;
  readonly targets: PaintTarget[];
  readonly listeners: Set<StudioVrmTexturePaintRuntimeListener>;
  readonly geometryPrewarmController: AbortController;
  readonly inFlightReadControllers: Set<AbortController>;
  readonly inFlightReadsBySource: Map<THREE.Texture, number>;
  inFlightReadCount: number;
  readonly history: HistoryStackState<HistoryRecord>;
  aggregateRgbaBytes: number;
  aggregateTargetResidentBytes: number;
  readonly materialView: StudioVrmPaintMaterialView;
  selectedTarget: PaintTarget | null;
  sampling: PendingColorSample | null;
  filling: PendingFill | null;
  pending: PendingStroke | null;
  active: ActiveStroke | null;
  surfaceSession: SurfacePaintSessionState | null;
  surfaceSessionSequence: number;
  lastError: StudioVrmTexturePaintRuntimeError | null;
  lastGuidance: StudioVrmTexturePaintRuntimeGuidance | null;
  disposed: boolean;
  contentRevision: number;
  snapshot: StudioVrmTexturePaintRuntimeSnapshot;
}

export function isPointerId(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

export function presentationBytesOf(state: RuntimeState): number {
  return state.presentation?.residentBytes ?? 0;
}
