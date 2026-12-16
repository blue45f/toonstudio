import { vi } from "vitest";

import { normalizeStudioBrushDynamicsSettings } from "../brush/studio-brush-dynamics";
import {
  fingerprintStudioEngineWebGpuTexturedBrushPlanSemantics,
  STUDIO_ENGINE_WEBGPU_TEXTURED_BRUSH_DUAL_TIP_CAPABILITY,
  STUDIO_ENGINE_WEBGPU_TEXTURED_BRUSH_LOWERING_VERSION,
  STUDIO_ENGINE_WEBGPU_TEXTURED_BRUSH_PLAN_VERSION,
  type StudioEngineWebGpuTexturedBrushDab,
  type StudioEngineWebGpuTexturedBrushPlan,
} from "../render/studio-engine-webgpu-textured-brush-plan";
import { adaptStudioDrawElementToCanonicalBrushPlan } from "../brush/canonical-brush-draw-adapter";
import { hashStudioCanonicalBrushPlan } from "../brush/canonical-brush-plan";
import {
  type StudioCanonicalVNextDryMediaCompiledFrame,
  type StudioCanonicalVNextDryMediaPresentationSurfaceBoundary,
  type StudioCanonicalVNextDryMediaTexturedRuntimeBoundary,
} from "./canonical-vnext-dry-media-presentation-controller";

import type {
  StudioEngineWebGpuPresentationFrameLease,
  StudioEngineWebGpuPresentationReceipt,
  StudioEngineWebGpuPresentationSurfaceStats,
} from "../render/studio-engine-webgpu-presentation-surface";
import type {
  StudioEngineWebGpuTexturedBrushFrame,
  StudioEngineWebGpuTexturedBrushReceipt,
} from "../render/studio-engine-webgpu-textured-brush-runtime";
import type { DrawEl } from "../studio-element-model";

function element(): DrawEl {
  return {
    id: "dry-media-vnext-visible-stroke",
    type: "draw",
    kind: "freehand",
    mode: "pen",
    points: [2, 3, 7, 5, 13, 9],
    pressures: [0.2, 0.6, 0.9],
    speeds: [0, 5.4, 7.2],
    stroke: "#334155",
    strokeWidth: 14,
    // Product pointer-start stamps the bounded-flow-v2 seam with causal sampleSpacing on every
    // retained-dynamics pen stroke; the vNext specialist admits only its unit-opacity form.
    opacity: 1,
    paintModel: "bounded-flow-v2",
    sampleSpacing: 1,
    brush: "dry-media",
    brushCatalogId: "dry-media",
    brushDynamics: normalizeStudioBrushDynamicsSettings({
      seed: 91,
      fallbackPressure: 0.45,
      spacingRatio: 0.16,
      scatterRatio: 0,
      taper: { enabled: false },
      tip: { shape: "bristle", softness: 0.15, alphaMapSize: 16 },
      tipLayers: [],
      colorDynamics: {
        backgroundColor: "#ffffff",
        foregroundBackgroundMix: 0,
        foregroundBackgroundJitter: 0,
        hueJitter: 0,
        saturationJitter: 0,
        valueJitter: 0,
      },
      grain: {
        space: "stroke-fixed",
        amount: 0.5,
        scale: 8,
        contrast: 0.65,
        seed: 73,
      },
      width: {
        base: 14,
        min: 0.05,
        max: 4_096,
        mappings: [{
          source: "pressure",
          mode: "multiply",
          from: 0.3,
          to: 1,
          amount: 1,
        }],
        jitter: null,
      },
      opacity: {
        base: 0.9,
        min: 0,
        max: 1,
        mappings: [{
          source: "pressure",
          mode: "multiply",
          from: 0.35,
          to: 1,
          amount: 1,
        }],
        jitter: null,
      },
      flow: { base: 0.75, min: 0, max: 1, mappings: [], jitter: null },
      spacing: { base: 2.24, min: 0.25, max: 4_096, mappings: [], jitter: null },
      scatter: { base: 0, min: 0, max: 4_096, mappings: [], jitter: null },
      angle: { base: -18, min: -180, max: 180, mappings: [], jitter: null },
      roundness: { base: 0.55, min: 0.08, max: 1, mappings: [], jitter: null },
    }),
  };
}

export function compiledFrame(): StudioCanonicalVNextDryMediaCompiledFrame {
  const adapted = adaptStudioDrawElementToCanonicalBrushPlan({
    element: element(),
    sessionEpoch: 1,
    strokeEpoch: 1,
    commandSequence: 1,
    firstSampleSequence: 1,
    firstTimeMilliseconds: 0,
    fallbackSampleIntervalMilliseconds: 4,
    colorSpace: "linear-srgb",
    transform: {
      encoding: "affine-f64-v1",
      m11: 1,
      m12: 0,
      m21: 0,
      m22: 1,
      translateX: 0,
      translateY: 0,
    },
  });
  if (adapted.status !== "ready") {
    throw new Error(`${adapted.reason}:${adapted.path}`);
  }
  const tipPayload = adapted.assets[0];
  if (!tipPayload) throw new Error("expected embedded textured tip");
  const asset = {
    assetIndex: 0,
    role: "tip" as const,
    assetId: tipPayload.assetId,
    contentHash: tipPayload.contentHash,
    width: tipPayload.width,
    height: tipPayload.height,
    channel: tipPayload.channel,
    format: tipPayload.format,
    byteLength: tipPayload.byteLength,
    bytes: new Uint8Array(tipPayload.bytes),
  };
  const composite = Object.freeze({
    porterDuff: "source-over" as const,
    blendMode: "normal" as const,
  });
  const pressures = [0.2, 0.6, 0.9] as const;
  const diameters = [8, 12, 15] as const;
  const alphas = [0.18, 0.5, 0.8] as const;
  const stations = [[2, 3], [7, 5], [13, 9]] as const;
  const dabs = pressures.map((pressure, index) => {
    const previous = stations[Math.max(0, index - 1)]!;
    const next = stations[Math.min(stations.length - 1, index + 1)]!;
    const angleRadians = Math.atan2(next[1] - previous[1], next[0] - previous[0]);
    const majorRadius = diameters[index]! / 2;
    const minorRadius = majorRadius / 2;
    const cosine = Math.cos(angleRadians);
    const sine = Math.sin(angleRadians);
    return {
      index,
      stationX: stations[index]![0],
      stationY: stations[index]![1],
      x: stations[index]![0],
      y: stations[index]![1],
      pressure,
      diameter: diameters[index]!,
      opacity: alphas[index]!,
      flow: 1,
      grainDepth: 0.5,
      color: {
        space: "linear-srgb" as const,
        alphaMode: "straight" as const,
        components: [0.04, 0.07, 0.11, alphas[index]!] as const,
      },
      composite,
      tip: {
        hardness: 0.82,
        roundness: 0.5,
        angleRadians,
        localToDocument: [
          cosine * majorRadius,
          sine * majorRadius,
          -sine * minorRadius,
          cosine * minorRadius,
        ] as const,
      },
    };
  });
  const withoutFingerprint: StudioEngineWebGpuTexturedBrushPlan = {
    kind: "studio-engine-webgpu-textured-brush-plan",
    version: STUDIO_ENGINE_WEBGPU_TEXTURED_BRUSH_PLAN_VERSION,
    loweringVersion: STUDIO_ENGINE_WEBGPU_TEXTURED_BRUSH_LOWERING_VERSION,
    mode: "rebuild",
    strokeId: adapted.plan.strokeId,
    commandSequence: adapted.plan.commandSequence,
    dualTip: STUDIO_ENGINE_WEBGPU_TEXTURED_BRUSH_DUAL_TIP_CAPABILITY,
    textureFormat: "rgba16float",
    colorModel: "scene-linear-premultiplied",
    tip: {
      assetIndex: 0,
      channel: asset.channel,
      filtering: "bilinear",
      edgeMode: "transparent-zero-border",
      hardnessTransfer: "zero-to-one-smoothstep",
    },
    grain: {
      kind: "procedural-integer-noise",
      assetIndex: null,
      space: "stroke",
      scale: 8,
      depth: 0.5,
      contrast: 0.65,
      invert: false,
      seed: adapted.plan.seed,
      originX: 2,
      originY: 3,
      filtering: "integer-cell",
      edgeMode: "infinite",
    },
    grainSamplingSemantics: "specialist-texture-v1",
    assets: [asset],
    dabs,
    batches: [{
      key: `${asset.contentHash}|noise|source-over`,
      tipAssetIndex: 0,
      grainAssetIndex: null,
      porterDuff: "source-over",
      firstInstance: 0,
      instanceCount: dabs.length,
    }],
  };
  const semanticFingerprint =
    fingerprintStudioEngineWebGpuTexturedBrushPlanSemantics(
      withoutFingerprint,
    );
  if (!semanticFingerprint) throw new Error("missing textured fingerprint");
  const texturedPlan = Object.freeze({
    ...withoutFingerprint,
    semanticFingerprint,
  });
  return Object.freeze({
    kind: "studio-canonical-vnext-dry-media-compiled-frame",
    version: 1,
    catalogId: "dry-media",
    canonicalPlan: adapted.plan,
    canonicalPlanHash: hashStudioCanonicalBrushPlan(adapted.plan),
    texturedPlan,
  });
}

export function withTexturedDabs(
  frame: StudioCanonicalVNextDryMediaCompiledFrame,
  dabs: readonly StudioEngineWebGpuTexturedBrushDab[],
): StudioCanonicalVNextDryMediaCompiledFrame {
  const withoutFingerprint: StudioEngineWebGpuTexturedBrushPlan = {
    ...frame.texturedPlan,
    dabs,
    batches: [{
      ...frame.texturedPlan.batches[0]!,
      firstInstance: 0,
      instanceCount: dabs.length,
    }],
    semanticFingerprint: undefined,
  };
  const semanticFingerprint =
    fingerprintStudioEngineWebGpuTexturedBrushPlanSemantics(withoutFingerprint);
  if (!semanticFingerprint) throw new Error("missing replacement fingerprint");
  return Object.freeze({
    ...frame,
    texturedPlan: Object.freeze({
      ...withoutFingerprint,
      semanticFingerprint,
    }),
  });
}

export function qualityDabs(
  count: number,
  path: (index: number) => readonly [number, number],
): readonly StudioEngineWebGpuTexturedBrushDab[] {
  const points = Array.from({ length: count }, (_, index) => path(index));
  return Object.freeze(points.map((point, index) => {
    const previous = points[Math.max(0, index - 1)]!;
    const next = points[Math.min(points.length - 1, index + 1)]!;
    const angleRadians = Math.atan2(next[1] - previous[1], next[0] - previous[0]);
    const pressure = 0.16 + index / Math.max(1, count - 1) * 0.78;
    const diameter = 7 + pressure * 9;
    const alpha = 0.12 + pressure * 0.62;
    const majorRadius = diameter / 2;
    const minorRadius = majorRadius * 0.42;
    const cosine = Math.cos(angleRadians);
    const sine = Math.sin(angleRadians);
    return Object.freeze({
      index,
      stationX: point[0],
      stationY: point[1],
      x: point[0],
      y: point[1],
      pressure,
      diameter,
      opacity: alpha,
      flow: 1,
      grainDepth: 0.5,
      color: {
        space: "linear-srgb",
        alphaMode: "straight",
        components: [0.04, 0.07, 0.11, alpha] as const,
      },
      composite: {
        porterDuff: "source-over",
        blendMode: "normal",
      },
      tip: {
        hardness: 0.82,
        roundness: 0.42,
        angleRadians,
        localToDocument: [
          cosine * majorRadius,
          sine * majorRadius,
          -sine * minorRadius,
          cosine * minorRadius,
        ] as const,
      },
    } satisfies StudioEngineWebGpuTexturedBrushDab);
  }));
}

function stats(): StudioEngineWebGpuPresentationSurfaceStats {
  return {
    status: "ready",
    configured: true,
    deviceEpoch: 1,
    presentationEpoch: 2,
    resizeEpoch: 3,
    viewportEpoch: 4,
    flipEpoch: 5,
    workSurfaceEpoch: 6,
    lastAcceptedRequestSequence: 0,
    lastPresentedRequestSequence: 0,
    frameActive: false,
    producerWriteInFlight: false,
    presentationInFlight: false,
    contentInitialized: false,
    contentGeneration: 0,
    contentFingerprint: null,
    surfaceTextureAllocations: 1,
    presentations: 0,
  };
}

export function lease(requestSequence: number): StudioEngineWebGpuPresentationFrameLease {
  return {
    kind: "studio-engine-webgpu-presentation-frame-lease",
    revision: 2,
    requestSequence,
    deviceEpoch: 1,
    presentationEpoch: 2,
    resizeEpoch: 3,
    viewportEpoch: 4,
    flipEpoch: 5,
    sourceFrameFingerprint: "",
    workSurface: {
      kind: "studio-engine-webgpu-shared-linear-work-surface",
      revision: 2,
      texture: {} as GPUTexture,
      view: {} as GPUTextureView,
      format: "rgba16float",
      usage: 31,
      colorModel: "scene-linear-premultiplied",
      workingColorSpace: "linear-srgb",
      width: 512,
      height: 512,
      byteLength: 512 * 512 * 8,
      workSurfaceEpoch: 6,
    },
    configuration: {
      presentationEpoch: 2,
      resizeEpoch: 3,
      viewportEpoch: 4,
      flipEpoch: 5,
      cssWidth: 512,
      cssHeight: 512,
      dpr: 1,
      physicalWidth: 512,
      physicalHeight: 512,
      surfacePixels: 512 * 512,
      surfaceBytes: 512 * 512 * 8,
      viewport: {
        logicalWidth: 512,
        logicalHeight: 512,
        scaleX: 1,
        scaleY: 1,
        offsetX: 0,
        offsetY: 0,
        flipX: false,
        flipY: false,
      },
      documentToSurface: {
        m11: 1,
        m12: 0,
        m21: 0,
        m22: 1,
        dx: 0,
        dy: 0,
      },
    },
    contentAtAcquire: {
      initialized: false,
      generation: 0,
      fingerprint: null,
    },
  };
}

function runtimeReceipt(
  request: StudioEngineWebGpuTexturedBrushFrame,
): StudioEngineWebGpuTexturedBrushReceipt {
  return {
    kind: "studio-engine-webgpu-textured-brush-receipt",
    revision: 1,
    backend: "webgpu",
    textureFormat: "rgba16float",
    colorModel: "scene-linear-premultiplied",
    requestSequence: request.requestSequence,
    deviceEpoch: request.deviceEpoch,
    mode: request.plan.mode,
    strokeId: request.plan.strokeId,
    commandSequence: request.plan.commandSequence,
    dabCount: request.plan.dabs.length,
    batchCount: request.plan.batches.length,
    assetCount: request.plan.assets.length,
    assetBytes: request.plan.assets.reduce((sum, asset) => sum + asset.byteLength, 0),
    batchKeys: request.plan.batches.map(({ key }) => key),
    planSemanticFingerprint: request.plan.semanticFingerprint ?? null,
    grainSamplingSemantics: "specialist-texture-v1",
    nativeR8GrainSourceKey: null,
    nativeR8GrainTextureBytes: 0,
    renderTarget: "presentation",
    sourceFrameFingerprint: request.plan.semanticFingerprint!,
    workSurfaceEpoch: 6,
    baseContentGeneration: 0,
    baseContentFingerprint: null,
    contentGeneration: request.requestSequence,
    contentFingerprint: `sha256:${"a".repeat(64)}`,
    queueState: "completed",
    complete: true,
  };
}

function presentationReceipt(
  requestSequence: number,
  sourceFrameFingerprint: string,
): StudioEngineWebGpuPresentationReceipt {
  return {
    kind: "studio-engine-webgpu-presentation-receipt",
    revision: 2,
    backend: "webgpu",
    requestSequence,
    sourceFrameFingerprint,
    deviceEpoch: 1,
    presentationEpoch: 2,
    resizeEpoch: 3,
    viewportEpoch: 4,
    flipEpoch: 5,
    workSurfaceEpoch: 6,
    mode: "rebuild",
    baseContentGeneration: 0,
    baseContentFingerprint: null,
    contentGeneration: requestSequence,
    contentFingerprint: `sha256:${"a".repeat(64)}`,
    width: 512,
    height: 512,
    textureFormat: "rgba16float",
    canvasFormat: "bgra8unorm",
    colorModel: "scene-linear-premultiplied",
    workingColorSpace: "linear-srgb",
    presentationColorSpace: "srgb",
    alphaMode: "premultiplied",
    queueState: "completed",
    presentationState: "presented",
    visible: true,
    complete: true,
  };
}

export function boundaries() {
  let currentStats = stats();
  const frames = new Map<number, StudioEngineWebGpuPresentationFrameLease>();
  const abortFrame = vi.fn(() => ({ status: "aborted" as const }));
  const surface: StudioCanonicalVNextDryMediaPresentationSurfaceBoundary = {
    stats: () => currentStats,
    beginFrame(request) {
      const frame = {
        ...lease(request.requestSequence),
        sourceFrameFingerprint: request.sourceFrameFingerprint,
      };
      frames.set(request.requestSequence, frame);
      currentStats = {
        ...currentStats,
        lastAcceptedRequestSequence: request.requestSequence,
      };
      return { status: "ready", frame };
    },
    abortFrame,
    async presentFrame(frame) {
      const receipt = presentationReceipt(
        frame.requestSequence,
        frame.sourceFrameFingerprint,
      );
      currentStats = {
        ...currentStats,
        lastPresentedRequestSequence: frame.requestSequence,
        contentInitialized: true,
        contentGeneration: frame.requestSequence,
      };
      return { status: "presented", receipt };
    },
    authorizesVisibility: () => true,
  };
  const executions: StudioEngineWebGpuTexturedBrushFrame[] = [];
  const runtime: StudioCanonicalVNextDryMediaTexturedRuntimeBoundary = {
    async execute(request) {
      executions.push(request);
      return { status: "completed", receipt: runtimeReceipt(request) };
    },
  };
  return { surface, runtime, executions, abortFrame, frames };
}
