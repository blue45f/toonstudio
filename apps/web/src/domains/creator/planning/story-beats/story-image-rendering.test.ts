// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { renderStoryCut } from "./story-image-export-renderer";
import { STORY_EXPORT_LIMITS, encodeStoryRaster, resolveStoryExportWidth, storyCutRenderBytes } from "./story-export-raster";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
const originalContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");
let surfaces: { width: number; height: number; canvas: HTMLCanvasElement }[] = [];
let labels: string[] = [];
beforeEach(() => {
  surfaces = []; labels = [];
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: function (this: HTMLCanvasElement) {
    surfaces.push({ width: this.width, height: this.height, canvas: this });
    return { fillStyle: "", strokeStyle: "", lineWidth: 1, font: "", textBaseline: "top", fillRect: vi.fn(), strokeRect: vi.fn(), drawImage: vi.fn(), save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), ellipse: vi.fn(), fill: vi.fn(), stroke: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), roundRect: vi.fn(),
      createLinearGradient: () => ({ addColorStop: vi.fn() }), measureText: (text: string) => ({ width: text.length * 7 }),
      fillText: (text: string) => { labels.push(text); }, getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }), putImageData: vi.fn(), isContextLost: () => false };
  } });
  vi.stubGlobal("Image", class {
    naturalWidth = 1; naturalHeight = 1; onload: (() => void) | null = null; onerror: (() => void) | null = null;
    set src(value: string) { if (value) queueMicrotask(() => this.onload?.()); }
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); if (originalContext) Object.defineProperty(HTMLCanvasElement.prototype, "getContext", originalContext); });

describe("4K 평면 합성의 고정 메모리 경계", () => {
  it("3840·4096 너비를 허용하며 기본 너비·상한·레이어 예산을 유지한다", () => {
    expect(resolveStoryExportWidth()).toBe(640); expect(resolveStoryExportWidth(3840)).toBe(3840); expect(resolveStoryExportWidth(4096)).toBe(4096);
    expect(() => resolveStoryExportWidth(4097)).toThrow("128~4096");
    expect(storyCutRenderBytes(3840, 2706, false, 3840 * 2160)).toBeLessThan(STORY_EXPORT_LIMITS.maxBytes);
    expect(() => storyCutRenderBytes(3840, 2706, true)).toThrow("메모리");
    expect(() => storyCutRenderBytes(3840, 2706, false, 0, 64 * 1024 * 1024)).toThrow("메모리");
    expect(() => storyCutRenderBytes(4096, 4097)).toThrow("안전 크기");
  });
  it.each([false, true])("includeLayers=%s에서 필요한 Canvas만 만들고 모두 해제한다", async (includeLayers) => {
    const document = createPlotrDocumentFromTemplate("render-budget", "rofan"); const first = document.cuts[0]; if (!first) throw new Error("fixture cut");
    const cut = { ...first, sceneTitle: "컷", bubblesApplied: false, sfxText: "", generatedImage: { dataUrl: png, width: 1, height: 1, model: "fixture", prompt: "원본", inputFingerprint: "a".repeat(64), createdAtIso: "2026-12-09T00:00:00Z" } };
    const rendered = await renderStoryCut(document, cut, { widthPx: 128, includeLayers });
    expect(surfaces.filter((surface) => surface.width > 1)).toHaveLength(includeLayers ? 4 : 1);
    expect(rendered.layers).toHaveLength(includeLayers ? 3 : 0); expect(labels.join(" ")).toContain("AI GENERATED");
    expect(surfaces.every((surface) => surface.canvas.width === 0 && surface.canvas.height === 0)).toBe(true);
    expect(cut.generatedImage.dataUrl).toBe(png);
  });
  it("큰 native 인코딩은 취소 후 늦은 Blob을 반환하지 않고 Canvas를 해제한다", async () => {
    const controller = new AbortController(); const finished: BlobCallback[] = [];
    vi.stubGlobal("ImageData", class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {} });
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => { finished.push(callback); controller.abort(); });
    const raster = { width: 4096, height: 1025, data: new Uint8ClampedArray(4096 * 1025 * 4) };
    await expect(encodeStoryRaster(raster, "png", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(surfaces.every((surface) => surface.canvas.width === 0)).toBe(true);
    const callback = finished[0]; if (!callback) throw new Error("인코더 콜백 없음");
    callback(new Blob(["late"], { type: "image/png" }));
  });
});
