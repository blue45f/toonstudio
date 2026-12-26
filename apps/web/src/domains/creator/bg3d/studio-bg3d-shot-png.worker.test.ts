import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioBg3dShotPngWorkerRequest, StudioBg3dShotPngWorkerResponse } from "./studio-bg3d-shot-png-worker-protocol";

function request(count: 1 | 3): StudioBg3dShotPngWorkerRequest {
  const roles = ["color", "texture-line", "main-line"] as const;
  return {
    version: 1, kind: "encode", requestId: 1, width: 2, height: 1,
    layers: roles.slice(0, count).map((role, index) => ({
      role, width: 2, height: 1, dataBuffer: new Uint8Array([7, 65, 32, index * 100, 9, 90, 20, 255]).buffer,
    })),
  };
}

async function openWorker(fail = false) {
  vi.resetModules();
  const result = Promise.withResolvers<StudioBg3dShotPngWorkerResponse>();
  const buffers: ArrayBufferLike[] = [];
  const frames: Plane[] = [];
  const draws: Plane[] = [], cpu: boolean[] = [];
  class Plane {
    constructor(public width: number, public height: number) { if (width > 1) frames.push(this); }
    getContext(_type: string, options?: CanvasRenderingContext2DSettings) {
      if (this.width > 1) cpu.push(Boolean(options?.willReadFrequently));
      return {
        clearRect: vi.fn(),
        putImageData: (data: ImageData) => buffers.push(data.data.buffer),
        drawImage: (frame: Plane) => draws.push(frame),
      };
    }
    async convertToBlob() {
      if (fail) throw new Error("PNG");
      return new Blob([new Uint8Array(48)], { type: "image/png" });
    }
  }
  const listeners: ((event: { data: unknown }) => void)[] = [];
  vi.stubGlobal("OffscreenCanvas", Plane);
  vi.stubGlobal("ImageData", class { constructor(readonly data: Uint8ClampedArray) {} });
  vi.stubGlobal("self", {
    addEventListener: (_type: string, listener: (event: { data: unknown }) => void) => listeners.push(listener),
    postMessage: (value: StudioBg3dShotPngWorkerResponse) => {
      if (value.kind !== "ready") result.resolve(value);
    },
  });
  await import("./studio-bg3d-shot-png.worker");
  return {
    buffers, frames, draws, cpu,
    encode(data: StudioBg3dShotPngWorkerRequest) {
      listeners[0]!({ data });
      return result.promise;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("장면 PNG 워커의 메모리와 레이어 순서", () => {
  it.each([1, 3] as const)("레이어 %i장에 전송된 버퍼를 순서대로 쓰고 합성용 화면을 최소화한다", async count => {
    const worker = await openWorker(), input = request(count);
    await expect(worker.encode(input)).resolves.toMatchObject({ kind: "result", width: 2, height: 1 });
    expect(worker.frames).toHaveLength(count === 1 ? 1 : 2);
    expect(worker.cpu).toEqual(count === 1 ? [true] : [false, false]);
    expect(worker.draws).toHaveLength(count === 1 ? 0 : count);
    worker.draws.forEach(frame => expect(frame).toBe(worker.frames[1]));
    expect(worker.buffers).toHaveLength(count);
    input.layers.forEach((layer, index) => expect(worker.buffers[index]).toBe(layer.dataBuffer));
    expect(worker.frames.every(frame => frame.width === 1 && frame.height === 1)).toBe(true);
  });

  it("변환 실패에도 두 화면 모두 해제한다", async () => {
    const worker = await openWorker(true);
    await expect(worker.encode(request(3))).resolves.toMatchObject({ kind: "error" });
    expect(worker.frames).toHaveLength(2);
    expect(worker.frames.every(frame => frame.width === 1 && frame.height === 1)).toBe(true);
  });

  it("비어 있는 레이어는 화면을 할당하기 전에 거부한다", async () => {
    const worker = await openWorker();
    await expect(worker.encode({ ...request(1), layers: [] })).resolves.toMatchObject({ kind: "error", code: "protocol" });
    expect(worker.frames).toHaveLength(0);
  });
});
