import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadStudioAutoColorHintImageFromSrc } from "../studio-auto-color-hints-image-source";

class PendingImage {
  static instances: PendingImage[] = [];
  crossOrigin = "";
  src = "";
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 3;
  naturalHeight = 1;
  constructor() { PendingImage.instances.push(this); }
}
beforeEach(() => {
  PendingImage.instances = [];
  vi.stubGlobal("Image", PendingImage);
  vi.stubGlobal("document", { createElement: vi.fn(() => { throw new Error("취소된 읽기는 canvas를 만들면 안 됨"); }) });
});
afterEach(() => vi.unstubAllGlobals());

describe("로컬 채색 이미지 읽기의 AbortSignal", () => {
  it("시작 전에 취소하면 디코더를 만들지 않는다", async () => {
    const controller = new AbortController(); controller.abort();
    await expect(loadStudioAutoColorHintImageFromSrc("source.png", { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(PendingImage.instances).toHaveLength(0);
  });
  it("진행 중 취소하면 Image 요청과 handler를 정리하고 픽셀을 만들지 않는다", async () => {
    const controller = new AbortController();
    const work = loadStudioAutoColorHintImageFromSrc("source.png", { signal: controller.signal });
    const image = PendingImage.instances[0];
    expect(image?.src).toBe("source.png"); controller.abort();
    await expect(work).rejects.toMatchObject({ name: "AbortError" });
    expect(image?.src).toBe(""); expect(image?.onload).toBeNull(); expect(image?.onerror).toBeNull();
  });
  it("로드 완료와 같은 tick에 취소해도 canvas 단계로 진행하지 않는다", async () => {
    const controller = new AbortController();
    const work = loadStudioAutoColorHintImageFromSrc("source.png", { signal: controller.signal });
    PendingImage.instances[0]?.onload?.(); controller.abort();
    await expect(work).rejects.toMatchObject({ name: "AbortError" });
  });
});
