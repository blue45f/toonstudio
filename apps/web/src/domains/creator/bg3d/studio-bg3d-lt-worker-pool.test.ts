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
  type StudioBg3dLtRenderWorkerRequest,
  type StudioBg3dLtRenderWorkerResponse,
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
  readonly requests: StudioBg3dLtRenderWorkerRequest[] = [];
  readonly messageListeners = new Set<(event: MessageEventLike) => void>();
  readonly errorListeners = new Set<(event: ErrorEventLike) => void>();
  readonly messageErrorListeners = new Set<(event: ErrorEventLike) => void>();
  terminateCalls = 0;
  autoRespond = true;
  manualPending: Array<() => void> = [];

  postMessage(message: StudioBg3dLtRenderWorkerRequest): void {
    this.requests.push(message);
    const deliver = () => {
      if (this.terminateCalls > 0 || !isStudioBg3dLtRenderWorkerRequest(message)) return;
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
