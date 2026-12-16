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
import { SabRingOp, packStrokeSample } from "./sab-command-ring";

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
    client.dispose();
  });
});
