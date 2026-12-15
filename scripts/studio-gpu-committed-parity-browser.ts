/**
 * Browser entry for the Canvas2D/WebGPU committed-render golden-pixel harness. Loaded as a bare
 * module script by verify-studio-gpu-committed-parity.mts's synthetic document; never imported by
 * the application itself.
 *
 * Renders a small set of deterministic causal pen strokes through both the Canvas2D oracle
 * StudioPage actually calls (planStudioCausalInk + fillStudioCausalInkDabs) and a standalone
 * StudioWebGpuEngine fed by the real createStudioWebGpuCommittedHandoff conversion, then raw-diffs
 * the two pixel buffers per case. One engine instance renders every case sequentially to avoid
 * repeated device acquisition; each case is fully captured before the next one renders.
 *
 * Settles window.__studioGpuCommittedParityResult to either a success payload or a structured
 * error so the Node orchestrator never has to guess from a bare timeout.
 */
import type { StudioWebGpuCommittedHandoffElement } from "@/domains/creator/render/studio-webgpu-committed-handoff";
import type { StudioGpuFrameReceipt, StudioGpuStroke } from "@/domains/creator/render/studio-webgpu-engine";

import { STUDIO_INK_PRESSURE_MODEL_LINEAR_FULL_V1 } from "@/domains/creator/brush/studio-ink-pressure-model";
import { createStudioWebGpuCommittedHandoff } from "@/domains/creator/render/studio-webgpu-committed-handoff";
import { planStudioGpuDabs, StudioWebGpuEngine } from "@/domains/creator/render/studio-webgpu-engine";
import { planStudioCausalInk } from "@/domains/creator/workspace/causal-ink";
import { fillStudioCausalInkDabs } from "@/domains/creator/workspace/causal-ink-canvas";

const WIDTH = 128;
const HEIGHT = 96;
const RECEIPT_TIMEOUT_MS = 10_000;
const REQUEST_ID_PREFIX = "committed-parity";

interface ParityDiagnostics {
  phase: string;
  caseId: string | null;
  requestId: string | null;
  backendAvailableAfterInitialize: boolean | null;
  backendAvailableBeforeDispose: boolean | null;
  frameInvalidations: number;
  receivedFrames: number;
  lastReceipt: StudioGpuFrameReceipt | null;
  deviceLosses: { phase: string; requestId: string | null; reason: GPUDeviceLostReason; message: string }[];
}

// 정리(dispose)가 상태를 바꾸기 전에 실제 실행 경계와 마지막 프레임을 보존한다.
const diagnostics: ParityDiagnostics = {
  phase: "creating-engine", caseId: null, requestId: null,
  backendAvailableAfterInitialize: null, backendAvailableBeforeDispose: null,
  frameInvalidations: 0, receivedFrames: 0, lastReceipt: null, deviceLosses: [],
};

interface RawPixelDiff {
  readonly changedPixels: number;
  readonly totalPixels: number;
  readonly maxChannelDelta: number;
  readonly alphaChangedPixels: number;
  readonly maxAlphaDelta: number;
  readonly totalAbsoluteDelta: number;
}

/** Pure raw-RGBA diff. Deliberately not a PNG round-trip: both buffers are already raw bytes. */
function compareRawRgba(
  first: Uint8ClampedArray,
  second: Uint8ClampedArray,
  channelTolerance = 0
): RawPixelDiff {
  if (first.length !== second.length || first.length % 4 !== 0) {
    throw new Error("Pixel buffer dimensions do not match");
  }

  let changedPixels = 0;
  let maxChannelDelta = 0;
  let alphaChangedPixels = 0;
  let maxAlphaDelta = 0;
  let totalAbsoluteDelta = 0;

  for (let offset = 0; offset < first.length; offset += 4) {
    let pixelDelta = 0;
    for (let channel = 0; channel < 4; channel += 1) {
      const delta = Math.abs(first[offset + channel]! - second[offset + channel]!);
      pixelDelta = Math.max(pixelDelta, delta);
      maxChannelDelta = Math.max(maxChannelDelta, delta);
      totalAbsoluteDelta += delta;
    }

    const alphaDelta = Math.abs(first[offset + 3]! - second[offset + 3]!);
    if (alphaDelta > channelTolerance) alphaChangedPixels += 1;
    maxAlphaDelta = Math.max(maxAlphaDelta, alphaDelta);

    if (pixelDelta > channelTolerance) changedPixels += 1;
  }

  return {
    changedPixels,
    totalPixels: first.length / 4,
    maxChannelDelta,
    alphaChangedPixels,
    maxAlphaDelta,
    totalAbsoluteDelta,
  };
}

const MODERATE_ALPHA_THRESHOLD = 32;

interface RawPixelDeltaDiagnostics {
  /** Coordinates and raw RGBA of the single largest-delta pixel, or null for an all-zero diff. */
  readonly maxDeltaPixel: {
    readonly x: number;
    readonly y: number;
    readonly canvas: readonly [number, number, number, number];
    readonly gpu: readonly [number, number, number, number];
  } | null;
  /**
   * Straight (unpremultiplied) RGB near-zero alpha is ill-conditioned: dividing a tiny
   * premultiplied channel by a tiny alpha can swing the recovered byte across the full 0-255
   * range from one-bit rounding noise alone, with no corresponding visual difference. Comparing
   * channels re-premultiplied by their own alpha is well-conditioned at low alpha (it naturally
   * goes to zero as alpha does), so it isolates genuine color/blend differences from that noise.
   */
  readonly maxPremultipliedChannelDelta: number;
  /** Straight-RGB delta, but only over pixels where both buffers have at least moderate coverage. */
  readonly maxStraightRgbDeltaAtModerateAlpha: number;
  readonly moderateAlphaThreshold: number;
}

function premultipliedByte(channel: number, alpha: number): number {
  return Math.round((channel * alpha) / 255);
}

function diagnoseRawRgba(
  first: Uint8ClampedArray,
  second: Uint8ClampedArray,
  width: number
): RawPixelDeltaDiagnostics {
  let maxDelta = -1;
  let maxDeltaPixel: RawPixelDeltaDiagnostics["maxDeltaPixel"] = null;
  let maxPremultipliedChannelDelta = 0;
  let maxStraightRgbDeltaAtModerateAlpha = 0;

  for (let offset = 0; offset < first.length; offset += 4) {
    const canvasPixel = [first[offset]!, first[offset + 1]!, first[offset + 2]!, first[offset + 3]!] as const;
    const gpuPixel = [second[offset]!, second[offset + 1]!, second[offset + 2]!, second[offset + 3]!] as const;

    let pixelDelta = 0;
    for (let channel = 0; channel < 4; channel += 1) {
      pixelDelta = Math.max(pixelDelta, Math.abs(canvasPixel[channel] - gpuPixel[channel]));
    }
    if (pixelDelta > maxDelta) {
      maxDelta = pixelDelta;
      const pixelIndex = offset / 4;
      maxDeltaPixel = {
        x: pixelIndex % width,
        y: Math.floor(pixelIndex / width),
        canvas: canvasPixel,
        gpu: gpuPixel,
      };
    }

    for (let channel = 0; channel < 3; channel += 1) {
      const canvasPremultiplied = premultipliedByte(canvasPixel[channel], canvasPixel[3]);
      const gpuPremultiplied = premultipliedByte(gpuPixel[channel], gpuPixel[3]);
      maxPremultipliedChannelDelta = Math.max(
        maxPremultipliedChannelDelta,
        Math.abs(canvasPremultiplied - gpuPremultiplied)
      );
    }

    if (canvasPixel[3] >= MODERATE_ALPHA_THRESHOLD && gpuPixel[3] >= MODERATE_ALPHA_THRESHOLD) {
      for (let channel = 0; channel < 3; channel += 1) {
        maxStraightRgbDeltaAtModerateAlpha = Math.max(
          maxStraightRgbDeltaAtModerateAlpha,
          Math.abs(canvasPixel[channel] - gpuPixel[channel])
        );
      }
    }
  }

  return {
    maxDeltaPixel,
    maxPremultipliedChannelDelta,
    maxStraightRgbDeltaAtModerateAlpha,
    moderateAlphaThreshold: MODERATE_ALPHA_THRESHOLD,
  };
}

interface ParityCaseResult {
  readonly id: string;
  readonly dabCount: number;
  readonly exact: RawPixelDiff;
  readonly tolerance2: RawPixelDiff;
  readonly diagnostics: RawPixelDeltaDiagnostics;
  readonly canvasPng: string;
  readonly gpuPng: string;
  readonly diffPng: string;
}

interface SubpixelCoverageResult {
  readonly id: string;
  readonly radius: number;
  readonly alphaByteSum: number;
  readonly expectedAlphaByteSum: number;
  readonly quantizationBound: number;
  readonly nonzeroPixels: number;
}

type ParityResult = { readonly diagnostics: ParityDiagnostics } & (
  | {
      readonly status: "ok";
      readonly backend: string;
      readonly width: number;
      readonly height: number;
      readonly cases: readonly ParityCaseResult[];
      readonly subpixelCoverage: readonly SubpixelCoverageResult[];
    }
  | {
      readonly status: "error";
      readonly message: string;
    }
);

declare global {
  interface Window {
    __studioGpuCommittedParityResult?: ParityResult;
  }
}

function dabGeometryKey(dabs: readonly { x: number; y: number; radius: number }[]): string {
  return dabs.map(({ x, y, radius }) => `${x}:${y}:${radius}`).join("|");
}

function pixelsToPngDataUrl(pixels: Uint8ClampedArray, width: number, height: number): string {
  const scratch = document.createElement("canvas");
  scratch.width = width;
  scratch.height = height;
  const scratchContext = scratch.getContext("2d");
  if (!scratchContext) throw new Error("Canvas2D unavailable for PNG encoding");
  const buffer = new Uint8ClampedArray(pixels.length);
  buffer.set(pixels);
  scratchContext.putImageData(new ImageData(buffer, width, height), 0, 0);
  return scratch.toDataURL("image/png");
}

/** Solid red at full delta intensity, alpha carries the visualized magnitude. */
function diffPngDataUrl(
  first: Uint8ClampedArray,
  second: Uint8ClampedArray,
  width: number,
  height: number
): string {
  const visualization = new Uint8ClampedArray(first.length);
  for (let offset = 0; offset < first.length; offset += 4) {
    let maxDelta = 0;
    for (let channel = 0; channel < 4; channel += 1) {
      maxDelta = Math.max(maxDelta, Math.abs(first[offset + channel]! - second[offset + channel]!));
    }
    visualization[offset] = 255;
    visualization[offset + 3] = maxDelta;
  }
  return pixelsToPngDataUrl(visualization, width, height);
}

function baseElement(
  overrides: Partial<StudioWebGpuCommittedHandoffElement>
): StudioWebGpuCommittedHandoffElement {
  return {
    id: "golden",
    type: "draw",
    kind: "freehand",
    mode: "pen",
    brush: "pen",
    points: [
      18.25, 42.25,
      42.75, 38.5,
      72.5, 58.25,
      108.25, 47.75,
    ],
    pressures: [0.25, 0.55, 1, 0.7],
    stroke: "#000000",
    strokeWidth: 10,
    opacity: 1,
    sampleSpacing: 0,
    pressureModel: STUDIO_INK_PRESSURE_MODEL_LINEAR_FULL_V1,
    panelClip: "none",
    ...overrides,
  };
}

interface ParityCase {
  readonly id: string;
  readonly element: StudioWebGpuCommittedHandoffElement;
  readonly expectedDabCount?: number;
}

const PARITY_CASES: readonly ParityCase[] = [
  {
    id: "opaque-black",
    element: baseElement({ id: "golden-pen-1" }),
  },
  {
    // Opacity must stay exactly 1 -- the committed barrier rejects any other element opacity.
    // Translucency instead lives in the stroke color itself (8-digit hex), exercising Canvas2D
    // per-dab alpha accumulation, CPU premultiplication into the GPU instance buffer, premultiplied
    // GPU blending, and readback unpremultiplication -- none of which the opaque-black case alone
    // can isolate.
    id: "colored-alpha",
    element: baseElement({ id: "golden-colored-alpha", stroke: "#2f7bd680" }),
  },
  {
    // Two identical points still satisfy the committed planner's four-coordinate minimum. The
    // causal selector then refuses the duplicate (zero distance) and the planner emits exactly one
    // initial dab -- an isolated single-circle diagnostic through both rasterizers, removing the
    // 99-dab overlap accumulation the other two cases carry.
    id: "isolated-dab",
    element: baseElement({
      id: "golden-isolated-dab",
      points: [64.25, 48.25, 64.25, 48.25],
      pressures: [0.85, 0.85],
    }),
    expectedDabCount: 1,
  },
];

async function runCase(
  engine: StudioWebGpuEngine,
  pendingReceipts: Map<string, (receipt: StudioGpuFrameReceipt) => void>,
  parityCase: ParityCase,
  index: number
): Promise<ParityCaseResult> {
  const { element } = parityCase;
  diagnostics.caseId = parityCase.id;
  diagnostics.requestId = null;
  diagnostics.phase = "canvas-oracle";

  // --- Canvas2D/Konva oracle -------------------------------------------------------------
  const causalPlan = planStudioCausalInk({
    points: element.points as readonly number[],
    pressures: element.pressures as readonly number[],
    minDistance: element.sampleSpacing as number,
    size: Math.max(1, element.strokeWidth as number),
    pressureModel: element.pressureModel as typeof STUDIO_INK_PRESSURE_MODEL_LINEAR_FULL_V1,
  });
  if (!causalPlan.complete) throw new Error(`[${parityCase.id}] Canvas causal plan was incomplete`);
  if (parityCase.expectedDabCount !== undefined && causalPlan.dabs.length !== parityCase.expectedDabCount) {
    throw new Error(
      `[${parityCase.id}] expected ${parityCase.expectedDabCount} Canvas dab(s), got ${causalPlan.dabs.length}`
    );
  }

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error(`[${parityCase.id}] Canvas2D unavailable`);
  context.clearRect(0, 0, WIDTH, HEIGHT);
  context.globalAlpha = 1;
  context.globalCompositeOperation = "source-over";
  fillStudioCausalInkDabs(context, causalPlan.dabs, element.stroke as string);
  const canvasPixels = new Uint8ClampedArray(context.getImageData(0, 0, WIDTH, HEIGHT).data);

  // --- Committed handoff + geometry preflight ---------------------------------------------
  diagnostics.phase = "handoff-preflight";
  const handoff = createStudioWebGpuCommittedHandoff({ elements: [element] });
  if (handoff.status !== "ready") throw new Error(`[${parityCase.id}] Handoff was ${handoff.status}`);
  if (handoff.elementIds.length !== 1 || handoff.strokes.length !== 1) {
    throw new Error(`[${parityCase.id}] Expected exactly one committed GPU stroke`);
  }

  const gpuPlan = planStudioGpuDabs(handoff.strokes);
  if (!gpuPlan.complete) throw new Error(`[${parityCase.id}] GPU dab plan was incomplete`);
  if (parityCase.expectedDabCount !== undefined && gpuPlan.dabs.length !== parityCase.expectedDabCount) {
    throw new Error(
      `[${parityCase.id}] expected ${parityCase.expectedDabCount} GPU dab(s), got ${gpuPlan.dabs.length}`
    );
  }
  const canvasGeometryKey = dabGeometryKey(causalPlan.dabs);
  const gpuGeometryKey = dabGeometryKey(gpuPlan.dabs);
  if (canvasGeometryKey !== gpuGeometryKey) {
    throw new Error(`[${parityCase.id}] Canvas/GPU dab geometry diverged before rasterization`);
  }

  // --- Real WebGPU render + capture --------------------------------------------------------
  const requestId = `${REQUEST_ID_PREFIX}:${parityCase.id}:${index}`;
  const gpuPixels = await captureGpuPixels(engine, pendingReceipts, handoff.strokes, requestId);

  return {
    id: parityCase.id,
    dabCount: gpuPlan.dabs.length,
    exact: compareRawRgba(canvasPixels, gpuPixels, 0),
    tolerance2: compareRawRgba(canvasPixels, gpuPixels, 2),
    diagnostics: diagnoseRawRgba(canvasPixels, gpuPixels, WIDTH),
    canvasPng: pixelsToPngDataUrl(canvasPixels, WIDTH, HEIGHT),
    gpuPng: pixelsToPngDataUrl(gpuPixels, WIDTH, HEIGHT),
    diffPng: diffPngDataUrl(canvasPixels, gpuPixels, WIDTH, HEIGHT),
  };
}

async function captureGpuPixels(
  engine: StudioWebGpuEngine,
  pendingReceipts: Map<string, (receipt: StudioGpuFrameReceipt) => void>,
  strokes: readonly StudioGpuStroke[],
  requestId: string,
): Promise<Uint8ClampedArray> {
  diagnostics.requestId = requestId;
  diagnostics.phase = "render-requested";
  const receiptPromise = waitForReceipt(pendingReceipts, requestId);

  engine.render(strokes, requestId);
  diagnostics.phase = "waiting-receipt";
  const receipt = await receiptPromise;

  diagnostics.phase = "receipt-validation";
  if (receipt.backend !== "webgpu" || !receipt.complete) {
    throw new Error(`[${diagnostics.caseId}] WebGPU did not produce a complete authoritative receipt`);
  }
  if (receipt.physicalWidth !== WIDTH || receipt.physicalHeight !== HEIGHT) {
    throw new Error(
      `[${diagnostics.caseId}] Receipt dimensions ${receipt.physicalWidth}x${receipt.physicalHeight} do not match the golden ${WIDTH}x${HEIGHT}`
    );
  }

  diagnostics.phase = "capturing-frame";
  const capture = await engine.captureFrame({ receipt, area: { kind: "viewport" } });
  if (capture.status !== "captured") throw new Error(`[${diagnostics.caseId}] GPU capture rejected: ${capture.reason}`);

  diagnostics.phase = "comparing-pixels";
  return new Uint8ClampedArray(capture.pixels);
}

// 4×4 샘플 사이·픽셀 모서리·압력 0을 한 프레임에 배치해 작은 원의 면적 보존을 독립 검사한다.
const SUBPIXEL_PROBES = [
  { id: "centered-tiny", x: 16.5, y: 16.5, radius: 0.08 },
  { id: "corner-tiny", x: 40, y: 16, radius: 0.08 },
  { id: "between-samples", x: 64.25, y: 16.25, radius: 0.12 },
  { id: "subpixel-radius", x: 88.5, y: 16.5, radius: 0.75 },
  { id: "zero-pressure", x: 112.5, y: 16.5, radius: 0 },
] as const;

async function verifySubpixelCoverage(
  engine: StudioWebGpuEngine,
  pendingReceipts: Map<string, (receipt: StudioGpuFrameReceipt) => void>,
): Promise<readonly SubpixelCoverageResult[]> {
  diagnostics.caseId = "subpixel-area";
  const elements = SUBPIXEL_PROBES.map((probe) => baseElement({
    id: `area-${probe.id}`,
    points: [probe.x, probe.y, probe.x, probe.y],
    pressures: [probe.radius / 5, probe.radius / 5],
  }));
  const handoff = createStudioWebGpuCommittedHandoff({ elements });
  if (handoff.status !== "ready" || handoff.strokes.length !== SUBPIXEL_PROBES.length) {
    throw new Error("서브픽셀 원의 실제 committed handoff가 준비되지 않았습니다.");
  }
  const plan = planStudioGpuDabs(handoff.strokes);
  if (!plan.complete || plan.dabs.length !== SUBPIXEL_PROBES.length) {
    throw new Error("서브픽셀 원의 dab 개수가 변경되었습니다.");
  }
  for (const [index, probe] of SUBPIXEL_PROBES.entries()) {
    const dab = plan.dabs[index];
    if (!dab || dab.x !== probe.x || dab.y !== probe.y || Math.abs(dab.radius - probe.radius) > 1e-8) {
      throw new Error(`서브픽셀 원의 지오메트리가 변경되었습니다: ${probe.id}`);
    }
  }
  const pixels = await captureGpuPixels(
    engine, pendingReceipts, handoff.strokes, `${REQUEST_ID_PREFIX}:subpixel-area`,
  );
  const bounds = SUBPIXEL_PROBES.map((probe) => ({
    left: Math.floor(probe.x - probe.radius), right: Math.ceil(probe.x + probe.radius),
    top: Math.floor(probe.y - probe.radius), bottom: Math.ceil(probe.y + probe.radius),
  }));
  const results = SUBPIXEL_PROBES.map((probe, index): SubpixelCoverageResult => {
    const rect = bounds[index]!;
    let alphaByteSum = 0;
    let nonzeroPixels = 0;
    for (let y = rect.top; y < rect.bottom; y += 1) {
      for (let x = rect.left; x < rect.right; x += 1) {
        const alpha = pixels[(y * WIDTH + x) * 4 + 3]!;
        alphaByteSum += alpha;
        if (alpha > 0) nonzeroPixels += 1;
      }
    }
    // 적분식의 총 면적은 πr². 출력 8bit의 픽셀당 반 LSB와 float16 반올림만 허용한다.
    const expectedAlphaByteSum = Math.PI * probe.radius * probe.radius * 255;
    const quantizationBound = (rect.right - rect.left) * (rect.bottom - rect.top) * 0.5 + 0.1;
    if (Math.abs(alphaByteSum - expectedAlphaByteSum) > quantizationBound
      || (probe.radius > 0 && nonzeroPixels === 0)
      || (probe.radius === 0 && alphaByteSum !== 0)) {
      throw new Error(`[${probe.id}] 원 면적 알파 ${alphaByteSum}, 기대 ${expectedAlphaByteSum} ± ${quantizationBound}`);
    }
    return { id: probe.id, radius: probe.radius, alphaByteSum, expectedAlphaByteSum, quantizationBound, nonzeroPixels };
  });
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      if (pixels[(y * WIDTH + x) * 4 + 3] === 0) continue;
      if (!bounds.some((rect) => x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom)) {
        throw new Error(`원 발자국 바깥에 알파가 남았습니다: ${x},${y}`);
      }
    }
  }
  return results;
}

function waitForReceipt(
  pendingReceipts: Map<string, (receipt: StudioGpuFrameReceipt) => void>,
  requestId: string
): Promise<StudioGpuFrameReceipt> {
  return new Promise<StudioGpuFrameReceipt>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      pendingReceipts.delete(requestId);
      reject(new Error(`Timed out waiting for the WebGPU frame receipt for ${requestId}`));
    }, RECEIPT_TIMEOUT_MS);
    pendingReceipts.set(requestId, (receipt) => {
      window.clearTimeout(timeout);
      pendingReceipts.delete(requestId);
      resolve(receipt);
    });
  });
}

async function run(): Promise<ParityResult> {
  const gpuCanvas = document.createElement("canvas");
  const canvas2dCanvas = document.createElement("canvas");
  document.body.append(gpuCanvas, canvas2dCanvas);

  // StudioWebGpuEngine only exposes one onFrameReady callback, set at construction. Since cases
  // render sequentially and each is awaited to completion before the next starts, at most one
  // entry is ever pending, but a map keeps this correct even if that assumption ever changes.
  const pendingReceipts = new Map<string, (receipt: StudioGpuFrameReceipt) => void>();
  const engine = new StudioWebGpuEngine({
    canvas: gpuCanvas,
    canvas2dCanvas,
    selectedBackend: "webgpu",
    // This harness intentionally launches SwiftShader. Inject the browser's real GPU API so
    // this parity test can exercise WGSL on a software adapter without changing product policy.
    gpu: navigator.gpu ?? null,
    retainReadbackSnapshot: true,
    autoRecover: false,
    onDeviceLost: (info) => {
      diagnostics.deviceLosses.push({
        phase: diagnostics.phase, requestId: diagnostics.requestId,
        reason: info.reason, message: info.message,
      });
    },
    onFrameInvalid: () => { diagnostics.frameInvalidations += 1; },
    onFrameReady: (receipt) => {
      diagnostics.receivedFrames += 1;
      diagnostics.lastReceipt = { ...receipt };
      pendingReceipts.get(receipt.requestId)?.(receipt);
    },
  });

  try {
    engine.resize({
      logicalWidth: WIDTH,
      logicalHeight: HEIGHT,
      cssWidth: WIDTH,
      cssHeight: HEIGHT,
      dpr: 1,
      scaleX: 1,
      scaleY: 1,
      offsetX: 0,
      offsetY: 0,
      flipX: false,
    });

    diagnostics.phase = "initializing-engine";
    const backend = await engine.initialize();
    diagnostics.phase = "initialize-returned";
    diagnostics.backendAvailableAfterInitialize = engine.isBackendAvailable();
    if (backend !== "webgpu") throw new Error(`Expected WebGPU, received ${backend}`);
    if (!diagnostics.backendAvailableAfterInitialize) {
      throw new Error("WebGPU 초기화 후 선택한 backend를 사용할 수 없습니다. browser-diagnostics.json을 확인하세요.");
    }

    const cases: ParityCaseResult[] = [];
    for (const [index, parityCase] of PARITY_CASES.entries()) {
      // Sequential by design: one shared engine/device, and each case's receipt/capture must
      // settle before the next case's render() call replaces the retained frame.
      cases.push(await runCase(engine, pendingReceipts, parityCase, index));
    }

    const subpixelCoverage = await verifySubpixelCoverage(engine, pendingReceipts);
    diagnostics.phase = "complete";
    return { status: "ok", backend, width: WIDTH, height: HEIGHT, cases, subpixelCoverage, diagnostics };
  } finally {
    diagnostics.backendAvailableBeforeDispose = engine.isBackendAvailable();
    engine.dispose();
  }
}

run()
  .then((result) => {
    window.__studioGpuCommittedParityResult = result;
  })
  .catch((error: unknown) => {
    window.__studioGpuCommittedParityResult = {
      status: "error",
      message: error instanceof Error ? error.message : String(error),
      diagnostics,
    };
  });
