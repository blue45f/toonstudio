// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { StudioSkiaDocumentExportInput } from "../render/studio-skia-document-export";
import type { El } from "../studio-element-model";
import { prepareStudioCleanPenImage, renderStudioCleanPenImage } from "./studio-clean-pen-image-render";

const png = "data:image/png;base64,AA==";
function harness(width = 721, height = 39) {
  const image = new Image();
  Object.defineProperties(image, { naturalWidth: { value: width }, naturalHeight: { value: height } });
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const release = vi.fn();
  const acquire = vi.fn(async () => ({ src: "blob:verified-original", release }));
  const decode = vi.fn(async () => image);
  const capture = vi.fn(async (_input: StudioSkiaDocumentExportInput) =>
    ({ status: "captured" as const, canvas, ownedDocumentIds: ["clean-pen-source"] }));
  const encode = vi.fn(async () => new Blob(["encoded"], { type: "image/png" }));
  const readDataUrl = vi.fn(async () => png);
  const source: Extract<El, { type: "image" }> = { id: "source", type: "image", src: "work-asset:original",
    x: 15, y: 25, width: 50, height: 60, rotation: 30, opacity: 0.4 };
  return { width, height, canvas, release, source, dependencies: { acquire, decode, capture, encode, readDataUrl } };
}

describe("선 정리 원본 픽셀 투영과 자원 수명", () => {
  it.each([719, 721, 1441])("%s 원본 폭은 비율 반올림 없이 scale1로 보낸다", async width => {
    const h = harness(width); const signal = new AbortController().signal;
    const result = await renderStudioCleanPenImage({ src: png, width, height: h.height }, [{
      points: [5, 20, 40, 20], eraseWidth: 10, penWidth: 3, color: "#2244cc",
    }], signal, h.dependencies);
    expect(result).toBe(png);
    expect(h.dependencies.capture.mock.calls[0]?.[0]).toMatchObject({
      documentWidth: width, exportScale: 1, transparent: true, signal,
      page: { canvasH: h.height, hideMaster: true, paperGrainVisible: false,
        elements: [
          { type: "image", width, height: h.height, x: 0, y: 0, rotation: 0, opacity: 1 },
          { mode: "eraser", strokeWidth: 10, points: [5, 20, 40, 20] },
          { mode: "pen", strokeWidth: 3, points: [5, 20, 40, 20], stroke: "#2244cc" },
        ] },
    });
    expect(h.canvas).toMatchObject({ width: 1, height: 1 });
  });
  it("검증된 asset의 native 치수로 원본을 고정하고 문서 메타데이터·URI를 바꾸지 않는다", async () => {
    const h = harness(); const original = JSON.stringify(h.source); const signal = new AbortController().signal;
    const source = await prepareStudioCleanPenImage(h.source, "work-a", signal, h.dependencies);
    expect(h.dependencies.acquire).toHaveBeenCalledExactlyOnceWith(h.source, "work-a", signal);
    expect(h.dependencies.decode).toHaveBeenCalledExactlyOnceWith("blob:verified-original", signal);
    expect(source).toEqual({ src: png, width: 721, height: 39 });
    expect(h.dependencies.capture.mock.calls[0]?.[0].page.elements).toMatchObject([
      { type: "image", src: "blob:verified-original", x: 0, y: 0, width: 721, height: 39, opacity: 1, rotation: 0 },
    ]);
    expect(h.release).toHaveBeenCalledOnce();
    expect(JSON.stringify(h.source)).toBe(original);
  });
  it("decode 중 취소되면 asset을 해제하고 렌더를 시작하지 않는다", async () => {
    const h = harness(); const controller = new AbortController();
    h.dependencies.decode.mockImplementationOnce(async () => {
      controller.abort(); return new Image();
    });
    await expect(prepareStudioCleanPenImage(h.source, "work-a", controller.signal, h.dependencies))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(h.release).toHaveBeenCalledOnce();
    expect(h.dependencies.capture).not.toHaveBeenCalled();
  });
  it("native 치수를 무시한 renderer 결과를 적용 가능한 PNG로 만들지 않는다", async () => {
    const h = harness(); h.canvas.width = 720;
    await expect(renderStudioCleanPenImage({ src: png, width: h.width, height: h.height }, [],
      new AbortController().signal, h.dependencies)).rejects.toMatchObject({ reason: "native-size-mismatch" });
    expect(h.dependencies.encode).not.toHaveBeenCalled();
    expect(h.canvas).toMatchObject({ width: 1, height: 1 });
  });
  it("PNG 인코딩 실패 후에도 임시 native 캔버스를 해제한다", async () => {
    const h = harness(); h.dependencies.encode.mockRejectedValueOnce(new Error("encode failed"));
    await expect(renderStudioCleanPenImage({ src: png, width: h.width, height: h.height }, [],
      new AbortController().signal, h.dependencies)).rejects.toThrow("encode failed");
    expect(h.dependencies.readDataUrl).not.toHaveBeenCalled();
    expect(h.canvas).toMatchObject({ width: 1, height: 1 });
  });
});
