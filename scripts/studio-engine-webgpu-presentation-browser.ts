/** 실제 Chromium의 공유 RGBA16F owner와 presentationOnly runtime을 같은 GPU에서 검증한다. */

import {
  createStudioEngineWebGpuPresentationSurface,
  type StudioEngineWebGpuPresentationFrameLease,
  type StudioEngineWebGpuPresentationLayout,
} from "../apps/web/src/domains/creator/render/studio-engine-webgpu-presentation-surface";
import {
  fingerprintStudioEngineWebGpuTexturedBrushPlanSemantics,
  type StudioEngineWebGpuTexturedBrushPlan,
} from "../apps/web/src/domains/creator/render/studio-engine-webgpu-textured-brush-plan";
import {
  createStudioEngineWebGpuTexturedBrushRuntime,
} from "../apps/web/src/domains/creator/render/studio-engine-webgpu-textured-brush-runtime";

import {
  adapterInfo, createPresentationDeviceDiagnostics, initialPresentationFailureEvidence,
} from "./lib/studio-engine-presentation-browser-diagnostics";
import {
  BUFFER_COPY_DST,
  BUFFER_COPY_SRC,
  DEVICE_LOSS_TIMEOUT_MS,
  INITIAL_DEVICE_EPOCH,
  MAP_READ,
  align,
  capabilities,
  frameRequest,
  invariant,
  planWithFingerprint,
  type BrowserPresentationResult,
  type CanvasPresentationEvidence,
  type LinearSurfaceEvidence,
} from "./lib/studio-engine-presentation-browser-fixtures";

const ROW_ALIGNMENT = 256;
const RGBA16_BYTES_PER_PIXEL = 8;
let lifecycleDiagnostics: ReturnType<typeof createPresentationDeviceDiagnostics> | null = null;

declare global {
  interface Window {
    __studioEngineWebGpuPresentationResult?: BrowserPresentationResult;
  }
}

function float16ToFloat32(value: number): number {
  const sign = (value & 0x8000) === 0 ? 1 : -1;
  const exponent = (value >>> 10) & 0x1f;
  const fraction = value & 0x03ff;
  if (exponent === 0) {
    return sign * (fraction === 0 ? 0 : 2 ** -14 * (fraction / 1024));
  }
  if (exponent === 0x1f) return fraction === 0 ? sign * Infinity : Number.NaN;
  return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
}

function layout(
  presentationEpoch: number,
  resizeEpoch: number,
  viewportEpoch: number,
  flipEpoch: number,
  cssWidth: number,
  cssHeight: number,
  flipX: boolean,
): StudioEngineWebGpuPresentationLayout {
  return {
    presentationEpoch,
    resizeEpoch,
    viewportEpoch,
    flipEpoch,
    cssWidth,
    cssHeight,
    dpr: 2,
    viewport: {
      logicalWidth: cssWidth,
      logicalHeight: cssHeight,
      scaleX: 1,
      scaleY: 1,
      offsetX: 0,
      offsetY: 0,
      flipX,
      flipY: false,
    },
  };
}

async function readLinearSurface(
  device: GPUDevice,
  frame: StudioEngineWebGpuPresentationFrameLease,
): Promise<LinearSurfaceEvidence> {
  const { width, height, texture } = frame.workSurface;
  const bytesPerRow = align(width * RGBA16_BYTES_PER_PIXEL, ROW_ALIGNMENT);
  const buffer = device.createBuffer({
    label: "Studio presentation browser RGBA16F readback",
    size: bytesPerRow * height,
    usage: MAP_READ | BUFFER_COPY_DST,
  });
  try {
    const encoder = device.createCommandEncoder({
      label: "Studio presentation browser RGBA16F copy",
    });
    encoder.copyTextureToBuffer(
      { texture },
      { buffer, bytesPerRow, rowsPerImage: height },
      { width, height, depthOrArrayLayers: 1 },
    );
    device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const words = new Uint16Array(buffer.getMappedRange());
    let nonZeroAlphaPixels = 0;
    let maxAlpha = 0;
    let left = width;
    let top = height;
    let right = -1;
    let bottom = -1;
    const wordsPerRow = bytesPerRow / Uint16Array.BYTES_PER_ELEMENT;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const alpha = float16ToFloat32(words[y * wordsPerRow + x * 4 + 3]!);
        if (alpha > 0) {
          nonZeroAlphaPixels += 1;
          maxAlpha = Math.max(maxAlpha, alpha);
          left = Math.min(left, x);
          top = Math.min(top, y);
          right = Math.max(right, x);
          bottom = Math.max(bottom, y);
        }
      }
    }
    return {
      width,
      height,
      bytesPerRow,
      nonZeroAlphaPixels,
      maxAlpha,
      bounds: right >= left ? { left, top, right, bottom } : null,
    };
  } finally {
    if (buffer.mapState === "mapped") buffer.unmap();
    buffer.destroy();
  }
}

async function readPresentedCanvas(
  source: OffscreenCanvas,
): Promise<CanvasPresentationEvidence> {
  try {
    if (typeof source.transferToImageBitmap !== "function") {
      return {
        available: false,
        reason: "transferToImageBitmap-unavailable",
        nonZeroAlphaPixels: 0,
        maxRed: 0,
        maxAlpha: 0,
      };
    }
    const bitmap = source.transferToImageBitmap();
    try {
      const readback = new OffscreenCanvas(source.width, source.height);
      const context = readback.getContext("2d", { willReadFrequently: true });
      if (!context) {
        return {
          available: false,
          reason: "2d-readback-unavailable",
          nonZeroAlphaPixels: 0,
          maxRed: 0,
          maxAlpha: 0,
        };
      }
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, source.width, source.height).data;
      let nonZeroAlphaPixels = 0;
      let maxRed = 0;
      let maxAlpha = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        const alpha = pixels[index + 3]!;
        if (alpha > 0) nonZeroAlphaPixels += 1;
        maxRed = Math.max(maxRed, pixels[index]!);
        maxAlpha = Math.max(maxAlpha, alpha);
      }
      return {
        available: true,
        reason: null,
        nonZeroAlphaPixels,
        maxRed,
        maxAlpha,
      };
    } finally {
      bitmap.close();
    }
  } catch (error) {
    return {
      available: false,
      reason: error instanceof Error ? error.message : String(error),
      nonZeroAlphaPixels: 0,
      maxRed: 0,
      maxAlpha: 0,
    };
  }
}

async function run(): Promise<BrowserPresentationResult> {
  const browserCapabilities = capabilities();
  if (!browserCapabilities.webgpu) {
    return {
      status: "unsupported",
      reason: "webgpu-unavailable",
      message: "navigator.gpu is unavailable",
      capabilities: browserCapabilities,
    };
  }
  if (!browserCapabilities.offscreenCanvas) {
    return {
      status: "unsupported",
      reason: "offscreen-canvas-unavailable",
      message: "OffscreenCanvas is unavailable",
      capabilities: browserCapabilities,
    };
  }

  const adapter = await navigator.gpu.requestAdapter({
    powerPreference: "high-performance",
  });
  if (!adapter) {
    return {
      status: "unsupported",
      reason: "adapter-unavailable",
      message: "navigator.gpu.requestAdapter returned null",
      capabilities: browserCapabilities,
    };
  }

  let device: GPUDevice;
  try {
    device = await adapter.requestDevice();
  } catch (error) {
    return {
      status: "unsupported",
      reason: "device-request-failed",
      message: error instanceof Error ? error.message : String(error),
      capabilities: browserCapabilities,
    };
  }

  const lostPromise = device.lost;
  const lifecycle = createPresentationDeviceDiagnostics(lostPromise);
  lifecycleDiagnostics = lifecycle;
  lifecycle.instrumentDestroy(device);
  const canvas = new OffscreenCanvas(1, 1);
  const context = canvas.getContext("webgpu");
  if (!context) {
    device.destroy();
    return {
      status: "unsupported",
      reason: "context-unavailable",
      message: 'OffscreenCanvas.getContext("webgpu") returned null',
      capabilities: browserCapabilities,
    };
  }

  const uncapturedErrors: string[] = [];
  device.addEventListener("uncapturederror", (event) => {
    uncapturedErrors.push(event.error.message);
  });
  device.pushErrorScope("validation");
  const canvasFormat = navigator.gpu.getPreferredCanvasFormat();
  invariant(
    canvasFormat === "bgra8unorm" || canvasFormat === "rgba8unorm",
    `unsupported canvas format ${canvasFormat}`,
  );
  const presentationResult = createStudioEngineWebGpuPresentationSurface({
    device,
    context,
    canvas,
    canvasFormat,
    initialDeviceEpoch: INITIAL_DEVICE_EPOCH,
    ownsDevice: false,
    onDeviceLost: lifecycle.onOwnerDeviceLost,
  });
  if (presentationResult.status !== "ready") {
    throw new Error(`presentation surface creation failed: ${presentationResult.reason}`);
  }
  const presentation = presentationResult.surface;
  const runtimeResult = createStudioEngineWebGpuTexturedBrushRuntime({
    device,
    presentationOnly: true,
    initialDeviceEpoch: INITIAL_DEVICE_EPOCH,
    ownsDevice: false,
    onDeviceLost: lifecycle.onProducerDeviceLost,
  });
  if (runtimeResult.status !== "ready") {
    throw new Error(`textured presentation runtime creation failed: ${runtimeResult.reason}`);
  }
  const runtime = runtimeResult.runtime;
  const plan = planWithFingerprint();
  const sourceFrameFingerprint =
    fingerprintStudioEngineWebGpuTexturedBrushPlanSemantics(plan);
  invariant(sourceFrameFingerprint, "source frame fingerprint unavailable");

  const firstLayout = layout(1, 1, 1, 1, 80, 48, false);
  const firstConfiguration = presentation.configure(firstLayout);
  invariant(
    firstConfiguration.status === "ready",
    `initial presentation configure failed: ${firstConfiguration.status}`,
  );
  const missingLease = await runtime.execute({
    requestSequence: 1,
    deviceEpoch: INITIAL_DEVICE_EPOCH,
    plan,
  });
  invariant(
    missingLease.status === "rejected"
      && missingLease.reason === "presentation-lease-required",
    "presentationOnly runtime did not fail closed without a lease",
  );

  const firstFrameResult = presentation.beginFrame(
    frameRequest(1, firstLayout, sourceFrameFingerprint),
  );
  invariant(
    firstFrameResult.status === "ready",
    `initial beginFrame failed: ${firstFrameResult.status}`,
  );
  const firstRender = await runtime.execute({
    requestSequence: 1,
    deviceEpoch: INITIAL_DEVICE_EPOCH,
    plan,
    presentationLease: firstFrameResult.frame,
  });
  invariant(
    firstRender.status === "completed",
    `initial textured render failed: ${firstRender.status}`,
  );
  invariant(
    firstRender.receipt.renderTarget === "presentation",
    "textured runtime did not render into the shared presentation target",
  );
  lifecycle.observe("before-readback", presentation.stats());
  const firstLinearSurface = await readLinearSurface(device, firstFrameResult.frame);
  lifecycle.observe("after-readback", presentation.stats());
  invariant(
    firstLinearSurface.nonZeroAlphaPixels > 0 && firstLinearSurface.maxAlpha > 0.5,
    "shared RGBA16F surface did not contain the deterministic textured dab",
  );
  lifecycle.observe("before-present", presentation.stats());
  const firstPresentation = await presentation.presentFrame(
    firstFrameResult.frame,
    firstRender.receipt,
  );
  lifecycle.observe("after-present", presentation.stats());
  invariant(
    firstPresentation.status === "presented",
    `initial present failed: ${initialPresentationFailureEvidence({
      result: firstPresentation, adapter, device, canvasFormat, configuration: firstConfiguration,
      frame: firstFrameResult.frame, producerReceipt: firstRender.receipt,
      presentation, uncapturedErrors, lifecycle,
    })}`,
  );
  lifecycle.observe("followup-contracts", presentation.stats());
  const firstCanvas = await readPresentedCanvas(canvas);
  if (firstCanvas.available) {
    invariant(
      firstCanvas.nonZeroAlphaPixels > 0
        && firstCanvas.maxRed > 0
        && firstCanvas.maxAlpha > 0,
      "presented browser canvas did not contain visible pixels",
    );
  }
  const firstVisibility = presentation.visibility();
  invariant(
    firstVisibility.visible
      && presentation.authorizesVisibility(firstPresentation.receipt),
    "completed presentation receipt did not authorize visibility",
  );

  const appendPlanWithoutFingerprint: StudioEngineWebGpuTexturedBrushPlan = {
    ...plan,
    semanticFingerprint: undefined,
    mode: "append",
    strokeId: "presentation-browser-append",
    commandSequence: 2,
    dabs: plan.dabs.map((dab) => ({
      ...dab,
      index: dab.index,
      x: dab.x + 8,
      stationX: dab.stationX + 8,
    })),
  };
  const appendSourceFrameFingerprint =
    fingerprintStudioEngineWebGpuTexturedBrushPlanSemantics(
      appendPlanWithoutFingerprint,
    );
  invariant(
    appendSourceFrameFingerprint,
    "append source frame fingerprint unavailable",
  );
  const appendPlan: StudioEngineWebGpuTexturedBrushPlan = {
    ...appendPlanWithoutFingerprint,
    semanticFingerprint: appendSourceFrameFingerprint,
  };
  const appendFrameResult = presentation.beginFrame(
    frameRequest(2, firstLayout, appendSourceFrameFingerprint),
  );
  invariant(
    appendFrameResult.status === "ready",
    `append beginFrame failed: ${appendFrameResult.status}`,
  );
  const appendRender = await runtime.execute({
    requestSequence: 2,
    deviceEpoch: INITIAL_DEVICE_EPOCH,
    plan: appendPlan,
    presentationLease: appendFrameResult.frame,
  });
  invariant(
    appendRender.status === "completed",
    `append textured render failed: ${appendRender.status}`,
  );
  invariant(
    appendRender.receipt.baseContentGeneration
      === firstRender.receipt.contentGeneration
      && appendRender.receipt.baseContentFingerprint
        === firstRender.receipt.contentFingerprint
      && appendRender.receipt.contentGeneration !== null
      && firstRender.receipt.contentGeneration !== null
      && appendRender.receipt.contentGeneration
        > firstRender.receipt.contentGeneration
      && appendRender.receipt.contentFingerprint !== null
      && appendRender.receipt.contentFingerprint
        !== firstRender.receipt.contentFingerprint,
    "append content authority did not chain from the presented rebuild",
  );
  const appendPresentation = await presentation.presentFrame(
    appendFrameResult.frame,
    appendRender.receipt,
  );
  invariant(
    appendPresentation.status === "presented",
    `append present failed: ${appendPresentation.status}`,
  );

  const secondLayout = layout(2, 2, 2, 2, 64, 40, true);
  const secondConfiguration = presentation.configure(secondLayout);
  invariant(
    secondConfiguration.status === "ready",
    `resize configure failed: ${secondConfiguration.status}`,
  );
  const secondFrameResult = presentation.beginFrame(
    frameRequest(3, secondLayout, sourceFrameFingerprint),
  );
  invariant(
    secondFrameResult.status === "ready",
    `resized beginFrame failed: ${secondFrameResult.status}`,
  );
  const secondRender = await runtime.execute({
    requestSequence: 3,
    deviceEpoch: INITIAL_DEVICE_EPOCH,
    plan,
    presentationLease: secondFrameResult.frame,
  });
  invariant(
    secondRender.status === "completed",
    `resized textured render failed: ${secondRender.status}`,
  );
  const secondLinearSurface = await readLinearSurface(device, secondFrameResult.frame);
  invariant(
    secondLinearSurface.nonZeroAlphaPixels > 0
      && secondFrameResult.frame.configuration.viewport.flipX,
    "resized/flipped shared surface evidence is incomplete",
  );
  const secondPresentation = await presentation.presentFrame(
    secondFrameResult.frame,
    secondRender.receipt,
  );
  invariant(
    secondPresentation.status === "presented",
    `resized present failed: ${secondPresentation.status}`,
  );
  invariant(
    secondPresentation.receipt.workSurfaceEpoch
      > firstPresentation.receipt.workSurfaceEpoch,
    "physical resize did not allocate a new work-surface epoch",
  );

  const thirdFrameResult = presentation.beginFrame(
    frameRequest(4, secondLayout, sourceFrameFingerprint),
  );
  invariant(thirdFrameResult.status === "ready", "third beginFrame failed");
  const invalidStaleLease: StudioEngineWebGpuPresentationFrameLease = {
    ...thirdFrameResult.frame,
    presentationEpoch: firstLayout.presentationEpoch,
  };
  const staleRuntime = await runtime.execute({
    requestSequence: 4,
    deviceEpoch: INITIAL_DEVICE_EPOCH,
    plan,
    presentationLease: invalidStaleLease,
  });
  invariant(
    staleRuntime.status === "rejected"
      && staleRuntime.reason === "presentation-lease-invalid",
    "textured runtime did not reject a stale presentation lease",
  );
  const staleOwner = await presentation.presentFrame(
    firstFrameResult.frame,
    firstRender.receipt,
  );
  invariant(
    staleOwner.status === "rejected" && staleOwner.reason === "invalid-frame",
    "presentation owner accepted a retired pre-resize lease",
  );
  const aborted = presentation.abortFrame(thirdFrameResult.frame);
  invariant(aborted.status === "aborted", "active frame was not abortable");

  runtime.dispose();
  presentation.dispose();
  const disposedVisibility = presentation.visibility();
  const disposedStats = presentation.stats();
  const configureAfterDispose = presentation.configure(secondLayout);

  const ownershipProbe = device.createBuffer({
    label: "Studio presentation external-device ownership probe",
    size: 16,
    usage: BUFFER_COPY_SRC | BUFFER_COPY_DST,
  });
  try {
    device.queue.writeBuffer(ownershipProbe, 0, new Uint32Array([0x51a7face]));
    await device.queue.onSubmittedWorkDone();
  } finally {
    ownershipProbe.destroy();
  }
  const externallyOwnedDeviceUsable = true;

  const validationError = await device.popErrorScope();
  lifecycle.markIntentionalDestroy(presentation.stats());
  device.destroy();
  const lost = await Promise.race([
    lostPromise,
    new Promise<GPUDeviceLostInfo>((_, reject) => {
      globalThis.setTimeout(
        () => reject(new Error("device loss did not settle after explicit destroy")),
        DEVICE_LOSS_TIMEOUT_MS,
      );
    }),
  ]);

  return {
    status: "ok",
    backend: "real-chromium-webgpu-presentation",
    capabilities: browserCapabilities,
    adapterInfo: adapterInfo(adapter),
    canvasFormat,
    initial: {
      configuration: {
        physicalWidth: firstConfiguration.configuration.physicalWidth,
        physicalHeight: firstConfiguration.configuration.physicalHeight,
        dpr: firstConfiguration.configuration.dpr,
        presentationEpoch: firstConfiguration.configuration.presentationEpoch,
        resizeEpoch: firstConfiguration.configuration.resizeEpoch,
        viewportEpoch: firstConfiguration.configuration.viewportEpoch,
        flipEpoch: firstConfiguration.configuration.flipEpoch,
      },
      missingLeaseReason: missingLease.reason,
      renderReceipt: {
        requestSequence: firstRender.receipt.requestSequence,
        renderTarget: firstRender.receipt.renderTarget,
        sourceFrameFingerprint: firstRender.receipt.sourceFrameFingerprint,
        workSurfaceEpoch: firstRender.receipt.workSurfaceEpoch,
        complete: firstRender.receipt.complete,
      },
      presentationReceipt: {
        requestSequence: firstPresentation.receipt.requestSequence,
        sourceFrameFingerprint: firstPresentation.receipt.sourceFrameFingerprint,
        workSurfaceEpoch: firstPresentation.receipt.workSurfaceEpoch,
        width: firstPresentation.receipt.width,
        height: firstPresentation.receipt.height,
        visible: firstPresentation.receipt.visible,
        complete: firstPresentation.receipt.complete,
      },
      visibilityAuthorized: firstVisibility.visible,
      linearSurface: firstLinearSurface,
      canvas: firstCanvas,
    },
    resized: {
      allocation: secondConfiguration.allocation,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      workSurfaceEpoch: secondPresentation.receipt.workSurfaceEpoch,
      linearSurface: secondLinearSurface,
      receiptWidth: secondPresentation.receipt.width,
      receiptHeight: secondPresentation.receipt.height,
      flipX: secondFrameResult.frame.configuration.viewport.flipX,
    },
    contentAuthority: {
      initialGeneration: firstPresentation.receipt.contentGeneration,
      initialFingerprint: firstPresentation.receipt.contentFingerprint,
      appendBaseGeneration:
        appendPresentation.receipt.baseContentGeneration,
      appendBaseFingerprint:
        appendPresentation.receipt.baseContentFingerprint
        ?? "",
      appendGeneration: appendPresentation.receipt.contentGeneration,
      appendFingerprint: appendPresentation.receipt.contentFingerprint,
      chainLinked:
        appendPresentation.receipt.baseContentGeneration
          === firstPresentation.receipt.contentGeneration
        && appendPresentation.receipt.baseContentFingerprint
          === firstPresentation.receipt.contentFingerprint,
    },
    staleLease: {
      runtimeStatus: staleRuntime.status,
      runtimeReason: "reason" in staleRuntime ? staleRuntime.reason : null,
      ownerStatus: staleOwner.status,
      ownerReason: "reason" in staleOwner ? staleOwner.reason : null,
      abortStatus: aborted.status,
    },
    disposal: {
      visibilityReason:
        disposedVisibility.visible ? null : disposedVisibility.reason,
      surfaceStatus: disposedStats.status,
      configureStatus: configureAfterDispose.status,
      configureReason:
        "reason" in configureAfterDispose ? configureAfterDispose.reason : null,
      externallyOwnedDeviceUsable,
      deviceLossReason: lost.reason,
    },
    diagnostics: {
      uncapturedErrors,
      validationError: validationError?.message ?? null,
      deviceLifecycle: lifecycle.snapshot(),
    },
  };
}

void run().then(
  (result) => {
    window.__studioEngineWebGpuPresentationResult = result;
  },
  (error: unknown) => {
    window.__studioEngineWebGpuPresentationResult = {
      status: "error",
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack ?? null : null,
      capabilities: capabilities(),
      deviceLifecycle: lifecycleDiagnostics?.snapshot() ?? null,
    };
  },
);
