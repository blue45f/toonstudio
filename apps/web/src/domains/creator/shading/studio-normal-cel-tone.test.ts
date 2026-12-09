import { describe, expect, it, vi } from "vitest";

import { applyNormalLightingCelTone } from "./studio-normal-cel-tone";
import { createNormalLightingCelSettings } from "./studio-normal-cel-settings";
import { normalLightingSource, splitNormalLightingResult } from "./studio-normal-lighting";
import type { NormalLightingCelSettings } from "@toonstudio/contracts/studio-normal-lighting";
import type { StudioImageDataLike } from "../studio-filters";

function source(width: number, height = 1): StudioImageDataLike {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let at = 0; at < data.length; at += 4) data.set([128, 128, 128, 255], at);
  return { width, height, data };
}
function lighting(image: StudioImageDataLike, levels: readonly number[]) {
  const output = normalLightingSource(image);
  for (let at = 0; at < output.data.length; at += 4) {
    const level = levels[at / 4] ?? 0.5;
    for (let c = 0; c < 3; c += 1) output.data[at + c] *= level * 2;
  }
  return output;
}
function cel(patch: Partial<NormalLightingCelSettings> = {}): NormalLightingCelSettings {
  return { ...createNormalLightingCelSettings(true), smoothness: 0, shadowColor: "#808080", highlightColor: "#808080", ...patch };
}
async function baked(image: StudioImageDataLike, levels: readonly number[], patch: Partial<NormalLightingCelSettings> = {}) {
  return splitNormalLightingResult(image, await applyNormalLightingCelTone(image, lighting(image, levels), cel(patch), new AbortController().signal)).baked.data;
}

describe("셀 명암 분류와 국소 정리", () => {
  it("꺼짐·혼합 0은 워커 결과의 객체와 모든 바이트를 그대로 돌려준다", async () => {
    const image = source(3), output = lighting(image, [0.2, 0.5, 0.9]), before = output.data.slice();
    for (const settings of [cel({ enabled: false }), cel({ mix: 0 })]) {
      expect(await applyNormalLightingCelTone(image, output, settings, new AbortController().signal)).toBe(output);
      expect(output.data).toEqual(before);
    }
  });
  it("같은 밑색을 그림자·중립·빛으로 분류하고 RGB 입력을 바꾸지 않는다", async () => {
    const image = source(3), output = lighting(image, [0.2, 0.5, 0.9]);
    const beforeSource = image.data.slice(), beforeOutput = output.data.slice();
    const processed = await applyNormalLightingCelTone(image, output, cel(), new AbortController().signal);
    expect([...splitNormalLightingResult(image, processed).baked.data]).toEqual([64, 64, 64, 255, 128, 128, 128, 255, 192, 192, 192, 255]);
    expect(image.data).toEqual(beforeSource); expect(output.data).toEqual(beforeOutput);
    expect(processed.data).not.toBe(output.data);
  });
  it("경계 부드러움은 임계값 주변만 연결하고 gamma·gain은 분류 신호에 적용한다", async () => {
    const image = source(3), values = await baked(image, [0.2, 0.38, 0.5], { smoothness: 0.1 });
    expect(values[0]).toBe(64); expect(values[8]).toBe(128);
    expect(values[4]).toBeGreaterThan(64); expect(values[4]).toBeLessThan(128);
    expect((await baked(source(1), [0.2]))[0]).toBe(64);
    expect((await baked(source(1), [0.2], { gamma: 2 }))[0]).toBe(128);
    expect((await baked(source(1), [0.2], { gain: 2 }))[0]).toBe(128);
  });
  it("혼합은 기존 연속 조명과 셀 톤을 선형 공간에서 잇는다", async () => {
    const image = source(1), output = lighting(image, [0.2]);
    const full = await applyNormalLightingCelTone(image, output, cel(), new AbortController().signal);
    const half = await applyNormalLightingCelTone(image, output, cel({ mix: 0.5 }), new AbortController().signal);
    expect(half.data[0]).toBeCloseTo((output.data[0] + full.data[0]) / 2, 7);
    expect(half.data[3]).toBe(1);
  });
  it("8이웃 정리는 한 번만 적용하여 얇은 연결 가운데를 연쇄 삭제하지 않는다", async () => {
    const image = source(5, 3), levels = Array.from({ length: 15 }, () => 0.5);
    for (const index of [6, 7, 8]) levels[index] = 0.2;
    const before = await baked(image, levels), after = await baked(image, levels, { cleanup: 2 });
    expect([before[24], before[28], before[32]]).toEqual([64, 64, 64]);
    expect([after[24], after[28], after[32]]).toEqual([128, 64, 128]);
  });
  it("투명 이웃을 세지 않고 반투명 알파·검정 잉크·투명 RGB를 보존한다", async () => {
    const image = source(3, 2);
    image.data.set([19, 47, 83, 0], 0);
    image.data.set([128, 128, 128, 128], 4);
    image.data.set([0, 0, 0, 255], 8);
    const output = lighting(image, [0.2, 0.2, 0.9]);
    const processed = await applyNormalLightingCelTone(image, output, cel({ cleanup: 1 }), new AbortController().signal);
    const result = splitNormalLightingResult(image, processed);
    expect([...processed.data.subarray(0, 4)]).toEqual([...output.data.subarray(0, 4)]);
    expect([...result.baked.data.subarray(0, 12)]).toEqual([19, 47, 83, 0, 128, 128, 128, 128, 0, 0, 0, 255]);
    expect(result.canSplit).toBe(false);
  });
  it("중간 취소는 결과를 내보내지 않고 원본·워커 버퍼를 그대로 둔다", async () => {
    const image = source(8, 64), output = lighting(image, []), before = output.data.slice();
    const controller = new AbortController();
    const pending = applyNormalLightingCelTone(image, output, cel(), controller.signal);
    const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    controller.abort(); await rejected;
    expect(output.data).toEqual(before);
  });
  it.each([[1, 16_384], [16_384, 1]])("%i×%i에서도 같은 픽셀 수는 같은 두 번의 양보로 처리한다", async (width, height) => {
    vi.useFakeTimers();
    const timeout = vi.spyOn(globalThis, "setTimeout");
    try {
      const image = source(width, height), output = lighting(image, []);
      const pending = applyNormalLightingCelTone(image, output, cel(), new AbortController().signal);
      await vi.runAllTimersAsync();
      const result = await pending;
      expect(timeout).toHaveBeenCalledTimes(2);
      expect(splitNormalLightingResult(image, result).baked.data).toEqual(image.data);
    } finally { timeout.mockRestore(); vi.useRealTimers(); }
  });
  it("넓은 이미지에서도 다음 픽셀 묶음을 검사하기 전에 취소를 받는다", async () => {
    vi.useFakeTimers();
    try {
      const image = source(16_384, 3), output = lighting(image, []);
      // 두 번째 묶음의 오류보다 먼저 중단되어야 한다. 취소 뒤 배열 읽기를 이어 가지 않는다.
      output.data[(16_384 + 1) * 4] = -1;
      const before = output.data.slice(), controller = new AbortController();
      const pending = applyNormalLightingCelTone(image, output, cel(), controller.signal);
      const outcome = pending.then(
        () => ({ completed: true }),
        (error: unknown) => ({ error }),
      );
      setTimeout(() => controller.abort(), 0);
      await vi.runAllTimersAsync();
      expect(await outcome).toMatchObject({ error: { name: "AbortError" } });
      expect(output.data).toEqual(before);
    } finally { vi.useRealTimers(); }
  });
  it("4MP를 넘는 표면과 알파·수치·형식이 손상된 워커 출력은 거절한다", async () => {
    const image = source(1), output = lighting(image, [0.2]), signal = new AbortController().signal;
    await expect(applyNormalLightingCelTone({ width: 4097, height: 1024, data: new Uint8ClampedArray() }, output, cel(), signal)).rejects.toThrow("invalid-image");
    await expect(applyNormalLightingCelTone(image, { ...output, width: 2 }, cel(), signal)).rejects.toThrow("invalid-output");
    for (const [offset, value] of [[0, Number.NaN], [1, -0.1], [3, 0.5]]) {
      const data = output.data.slice(); data[offset] = value;
      await expect(applyNormalLightingCelTone(image, { ...output, data }, cel(), signal)).rejects.toThrow("invalid-output");
    }
    const cancelled = new AbortController(); cancelled.abort();
    await expect(applyNormalLightingCelTone(image, output, cel(), cancelled.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
