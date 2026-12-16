import { describe, expect, it, vi } from "vitest";

import {
  compressRgbaTileChunk,
  decodeCrdtBinaryFrame,
  decompressRgbaTileChunk,
  encodeCrdtBinaryFrame,
} from "./codec-worker-processor";
import { runVerifiedInference, selectInferenceBackend } from "./inference-worker-processor";
import { PaintWorkerSession, scanlineFloodFillRgba, stampBrushDabRgba } from "./paint-worker-processor";
import { WorkerEngineClient, classifyWorkerResult, type WorkerPortLike } from "./worker-engine-client";
import { SabRingOp, SabRingStatus, packStrokeSample } from "./sab-command-ring";

describe("worker-pipeline processors & client", () => {
  it("stamps brush dab, scanline flood-fills region, and drains SAB commands in PaintWorkerSession", () => {
    const session = new PaintWorkerSession(32, 32);
    const dirty = stampBrushDabRgba(session.surfaceRgba, 32, 32, {
      cx: 16,
      cy: 16,
      radiusPx: 4,
      colorRgba: 0xff112233,
      hardness: 1,
    });
    expect(dirty.width).toBeGreaterThan(0);

    const blank = new Uint8Array(16 * 16 * 4);
    const fillRes = scanlineFloodFillRgba(blank, 16, 16, {
      seedX: 5,
      seedY: 5,
      fillColorRgba: 0xff445566,
      tolerance: 0,
    });
    expect(fillRes.filledPixels).toBe(256);

    // Attach SAB buffer when supported and drain commands
    if (typeof SharedArrayBuffer === "function") {
      const client = new WorkerEngineClient({ crossOriginIsolatedHint: true });
      if (client.ring.buffer) {
        session.attachSabRing(client.ring.buffer);
        client.ring.pushCommand({
          op: SabRingOp.StrokeDab,
          flags: 0,
          epoch: 1,
          sequence: 1,
          bodyBytes: packStrokeSample({
            x: 8, y: 8, pressure: 0.5, tiltX: 0, tiltY: 0, twist: 0, speed: 10,
            timestampMs: 1000, toolId: 1, colorRgba: 0xff000000, strokePhase: 1, pointerType: 1,
          }),
        });
        const drained = session.drainSabCommands();
        expect(drained.processed).toBe(1);
        expect(drained.samples).toHaveLength(1);
      }
      client.dispose();
    }
  });

  it("roundtrips CRDT binary frames and tile chunks while rejecting corrupted or truncated frames", () => {
    const payload = new Uint8Array([1, 2, 3, 4, 5]);
    const encoded = encodeCrdtBinaryFrame({ workId: "work-1", pageId: "page-2", sequence: 42, payload });
    const decoded = decodeCrdtBinaryFrame(encoded);
    expect(decoded.workId).toBe("work-1");
    expect(decoded.pageId).toBe("page-2");
    expect(decoded.sequence).toBe(42);
    expect(Array.from(decoded.payload)).toEqual([1, 2, 3, 4, 5]);

    const corrupted = new Uint8Array(encoded);
    corrupted[corrupted.length - 1] ^= 0xff;
    expect(() => decodeCrdtBinaryFrame(corrupted)).toThrow(/checksum/i);
    expect(() => decodeCrdtBinaryFrame(encoded.subarray(0, 8))).toThrow(/truncated/i);

    const rgba = new Uint8Array([10, 20, 30, 255, 10, 20, 30, 255, 99, 88, 77, 255]);
    const compressed = compressRgbaTileChunk(rgba);
    const restored = decompressRgbaTileChunk(compressed, rgba.byteLength);
    expect(restored).toEqual(rgba);
  });

  it("selects WebNN NPU -> WebNN GPU -> WebGPU -> WASM CPU waterfall and rejects unknown models or non-finite inputs", async () => {
    expect(await selectInferenceBackend({ ml: { createContext: async () => ({ destroy: vi.fn() }) }, gpu: null })).toBe("webnn-npu");
    expect(await selectInferenceBackend({
      ml: {
        createContext: async (opts) => (opts?.deviceType === "gpu" ? { destroy: vi.fn() } : Promise.reject(new Error("no npu"))),
      },
      gpu: null,
    })).toBe("webnn-gpu");
    expect(await selectInferenceBackend({ ml: null, gpu: { requestAdapter: async () => ({}) } })).toBe("webgpu");
    expect(await selectInferenceBackend({ ml: null, gpu: null })).toBe("wasm-cpu");

    const res = await runVerifiedInference({
      modelId: "stroke-stabilizer",
      inputTensor: new Float32Array(16).fill(0.5),
      envOverride: { ml: { createContext: async () => ({ destroy: vi.fn() }) } },
    });
    expect(res.backendUsed).toBe("webnn-npu");
    expect(res.outputTensor).toHaveLength(16);

    await expect(runVerifiedInference({ modelId: "untrusted", inputTensor: new Float32Array(16) })).rejects.toThrow(/allowlist/i);
    const bad = new Float32Array(16);
    bad[4] = Number.NaN;
    await expect(runVerifiedInference({ modelId: "stroke-stabilizer", inputTensor: bad })).rejects.toThrow(/Non-finite/i);
  });

  it("enforces single transferControlToOffscreen guard and discards stale worker epochs", async () => {
    const listeners: ((ev: MessageEvent<Record<string, unknown>>) => void)[] = [];
    const mockWorker: WorkerPortLike = {
      postMessage: vi.fn((msg: unknown) => {
        const m = msg as { id: number; epoch: number; type: string };
        if (m.type === "init-surface") {
          listeners.forEach((fn) => fn({ data: { id: m.id, epoch: m.epoch, ok: true, backend: "webgpu" } } as unknown as MessageEvent<Record<string, unknown>>));
        }
      }),
      addEventListener: (_type, fn) => listeners.push(fn),
      terminate: vi.fn(),
    };

    const client = new WorkerEngineClient({ createPaintWorker: () => mockWorker });
    const transferSpy = vi.fn(() => ({ width: 0, height: 0 } as unknown as OffscreenCanvas));
    const canvas = { transferControlToOffscreen: transferSpy } as unknown as HTMLCanvasElement;

    const first = await client.attachPaintRasterSurface(canvas, 400, 300);
    expect(first).toEqual({ offscreenTransferred: true, backend: "webgpu" });
    const second = await client.attachPaintRasterSurface(canvas, 400, 300);
    expect(second.offscreenTransferred).toBe(false);
    expect(transferSpy).toHaveBeenCalledTimes(1);

    const stale = classifyWorkerResult({ currentEpoch: 3, requestEpoch: 2, response: { ok: true, epoch: 2 } });
    expect(stale.status).toBe("discarded-stale");

    // Resizing the attached surface sends init-surface without calling transferControlToOffscreen again.
    const resized = await client.resizeSurface(800, 600);
    expect(resized).toEqual({ width: 800, height: 600, backend: "webgpu" });
    expect(transferSpy).toHaveBeenCalledTimes(1);

    // Enqueueing a live stroke sample pushes StrokeDab and posts drain-sab to the paint worker.
    const drainStatus = client.enqueueStroke({
      x: 40,
      y: 50,
      pressure: 0.7,
      tiltX: 0,
      tiltY: 0,
      twist: 0,
      speed: 12,
      timestampMs: 1200,
      toolId: 1,
      colorRgba: 0xff112233,
      strokePhase: 1,
      pointerType: 1,
    });
    expect(drainStatus).toBe(SabRingStatus.Ok);
    expect(mockWorker.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: "drain-sab" }),
    );
    client.dispose();
  });

  it("renders CPU 2D ImageData fallback on resize & stroke enqueue and avoids duplicate flood-fill stack pushes", async () => {
    const putImageDataSpy = vi.fn();
    const fallbackCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ({ putImageData: putImageDataSpy })),
    } as unknown as HTMLCanvasElement;
    const origImageData = globalThis.ImageData;
    class MockImageData {
      public readonly data: Uint8ClampedArray;
      public readonly width: number;
      public readonly height: number;
      public constructor(data: Uint8ClampedArray, width: number, height: number) {
        this.data = data;
        this.width = width;
        this.height = height;
      }
    }
    globalThis.ImageData = MockImageData as unknown as typeof ImageData;
    const origWorker = globalThis.Worker;
    // Simulate environment where dedicated Worker is unavailable -> pure CPU fallback path.
    (globalThis as { Worker?: unknown }).Worker = undefined;

    try {
      const cpuClient = new WorkerEngineClient({ crossOriginIsolatedHint: false });
      const attached = await cpuClient.attachPaintRasterSurface(fallbackCanvas, 16, 16);
      expect(attached).toEqual({ offscreenTransferred: false, backend: "wasm-cpu" });
      expect(fallbackCanvas.width).toBe(16);
      expect(putImageDataSpy).toHaveBeenCalled();

      await cpuClient.resizeSurface(24, 20);
      expect(cpuClient.surfaceDimensions()).toEqual({ width: 24, height: 20 });
      expect(fallbackCanvas.width).toBe(24);
      expect(fallbackCanvas.height).toBe(20);

      const enqueueRes = cpuClient.enqueueStroke({
        x: 8,
        y: 8,
        pressure: 0.6,
        tiltX: 0,
        tiltY: 0,
        twist: 0,
        speed: 0,
        timestampMs: 100,
        toolId: 1,
        colorRgba: 0xff224466,
        strokePhase: 0,
        pointerType: 1,
      });
      expect(enqueueRes).toBe(SabRingStatus.Ok);
      expect(putImageDataSpy.mock.calls.length).toBeGreaterThanOrEqual(3);
      cpuClient.dispose();
    } finally {
      globalThis.ImageData = origImageData;
      (globalThis as { Worker?: unknown }).Worker = origWorker;
    }

    // Verify scanlineFloodFillRgba marks visited before push so each pixel is pushed at most once.
    const pushedPairs: string[] = [];
    const region = new Uint8Array(8 * 8 * 4);
    const fillRes = scanlineFloodFillRgba(
      region,
      8,
      8,
      {
        seedX: 3,
        seedY: 3,
        fillColorRgba: 0xff1199ee,
        tolerance: 0,
      },
      {
        onPush: (x, y) => {
          pushedPairs.push(`${x},${y}`);
        },
      },
    );
    expect(fillRes.filledPixels).toBe(64);
    expect(pushedPairs.length).toBe(63);
    expect(new Set(pushedPairs).size).toBe(pushedPairs.length);
  });
});
