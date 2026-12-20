// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { decodeContiPageToDraft, prepareContiPanelImages } from "./story-hand-drawn-conti-raster";

import type { HandDrawnContiPageDraft } from "./story-hand-drawn-conti-analysis";

const pngHeader = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const canvasPngDataUrl = `data:image/png;base64,${btoa(String.fromCharCode(...pngHeader))}`;
const sourcePngDataUrl = `data:image/png;base64,${btoa(String.fromCharCode(...pngHeader, 1))}`;

function pageFixture(): HandDrawnContiPageDraft {
  return {
    pageId: "page-1", fileName: "page.png", pageDataUrl: sourcePngDataUrl, width: 100, height: 80,
    grid: { width: 2, height: 2, data: [0, 0, 0, 0] }, sensitivity: 50,
    cuts: [{ id: "panel-1", order: 0, source: "manual", inkRatio: 0.5,
      rect: { x: 0.25, y: 0.5, width: 0.5, height: 0.25 } }],
  };
}

class LoadedStoryPage {
  naturalWidth = 100;
  naturalHeight = 80;
  onerror: (() => void) | null = null;
  onload: (() => void) | null = null;
  set src(dataUrl: string) {
    queueMicrotask(() => {
      if (dataUrl === sourcePngDataUrl) this.onload?.();
      else this.onerror?.();
    });
  }
  removeAttribute() {}
}

function mockCanvas() {
  vi.stubGlobal("Image", LoadedStoryPage);
  const drawImage = vi.fn();
  // jsdom은 픽셀 표면을 만들지 않으므로 브라우저에 전달되는 원본 및 좌표 계약을 검사한다.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ({ drawImage }) as unknown as ReturnType<HTMLCanvasElement["getContext"]>);
  const encode = vi.spyOn(HTMLCanvasElement.prototype, "toBlob")
    .mockImplementation((callback) => callback(new Blob([pngHeader], { type: "image/png" })));
  return { drawImage, encode };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("손그림 콘티 원본 크롭", () => {
  it("선택 컷이 하나여도 원본 전체가 아닌 선택 영역을 자르고 실제 크기를 반환한다", async () => {
    const { drawImage } = mockCanvas();
    const page = pageFixture();
    const [cut] = page.cuts;
    if (!cut) throw new Error("테스트 컷이 없어요.");
    const readCrop = await prepareContiPanelImages([page], new AbortController().signal);
    expect(drawImage).toHaveBeenCalledWith(expect.any(LoadedStoryPage), 25, 40, 50, 20, 0, 0, 50, 20);
    expect(readCrop(page, cut)).toEqual({ dataUrl: canvasPngDataUrl, width: 50, height: 20 });
  });

  it("같은 컷 식별자가 다른 쪽에 있어도 쪽별 원본에서 각각 자른다", async () => {
    const { drawImage } = mockCanvas();
    const first = pageFixture();
    const [cut] = first.cuts;
    if (!cut) throw new Error("테스트 컷이 없어요.");
    const second = { ...first, pageId: "page-2", cuts: [{ ...cut, rect: { x: 0, y: 0, width: 0.2, height: 0.25 } }] };
    const readCrop = await prepareContiPanelImages([first, second], new AbortController().signal);
    expect(drawImage).toHaveBeenNthCalledWith(2, expect.any(LoadedStoryPage), 0, 0, 20, 20, 0, 0, 20, 20);
    expect(readCrop(first, cut)?.width).toBe(50);
    expect(readCrop(second, cut)?.width).toBe(20);
  });

  it("인코딩에 실패하면 임시 그림으로 바꾸지 않고 적용을 중단한다", async () => {
    const { encode } = mockCanvas();
    encode.mockImplementation((callback) => callback(null));
    await expect(prepareContiPanelImages([pageFixture()], new AbortController().signal)).rejects.toThrow("PNG");
  });

  it("완전히 투명한 입력을 가상의 컷으로 분석하지 않는다", async () => {
    mockCanvas();
    const pixels = new Uint8ClampedArray(100 * 80 * 4);
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(() => ({
      drawImage: vi.fn(),
      getImageData: () => ({ data: pixels }),
    }) as unknown as ReturnType<HTMLCanvasElement["getContext"]>);
    await expect(decodeContiPageToDraft(new File([pngHeader, new Uint8Array([1])], "transparent.png", { type: "image/png" }), 1))
      .rejects.toThrow("읽을 수 있는 선");
  });

  it("사전 취소된 크롭은 원본을 읽지 않는다", async () => {
    const { drawImage } = mockCanvas();
    const controller = new AbortController();
    controller.abort();
    await expect(prepareContiPanelImages([pageFixture()], controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(drawImage).not.toHaveBeenCalled();
  });
});
