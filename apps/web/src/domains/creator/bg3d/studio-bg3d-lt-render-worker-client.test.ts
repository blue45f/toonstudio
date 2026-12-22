import { afterEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_BG3D_LT_RENDER_MAX_PIXELS,
  renderStudioBg3dLtLayers,
  type StudioBg3dLtRasterInput,
  type StudioBg3dLtRenderResult,
  type StudioBg3dLtRenderSettings,
} from "./studio-bg3d-lt-render";
import {
  renderStudioBg3dLtLayersInWorker,
  type StudioBg3dLtRenderWorkerLike,
} from "./studio-bg3d-lt-render-worker-client";
import {
  STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
  isStudioBg3dLtRenderWorkerRequest,
  isStudioBg3dLtRenderWorkerRequestEnvelope,
  isStudioBg3dLtRenderWorkerResponse,
  type StudioBg3dLtRenderWorkerRequest,
  type StudioBg3dLtRenderWorkerResponse,
} from "./studio-bg3d-lt-render-worker-protocol";
import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT } from "../contracts/studio-bg3d-six-pass-settings";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { studioBg3dLtInputFromCapture } from "./studio-bg3d-lt-capture-input";

interface MessageEventLike { readonly data: unknown }
interface ErrorEventLike { preventDefault?(): void }

class FakeWorker implements StudioBg3dLtRenderWorkerLike {
  readonly requests: StudioBg3dLtRenderWorkerRequest[] = [];
  readonly transfers: Transferable[][] = [];
  readonly messageListeners = new Set<(event: MessageEventLike) => void>();
  readonly errorListeners = new Set<(event: ErrorEventLike) => void>();
  readonly messageErrorListeners = new Set<(event: ErrorEventLike) => void>();
  terminateCalls = 0;
  throwOnPost = false;

  postMessage(message: StudioBg3dLtRenderWorkerRequest, transfer: Transferable[]): void {
    if (this.throwOnPost) throw new Error("structured clone failed");
    this.requests.push(message);
    this.transfers.push(transfer);
  }

  addEventListener(
    type: "message" | "error" | "messageerror",
    listener: ((event: MessageEventLike) => void) | ((event: ErrorEventLike) => void),
  ): void {
    if (type === "message") this.messageListeners.add(listener as (event: MessageEventLike) => void);
    else if (type === "error") this.errorListeners.add(listener as (event: ErrorEventLike) => void);
    else this.messageErrorListeners.add(listener as (event: ErrorEventLike) => void);
  }

  removeEventListener(
    type: "message" | "error" | "messageerror",
    listener: ((event: MessageEventLike) => void) | ((event: ErrorEventLike) => void),
  ): void {
    if (type === "message") this.messageListeners.delete(listener as (event: MessageEventLike) => void);
    else if (type === "error") this.errorListeners.delete(listener as (event: ErrorEventLike) => void);
    else this.messageErrorListeners.delete(listener as (event: ErrorEventLike) => void);
  }

  terminate(): void {
    this.terminateCalls += 1;
  }

  emitMessage(data: unknown): void {
    for (const listener of this.messageListeners) listener({ data });
  }

  emitError(kind: "error" | "messageerror" = "error"): void {
    const event = { preventDefault: vi.fn() };
    const listeners = kind === "error" ? this.errorListeners : this.messageErrorListeners;
    for (const listener of listeners) listener(event);
  }
}

class DeterministicRenderWorker extends FakeWorker {
  override postMessage(message: StudioBg3dLtRenderWorkerRequest, transfer: Transferable[]): void {
    super.postMessage(message, transfer);
    queueMicrotask(() => {
      if (!isStudioBg3dLtRenderWorkerRequest(message)) return;
      const result = renderStudioBg3dLtLayers({
        width: message.input.width,
        height: message.input.height,
        rgba: new Uint8Array(message.input.rgbaBuffer),
        ...(message.input.flatColorBuffer ? { flatColorRgba: new Uint8Array(message.input.flatColorBuffer) } : {}),
        ...(message.input.shadowBuffer ? { shadowRgba: new Uint8Array(message.input.shadowBuffer) } : {}),
        ...(message.input.linearDepthBuffer ? {
          linearDepth: new Float32Array(message.input.linearDepthBuffer),
          linearDepthNearMeters: message.input.linearDepthNearMeters,
          linearDepthFarMeters: message.input.linearDepthFarMeters,
        } : {}),
        ...(message.input.normalBuffer ? { normalRgba: new Uint8Array(message.input.normalBuffer) } : {}),
        ...(message.input.depthBuffer
          ? { depth: new Float32Array(message.input.depthBuffer) }
          : {}),
        ...(message.input.depthProjection ? { depthProjection: message.input.depthProjection } : {}),
      }, message.settings);
      this.emitMessage(responseFor(message, result));
    });
  }
}

function raster(width = 8, height = 6): StudioBg3dLtRasterInput {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const depth = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const offset = index * 4;
      rgba[offset] = x < width / 2 ? 24 : 224;
      rgba[offset + 1] = (x * 29 + y * 7) % 256;
      rgba[offset + 2] = (x * 11 + y * 31) % 256;
      rgba[offset + 3] = x === 0 && y === 0 ? 0 : 255;
      depth[index] = (x + y) / Math.max(1, width + height - 2);
    }
  }
  return { width, height, rgba, depth };
}

function settings(): StudioBg3dLtRenderSettings {
  return {
    line: {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line,
      enabled: true,
      depthEnabled: true,
      textureLineEnabled: true,
      textureLineStrength: 0.6,
    },
    tone: {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone,
      mode: "screentone",
      type: "pattern",
      pattern: "dot",
      opacity: 0.8,
    },
  };
}

function responseFor(
  request: StudioBg3dLtRenderWorkerRequest,
  result: StudioBg3dLtRenderResult = renderStudioBg3dLtLayers({
    width: request.input.width,
    height: request.input.height,
    rgba: new Uint8Array(request.input.rgbaBuffer),
    ...(request.input.depthBuffer
      ? { depth: new Float32Array(request.input.depthBuffer) }
      : {}),
  }, request.settings),
): StudioBg3dLtRenderWorkerResponse {
  return {
    version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
    kind: "result",
    requestId: request.requestId,
    width: result.width,
    height: result.height,
    ...(result.sixPassLtVersion ? { sixPassLtVersion: result.sixPassLtVersion } : {}),
    layers: result.layers.map((layer) => ({
      role: layer.role,
      width: layer.width,
      height: layer.height,
      dataBuffer: layer.data.buffer as ArrayBuffer,
      ...(layer.blendMode !== undefined ? { blendMode: layer.blendMode } : {}),
      ...(layer.opacity !== undefined ? { opacity: layer.opacity } : {}),
      ...(layer.visible !== undefined ? { visible: layer.visible } : {}),
    })),
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Studio BG3D LT render Worker boundary", () => {
  it.each([false, true])("효과 활성=%s 캡처를 정식 Worker 입력으로 바꿔 보정 전 LT 픽셀을 보존한다", async effects => {
    const raw = raster(), beauty = new Uint8Array(raw.rgba.length).fill(255);
    const captured = { ...raw, rgba: effects ? beauty : raw.rgba, ...(effects ? { unprocessedRgba: raw.rgba } : {}) };
    const worker = new DeterministicRenderWorker();
    const result = await renderStudioBg3dLtLayersInWorker(studioBg3dLtInputFromCapture(captured), settings(), { workerFactory: () => worker });
    expect(result).toEqual(renderStudioBg3dLtLayers(raw, settings()));
    expect(worker.requests).toHaveLength(1);
    expect(new Uint8Array(worker.requests[0]?.input.rgbaBuffer ?? new ArrayBuffer(0))).toEqual(new Uint8Array(raw.rgba));
    expect(captured.rgba).toEqual(effects ? beauty : raw.rgba);
  });
  it("거리 스타일과 카메라 깊이 계약을 복제하여 Worker 경계에서도 실제 픽셀을 보존한다", async () => {
    const projection = { kind: "perspective" as const, nearMeters: 0.1, farMeters: 100 };
    const input = { ...raster(40, 32), depthProjection: projection };
    const lineProfile = { nearPx: 4, farPx: 0.75, referenceMeters: 20 };
    const toneProfile = { nearFrequency: 100, farFrequency: 25, referenceMeters: 40 };
    const configured = settings();
    const advanced = { line: { ...configured.line, distanceWidth: lineProfile, widthReferenceHeight: 64 },
      tone: { ...configured.tone, distanceDensity: toneProfile, waveAmount: 0.6, inkStrength: 0.8 } };
    const expected = renderStudioBg3dLtLayers(input, advanced);
    const worker = new DeterministicRenderWorker();
    const request = renderStudioBg3dLtLayersInWorker(input, advanced, { workerFactory: () => worker });
    projection.farMeters = 500; lineProfile.farPx = 8; toneProfile.farFrequency = 190;
    const actual = await request;
    expect(actual).toEqual(expected);
    expect(worker.requests[0]?.input.depthProjection?.farMeters).toBe(100);
    expect(worker.requests[0]?.settings.line.distanceWidth?.farPx).toBe(0.75);
    expect(worker.requests[0]?.settings.tone.distanceDensity?.farFrequency).toBe(25);
    expect(worker.terminateCalls).toBe(1);
  });

  it("is deterministically equivalent to the direct renderer after a defensive input snapshot", async () => {
    const input = raster();
    const renderSettings = settings();
    const expected = renderStudioBg3dLtLayers({
      width: input.width,
      height: input.height,
      rgba: input.rgba.slice(),
      depth: input.depth?.slice(),
    }, {
      line: { ...renderSettings.line },
      tone: { ...renderSettings.tone },
    });
    const worker = new DeterministicRenderWorker();
    const pending = renderStudioBg3dLtLayersInWorker(input, renderSettings, {
      workerFactory: () => worker,
    });

    input.rgba.fill(0);
    input.depth?.fill(1);
    (renderSettings.line as { strength: number }).strength = 0;
    (renderSettings.tone as { mode: string }).mode = "none";

    const result = await pending;
    expect(result.width).toBe(expected.width);
    expect(result.height).toBe(expected.height);
    expect(result.layers.map((layer) => layer.role)).toEqual(
      expected.layers.map((layer) => layer.role),
    );
    expect(result.layers.map((layer) => Array.from(layer.data))).toEqual(
      expected.layers.map((layer) => Array.from(layer.data)),
    );
    expect(result.layers.every((layer) => layer.data instanceof Uint8ClampedArray)).toBe(true);
    expect(worker.terminateCalls).toBe(1);
  });

  it("transfers fresh ArrayBuffers and never detaches caller-owned RGBA or depth storage", async () => {
    const input = raster(3, 2);
    const rgbaBuffer = input.rgba.buffer;
    const depthBuffer = input.depth?.buffer;
    const rgbaBefore = input.rgba.slice();
    const depthBefore = input.depth?.slice();
    const worker = new FakeWorker();
    const pending = renderStudioBg3dLtLayersInWorker(input, settings(), {
      workerFactory: () => worker,
    });
    const request = worker.requests[0];

    expect(isStudioBg3dLtRenderWorkerRequest(request)).toBe(true);
    expect(worker.transfers[0]).toEqual([
      request.input.rgbaBuffer,
      request.input.depthBuffer,
    ]);
    expect(request.input.rgbaBuffer).not.toBe(rgbaBuffer);
    expect(request.input.depthBuffer).not.toBe(depthBuffer);
    expect(request.input.rgbaBuffer).toBeInstanceOf(ArrayBuffer);
    expect(request.input.depthBuffer).toBeInstanceOf(ArrayBuffer);
    expect(input.rgba.buffer).toBe(rgbaBuffer);
    expect(input.depth?.buffer).toBe(depthBuffer);
    expect(input.rgba).toEqual(rgbaBefore);
    expect(input.depth).toEqual(depthBefore);

    worker.emitMessage(responseFor(request));
    await expect(pending).resolves.toMatchObject({ width: 3, height: 2 });
  });

  it("rejects unknown keys, non-finite settings, invalid shapes, and SharedArrayBuffer input", async () => {
    const workerFactory = vi.fn(() => new FakeWorker());
    const extraInput = { ...raster(1, 1), extra: true } as StudioBg3dLtRasterInput;
    await expect(renderStudioBg3dLtLayersInWorker(extraInput, settings(), {
      workerFactory,
    })).rejects.toMatchObject({ code: "invalid-request" });

    const invalidSettings = settings();
    (invalidSettings.line as { strength: number }).strength = Number.NaN;
    await expect(renderStudioBg3dLtLayersInWorker(raster(1, 1), invalidSettings, {
      workerFactory,
    })).rejects.toMatchObject({ code: "invalid-request" });

    await expect(renderStudioBg3dLtLayersInWorker({
      ...raster(1, 1),
      rgba: new Uint8Array(3),
    }, settings(), { workerFactory })).rejects.toMatchObject({ code: "invalid-request" });

    if (typeof SharedArrayBuffer === "function") {
      await expect(renderStudioBg3dLtLayersInWorker({
        width: 1,
        height: 1,
        rgba: new Uint8Array(new SharedArrayBuffer(4)),
      }, settings(), { workerFactory })).rejects.toMatchObject({ code: "invalid-request" });
    }
    expect(workerFactory).not.toHaveBeenCalled();
  });

  it("rejects dimension and byte-length abuse before copying caller storage", async () => {
    const setSpy = vi.spyOn(Uint8Array.prototype, "set");
    const workerFactory = vi.fn(() => new FakeWorker());
    const oversizedForClaimedPixel = renderStudioBg3dLtLayersInWorker({
      width: 1,
      height: 1,
      rgba: new Uint8Array(1024 * 1024),
    }, settings(), { workerFactory });
    const overPixelBudget = renderStudioBg3dLtLayersInWorker({
      width: STUDIO_BG3D_LT_RENDER_MAX_PIXELS + 1,
      height: 1,
      rgba: new Uint8Array(4),
    }, settings(), { workerFactory });

    expect(setSpy).not.toHaveBeenCalled();
    await expect(oversizedForClaimedPixel).rejects.toMatchObject({ code: "invalid-request" });
    await expect(overPixelBudget).rejects.toMatchObject({ code: "invalid-request" });
    expect(workerFactory).not.toHaveBeenCalled();
  });

  it("moves the linear normalized-depth scan behind the Worker transfer boundary", async () => {
    const input = raster(1, 1);
    if (!input.depth) throw new Error("test depth unavailable");
    input.depth[0] = Number.NaN;
    const worker = new FakeWorker();
    const pending = renderStudioBg3dLtLayersInWorker(input, settings(), {
      workerFactory: () => worker,
    });
    const request = worker.requests[0];

    expect(isStudioBg3dLtRenderWorkerRequestEnvelope(request)).toBe(true);
    expect(isStudioBg3dLtRenderWorkerRequest(request)).toBe(false);
    worker.emitMessage({
      version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
      kind: "error",
      requestId: request.requestId,
      code: "protocol",
    });
    await expect(pending).rejects.toMatchObject({ code: "protocol" });
    expect(worker.terminateCalls).toBe(1);
  });

  it("uses an exact versioned protocol and rejects forged result roles, order, dimensions, and lengths", () => {
    const inputBuffer = new ArrayBuffer(4);
    const validRequest = {
      version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
      kind: "render",
      requestId: 1,
      input: { width: 1, height: 1, rgbaBuffer: inputBuffer },
      settings: settings(),
    };
    expect(isStudioBg3dLtRenderWorkerRequest(validRequest)).toBe(true);
    expect(isStudioBg3dLtRenderWorkerRequest({ ...validRequest, version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION + 1 })).toBe(false);
    expect(isStudioBg3dLtRenderWorkerRequest({ ...validRequest, extra: true })).toBe(false);
    expect(isStudioBg3dLtRenderWorkerRequest({
      ...validRequest,
      input: { ...validRequest.input, extra: true },
    })).toBe(false);

    const validResponse = {
      version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
      kind: "result",
      requestId: 1,
      width: 1,
      height: 1,
      layers: [{ role: "main-line", width: 1, height: 1, dataBuffer: new ArrayBuffer(4) }],
    };
    expect(isStudioBg3dLtRenderWorkerResponse(validResponse)).toBe(true);
    expect(isStudioBg3dLtRenderWorkerResponse({ ...validResponse, width: Number.NaN })).toBe(false);
    expect(isStudioBg3dLtRenderWorkerResponse({
      ...validResponse,
      layers: [{ ...validResponse.layers[0], role: "normal" }],
    })).toBe(false);
    expect(isStudioBg3dLtRenderWorkerResponse({
      ...validResponse,
      layers: [{ ...validResponse.layers[0], dataBuffer: new ArrayBuffer(3) }],
    })).toBe(false);
    expect(isStudioBg3dLtRenderWorkerResponse({
      ...validResponse,
      layers: [
        { role: "main-line", width: 1, height: 1, dataBuffer: new ArrayBuffer(4) },
        { role: "tone", width: 1, height: 1, dataBuffer: new ArrayBuffer(4) },
      ],
    })).toBe(false);
    expect(isStudioBg3dLtRenderWorkerResponse({ ...validResponse, extra: true })).toBe(false);
  });

  it("ignores a stale request ID, then fails closed on a correlated dimension mismatch", async () => {
    const worker = new FakeWorker();
    const pending = renderStudioBg3dLtLayersInWorker(raster(2, 2), settings(), {
      workerFactory: () => worker,
    });
    const request = worker.requests[0];
    worker.emitMessage({ ...responseFor(request), requestId: request.requestId + 1 });
    expect(worker.terminateCalls).toBe(0);
    worker.emitMessage({
      version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
      kind: "result",
      requestId: request.requestId,
      width: 1,
      height: 1,
      layers: [],
    });

    await expect(pending).rejects.toMatchObject({ code: "protocol" });
    expect(worker.terminateCalls).toBe(1);
  });

  it("rejects result roles that the frozen request settings could not produce", async () => {
    const renderSettings = settings();
    (renderSettings.line as { enabled: boolean }).enabled = false;
    (renderSettings.tone as { mode: string }).mode = "none";
    const worker = new FakeWorker();
    const pending = renderStudioBg3dLtLayersInWorker(raster(1, 1), renderSettings, {
      workerFactory: () => worker,
    });
    const request = worker.requests[0];
    worker.emitMessage({
      version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
      kind: "result",
      requestId: request.requestId,
      width: 1,
      height: 1,
      layers: [{
        role: "main-line",
        width: 1,
        height: 1,
        dataBuffer: new ArrayBuffer(4),
      }],
    });

    await expect(pending).rejects.toMatchObject({ code: "protocol" });
    expect(worker.terminateCalls).toBe(1);
  });

  it("maps sanitized render failures and Worker error events and removes all listeners", async () => {
    const renderWorker = new FakeWorker();
    const renderFailure = renderStudioBg3dLtLayersInWorker(raster(1, 1), settings(), {
      workerFactory: () => renderWorker,
    });
    renderWorker.emitMessage({
      version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
      kind: "error",
      requestId: renderWorker.requests[0].requestId,
      code: "render-failed",
    });
    await expect(renderFailure).rejects.toMatchObject({ code: "render-failed" });

    const failedWorker = new FakeWorker();
    const workerFailure = renderStudioBg3dLtLayersInWorker(raster(1, 1), settings(), {
      workerFactory: () => failedWorker,
    });
    failedWorker.emitError("messageerror");
    await expect(workerFailure).rejects.toMatchObject({ code: "worker-failed" });
    expect(failedWorker.terminateCalls).toBe(1);
    expect(failedWorker.messageListeners.size).toBe(0);
    expect(failedWorker.errorListeners.size).toBe(0);
    expect(failedWorker.messageErrorListeners.size).toBe(0);
  });

  it("terminates on abort and timeout and ignores late output", async () => {
    const controller = new AbortController();
    const abortedWorker = new FakeWorker();
    const aborted = renderStudioBg3dLtLayersInWorker(raster(1, 1), settings(), {
      signal: controller.signal,
      workerFactory: () => abortedWorker,
    });
    const abortedRequest = abortedWorker.requests[0];
    controller.abort();
    await expect(aborted).rejects.toMatchObject({ code: "aborted", name: "AbortError" });
    expect(abortedWorker.terminateCalls).toBe(1);
    abortedWorker.emitMessage(responseFor(abortedRequest));
    expect(abortedWorker.terminateCalls).toBe(1);

    vi.useFakeTimers();
    const timedWorker = new FakeWorker();
    const timed = renderStudioBg3dLtLayersInWorker(raster(1, 1), settings(), {
      timeoutMs: 100,
      workerFactory: () => timedWorker,
    });
    const outcome = timed.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(100);
    expect(await outcome).toMatchObject({ code: "timeout" });
    expect(timedWorker.terminateCalls).toBe(1);
  });

  it("does not leak a Worker on unsupported, construction, or transfer failures", async () => {
    await expect(renderStudioBg3dLtLayersInWorker(raster(1, 1), settings(), {
      workerFactory: () => null,
    })).rejects.toMatchObject({ code: "worker-unavailable" });
    await expect(renderStudioBg3dLtLayersInWorker(raster(1, 1), settings(), {
      workerFactory: () => {
        throw new Error("blocked by CSP");
      },
    })).rejects.toMatchObject({ code: "worker-unavailable" });

    const postFailure = new FakeWorker();
    postFailure.throwOnPost = true;
    await expect(renderStudioBg3dLtLayersInWorker(raster(1, 1), settings(), {
      workerFactory: () => postFailure,
    })).rejects.toMatchObject({ code: "worker-failed" });
    expect(postFailure.terminateCalls).toBe(1);

    const controller = new AbortController();
    controller.abort();
    const workerFactory = vi.fn(() => new FakeWorker());
    await expect(renderStudioBg3dLtLayersInWorker(raster(1, 1), settings(), {
      signal: controller.signal,
      workerFactory,
    })).rejects.toMatchObject({ code: "aborted" });
    expect(workerFactory).not.toHaveBeenCalled();
  });
});


it("transfers an owned normal snapshot and reproduces direct crease pixels", async () => {
  const base = raster();
  const normalRgba = new Uint8Array(base.width * base.height * 4);
  for (let y = 0; y < base.height; y += 1) {
    for (let x = 0; x < base.width; x += 1) {
      normalRgba.set(x < 4 ? [128, 128, 255, 255] : [255, 128, 128, 255], (y * base.width + x) * 4);
    }
  }
  base.rgba.fill(255);
  base.depth?.fill(0.5);
  const input = { ...base, normalRgba };
  const options = settings();
  const creaseSettings = { ...options, line: { ...options.line, depthOutlineOnly: false, creaseAngleDegrees: 30 } };
  const expected = renderStudioBg3dLtLayers(input, creaseSettings);
  const worker = new DeterministicRenderWorker();
  const promise = renderStudioBg3dLtLayersInWorker(input, creaseSettings, { workerFactory: () => worker });
  const request = worker.requests[0]!;
  expect(worker.transfers[0]).toEqual([request.input.rgbaBuffer, request.input.depthBuffer, request.input.normalBuffer]);
  expect(request.input.normalBuffer).not.toBe(normalRgba.buffer);
  expect(normalRgba.byteLength).toBe(base.width * base.height * 4);
  normalRgba.fill(0); // the Worker must still use the captured normals, not the caller's live array
  expect(await promise).toEqual(expected);
  expect(worker.terminateCalls).toBe(1);
  expect(isStudioBg3dLtRenderWorkerRequest({ ...request, version: 1 })).toBe(false);
});

it("rejects shared, unpaired, and incorrectly sized normal payloads before creating a Worker", async () => {
  const factory = vi.fn(() => new FakeWorker());
  const base = raster();
  for (const input of [
    { ...base, normalRgba: new Uint8Array(1) },
    { width: base.width, height: base.height, rgba: base.rgba, normalRgba: new Uint8Array(base.width * base.height * 4) },
    { ...base, normalRgba: new Uint8Array(new SharedArrayBuffer(base.width * base.height * 4)) },
  ]) {
    await expect(renderStudioBg3dLtLayersInWorker(input, settings(), { workerFactory: factory })).rejects.toThrow(/invalid-request/);
  }
  expect(factory).not.toHaveBeenCalled();
});

describe("내부선 억제 선택 필드가 Worker 경계를 건넌다", () => {
  function withSuppression(
    extra: Partial<StudioBg3dLtRenderSettings["line"]>,
  ): StudioBg3dLtRenderSettings {
    const base = settings();
    return { ...base, line: { ...base.line, ...extra } };
  }

  it("copies the optional fields into the frozen request and renders exactly like the direct renderer", async () => {
    const input = raster(9, 7);
    const options = withSuppression({ interiorSuppressionEnabled: true, interiorSuppressionStrength: 0.75 });
    const expected = renderStudioBg3dLtLayers(input, options);
    const worker = new DeterministicRenderWorker();
    const pending = renderStudioBg3dLtLayersInWorker(input, options, { workerFactory: () => worker });
    const request = worker.requests[0]!;

    expect(request.settings.line).toMatchObject({
      interiorSuppressionEnabled: true,
      interiorSuppressionStrength: 0.75,
    });
    expect(Object.isFrozen(request.settings.line)).toBe(true);
    expect(isStudioBg3dLtRenderWorkerRequest(request)).toBe(true);
    const result = await pending;
    expect(result.layers.map((layer) => [layer.role, Array.from(layer.data)])).toEqual(
      expected.layers.map((layer) => [layer.role, Array.from(layer.data)]),
    );
  });

  it("does not invent the optional keys for settings that lack them (old documents)", async () => {
    const worker = new FakeWorker();
    const pending = renderStudioBg3dLtLayersInWorker(raster(), settings(), { workerFactory: () => worker });
    const request = worker.requests[0]!;
    expect(Object.keys(request.settings.line)).not.toContain("interiorSuppressionEnabled");
    expect(Object.keys(request.settings.line)).not.toContain("interiorSuppressionStrength");
    expect(isStudioBg3dLtRenderWorkerRequest(request)).toBe(true);
    worker.emitMessage(responseFor(request));
    await expect(pending).resolves.toMatchObject({ width: 8, height: 6 });
  });

  it("accepts a lone switch or a lone strength and equals the old behavior while off", async () => {
    const input = raster();
    const off = renderStudioBg3dLtLayers(input, settings());
    for (const extra of [
      { interiorSuppressionEnabled: false },
      { interiorSuppressionStrength: 0.9 },
      { interiorSuppressionEnabled: true, interiorSuppressionStrength: 0 },
    ] as const) {
      const worker = new DeterministicRenderWorker();
      const result = await renderStudioBg3dLtLayersInWorker(input, withSuppression(extra), {
        workerFactory: () => worker,
      });
      expect(result.layers.map((layer) => Array.from(layer.data))).toEqual(
        off.layers.map((layer) => Array.from(layer.data)),
      );
    }
  });

  it("rejects malformed optional values and unknown line keys before creating a Worker", async () => {
    const workerFactory = vi.fn(() => new FakeWorker());
    for (const extra of [
      { interiorSuppressionStrength: 1.5 },
      { interiorSuppressionStrength: Number.NaN },
      { interiorSuppressionEnabled: "yes" },
      { interiorSuppresionEnabled: true },
    ]) {
      await expect(
        renderStudioBg3dLtLayersInWorker(
          raster(),
          withSuppression(extra as unknown as Partial<StudioBg3dLtRenderSettings["line"]>),
          { workerFactory },
        ),
      ).rejects.toMatchObject({ code: "invalid-request" });
    }
    expect(workerFactory).not.toHaveBeenCalled();
  });

  it("validates the optional fields again on the Worker side of the exact-key protocol", () => {
    const buffer = new ArrayBuffer(4);
    const request = (line: object) => ({
      version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
      kind: "render",
      requestId: 1,
      input: { width: 1, height: 1, rgbaBuffer: buffer },
      settings: { ...settings(), line: { ...settings().line, ...line } },
    });
    expect(isStudioBg3dLtRenderWorkerRequest(request({}))).toBe(true);
    expect(isStudioBg3dLtRenderWorkerRequest(request({ interiorSuppressionEnabled: true }))).toBe(true);
    expect(isStudioBg3dLtRenderWorkerRequest(request({ interiorSuppressionStrength: 0 }))).toBe(true);
    expect(isStudioBg3dLtRenderWorkerRequest(request({ interiorSuppressionStrength: 1.01 }))).toBe(false);
    expect(isStudioBg3dLtRenderWorkerRequest(request({ interiorSuppressionEnabled: 1 }))).toBe(false);
    expect(isStudioBg3dLtRenderWorkerRequest(request({ interiorSuppressionStrenght: 0.5 }))).toBe(false);
  });
});


describe("6패스 LT 워커 경계", () => {
  function sixPassCapture(): StudioBg3dLtRasterInput {
    const input = raster();
    return { ...input, flatColorRgba: new Uint8Array(input.rgba), shadowRgba: new Uint8Array(input.rgba.length),
      linearDepth: new Float32Array(input.width * input.height).fill(0.5), linearDepthNearMeters: 0.1, linearDepthFarMeters: 50 };
  }

  it("별도 캡처를 복사해 전송하고 여섯 패스와 합성 설정을 보존한다", async () => {
    const input = sixPassCapture();
    const before = structuredClone(input);
    const config = { ...settings(), sixPassLt: { ...DEFAULT_STUDIO_BG3D_SIX_PASS_LT } };
    const worker = new DeterministicRenderWorker();
    const result = await renderStudioBg3dLtLayersInWorker(input, config, { workerFactory: () => worker });
    expect(result).toEqual(renderStudioBg3dLtLayers(input, config));
    expect(result.layers).toHaveLength(6);
    expect(worker.transfers[0]).toHaveLength(5);
    expect(worker.requests[0].input.flatColorBuffer).not.toBe(input.flatColorRgba?.buffer);
    expect(worker.requests[0].input.shadowBuffer).not.toBe(input.shadowRgba?.buffer);
    expect(worker.requests[0].input.linearDepthBuffer).not.toBe(input.linearDepth?.buffer);
    expect(input).toEqual(before);
    expect(worker.terminateCalls).toBe(1);
  });

  it("캡처 입력 변환 뒤에도 6패스 실제 픽셀과 설정의 짝을 확인한다", async () => {
    const input = sixPassCapture(), config = { ...settings(), sixPassLt: DEFAULT_STUDIO_BG3D_SIX_PASS_LT };
    const captured = { ...input, unprocessedRgba: input.rgba, rgba: new Uint8Array(input.rgba.length).fill(255) };
    const worker = new DeterministicRenderWorker();
    const result = await renderStudioBg3dLtLayersInWorker(studioBg3dLtInputFromCapture(captured), config, { workerFactory: () => worker });
    expect(result).toEqual(renderStudioBg3dLtLayers(input, config));
    const invalidFactory = vi.fn(() => new DeterministicRenderWorker());
    await expect(renderStudioBg3dLtLayersInWorker(studioBg3dLtInputFromCapture(captured), settings(), { workerFactory: invalidFactory }))
      .rejects.toMatchObject({ code: "invalid-request" });
    for (const partial of [{ linearDepthNearMeters: 0.1 }, { linearDepthFarMeters: 50 }]) {
      await expect(renderStudioBg3dLtLayersInWorker(studioBg3dLtInputFromCapture({ ...raster(), ...partial }), settings(), { workerFactory: invalidFactory }))
        .rejects.toMatchObject({ code: "invalid-request" });
    }
    expect(invalidFactory).not.toHaveBeenCalled();
  });

  it("6패스 표식 없는 기존 워커 응답은 최대 세 레이어 제한을 유지한다", () => {
    const input = sixPassCapture();
    const config = { ...settings(), sixPassLt: DEFAULT_STUDIO_BG3D_SIX_PASS_LT };
    const result = renderStudioBg3dLtLayers(input, config);
    const response = { version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION, kind: "result", requestId: 1,
      width: result.width, height: result.height, layers: result.layers.map((layer) => ({ role: layer.role,
        width: layer.width, height: layer.height, dataBuffer: layer.data.buffer,
        blendMode: layer.blendMode, opacity: layer.opacity, visible: layer.visible })) };
    expect(isStudioBg3dLtRenderWorkerResponse(response)).toBe(false);
    expect(isStudioBg3dLtRenderWorkerResponse({ ...response, sixPassLtVersion: 1 })).toBe(true);
    expect(isStudioBg3dLtRenderWorkerResponse({ ...response, sixPassLtVersion: 1, layers: response.layers.slice(0, 5) })).toBe(false);
    expect(isStudioBg3dLtRenderWorkerResponse({ ...response, sixPassLtVersion: 1, layers: [...response.layers].reverse() })).toBe(false);
  });

  it("물리 그림자 캡처가 빠지면 워커 생성 전에 거부한다", async () => {
    const workerFactory = vi.fn(() => new DeterministicRenderWorker());
    await expect(renderStudioBg3dLtLayersInWorker({ ...sixPassCapture(), shadowRgba: undefined },
      { ...settings(), sixPassLt: DEFAULT_STUDIO_BG3D_SIX_PASS_LT }, { workerFactory })).rejects.toMatchObject({ code: "invalid-request" });
    expect(workerFactory).not.toHaveBeenCalled();
  });
});

describe("WASM64 워커 사전 예열 및 keepAlive 재사용 경계", () => {
  it("프로토콜이 keepAlive 불리언을 선택적으로 허용하고 단발 요청에서는 생략한다", async () => {
    const worker = new FakeWorker();
    const pending = renderStudioBg3dLtLayersInWorker(raster(2, 2), settings(), { workerFactory: () => worker });
    const req = worker.requests[0]!;
    expect(Object.keys(req)).not.toContain("keepAlive");
    expect(isStudioBg3dLtRenderWorkerRequest({ ...req, keepAlive: true })).toBe(true);
    expect(isStudioBg3dLtRenderWorkerRequest({ ...req, keepAlive: false })).toBe(true);
    expect(isStudioBg3dLtRenderWorkerRequest({ ...req, keepAlive: "yes" })).toBe(false);
    worker.emitMessage(responseFor(req));
    await expect(pending).resolves.toMatchObject({ width: 2, height: 2 });
  });

  it("LT·타일 워커가 WASM64 예열을 선행하고 단발 consumed·keepAlive 재사용·busy 거부를 지킨다", async () => {
    const mockLoader = (preload: ReturnType<typeof vi.fn>) => {
      vi.doMock("../wasm64/scene3d-accelerator/scene3d-wasm64-loader", async (orig) => {
        const actual = await orig<typeof import("../wasm64/scene3d-accelerator/scene3d-wasm64-loader")>();
        return { ...actual, getReadyScene3dWasmKernel: () => null, preloadScene3dWasmKernel: preload };
      });
    };
    const loadLtWorker = async (preloadImpl: () => Promise<null>) => {
      vi.resetModules();
      const posted: unknown[] = [];
      let listener: ((event: { readonly data: unknown }) => void) | null = null;
      const preload = vi.fn(preloadImpl);
      vi.stubGlobal("self", {
        addEventListener: (_t: string, fn: (e: { readonly data: unknown }) => void) => { listener = fn; },
        postMessage: (msg: unknown) => { posted.push(msg); },
      });
      mockLoader(preload);
      await import("./studio-bg3d-lt-render.worker");
      return { posted, preload, send: (data: unknown) => listener?.({ data }) };
    };
    const makeReq = (requestId: number, keepAlive?: boolean): StudioBg3dLtRenderWorkerRequest => ({
      version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION, kind: "render", requestId,
      input: { width: 2, height: 2, rgbaBuffer: new Uint8Array(16).fill(255).buffer },
      settings: {
        line: { ...settings().line, enabled: false },
        tone: { ...settings().tone, mode: "flat", type: "color", opacity: 1 },
      },
      ...(keepAlive !== undefined ? { keepAlive } : {}),
    });
    try {
      const single = await loadLtWorker(() => Promise.reject(new Error("offline")));
      single.send(makeReq(1)); single.send(makeReq(2));
      await vi.waitFor(() => expect(single.posted).toHaveLength(1));
      expect(single.preload).toHaveBeenCalledTimes(1);
      expect(single.posted[0]).toMatchObject({ kind: "result", requestId: 1 });

      let releaseWarmup!: () => void;
      const pooled = await loadLtWorker(() => new Promise<null>((r) => { releaseWarmup = () => r(null); }));
      pooled.send(makeReq(10, true));
      await vi.waitFor(() => expect(pooled.preload).toHaveBeenCalledTimes(1));
      releaseWarmup();
      await vi.waitFor(() => expect(pooled.posted).toHaveLength(1));
      pooled.send(makeReq(11, true));
      await vi.waitFor(() => expect(pooled.posted).toHaveLength(2));
      expect(pooled.preload).toHaveBeenCalledTimes(1);
      expect(pooled.posted.map((m) => (m as { requestId: number }).requestId)).toEqual([10, 11]);

      const busyCheck = await loadLtWorker(() => new Promise<null>(() => {}));
      busyCheck.send(makeReq(20, true)); busyCheck.send(makeReq(21, true));
      expect(busyCheck.posted[0]).toMatchObject({ kind: "error", requestId: 21, code: "protocol" });

      vi.resetModules();
      const tiledPosted: unknown[] = [];
      const tiledPreload = vi.fn(() => Promise.reject(new Error("no fetch")));
      const tiledScope: { onmessage: ((e: { readonly data: unknown }) => void) | null; postMessage: (m: unknown) => void } = {
        onmessage: null, postMessage: (msg) => { tiledPosted.push(msg); },
      };
      vi.stubGlobal("self", tiledScope);
      mockLoader(tiledPreload);
      await import("./studio-bg3d-tiled-artifact.worker");
      tiledScope.onmessage?.({
        data: { version: 1, id: 7, kind: "init", options: { width: 16, height: 16, passes: ["beauty"], settings: settings() } },
      });
      await vi.waitFor(() => expect(tiledPosted).toHaveLength(1));
      expect(tiledPreload).toHaveBeenCalledTimes(1);
      expect(tiledPosted[0]).toEqual({ version: 1, kind: "ready", id: 7 });
    } finally {
      vi.doUnmock("../wasm64/scene3d-accelerator/scene3d-wasm64-loader");
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});
