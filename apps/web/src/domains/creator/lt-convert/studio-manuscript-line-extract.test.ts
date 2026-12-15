import { beforeEach, describe, expect, it, vi } from "vitest";

import { createDefaultStudioBg3dSceneDocument } from "../bg3d/studio-bg3d-scene-document";
import { renderStudioBg3dLtLayersInWorker } from "../bg3d/studio-bg3d-lt-render-worker-client";
import { resolveStudioPhotoDevelopPreset } from "../workspace/photo-develop";
import { extractLineArtOnDevice } from "../wasm64/onnx-line-extract";
import { previewStudioManuscriptLines, type StudioLineExtractRequest } from "./studio-manuscript-line-extract";
import { encodeStudioLtPng } from "./studio-lt-raster-output";

const side = 16;
const rgba = new Uint8ClampedArray(side * side * 4);
for (let pixel = 0; pixel < side * side; pixel++) {
  rgba.fill(pixel % side < side / 2 ? 10 : 230, pixel * 4, pixel * 4 + 3);
  rgba[pixel * 4 + 3] = 255;
}
vi.mock("../canvas/studio-canvas-image-io", async (loadOriginal) => ({
  ...await loadOriginal<typeof import("../canvas/studio-canvas-image-io")>(),
  loadPixelEditImage: async () => ({ naturalWidth: side, naturalHeight: side }),
  createPixelEditCanvas: () => ({
    canvas: {}, ctx: { drawImage: vi.fn(), getImageData: () => ({ data: rgba }) },
  }),
}));
vi.mock("../bg3d/studio-bg3d-lt-render-worker-client", () => ({
  renderStudioBg3dLtLayersInWorker: vi.fn(async (input, settings) =>
    (await import("../bg3d/studio-bg3d-lt-render")).renderStudioBg3dLtLayers(input, settings)),
}));
vi.mock("../wasm64/onnx-line-extract", () => ({
  extractLineArtOnDevice: vi.fn(async (_src: string, options: { develop?: unknown }) => ({
    dataUrl: options.develop ? "developed" : "original",
  })),
}));
vi.mock("./studio-lt-raster-output", () => ({
  encodeStudioLtPng: vi.fn(() => ({ src: "line-png" })),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("ImageData", class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
});
const options = (): Omit<StudioLineExtractRequest, "material"> => ({
  src: "capture", widthPx: 2, sensitivity: 0.75, algorithm: "sobel",
  develop: resolveStudioPhotoDevelopPreset("none"), signal: new AbortController().signal,
});

describe("원고 종류별 선화 처리", () => {
  it("BG3D 워커의 주선만 원본 크기로 인코딩한다", async () => {
    const { output } = createDefaultStudioBg3dSceneDocument();
    const result = await previewStudioManuscriptLines({ ...options(), material: { kind: "bg3d-lt", output } });
    expect(result.dataUrl).toBe("line-png");
    expect(renderStudioBg3dLtLayersInWorker).toHaveBeenCalledOnce();
    const line = vi.mocked(encodeStudioLtPng).mock.calls[0]?.[0];
    expect(line?.width).toBe(side);
    expect(line?.imageData.data.some((value, i) => i % 4 === 3 && value > 0)).toBe(true);
    expect(extractLineArtOnDevice).not.toHaveBeenCalled();
  });
  it("장면 캡처의 Sobel 윤곽선을 원본을 바꾸지 않고 래스터화한다", async () => {
    const inputCopy = rgba.slice();
    const result = await previewStudioManuscriptLines({ ...options(), material: { kind: "scene-3d" } });
    expect(result.dataUrl).toBe("line-png");
    const line = vi.mocked(encodeStudioLtPng).mock.calls[0]?.[0];
    expect(line?.imageData.data.some((value, i) => i % 4 === 3 && value > 0)).toBe(true);
    expect(rgba).toEqual(inputCopy);
    expect(renderStudioBg3dLtLayersInWorker).not.toHaveBeenCalled();
  });
  it("사진의 전처리 결과를 원본 미리보기와 함께 반환한다", async () => {
    const result = await previewStudioManuscriptLines({ ...options(), material: { kind: "colorize-photo" }, develop: resolveStudioPhotoDevelopPreset("dehaze") });
    expect(result).toEqual({ dataUrl: "developed", original: "original" });
    expect(extractLineArtOnDevice).toHaveBeenCalledTimes(2);
    expect(encodeStudioLtPng).not.toHaveBeenCalled();
  });
});
