import { afterEach, describe, expect, it, vi } from "vitest";
import { studioProceduralSvgRenderUri, type StudioProceduralSvgSource } from "@toonstudio/contracts/studio-procedural-svg";
import type { El } from "../studio-element-model";
import { acquireStudioImageLayerSource } from "../export/studio-image-layer-source";
import { buildSmartEditorBubbleAsset } from "../lettering/studio-smart-editor-insertion";
import { createDefaultEdProceduralBubbleParams } from "../lettering/studio-smart-editor-magic-suite";
import { acquireStudioRasterSourceLease, studioRasterSourceResidentBudget } from "./studio-raster-source-lease";
import { compileStudioSkiaDocumentItem, createStudioSkiaDocumentProjector } from "./studio-skia-document-plan";
import { prepareStudioSkiaSpecialistDocumentProjection } from "./studio-skia-specialist-document-projection";
import { createStudioSkiaSpecialistRasterCache } from "./studio-skia-specialist-raster-cache";
import { requiresStudioSkiaSpecialistRaster } from "./studio-skia-specialist-raster-contract";
import { prepareStudioSkiaSpecialistRaster, type StudioSkiaSpecialistRasterDependencies } from "./studio-skia-specialist-raster";

type ImageElement = Extract<El, { type: "image" }>;
function image(): ImageElement {
  const proceduralSvg: StudioProceduralSvgSource = {
    version: 1, generatorVersion: 1, kind: "bubble", params: createDefaultEdProceduralBubbleParams(),
  };
  return {
    id: "bubble", type: "image", src: studioProceduralSvgRenderUri(proceduralSvg), proceduralSvg,
    x: 12, y: 34, width: 12, height: 8, rotation: 25, flipped: true, flippedY: true, opacity: 0.75,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("생성 SVG의 레이어 출력 원본", () => {
  it("네트워크 없이 실제 SVG 임대를 반환하고 원고를 보존하며 메모리를 해제한다", async () => {
    const fetch = vi.fn(() => { throw new Error("외부 요청 금지"); });
    vi.stubGlobal("fetch", fetch);
    const element = image(), original = JSON.stringify(element);
    const before = studioRasterSourceResidentBudget.snapshot();
    const lease = await acquireStudioImageLayerSource(element);
    try {
      expect(lease.src).toMatch(/^data:image\/svg\+xml/);
      expect(await lease.blob?.text()).toBe(buildSmartEditorBubbleAsset(createDefaultEdProceduralBubbleParams()).svg);
      expect(studioRasterSourceResidentBudget.snapshot().activeReservationCount).toBe(before.activeReservationCount + 1);
      expect(JSON.stringify(element)).toBe(original);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      lease.release(); lease.release();
    }
    expect(studioRasterSourceResidentBudget.snapshot()).toEqual(before);
  });

  it.each(["procedural-svg://missing", "procedural-svg:render/%zz"])("손상된 원본 주소를 거절한다: %s", async (src) => {
    const before = studioRasterSourceResidentBudget.snapshot();
    await expect(acquireStudioImageLayerSource({ ...image(), src })).rejects.toThrow();
    expect(studioRasterSourceResidentBudget.snapshot()).toEqual(before);
  });

  it("취소한 요청은 원본 임대를 남기지 않는다", async () => {
    const before = studioRasterSourceResidentBudget.snapshot();
    await expect(acquireStudioImageLayerSource(image(), undefined, AbortSignal.abort()))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(studioRasterSourceResidentBudget.snapshot()).toEqual(before);
  });

  it("기존 PNG 원본의 직접 읽기 동작을 유지한다", async () => {
    const src = "data:image/png;base64,AA==";
    const lease = await acquireStudioImageLayerSource({ ...image(), proceduralSvg: undefined, src });
    expect(lease.src).toBe(src);
    lease.release();
  });
});

describe("생성 SVG의 실제 Skia PNG 준비 연결", () => {
  it.each(["canonical", "presentation"] as const)("%s 원본을 준비된 PNG로만 투영하고 변형을 유지한다", async (mode) => {
    const element = image(), original = JSON.stringify(element);
    const before = studioRasterSourceResidentBudget.snapshot();
    const presentation = mode === "presentation" ? await acquireStudioImageLayerSource(element) : null;
    const projected = presentation ? { ...element, src: presentation.src } : element;
    const releasePixels = vi.fn(), revoke = vi.fn();
    const decodePixels = vi.fn(async (input: Parameters<StudioSkiaSpecialistRasterDependencies["decodePixels"]>[0]) => {
      expect(input.source).toMatch(/^data:image\/svg\+xml/);
      const width = input.canvasWidth ?? 0, height = input.canvasHeight ?? 0;
      return { imageData: { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) }, release: releasePixels };
    });
    const encodePng = vi.fn(async () => new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }));
    const dependencies: StudioSkiaSpecialistRasterDependencies = {
      acquireSource: acquireStudioRasterSourceLease, decodePixels, encodePng,
      async runFilters() { throw new Error("필터 없는 원본은 필터를 실행하지 않는다"); },
      createObjectUrl: (blob) => { expect(blob.type).toBe("image/png"); return "blob:prepared-png"; },
      revokeObjectUrl: revoke,
    };
    const cache = createStudioSkiaSpecialistRasterCache({
      prepare: (target, plan, options) => prepareStudioSkiaSpecialistRaster(target, plan, { ...options, dependencies }),
    });
    try {
      expect(requiresStudioSkiaSpecialistRaster(projected)).toBe(true);
      expect(compileStudioSkiaDocumentItem(projected)).toBeNull();
      expect(createStudioSkiaDocumentProjector().project([projected]).supported).toBe(false);
      const projection = await prepareStudioSkiaSpecialistDocumentProjection([projected], { cache });
      try {
        const result = createStudioSkiaDocumentProjector().project([projected], "classic", projection.sources);
        expect(result.supported).toBe(true);
        expect(result.items[0]?.image).toMatchObject({
          src: "blob:prepared-png", x: 12, y: 34, width: 12, height: 8,
          rotation: 25, flipX: true, flipY: true, opacity: 0.75,
        });
        expect(decodePixels).toHaveBeenCalledOnce();
        expect(encodePng).toHaveBeenCalledOnce();
        expect(releasePixels).toHaveBeenCalledOnce();
        expect(JSON.stringify(element)).toBe(original);
      } finally {
        projection.release(); projection.release();
      }
    } finally {
      cache.dispose(); presentation?.release();
    }
    expect(revoke).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledWith("blob:prepared-png");
    expect(studioRasterSourceResidentBudget.snapshot()).toEqual(before);
  });

  it.each(["procedural-svg://missing", "procedural-svg:render/%zz", "data:image/svg+xml,%3Csvg%2F%3E"])("원본 근거 없는 주소를 native Skia에 넘기지 않는다: %s", (src) => {
    const element = { ...image(), proceduralSvg: undefined, src };
    expect(requiresStudioSkiaSpecialistRaster(element)).toBe(false);
    expect(compileStudioSkiaDocumentItem(element)).toBeNull();
    expect(createStudioSkiaDocumentProjector().project([element]).supported).toBe(false);
  });
});
