// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { probeCompareSourceImage } from "./compare-source-image-probe";

class FakeImage {
  static instances: FakeImage[] = [];
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  src = "";
  removeAttribute = vi.fn();
  constructor() { FakeImage.instances.push(this); }
}

beforeEach(() => {
  FakeImage.instances = [];
  vi.stubGlobal("Image", FakeImage);
  vi.useFakeTimers();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("비교 이미지 사전 확인", () => {
  it.each([true, false])("로드 또는 오류가 타이머를 정리한다: %s", async (loaded) => {
    const result = probeCompareSourceImage("https://example.com/check.png", new AbortController().signal);
    const [image] = FakeImage.instances;
    if (loaded) image?.onload?.();
    else image?.onerror?.();
    await expect(result).resolves.toBe(loaded);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("10초에 정지하고 이후의 성공 이벤트를 무시한다", async () => {
    const result = probeCompareSourceImage("https://example.com/check.png", new AbortController().signal);
    const [image] = FakeImage.instances;
    const lateLoad = image?.onload;
    await vi.advanceTimersByTimeAsync(9_999);
    expect(image?.removeAttribute).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(image?.removeAttribute).toHaveBeenCalledExactlyOnceWith("src");
    lateLoad?.();
    await expect(result).resolves.toBe(false);
  });
  it("화면 이탈은 기다리지 않고 로드와 타이머를 취소한다", async () => {
    const request = new AbortController();
    const result = probeCompareSourceImage("https://example.com/check.png", request.signal);
    const [image] = FakeImage.instances;
    request.abort();
    await expect(result).resolves.toBe(false);
    expect(image?.onload).toBeNull();
    expect(image?.removeAttribute).toHaveBeenCalledExactlyOnceWith("src");
    expect(vi.getTimerCount()).toBe(0);
  });
});
