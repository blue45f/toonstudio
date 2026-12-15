// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { waitFor } from "@testing-library/react";
import { traceCreativeLineart, placeCreativeLineart, validateCreativeLineartTrace } from "./creative-lineart-trace";
import type { StudioImageTraceResult } from "../../studio-image-trace";
import * as traceBrowser from "../../workspace/image-trace-browser";

const cv = vi.hoisted(() => ({ mask: vi.fn(async (_mask: Uint8Array | Uint8ClampedArray, _width: number, _height: number, _epsilon?: number) => ({ path: { verbs: [
  { v: "M", x: 1, y: 1 }, { v: "L", x: 7, y: 1 }, { v: "L", x: 7, y: 7 }, { v: "L", x: 1, y: 7 }, { v: "Z" },
] }, contourCount: 1, holeCount: 0 })) }));
vi.mock("../../studio-opencv-selection", () => ({ maskToPathIR: cv.mask }));
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
let pixels: Uint8ClampedArray;
function source() { return new Blob([Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0))], { type: "image/png" }); }
beforeEach(() => {
  cv.mask.mockClear(); pixels = new Uint8ClampedArray(8 * 8 * 4);
  for (let index = 3; index < pixels.length; index += 4) pixels[index] = 255;
  vi.stubGlobal("Worker", undefined);
  vi.stubGlobal("URL", class extends URL { static createObjectURL() { return "blob:lineart-fixture"; } static revokeObjectURL() {} });
  vi.stubGlobal("Image", function () {
    const element = document.createElement("img");
    Object.defineProperties(element, { naturalWidth: { value: 8 }, naturalHeight: { value: 8 }, src: {
      get: () => element.getAttribute("src") ?? "",
      set: (value: string) => { element.setAttribute("src", value); queueMicrotask(() => element.dispatchEvent(new Event("load"))); },
    } }); return element;
  });
  const context = { clearRect: vi.fn(), drawImage: vi.fn(), getImageData: () => ({ data: pixels }) };
  // jsdom의 디코더/Canvas와 OpenCV 경계만 대체한다. 픽셀 분리·윤곽 조각·DrawEl·SVG는 기존 실제 엔진이다.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    ((id: string) => id === "2d" ? context as unknown as CanvasRenderingContext2D : null) as typeof HTMLCanvasElement.prototype.getContext,
  );
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("기존 이미지 trace 엔진의 선화 전달 계약", () => {
  it("실제 픽셀 분리와 DrawEl/SVG 조립 경로를 사용하고 원본을 SVG 이미지로 감싸지 않는다", async () => {
    const bridge = vi.spyOn(traceBrowser, "traceStudioRasterImageViaWorker");
    const blob = source(); const signal = new AbortController().signal;
    const result = await traceCreativeLineart(blob, "source.png", signal);
    expect(bridge).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ type: "image" }), "lineart", {
      signal, geometryBudget: { maxContours: 512, maxPoints: 65_536 },
    });
    expect(cv.mask).toHaveBeenCalledOnce(); const mask = cv.mask.mock.calls[0]?.[0];
    expect(mask).toBeInstanceOf(Uint8Array); expect(result.elements.length).toBeGreaterThan(0);
    expect(result.elements.every((element) => element.type === "draw" && element.kind === "freehand")).toBe(true);
    expect(result.svg).toContain("<path"); expect(result.svg).not.toMatch(/<image|data:/u);
    expect(result).toMatchObject({ width: 8, height: 8, sampledWidth: 8, sampledHeight: 8 });
    const before = result.elements.map((element) => [...element.points]);
    const placed = placeCreativeLineart(result, "handoff", "source", 100, 200);
    expect(placed[0]?.id).toBe("creative-lineart-handoff-0"); expect(placed[0]?.points).not.toEqual(before[0]);
    expect(result.elements.map((element) => element.points)).toEqual(before);
  });

  it("밝은 빈 이미지에서는 geometry를 꾸며내지 않고 실패한다", async () => {
    pixels.fill(255);
    await expect(traceCreativeLineart(source(), "blank.png", new AbortController().signal)).rejects.toThrow("영역");
    expect(cv.mask).not.toHaveBeenCalled();
  });

  it("OpenCV를 기다리는 동안 취소되면 늦은 geometry를 전달하지 않는다", async () => {
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof cv.mask>>>();
    cv.mask.mockReturnValueOnce(pending.promise); const controller = new AbortController();
    const result = traceCreativeLineart(source(), "source.png", controller.signal);
    const rejected = expect(result).rejects.toMatchObject({ name: "AbortError" });
    await waitFor(() => expect(cv.mask).toHaveBeenCalledOnce()); controller.abort();
    pending.resolve({ path: { verbs: [{ v: "M", x: 1, y: 1 }, { v: "L", x: 7, y: 1 }, { v: "L", x: 7, y: 7 }, { v: "Z" }] }, contourCount: 1, holeCount: 0 });
    await rejected;
  });

  it("위장한 입력은 디코딩·엔진 전 거절한다", async () => {
    await expect(traceCreativeLineart(new Blob(["<svg/>"], { type: "image/png" }), "fake.png", new AbortController().signal)).rejects.toThrow("PNG");
    expect(cv.mask).not.toHaveBeenCalled();
  });

  it("빈 geometry·무한 좌표·전체 점 예산·raster SVG를 문서 앞에서 거절한다", async () => {
    const valid = await traceCreativeLineart(source(), "source.png", new AbortController().signal);
    const result: StudioImageTraceResult = { ...valid, bezierSvg: valid.svg, bezierSegmentCount: 0,
      layerCount: 1, pieceCount: valid.elements.length, contourCount: 1, holeCount: 0 };
    const first = valid.elements[0]; if (!first) throw new Error("geometry 누락");
    expect(() => validateCreativeLineartTrace({ ...result, elements: [] }, 8, 8)).toThrow();
    expect(() => validateCreativeLineartTrace({ ...result, elements: [{ ...first, points: [NaN, 0, 1, 0, 1, 1] }] }, 8, 8)).toThrow();
    expect(() => validateCreativeLineartTrace({ ...result, elements: [{ ...first, points: Array.from({ length: 131_074 }, () => 1) }] }, 8, 8)).toThrow();
    expect(() => validateCreativeLineartTrace({ ...result, svg: '<svg><image href="data:image/png;base64,abc" /></svg>' }, 8, 8)).toThrow();
  });
});
