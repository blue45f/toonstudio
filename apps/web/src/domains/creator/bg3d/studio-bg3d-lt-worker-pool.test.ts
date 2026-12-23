import { inflateSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT } from "../contracts/studio-bg3d-six-pass-settings";
import {
  renderStudioBg3dLtLayers,
  type StudioBg3dLtRasterInput,
  type StudioBg3dLtRenderResult,
  type StudioBg3dLtRenderSettings,
} from "./studio-bg3d-lt-render";
import type { StudioBg3dLtRenderWorkerLike } from "./studio-bg3d-lt-render-worker-client";
import {
  STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
  isStudioBg3dLtRenderWorkerRequest,
  isStudioBg3dLtRenderWorkerSharedRequest,
  isStudioBg3dLtRenderWorkerSharedResponse,
  type StudioBg3dLtRenderWorkerRequest,
  type StudioBg3dLtRenderWorkerResponse,
  type StudioBg3dLtRenderWorkerSharedRequest,
  type StudioBg3dLtRenderWorkerSharedResponse,
} from "./studio-bg3d-lt-render-worker-protocol";
import {
  createStudioBg3dLtWorkerPool,
  disposeStudioBg3dLtWorkerPool,
  renderStudioBg3dLtLayersPooled,
} from "./studio-bg3d-lt-worker-pool";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { assembleStudioBg3dSixPassLtLayers, multiplyStudioBg3dByteRounded } from "./studio-bg3d-six-pass-lt-render";
import { StudioBg3dTiledArtifactProcessor } from "./studio-bg3d-tiled-artifact-processor";

interface MessageEventLike { readonly data: unknown }
interface ErrorEventLike { preventDefault?(): void }

class PoolFakeWorker implements StudioBg3dLtRenderWorkerLike {
  readonly requests: Array<StudioBg3dLtRenderWorkerRequest | StudioBg3dLtRenderWorkerSharedRequest> = [];
  readonly transfers: Transferable[][] = [];
  readonly messageListeners = new Set<(event: MessageEventLike) => void>();
  readonly errorListeners = new Set<(event: ErrorEventLike) => void>();
  readonly messageErrorListeners = new Set<(event: ErrorEventLike) => void>();
  terminateCalls = 0;
  autoRespond = true;
  manualPending: Array<() => void> = [];

  postMessage(message: StudioBg3dLtRenderWorkerRequest | StudioBg3dLtRenderWorkerSharedRequest, transfer: Transferable[]): void {
    this.requests.push(message);
    this.transfers.push(transfer);
    const deliver = () => {
      if (this.terminateCalls > 0) return;
      if (message.kind === "render-shared") {
        if (!isStudioBg3dLtRenderWorkerSharedRequest(message)) return;
        const { shared } = message;
        const pixels = shared.width * shared.height;
        const result = renderStudioBg3dLtLayers({
          ...(shared.depthProjection ? { depthProjection: shared.depthProjection } : {}),
          width: shared.width,
          height: shared.height,
          rgba: new Uint8Array(shared.buffer, shared.rgba.byteOffset, shared.rgba.byteLength),
          ...(shared.normal ? { normalRgba: new Uint8Array(shared.buffer, shared.normal.byteOffset, shared.normal.byteLength) } : {}),
          ...(shared.depth ? { depth: new Float32Array(shared.buffer, shared.depth.byteOffset, pixels) } : {}),
          ...(shared.flatColor ? { flatColorRgba: new Uint8Array(shared.buffer, shared.flatColor.byteOffset, shared.flatColor.byteLength) } : {}),
          ...(shared.shadow ? { shadowRgba: new Uint8Array(shared.buffer, shared.shadow.byteOffset, shared.shadow.byteLength) } : {}),
          ...(shared.linearDepth ? {
            linearDepth: new Float32Array(shared.buffer, shared.linearDepth.byteOffset, pixels),
            linearDepthNearMeters: shared.linearDepthNearMeters,
            linearDepthFarMeters: shared.linearDepthFarMeters,
          } : {}),
        }, message.settings);
        const layers = result.layers.map((layer, slotIndex) => {
          const slot = shared.outputSlots[slotIndex]!;
          new Uint8Array(shared.buffer, slot.byteOffset, slot.byteLength).set(layer.data);
          return {
            role: layer.role,
            width: layer.width,
            height: layer.height,
            slotIndex,
            byteOffset: slot.byteOffset,
            byteLength: slot.byteLength,
            ...(layer.blendMode !== undefined ? { blendMode: layer.blendMode } : {}),
            ...(layer.opacity !== undefined ? { opacity: layer.opacity } : {}),
            ...(layer.visible !== undefined ? { visible: layer.visible } : {}),
          };
        });
        const sharedResponse: StudioBg3dLtRenderWorkerSharedResponse = {
          version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
          kind: "result-shared",
          requestId: message.requestId,
          width: result.width,
          height: result.height,
          ...(result.sixPassLtVersion ? { sixPassLtVersion: result.sixPassLtVersion } : {}),
          layers,
        };
        this.emitMessage(sharedResponse);
        return;
      }
      if (!isStudioBg3dLtRenderWorkerRequest(message)) return;
      const result = renderStudioBg3dLtLayers({
        width: message.input.width, height: message.input.height, rgba: new Uint8Array(message.input.rgbaBuffer),
        ...(message.input.depthBuffer ? { depth: new Float32Array(message.input.depthBuffer) } : {}),
      }, message.settings);
      this.emitMessage(buildResponse(message, result));
    };
    if (this.autoRespond) queueMicrotask(deliver);
    else this.manualPending.push(deliver);
  }
  addEventListener(type: "message" | "error" | "messageerror", listener: ((e: MessageEventLike) => void) | ((e: ErrorEventLike) => void)): void {
    if (type === "message") this.messageListeners.add(listener as (e: MessageEventLike) => void);
    else if (type === "error") this.errorListeners.add(listener as (e: ErrorEventLike) => void);
    else this.messageErrorListeners.add(listener as (e: ErrorEventLike) => void);
  }
  removeEventListener(type: "message" | "error" | "messageerror", listener: ((e: MessageEventLike) => void) | ((e: ErrorEventLike) => void)): void {
    if (type === "message") this.messageListeners.delete(listener as (e: MessageEventLike) => void);
    else if (type === "error") this.errorListeners.delete(listener as (e: ErrorEventLike) => void);
    else this.messageErrorListeners.delete(listener as (e: ErrorEventLike) => void);
  }
  terminate(): void { this.terminateCalls += 1; }
  emitMessage(data: unknown): void { for (const fn of Array.from(this.messageListeners)) fn({ data }); }
  emitError(kind: "error" | "messageerror" = "error"): void {
    for (const fn of Array.from(kind === "error" ? this.errorListeners : this.messageErrorListeners)) fn({ preventDefault: vi.fn() });
  }
  flushOne(): void { this.manualPending.shift()?.(); }
}

function buildResponse(request: StudioBg3dLtRenderWorkerRequest, result: StudioBg3dLtRenderResult): StudioBg3dLtRenderWorkerResponse {
  return {
    version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION, kind: "result", requestId: request.requestId,
    width: result.width, height: result.height,
    layers: result.layers.map((layer) => ({ role: layer.role, width: layer.width, height: layer.height, dataBuffer: layer.data.buffer as ArrayBuffer })),
  };
}

function sampleInput(width = 8, height = 6): StudioBg3dLtRasterInput {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      rgba.set([x < width / 2 ? 28 : 228, (x * 19 + y * 13) & 255, (x * 7 + y * 29) & 255, x === 0 && y === 0 ? 0 : 255], (y * width + x) * 4);
    }
  }
  return { width, height, rgba };
}

function sampleSettings(): StudioBg3dLtRenderSettings {
  return {
    line: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line, enabled: true, strength: 1 },
    tone: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone, mode: "flat", type: "color", opacity: 1 },
  };
}

afterEach(() => {
  disposeStudioBg3dLtWorkerPool();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Studio BG3D 유휴 TTL 상주 LT 워커 풀", () => {
  it("2회 연속 요청 시 동일 keepAlive 워커를 재사용해 workerFactory를 1회만 호출한다", async () => {
    const created: PoolFakeWorker[] = [];
    const workerFactory = vi.fn(() => { const w = new PoolFakeWorker(); created.push(w); return w; });
    const pool = createStudioBg3dLtWorkerPool({ maxWorkers: 2, idleTtlMs: 5_000, workerFactory });
    const input = sampleInput(), settings = sampleSettings();
    const expected = renderStudioBg3dLtLayers(input, settings);

    const first = await pool.render(input, settings);
    const second = await pool.render(input, settings);
    expect(workerFactory).toHaveBeenCalledTimes(1);
    expect(created[0]?.requests).toHaveLength(2);
    expect(created[0]?.requests.every((req) => req.keepAlive === true)).toBe(true);
    expect(created[0]?.terminateCalls).toBe(0);
    expect(first).toEqual(expected);
    expect(second).toEqual(expected);
    expect(pool.getStats()).toMatchObject({ activeWorkers: 0, idleWorkers: 1, queuedTasks: 0 });
    pool.dispose();
    expect(created[0]?.terminateCalls).toBe(1);
  });

  it("AbortSignal 취소 및 타임아웃 시 오염 워커를 즉시 폐기하고 다음 요청은 새 워커로 교체한다", async () => {
    vi.useFakeTimers();
    const workers: PoolFakeWorker[] = [];
    const workerFactory = vi.fn(() => { const w = new PoolFakeWorker(); w.autoRespond = false; workers.push(w); return w; });
    const pool = createStudioBg3dLtWorkerPool({ maxWorkers: 2, workerFactory });
    const input = sampleInput(), settings = sampleSettings();

    const controller = new AbortController();
    const aborted = pool.render(input, settings, { signal: controller.signal });
    controller.abort();
    await expect(aborted).rejects.toMatchObject({ code: "aborted", name: "AbortError" });
    expect(workers[0]?.terminateCalls).toBe(1);

    const timed = pool.render(input, settings, { timeoutMs: 100 });
    const timedErr = timed.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(100);
    expect(await timedErr).toMatchObject({ code: "timeout" });
    expect(workers[1]?.terminateCalls).toBe(1);

    const recovered = pool.render(input, settings);
    workers[2]?.flushOne();
    await expect(recovered).resolves.toMatchObject({ width: 8, height: 6 });
    expect(workerFactory).toHaveBeenCalledTimes(3);
    pool.dispose();
  });

  it("유휴 TTL 만료 시 대기 워커를 자동 종료하고, 오류·유휴 비정상 메시지도 즉시 폐기한다", async () => {
    vi.useFakeTimers();
    const workers: PoolFakeWorker[] = [];
    const workerFactory = vi.fn(() => { const w = new PoolFakeWorker(); workers.push(w); return w; });
    const pool = createStudioBg3dLtWorkerPool({ maxWorkers: 2, idleTtlMs: 250, workerFactory });
    const input = sampleInput(), settings = sampleSettings();

    await pool.render(input, settings);
    expect(pool.getStats().idleWorkers).toBe(1);
    await vi.advanceTimersByTimeAsync(249);
    expect(workers[0]?.terminateCalls).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(workers[0]?.terminateCalls).toBe(1);
    expect(pool.getStats().idleWorkers).toBe(0);

    await pool.render(input, settings);
    workers[1]?.emitMessage({ unsolicited: true });
    expect(workers[1]?.terminateCalls).toBe(1);
    expect(pool.getStats().idleWorkers).toBe(0);

    const errWorker = new PoolFakeWorker();
    errWorker.autoRespond = false;
    const errPool = createStudioBg3dLtWorkerPool({ maxWorkers: 1, workerFactory: () => errWorker });
    const failed = errPool.render(input, settings);
    errWorker.emitError("error");
    await expect(failed).rejects.toMatchObject({ code: "worker-failed" });
    expect(errWorker.terminateCalls).toBe(1);
    pool.dispose();
    errPool.dispose();
  });

  it("maxWorkers 한도를 넘어선 병렬 요청을 FIFO 큐잉하고 대기 중 취소를 안전하게 처리한다", async () => {
    const workers: PoolFakeWorker[] = [];
    const workerFactory = vi.fn(() => { const w = new PoolFakeWorker(); w.autoRespond = false; workers.push(w); return w; });
    const pool = createStudioBg3dLtWorkerPool({ maxWorkers: 2, workerFactory });
    const input = sampleInput(), settings = sampleSettings(), cancelQueued = new AbortController();

    const p1 = pool.render(input, settings);
    const p2 = pool.render(input, settings);
    const pQueuedAbort = pool.render(input, settings, { signal: cancelQueued.signal });
    const p3 = pool.render(input, settings);
    const p4 = pool.render(input, settings);
    expect(workerFactory).toHaveBeenCalledTimes(2);
    expect(pool.getStats()).toMatchObject({ activeWorkers: 2, idleWorkers: 0, queuedTasks: 3 });

    cancelQueued.abort();
    await expect(pQueuedAbort).rejects.toMatchObject({ code: "aborted" });
    expect(pool.getStats().queuedTasks).toBe(2);

    workers[0]?.flushOne(); workers[1]?.flushOne();
    await Promise.all([p1, p2]);
    expect(workerFactory).toHaveBeenCalledTimes(2);
    expect(pool.getStats()).toMatchObject({ activeWorkers: 2, queuedTasks: 0 });

    workers[0]?.flushOne(); workers[1]?.flushOne();
    const [r3, r4] = await Promise.all([p3, p4]);
    expect([r3.width, r4.width]).toEqual([8, 8]);
    expect(pool.getStats()).toMatchObject({ activeWorkers: 0, idleWorkers: 2, queuedTasks: 0 });
    pool.dispose();
  });

  it("renderStudioBg3dLtLayersPooled가 사용자 정의 workerFactory 위임과 dispose를 지킨다", async () => {
    const worker = new PoolFakeWorker();
    const res = await renderStudioBg3dLtLayersPooled(sampleInput(), sampleSettings(), { workerFactory: () => worker });
    expect(res.width).toBe(8);
    expect(worker.terminateCalls).toBe(1);
    disposeStudioBg3dLtWorkerPool();
  });
});

describe("0-ULP 비트 동등 픽셀 패킹·합성 전수 검증", () => {
  it("multiplyStudioBg3dByteRounded가 0..255 x 0..255 전 65,536쌍에서 Math.round((a*b)/255)와 오차 0건이다", () => {
    let checked = 0;
    let mismatches = 0;
    for (let a = 0; a <= 255; a += 1) {
      for (let b = 0; b <= 255; b += 1) {
        checked += 1;
        if (multiplyStudioBg3dByteRounded(a, b) !== Math.round((a * b) / 255)) mismatches += 1;
      }
    }
    expect(checked).toBe(65_536);
    expect(mismatches).toBe(0);
  });

  it("6패스 LT 조립과 타일 단일·다중 레이어 writeCore가 투명 RGB 정리 및 sRGB 합성에서 0-ULP 동등하다", async () => {
    const flatColorRgba = Uint8Array.of(99, 88, 77, 0, 200, 30, 20, 129, 30, 20, 200, 255);
    const shadowRgba = Uint8Array.of(0, 0, 0, 255, 0, 0, 0, 137, 0, 0, 0, 0);
    const assembled = assembleStudioBg3dSixPassLtLayers(
      {
        width: 3, height: 1, rgba: flatColorRgba, flatColorRgba, shadowRgba,
        linearDepth: Float32Array.of(0.5, 0.5, 1), linearDepthNearMeters: 1, linearDepthFarMeters: 9,
      },
      { ...DEFAULT_STUDIO_BG3D_SIX_PASS_LT, fogNearMeters: 3, fogFarMeters: 7 },
      { toneLayer: null, textureLayer: null, mainLayer: null },
    );
    expect(Array.from(assembled[0]!.data.slice(0, 4))).toEqual([0, 0, 0, 0]);
    expect(assembled[2]!.data[7]).toBe(Math.round((137 * 129) / 255));
    expect(assembled[3]!.data[7]).toBe(Math.round(0.5 * 129));
    expect(assembled[3]!.data[11]).toBe(255);

    const w = 17, h = 13, rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) rgba.set([210, 140, 60, i % 3 === 0 ? 0 : i % 2 === 0 ? 128 : 255], i * 4);
    const processor = new StudioBg3dTiledArtifactProcessor({ width: w, height: h, passes: ["beauty", "lt-composite"], settings: sampleSettings() });
    await processor.append(0, { width: w, height: h, rgba });
    const out = await processor.finish();
    const bytes = Buffer.from(await out.images.find((img) => img.pass === "beauty")!.png.arrayBuffer());
    const idats: Buffer[] = [];
    for (let pos = 8; pos < bytes.length;) {
      const len = bytes.readUInt32BE(pos);
      if (bytes.toString("ascii", pos + 4, pos + 8) === "IDAT") idats.push(bytes.subarray(pos + 8, pos + 8 + len));
      pos += len + 12;
    }
    const raw = inflateSync(Buffer.concat(idats));
    expect([raw[1], raw[2], raw[3], raw[4]]).toEqual([0, 0, 0, 0]);
  });
});

describe("SharedArrayBuffer 제로카피 워커 풀 전송 및 폴백 계약", () => {
  function sampleInputWithDepthAndNormal(width = 8, height = 6): StudioBg3dLtRasterInput {
    const base = sampleInput(width, height);
    const depth = new Float32Array(width * height);
    const normalRgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      depth[i] = i / Math.max(1, width * height - 1);
      normalRgba.set([i % 2 === 0 ? 128 : 255, 128, 255, 255], i * 4);
    }
    return {
      ...base,
      depth,
      normalRgba,
      depthProjection: { kind: "perspective", nearMeters: 0.1, farMeters: 100 },
    };
  }

  it("crossOriginIsolated 환경에서 공유 슬랩을 재사용·확장하며 구조적 복제 0바이트로 0-ULP 동일 픽셀을 반환한다", async () => {
    vi.stubGlobal("crossOriginIsolated", true);
    const created: PoolFakeWorker[] = [];
    const pool = createStudioBg3dLtWorkerPool({
      maxWorkers: 2,
      transport: "auto",
      workerFactory: () => { const w = new PoolFakeWorker(); created.push(w); return w; },
    });

    const smallInput = sampleInputWithDepthAndNormal(8, 6);
    const largeInput = sampleInputWithDepthAndNormal(16, 12);
    const config: StudioBg3dLtRenderSettings = {
      ...sampleSettings(),
      line: { ...sampleSettings().line, depthEnabled: true, creaseAngleDegrees: 30, depthOutlineOnly: false },
    };
    const expectedSmall = renderStudioBg3dLtLayers(smallInput, config);
    const expectedLarge = renderStudioBg3dLtLayers(largeInput, config);

    const first = await pool.render(smallInput, config);
    const second = await pool.render(smallInput, config);
    const third = await pool.render(largeInput, config);
    const fourth = await pool.render(smallInput, config);

    expect(created).toHaveLength(1);
    const worker = created[0]!;
    expect(worker.requests).toHaveLength(4);
    expect(worker.transfers).toEqual([[], [], [], []]);
    expect(worker.requests.every((req) => req.kind === "render-shared")).toBe(true);
    const sharedReqs = worker.requests as StudioBg3dLtRenderWorkerSharedRequest[];
    expect(sharedReqs[0]!.shared.buffer).toBeInstanceOf(SharedArrayBuffer);
    expect(sharedReqs[1]!.shared.buffer).toBe(sharedReqs[0]!.shared.buffer);
    expect(sharedReqs[2]!.shared.buffer.byteLength).toBeGreaterThan(sharedReqs[0]!.shared.buffer.byteLength);
    expect(sharedReqs[3]!.shared.buffer).toBe(sharedReqs[2]!.shared.buffer);

    // 반환된 레이어는 독립 ArrayBuffer 소유본이므로 슬랩 재사용 뒤에도 이전 결과가 변조되지 않는다.
    for (const res of [first, second, fourth]) {
      expect(res).toEqual(expectedSmall);
      for (const layer of res.layers) {
        expect(layer.data).toBeInstanceOf(Uint8ClampedArray);
        expect(layer.data.buffer).toBeInstanceOf(ArrayBuffer);
      }
    }
    expect(third).toEqual(expectedLarge);
    expect(pool.getStats()).toMatchObject({ idleWorkers: 1, sharedSlabs: 1 });
    expect(pool.getStats().sharedSlabBytes).toBe(sharedReqs[2]!.shared.buffer.byteLength);

    pool.dispose();
    expect(pool.getStats()).toMatchObject({ idleWorkers: 0, sharedSlabs: 0, sharedSlabBytes: 0 });
  });

  it("6패스 LT도 공유 슬랩 6슬롯으로 비트 동일하게 반환하며 비-isolated·강제 transfer는 기존 ArrayBuffer 경로로 동작한다", async () => {
    const base = sampleInputWithDepthAndNormal(8, 6);
    const sixInput: StudioBg3dLtRasterInput = {
      ...base,
      flatColorRgba: new Uint8Array(base.rgba),
      shadowRgba: new Uint8Array(base.rgba.length).fill(64),
      linearDepth: new Float32Array(base.width * base.height).fill(0.4),
      linearDepthNearMeters: 0.1,
      linearDepthFarMeters: 50,
    };
    const sixConfig: StudioBg3dLtRenderSettings = {
      ...sampleSettings(),
      sixPassLt: { ...DEFAULT_STUDIO_BG3D_SIX_PASS_LT },
    };
    const expectedSix = renderStudioBg3dLtLayers(sixInput, sixConfig);

    vi.stubGlobal("crossOriginIsolated", true);
    const sabWorker = new PoolFakeWorker();
    const sabPool = createStudioBg3dLtWorkerPool({ maxWorkers: 1, transport: "shared", workerFactory: () => sabWorker });
    const sixRes = await sabPool.render(sixInput, sixConfig);
    expect(sixRes).toEqual(expectedSix);
    expect((sabWorker.requests[0] as StudioBg3dLtRenderWorkerSharedRequest).shared.outputSlots).toHaveLength(6);
    expect(sabWorker.transfers[0]).toEqual([]);

    const forcedTransferWorker = new PoolFakeWorker();
    const forcedTransferRes = await sabPool.render(base, sampleSettings(), { transport: "transfer" });
    expect(forcedTransferRes).toEqual(renderStudioBg3dLtLayers(base, sampleSettings()));
    expect(forcedTransferWorker.requests).toHaveLength(0);
    expect(sabWorker.requests[1]?.kind).toBe("render");
    expect(sabWorker.transfers[1]!.length).toBeGreaterThan(0);
    sabPool.dispose();

    vi.stubGlobal("crossOriginIsolated", false);
    const fallbackWorker = new PoolFakeWorker();
    const fallbackPool = createStudioBg3dLtWorkerPool({ maxWorkers: 1, transport: "shared", workerFactory: () => fallbackWorker });
    const fallbackRes = await fallbackPool.render(sampleInput(), sampleSettings());
    expect(fallbackRes).toEqual(renderStudioBg3dLtLayers(sampleInput(), sampleSettings()));
    expect(fallbackWorker.requests[0]?.kind).toBe("render");
    expect(fallbackWorker.transfers[0]!.length).toBeGreaterThan(0);
    expect(fallbackPool.getStats().sharedSlabs).toBe(0);
    fallbackPool.dispose();
  });

  it("공유 슬랩 프로토콜 검증기가 중첩/미정렬/ArrayBuffer/중복 슬롯/NaN 깊이를 모두 차단하고 실제 LT 워커가 render-shared를 처리한다", async () => {
    const sab = new SharedArrayBuffer(4 * 4 * 4);
    const baseReq: StudioBg3dLtRenderWorkerSharedRequest = {
      version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
      kind: "render-shared",
      requestId: 1,
      shared: {
        buffer: sab,
        width: 1,
        height: 1,
        rgba: { byteOffset: 0, byteLength: 4 },
        outputSlots: [
          { byteOffset: 4, byteLength: 4 },
          { byteOffset: 8, byteLength: 4 },
          { byteOffset: 12, byteLength: 4 },
        ],
      },
      settings: sampleSettings(),
      keepAlive: true,
    };
    expect(isStudioBg3dLtRenderWorkerSharedRequest(baseReq)).toBe(true);
    expect(isStudioBg3dLtRenderWorkerRequest(baseReq)).toBe(false);
    expect(isStudioBg3dLtRenderWorkerSharedRequest({
      ...baseReq,
      shared: { ...baseReq.shared, buffer: new ArrayBuffer(16) as unknown as SharedArrayBuffer },
    })).toBe(false);
    expect(isStudioBg3dLtRenderWorkerSharedRequest({
      ...baseReq,
      shared: {
        ...baseReq.shared,
        outputSlots: [
          { byteOffset: 0, byteLength: 4 },
          { byteOffset: 8, byteLength: 4 },
          { byteOffset: 12, byteLength: 4 },
        ],
      },
    })).toBe(false);
    expect(isStudioBg3dLtRenderWorkerSharedRequest({
      ...baseReq,
      shared: {
        ...baseReq.shared,
        outputSlots: [
          { byteOffset: 5, byteLength: 4 },
          { byteOffset: 12, byteLength: 4 },
          { byteOffset: 16, byteLength: 4 },
        ],
      },
    })).toBe(false);
    expect(isStudioBg3dLtRenderWorkerSharedResponse({
      version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
      kind: "result-shared",
      requestId: 1,
      width: 1,
      height: 1,
      layers: [
        { role: "color", width: 1, height: 1, slotIndex: 0, byteOffset: 4, byteLength: 4 },
        { role: "main-line", width: 1, height: 1, slotIndex: 0, byteOffset: 4, byteLength: 4 },
      ],
    })).toBe(false);

    vi.resetModules();
    const posted: Array<{ readonly data: unknown; readonly transfer: Transferable[] }> = [];
    const workerState: { listener: ((event: { readonly data: unknown }) => void) | null } = { listener: null };
    vi.stubGlobal("self", {
      addEventListener: (_t: string, fn: (e: { readonly data: unknown }) => void) => { workerState.listener = fn; },
      postMessage: (data: unknown, transfer: Transferable[] = []) => { posted.push({ data, transfer }); },
    });
    vi.doMock("../wasm64/scene3d-accelerator/scene3d-wasm64-loader", async (orig) => {
      const actual = await orig<typeof import("../wasm64/scene3d-accelerator/scene3d-wasm64-loader")>();
      return { ...actual, getReadyScene3dWasmKernel: () => null, preloadScene3dWasmKernel: async () => null };
    });
    try {
      await import("./studio-bg3d-lt-render.worker");
      const rgba = new Uint8Array(baseReq.shared.buffer, 0, 4);
      rgba.set([40, 120, 200, 255]);
      workerState.listener?.({ data: baseReq });
      await vi.waitFor(() => expect(posted).toHaveLength(1));
      expect(posted[0]!.transfer).toEqual([]);
      expect(isStudioBg3dLtRenderWorkerSharedResponse(posted[0]!.data)).toBe(true);
      const res = posted[0]!.data as Extract<StudioBg3dLtRenderWorkerSharedResponse, { readonly kind: "result-shared" }>;
      const expected = renderStudioBg3dLtLayers({ width: 1, height: 1, rgba: rgba.slice() }, sampleSettings());
      expect(res.layers.map((layer) => ({
        role: layer.role,
        data: Array.from(new Uint8Array(baseReq.shared.buffer, layer.byteOffset, layer.byteLength)),
      }))).toEqual(expected.layers.map((layer) => ({
        role: layer.role,
        data: Array.from(layer.data),
      })));

      const badDepthSab = new SharedArrayBuffer(5 * 4);
      new Float32Array(badDepthSab, 4, 1)[0] = Number.NaN;
      workerState.listener?.({
        data: {
          ...baseReq,
          requestId: 2,
          shared: {
            buffer: badDepthSab,
            width: 1,
            height: 1,
            rgba: { byteOffset: 0, byteLength: 4 },
            depth: { byteOffset: 4, byteLength: 4 },
            outputSlots: [
              { byteOffset: 8, byteLength: 4 },
              { byteOffset: 12, byteLength: 4 },
              { byteOffset: 16, byteLength: 4 },
            ],
          },
        },
      });
      expect(posted[1]!.data).toMatchObject({ kind: "error", requestId: 2, code: "protocol" });
      expect(posted[1]!.transfer).toEqual([]);
    } finally {
      vi.doUnmock("../wasm64/scene3d-accelerator/scene3d-wasm64-loader");
      vi.resetModules();
    }
  });

  it("crossOriginIsolated에서 maxWorkers=1 풀에 4개 샷을 동시 큐잉해도 전량 render-shared 제로카피와 단일 슬랩 재사용을 유지한다", async () => {
    vi.stubGlobal("crossOriginIsolated", true);
    const created: PoolFakeWorker[] = [];
    const pool = createStudioBg3dLtWorkerPool({
      maxWorkers: 1,
      transport: "auto",
      workerFactory: () => {
        const w = new PoolFakeWorker();
        w.autoRespond = false;
        created.push(w);
        return w;
      },
    });

    const config: StudioBg3dLtRenderSettings = {
      ...sampleSettings(),
      line: { ...sampleSettings().line, depthEnabled: true, creaseAngleDegrees: 30, depthOutlineOnly: false },
    };
    const shots = [0, 1, 2, 3].map((idx) => {
      const input = sampleInputWithDepthAndNormal(8, 6);
      const mutableRgba = new Uint8ClampedArray(input.rgba);
      mutableRgba[0] = (40 + idx * 50) & 255;
      mutableRgba[1] = (90 + idx * 30) & 255;
      mutableRgba[2] = (180 - idx * 25) & 255;
      mutableRgba[3] = 255;
      return { ...input, rgba: mutableRgba };
    });
    const expected = shots.map((shot) => renderStudioBg3dLtLayers(shot, config));

    const promises = shots.map((shot) => pool.render(shot, config));
    // 대기 중인 샷의 원본 버퍼를 호출자가 즉시 변경해도 큐 스냅샷이 손상되지 않아야 한다.
    for (const shot of shots) {
      shot.rgba.fill(0);
    }

    // 잘못된 요청은 큐에 쌓이지 않고 즉시 invalid-request로 거부된다.
    await expect(pool.render({ width: 0, height: 6, rgba: new Uint8ClampedArray(0) }, config))
      .rejects.toMatchObject({ code: "invalid-request" });

    expect(created).toHaveLength(1);
    expect(pool.getStats()).toMatchObject({ activeWorkers: 1, queuedTasks: 3, sharedSlabs: 1 });

    const worker = created[0]!;
    for (let i = 0; i < 4; i += 1) {
      expect(worker.manualPending).toHaveLength(1);
      worker.flushOne();
    }

    const results = await Promise.all(promises);
    for (let i = 0; i < 4; i += 1) {
      expect(results[i]).toEqual(expected[i]);
    }
    expect(worker.requests).toHaveLength(4);
    expect(worker.requests.every((req) => req.kind === "render-shared")).toBe(true);
    expect(worker.transfers).toEqual([[], [], [], []]);
    const sharedReqs = worker.requests as StudioBg3dLtRenderWorkerSharedRequest[];
    const residentSlab = sharedReqs[0]!.shared.buffer;
    expect(residentSlab).toBeInstanceOf(SharedArrayBuffer);
    expect(sharedReqs.every((req) => req.shared.buffer === residentSlab)).toBe(true);
    expect(pool.getStats()).toMatchObject({ activeWorkers: 0, idleWorkers: 1, queuedTasks: 0, sharedSlabs: 1 });
    expect(pool.getStats().sharedSlabBytes).toBe(residentSlab.byteLength);

    pool.dispose();
    expect(pool.getStats()).toMatchObject({ idleWorkers: 0, sharedSlabs: 0, sharedSlabBytes: 0 });
  });
});
