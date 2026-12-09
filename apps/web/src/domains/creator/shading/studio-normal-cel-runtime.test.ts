// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createNormalLightingCelSettings } from "./studio-normal-cel-settings";
import { DEFAULT_NORMAL_LIGHTING, normalLightingSource } from "./studio-normal-lighting";
import { renderNormalLighting } from "./studio-normal-lighting-runtime";

const worker = vi.hoisted(() => ({ create: vi.fn(), execute: vi.fn(), dispose: vi.fn() }));
vi.mock("../studio-multi-light-surface-worker-client", () => ({ createStudioMultiLightSurfaceWorkerClient: worker.create }));
const source = { width: 1, height: 1, data: new Uint8ClampedArray([128, 128, 128, 128]) };
beforeEach(() => {
  vi.resetAllMocks();
  worker.create.mockReturnValue({ execute: worker.execute, dispose: worker.dispose });
  const output = normalLightingSource(source);
  for (let channel = 0; channel < 3; channel += 1) output.data[channel] *= 0.4;
  worker.execute.mockResolvedValue({ status: "completed", receipt: { output } });
});

describe("실제 노멀 조명 실행기의 셀 후처리", () => {
  it("설정 부재·명시 꺼짐·혼합 0의 결과와 worker recipe는 완전히 같다", async () => {
    const signal = new AbortController().signal;
    const old = await renderNormalLighting(source, null, DEFAULT_NORMAL_LIGHTING, signal);
    for (const cel of [createNormalLightingCelSettings(), { ...createNormalLightingCelSettings(true), mix: 0 }]) {
      expect(await renderNormalLighting(source, null, { ...DEFAULT_NORMAL_LIGHTING, cel }, signal)).toEqual(old);
    }
    expect(worker.execute.mock.calls[1]?.[0].recipe).toEqual(worker.execute.mock.calls[0]?.[0].recipe);
    expect(worker.execute.mock.calls[2]?.[0].recipe).toEqual(worker.execute.mock.calls[0]?.[0].recipe);
    expect(worker.dispose).toHaveBeenCalledTimes(3);
  });
  it("켜진 셀 톤은 정본 split·굽기로 전달되고 반투명 알파와 worker 해제를 보존한다", async () => {
    const cel = { ...createNormalLightingCelSettings(true), shadowColor: "#808080", smoothness: 0 };
    const result = await renderNormalLighting(source, null, { ...DEFAULT_NORMAL_LIGHTING, cel }, new AbortController().signal);
    expect([...result.baked.data]).toEqual([64, 64, 64, 128]);
    expect(result.canSplit).toBe(false);
    expect(worker.execute).toHaveBeenCalledOnce(); expect(worker.dispose).toHaveBeenCalledOnce();
  });
});
