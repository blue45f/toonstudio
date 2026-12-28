import {
  fingerprintStudioEngineWebGpuTexturedBrushPlanSemantics,
  type StudioEngineWebGpuTexturedBrushPlan,
} from "../../apps/web/src/domains/creator/render/studio-engine-webgpu-textured-brush-plan";
import { sha256HexPortable } from "../../apps/web/src/domains/creator/studio-sha256";

import type {
  StudioEngineWebGpuPresentationLayout,
} from "../../apps/web/src/domains/creator/render/studio-engine-webgpu-presentation-surface";
import type {
  BrowserCapabilities,
  PresentationDeviceReport,
} from "./studio-engine-presentation-browser-diagnostics";

export const INITIAL_DEVICE_EPOCH = 1;
export const MAP_READ = 0x0001;
export const BUFFER_COPY_DST = 0x0008;
export const BUFFER_COPY_SRC = 0x0004;
export const DEVICE_LOSS_TIMEOUT_MS = 5_000;

export interface PixelBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface LinearSurfaceEvidence {
  readonly width: number;
  readonly height: number;
  readonly bytesPerRow: number;
  readonly nonZeroAlphaPixels: number;
  readonly maxAlpha: number;
  readonly bounds: PixelBounds | null;
}

export interface CanvasPresentationEvidence {
  readonly available: boolean;
  readonly reason: string | null;
  readonly nonZeroAlphaPixels: number;
  readonly maxRed: number;
  readonly maxAlpha: number;
}

export type BrowserPresentationResult =
  | Readonly<{
      status: "ok";
      backend: "real-chromium-webgpu-presentation";
      capabilities: BrowserCapabilities;
      adapterInfo: {
        vendor: string;
        architecture: string;
        device: string;
        description: string;
        isFallbackAdapter: boolean | null;
      };
      canvasFormat: GPUTextureFormat;
      initial: {
        configuration: {
          physicalWidth: number;
          physicalHeight: number;
          dpr: number;
          presentationEpoch: number;
          resizeEpoch: number;
          viewportEpoch: number;
          flipEpoch: number;
        };
        missingLeaseReason: string;
        renderReceipt: {
          requestSequence: number;
          renderTarget: string;
          sourceFrameFingerprint: string;
          workSurfaceEpoch: number | null;
          complete: boolean;
        };
        presentationReceipt: {
          requestSequence: number;
          sourceFrameFingerprint: string;
          workSurfaceEpoch: number;
          width: number;
          height: number;
          visible: boolean;
          complete: boolean;
        };
        visibilityAuthorized: boolean;
        linearSurface: LinearSurfaceEvidence;
        canvas: CanvasPresentationEvidence;
      };
      resized: {
        allocation: string;
        canvasWidth: number;
        canvasHeight: number;
        workSurfaceEpoch: number;
        linearSurface: LinearSurfaceEvidence;
        receiptWidth: number;
        receiptHeight: number;
        flipX: boolean;
      };
      contentAuthority: {
        initialGeneration: number;
        initialFingerprint: string;
        appendBaseGeneration: number;
        appendBaseFingerprint: string;
        appendGeneration: number;
        appendFingerprint: string;
        chainLinked: boolean;
      };
      staleLease: {
        runtimeStatus: string;
        runtimeReason: string | null;
        ownerStatus: string;
        ownerReason: string | null;
        abortStatus: string;
      };
      disposal: {
        visibilityReason: string | null;
        surfaceStatus: string;
        configureStatus: string;
        configureReason: string | null;
        externallyOwnedDeviceUsable: boolean;
        deviceLossReason: string;
      };
      diagnostics: {
        uncapturedErrors: readonly string[];
        validationError: string | null;
        deviceLifecycle: PresentationDeviceReport;
      };
    }>
  | Readonly<{
      status: "unsupported";
      reason:
        | "adapter-unavailable"
        | "context-unavailable"
        | "device-request-failed"
        | "offscreen-canvas-unavailable"
        | "webgpu-unavailable";
      message: string;
      capabilities: BrowserCapabilities;
    }>
  | Readonly<{
      status: "error";
      message: string;
      stack: string | null;
      capabilities: BrowserCapabilities;
      deviceLifecycle: PresentationDeviceReport | null;
    }>;

export function capabilities(): BrowserCapabilities {
  const offscreenCanvas = typeof OffscreenCanvas !== "undefined";
  let webgpuCanvasContext = false;
  if (offscreenCanvas) {
    try {
      webgpuCanvasContext = new OffscreenCanvas(1, 1).getContext("webgpu") !== null;
    } catch {
      webgpuCanvasContext = false;
    }
  }
  return {
    webgpu: typeof navigator.gpu !== "undefined",
    offscreenCanvas,
    webgpuCanvasContext,
    userAgent: navigator.userAgent,
  };
}

export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function align(value: number, alignment: number): number {
  return Math.ceil(value / alignment) * alignment;
}

export function planWithFingerprint(): StudioEngineWebGpuTexturedBrushPlan {
  const bytes = new Uint8Array([255, 255, 255, 255]);
  const plan: StudioEngineWebGpuTexturedBrushPlan = {
    kind: "studio-engine-webgpu-textured-brush-plan",
    version: 1,
    loweringVersion: 1,
    mode: "rebuild",
    strokeId: "presentation-browser-stroke",
    commandSequence: 1,
    dualTip: "extension-required",
    textureFormat: "rgba16float",
    colorModel: "scene-linear-premultiplied",
    tip: {
      assetIndex: 0,
      channel: "alpha",
      filtering: "bilinear",
      edgeMode: "transparent-zero-border",
      hardnessTransfer: "zero-to-one-smoothstep",
    },
    grain: null,
    assets: [{
      assetIndex: 0,
      role: "tip",
      assetId: "presentation-browser-solid-tip",
      contentHash: `sha256:${sha256HexPortable(bytes)}`,
      width: 2,
      height: 2,
      channel: "alpha",
      format: "r8-unorm",
      byteLength: bytes.byteLength,
      bytes,
    }],
    dabs: [{
      index: 0,
      stationX: 20,
      stationY: 16,
      x: 20,
      y: 16,
      pressure: 0.75,
      diameter: 14,
      opacity: 1,
      flow: 1,
      grainDepth: 0,
      color: {
        space: "linear-srgb",
        alphaMode: "straight",
        components: [1, 0.04, 0.01, 1],
      },
      composite: { porterDuff: "source-over", blendMode: "normal" },
      tip: {
        hardness: 0.9,
        roundness: 1,
        angleRadians: 0,
        localToDocument: [7, 0, 0, 7],
      },
    }],
    batches: [{
      key: "presentation-browser-solid-tip|none|source-over",
      tipAssetIndex: 0,
      grainAssetIndex: null,
      porterDuff: "source-over",
      firstInstance: 0,
      instanceCount: 1,
    }],
  };
  const semanticFingerprint =
    fingerprintStudioEngineWebGpuTexturedBrushPlanSemantics(plan);
  invariant(semanticFingerprint, "textured plan semantic fingerprint failed");
  return { ...plan, semanticFingerprint };
}

export function frameRequest(
  requestSequence: number,
  activeLayout: StudioEngineWebGpuPresentationLayout,
  sourceFrameFingerprint: string,
) {
  return {
    requestSequence,
    deviceEpoch: INITIAL_DEVICE_EPOCH,
    presentationEpoch: activeLayout.presentationEpoch,
    resizeEpoch: activeLayout.resizeEpoch,
    viewportEpoch: activeLayout.viewportEpoch,
    flipEpoch: activeLayout.flipEpoch,
    sourceFrameFingerprint,
  };
}
