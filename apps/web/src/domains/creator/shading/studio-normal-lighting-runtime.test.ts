// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_NORMAL_LIGHTING, normalLightingSource } from "./studio-normal-lighting";
import { loadNormalLightingFile, renderNormalLighting } from "./studio-normal-lighting-runtime";

const worker = vi.hoisted(() => ({ create: vi.fn(), execute: vi.fn(), dispose: vi.fn() }));
vi.mock("../studio-multi-light-surface-worker-client", () => ({
  createStudioMultiLightSurfaceWorkerClient: worker.create,
}));
const source = { width: 1, height: 1, data: new Uint8ClampedArray([80, 140, 190, 128]) };
beforeEach(() => {
  vi.resetAllMocks();
  worker.create.mockReturnValue({ execute: worker.execute, dispose: worker.dispose });
  worker.execute.mockResolvedValue({ status: "completed", receipt: { output: normalLightingSource(source) } });
});

describe("노멀 조명 워커 호출 경계", () => {
  it("RGB 어댑터와 epoch를 기존 워커에 보내고 정상 완료 후 worker를 해제한다", async () => {
    const controller = new AbortController();
    const normal = { ...source, data: new Uint8ClampedArray([128, 128, 255, 255]) };
    const result = await renderNormalLighting(source, normal, DEFAULT_NORMAL_LIGHTING, controller.signal);
    expect(worker.create).toHaveBeenCalledWith({ currentEpoch: 1 });
    expect(worker.execute).toHaveBeenCalledWith(expect.objectContaining({
      requestSequence: 1, deviceEpoch: 1,
      source: expect.objectContaining({ colorContract: "scene-linear-straight-rgba-f32" }),
      normalMap: expect.objectContaining({ space: "surface", width: 1, height: 1 }),
    }), controller.signal);
    expect(result.baked.data).toEqual(source.data);
    expect(worker.dispose).toHaveBeenCalledOnce();
  });
  it("취소된 입력은 worker를 시작하지 않는다", async () => {
    const controller = new AbortController(); controller.abort();
    await expect(renderNormalLighting(source, null, DEFAULT_NORMAL_LIGHTING, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(worker.create).not.toHaveBeenCalled();
  });
  it.each([["rejected", "render-budget"], ["worker-failed", "worker"]])("worker %s는 다른 엔진으로 재실행하지 않고 오류를 표시한다", async (status, error) => {
    worker.execute.mockResolvedValue({ status });
    await expect(renderNormalLighting(source, null, DEFAULT_NORMAL_LIGHTING, new AbortController().signal)).rejects.toThrow(error);
    expect(worker.execute).toHaveBeenCalledOnce(); expect(worker.dispose).toHaveBeenCalledOnce();
  });
  it("파일 형식·빈 파일은 디코더 전에 거절한다", async () => {
    await expect(loadNormalLightingFile(new File(["text"], "map.txt", { type: "text/plain" }), source, new AbortController().signal)).rejects.toThrow("normal-file");
    await expect(loadNormalLightingFile(new File([], "map.png", { type: "image/png" }), source, new AbortController().signal)).rejects.toThrow("normal-file");
  });
});
