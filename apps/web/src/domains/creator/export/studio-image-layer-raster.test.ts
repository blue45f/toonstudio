// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { PageState } from "../project/page-state";
import { createStudioSkiaDocumentProjector } from "../render/studio-skia-document-plan";
import type { StudioExportImageLayer } from "./studio-image-layer-export-contract";
import { renderStudioImageLayerDocumentPng, renderStudioImageLayerNativePng, studioImageLayerExportPage } from "./studio-image-layer-raster";

const layer: StudioExportImageLayer = {
  id: "image", type: "image", src: "data:image/png;base64,AAAA",
  x: 24, y: 32, width: 180, height: 120, rotation: 25,
  opacity: 0.45, flipped: true, flippedY: true, skewX: 12, skewY: -6,
  blendMode: "multiply", frameClipId: "frame", hidden: true, groupId: "hidden",
};
const page: PageState = {
  id: "page", canvasH: 640, bg: "#fff", bgGrad: null,
  groups: [{ id: "hidden", name: "숨김", hidden: true }],
  elements: [{ id: "frame", type: "frame", x: 20, y: 20, width: 400, height: 400 }, layer],
};

describe("이미지 자산 출력의 정본 렌더 투영", () => {
  it("원본을 건드리지 않고 숨김 이미지의 변형·불투명도·혼합·프레임 클립을 정본 렌더에 넘긴다", () => {
    const before = JSON.stringify(page);
    const projection = studioImageLayerExportPage(page, layer, "blob:readable");
    const plan = createStudioSkiaDocumentProjector().project(projection.elements, "classic", new Map(), page.elements);
    expect(plan.supported).toBe(true);
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0]?.image).toMatchObject({
      src: "blob:readable", x: 24, y: 32, width: 180, height: 120, rotation: 25,
      opacity: 0.45, flipX: true, flipY: true, blendMode: "multiply",
    });
    expect(plan.items[0]?.clip).toBeDefined();
    expect(plan.items[0]?.image?.skewX).not.toBe(0);
    expect(plan.items[0]?.image?.skewY).not.toBe(0);
    expect(JSON.stringify(page)).toBe(before);
    expect(layer.src).toBe("data:image/png;base64,AAAA");
  });

  it("완료된 조명 소속 메타데이터는 실제 원본 픽셀의 일반 출력을 막지 않는다", () => {
    const source: StudioExportImageLayer = { ...layer, normalLightingAttachment: { ownerId: "owner", role: "source" } };
    const projection = studioImageLayerExportPage(page, source, source.src);
    const plan = createStudioSkiaDocumentProjector().project(projection.elements, "classic", new Map(), page.elements);
    expect(plan.supported).toBe(true);
    expect(plan.items[0]?.image?.src).toBe(source.src);
    expect(source.hidden).toBe(true);
  });
  it("아래 레이어 클리핑을 지우고 거짓 단독 PNG를 만들지 않는다", () => {
    expect(() => studioImageLayerExportPage(page, { ...layer, clipBelow: true }, layer.src)).toThrow("아래 레이어 클리핑");
  });

  it("문서 크기와 1배율을 사용하고 출력 캔버스를 해제한다", async () => {
    const canvas = document.createElement("canvas"); canvas.width = 720; canvas.height = 640;
    const capture = vi.fn(async () => ({ status: "captured" as const, canvas, ownedDocumentIds: [layer.id] }));
    const encode = vi.fn(async () => new Blob(["png"], { type: "image/png" }));
    await renderStudioImageLayerDocumentPng(page, layer, layer.src, undefined, { capture, encode });
    expect(capture).toHaveBeenCalledWith(expect.objectContaining({ exportScale: 1, transparent: true, page: expect.objectContaining({ canvasH: 640 }) }));
    expect(encode).toHaveBeenCalledWith(canvas, "image/png");
    expect(canvas.width).toBe(1); expect(canvas.height).toBe(1);
  });

  it("캡처 직후 취소해도 캔버스를 해제하며 PNG를 인코딩하지 않는다", async () => {
    const canvas = document.createElement("canvas"); canvas.width = 720;
    const controller = new AbortController();
    const capture = vi.fn(async () => { controller.abort(); return { status: "captured" as const, canvas, ownedDocumentIds: [layer.id] }; });
    const encode = vi.fn(async () => new Blob(["png"], { type: "image/png" }));
    await expect(renderStudioImageLayerDocumentPng(page, layer, layer.src, controller.signal, { capture, encode })).rejects.toMatchObject({ name: "AbortError" });
    expect(encode).not.toHaveBeenCalled(); expect(canvas.width).toBe(1);
  });

  it("선택 이미지의 원본 픽셀 크기와 불투명도를 사용하고 문서 배치를 적용하지 않는다", async () => {
    const image = document.createElement("img");
    Object.defineProperties(image, { naturalWidth: { value: 13 }, naturalHeight: { value: 9 } });
    const canvas = document.createElement("canvas");
    const drawImage = vi.fn(); let alpha = 1;
    const context: Pick<CanvasRenderingContext2D, "drawImage" | "globalAlpha"> = {
      drawImage, set globalAlpha(value: number) { alpha = value; },
    };
    const contextTarget: {
      getContext(kind: "2d"): Pick<CanvasRenderingContext2D, "drawImage" | "globalAlpha"> | null;
    } = canvas;
    const getContext = vi.spyOn(contextTarget, "getContext").mockReturnValue(context);
    const encode = vi.fn(async (output: HTMLCanvasElement) => {
      expect(output.width).toBe(13); expect(output.height).toBe(9);
      return new Blob(["png"], { type: "image/png" });
    });
    await renderStudioImageLayerNativePng(layer, "blob:source", undefined, { loadImage: async () => image, createCanvas: () => canvas, encode });
    expect(drawImage).toHaveBeenCalledExactlyOnceWith(image, 0, 0, 13, 9);
    expect(alpha).toBe(0.45); expect(canvas.width).toBe(1); getContext.mockRestore();
  });
});
