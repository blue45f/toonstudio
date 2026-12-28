import {
  WEBGP_RUNTIME_DEFAULT_MAX_DABS,
  WEBGP_RUNTIME_INSTANCE_BYTES,
  WEBGP_RUNTIME_INSTANCE_FLOATS,
  WEBGP_RUNTIME_TEXTURE_FORMAT,
  WEBGP_RUNTIME_WORKING_COLOR_SPACE,
} from "./studio-webgpu-brush-plan-shaders";

import type {
  StudioCanonicalBrushSpecialistLoweringRequirement,
  StudioCanonicalBrushWebGpuLoweringRejectionReason,
  StudioCanonicalWebGpuAnalyticBatch,
  StudioCanonicalWebGpuAnalyticDab,
  StudioCanonicalWebGpuPorterDuff,
} from "../brush/canonical-brush-webgpu-lowering";
import type { StudioEngineWebGpuBrushRuntime } from "./studio-engine-webgpu-brush-runtime";

export const STUDIO_ENGINE_WEBGPU_BRUSH_RECEIPT_REVISION = 2 as const;
export const STUDIO_ENGINE_WEBGPU_BRUSH_TEXTURE_FORMAT = WEBGP_RUNTIME_TEXTURE_FORMAT;
export const STUDIO_ENGINE_WEBGPU_BRUSH_COLOR_MODEL = "linear-premultiplied" as const;
export const STUDIO_ENGINE_WEBGPU_BRUSH_INPUT_COLOR_ENCODING = "scene-linear-straight" as const;
export const STUDIO_ENGINE_WEBGPU_BRUSH_WORKING_COLOR_SPACE = WEBGP_RUNTIME_WORKING_COLOR_SPACE;
export const STUDIO_ENGINE_WEBGPU_BRUSH_PRESENTATION_COLOR_SPACE = "srgb" as const;
export const STUDIO_ENGINE_WEBGPU_BRUSH_INSTANCE_FLOATS = WEBGP_RUNTIME_INSTANCE_FLOATS;
export const STUDIO_ENGINE_WEBGPU_BRUSH_INSTANCE_BYTES = WEBGP_RUNTIME_INSTANCE_BYTES;
export const STUDIO_ENGINE_WEBGPU_BRUSH_DEFAULT_MAX_DABS = WEBGP_RUNTIME_DEFAULT_MAX_DABS;
export const STUDIO_ENGINE_WEBGPU_BRUSH_DEFAULT_MAX_SURFACE_PIXELS = 16_777_216;
export const STUDIO_ENGINE_WEBGPU_BRUSH_DEFAULT_MAX_IN_FLIGHT_SUBMISSIONS = 3;

export interface StudioEngineWebGpuBrushSurface {
  width: number;
  height: number;
  getContext(contextId: "webgpu"): GPUCanvasContext | null;
}

export interface StudioEngineWebGpuBrushDeviceBoundary {
  readonly device: GPUDevice;
  readonly context: GPUCanvasContext;
  readonly canvasFormat: GPUTextureFormat;
  readonly ownsDevice?: boolean;
}

export interface StudioEngineWebGpuBrushRuntimeOptions {
  readonly surface: StudioEngineWebGpuBrushSurface;
  readonly gpu?: GPU | null;
  readonly boundary?: StudioEngineWebGpuBrushDeviceBoundary | null;
  readonly initialResizeEpoch?: number;
  readonly maxDabs?: number;
  readonly maxSurfacePixels?: number;
  readonly maxInFlightSubmissions?: number;
  /** 하드웨어 `timestamp-query` 지원 시 브러시·프레젠테이션 패스 GPU 타임스탬프 계측 활성화. */
  readonly enableTimestampQuery?: boolean;
  readonly onDeviceLost?: (info: GPUDeviceLostInfo) => void;
}

export interface StudioEngineWebGpuBrushRasterRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface StudioEngineWebGpuBrushPlan {
  readonly kind: "studio-engine-webgpu-canonical-plan";
  readonly mode: "append" | "rebuild";
  readonly loweringVersion: number;
  readonly strokeId: string;
  readonly dabs: readonly StudioCanonicalWebGpuAnalyticDab[];
  readonly batches: readonly StudioCanonicalWebGpuAnalyticBatch[];
}

export interface StudioEngineWebGpuBrushFrame {
  readonly requestSequence: number;
  readonly resizeEpoch: number;
  readonly rasterRect: StudioEngineWebGpuBrushRasterRect;
  readonly update: StudioEngineWebGpuBrushPlan;
}

export interface StudioEngineWebGpuBrushReceipt {
  readonly kind: "studio-engine-webgpu-brush-receipt";
  readonly revision: typeof STUDIO_ENGINE_WEBGPU_BRUSH_RECEIPT_REVISION;
  readonly backend: "webgpu";
  readonly requestSequence: number;
  readonly resizeEpoch: number;
  readonly deviceEpoch: number;
  readonly width: number;
  readonly height: number;
  readonly textureFormat: typeof STUDIO_ENGINE_WEBGPU_BRUSH_TEXTURE_FORMAT;
  readonly colorModel: typeof STUDIO_ENGINE_WEBGPU_BRUSH_COLOR_MODEL;
  readonly workingColorSpace: typeof STUDIO_ENGINE_WEBGPU_BRUSH_WORKING_COLOR_SPACE;
  readonly inputColorEncoding: typeof STUDIO_ENGINE_WEBGPU_BRUSH_INPUT_COLOR_ENCODING;
  readonly presentationColorSpace: typeof STUDIO_ENGINE_WEBGPU_BRUSH_PRESENTATION_COLOR_SPACE;
  readonly mode: "append" | "rebuild";
  readonly strokeId: string;
  readonly loweringVersion: number;
  readonly dabCount: number;
  readonly batchCount: number;
  readonly batchOrder: readonly StudioCanonicalWebGpuPorterDuff[];
  readonly planFingerprint: string;
  readonly queueState: "submitted";
  readonly complete: true;
}

export interface AdaptLoweredWebGpuDabsOptions {
  readonly allowDisplayP3GamutMapping?: boolean;
  readonly displayP3KneeRatio?: number;
}

export type StudioEngineWebGpuBrushPlanAdaptationResult =
  | {
      readonly status: "ready";
      readonly plan: StudioEngineWebGpuBrushPlan;
    }
  | {
      readonly status: "lowering-required";
      readonly strokeId: string;
      readonly requirements: readonly StudioCanonicalBrushSpecialistLoweringRequirement[];
    }
  | {
      readonly status: "unsupported";
      readonly reason: "unsupported-blend-mode";
      readonly blendMode: string;
    }
  | {
      readonly status: "unsupported";
      readonly reason: "unsupported-color-space";
      readonly colorSpace: string;
    }
  | {
      readonly status: "rejected";
      readonly reason:
        | "canonical-lowering-rejected"
        | "dab-limit-exceeded"
        | "invalid-lowered-plan";
      readonly loweringReason?: StudioCanonicalBrushWebGpuLoweringRejectionReason;
    };

export interface StudioEngineWebGpuLegacyDiagnosticOracle {
  readonly kind: "studio-engine-webgpu-legacy-diagnostic-oracle";
  readonly plan: StudioEngineWebGpuBrushPlan;
}

export type StudioEngineWebGpuBrushUnsupportedReason =
  | "adapter-unavailable"
  | "context-unavailable"
  | "device-unavailable"
  | "invalid-boundary"
  | "webgpu-unavailable";

export type StudioEngineWebGpuBrushCreationResult =
  | {
      readonly status: "ready";
      readonly runtime: StudioEngineWebGpuBrushRuntime;
    }
  | {
      readonly status: "unsupported";
      readonly reason: StudioEngineWebGpuBrushUnsupportedReason;
    }
  | {
      readonly status: "failed";
      readonly reason: "initialization-failed" | "invalid-configuration" | "invalid-surface";
    };

export type StudioEngineWebGpuBrushResizeResult =
  | {
      readonly status: "ready";
      readonly resizeEpoch: number;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly status: "rejected";
      readonly reason:
        | "device-lost"
        | "disposed"
        | "gpu-backpressure"
        | "invalid-resize"
        | "runtime-failed"
        | "stale-resize-epoch";
    };

export type StudioEngineWebGpuBrushExecutionRejection =
  | "append-without-base"
  | "device-lost"
  | "disposed"
  | "gpu-backpressure"
  | "invalid-plan"
  | "invalid-raster-rect"
  | "invalid-request-sequence"
  | "request-limit"
  | "resize-epoch-mismatch"
  | "runtime-failed"
  | "stale-request-sequence"
  | "submission-failed";

export type StudioEngineWebGpuBrushExecutionResult =
  | {
      readonly status: "presented";
      readonly receipt: StudioEngineWebGpuBrushReceipt;
    }
  | {
      readonly status: "rejected";
      readonly reason: StudioEngineWebGpuBrushExecutionRejection;
    };

export interface StudioEngineWebGpuBrushStats {
  readonly status: "ready" | "device-lost" | "failed" | "disposed";
  readonly deviceEpoch: number;
  readonly resizeEpoch: number;
  readonly lastPresentedRequestSequence: number;
  readonly width: number;
  readonly height: number;
  readonly surfaceBytes: number;
  readonly instanceCapacity: number;
  readonly instanceBufferAllocations: number;
  readonly surfaceTextureAllocations: number;
  readonly submissions: number;
  readonly completedSubmissionSequence: number;
  readonly inFlightSubmissions: number;
  readonly maxInFlightSubmissions: number;
  readonly renderBundleActive: boolean;
  readonly timestampQueryActive: boolean;
  readonly lastBrushPassMs?: number | null;
  readonly lastPresentPassMs?: number | null;
  readonly cachedViewReuses: number;
  readonly pipelineSwitchesSaved: number;
}
