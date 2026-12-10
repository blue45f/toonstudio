// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeLayeredPsdOrPsb } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

import {
  createInitialWorkbenchState,
  MAX_WORKBENCH_NODES,
  type RegionRectBounds,
  type WorkbenchDocumentState,
  type WorkbenchLayer,
  type WorkbenchRasterLayer,
} from "../generative/layered-stage-canvas-engine";
import { exportWorkbenchToLayeredPsd, renderWorkbenchCompositeRgba } from "../generative/layered-stage-storage-and-psd";
import {
  captureIllustrationSource,
  inspectIllustrationResultImage,
  MAX_ILLUSTRATION_RESULT_BYTES,
  prepareIllustrationLayers,
  type IllustrationRenderedLayer,
  type IllustrationRenderedResult,
} from "./illustration-workbench-bridge";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGMMSFnQwMDAwMDEAAUAHCYB2DS+XNQAAAAASUVORK5CYII=";
const JPEG = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/"
  + "2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/"
  + "8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/"
  + "8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDEooor3TiP/9k=";
const WEBP = "UklGRh4AAABXRUJQVlA4TBEAAAAvAUAAEAdQskIVtICBiOh/AAA=";
const PNG_URL = "data:image/png;base64," + PNG;
const FULL: RegionRectBounds = { kind: "rect", x: 0, y: 0, width: 6, height: 4 };

interface TestBitmap {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
  readonly close: ReturnType<typeof vi.fn>;
}

const decode = vi.fn<(source: Blob) => Promise<TestBitmap>>();
const originalContext = HTMLCanvasElement.prototype.getContext;
const originalDataUrl = HTMLCanvasElement.prototype.toDataURL;
let bitmaps: TestBitmap[] = [];
let canvases: HTMLCanvasElement[] = [];
let pixels = new WeakMap<HTMLCanvasElement, Uint8ClampedArray>();
let encodedPixels: Uint8ClampedArray[] = [];
let drawSmoothing: boolean[] = [];
let failDraw = false;

function makeBitmap(): TestBitmap {
  const bitmap = { width: 2, height: 2, close: vi.fn(),
    rgba: new Uint8ClampedArray(Array.from({ length: 4 }, () => [80, 100, 160, 128]).flat()) };
  bitmaps.push(bitmap);
  return bitmap;
}

function canvasPixels(canvas: HTMLCanvasElement): Uint8ClampedArray {
  let data = pixels.get(canvas);
  if (!data || data.length !== canvas.width * canvas.height * 4) {
    data = new Uint8ClampedArray(canvas.width * canvas.height * 4);
    pixels.set(canvas, data);
  }
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  bitmaps = [];
  canvases = [];
  encodedPixels = [];
  drawSmoothing = [];
  pixels = new WeakMap();
  failDraw = false;
  decode.mockImplementation(async () => makeBitmap());
  vi.stubGlobal("createImageBitmap", decode);
  vi.stubGlobal("ImageData", class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true,
    value: function getContext(this: HTMLCanvasElement) {
      if (!canvases.includes(this)) canvases.push(this);
      let smoothing = true;
      return {
        get imageSmoothingEnabled() { return smoothing; },
        set imageSmoothingEnabled(value: boolean) { smoothing = value; },
        imageSmoothingQuality: "high",
        putImageData: (image: { readonly data: Uint8ClampedArray }) => {
          pixels.set(this, new Uint8ClampedArray(image.data));
        },
        getImageData: () => ({ data: new Uint8ClampedArray(canvasPixels(this)) }),
        drawImage: (bitmap: TestBitmap, x: number, y: number, width: number, height: number) => {
          if (failDraw) throw new Error("draw failed");
          drawSmoothing.push(smoothing);
          const data = canvasPixels(this);
          for (let row = 0; row < height; row += 1) {
            for (let column = 0; column < width; column += 1) {
              const sourceX = Math.min(bitmap.width - 1, Math.floor(column * bitmap.width / width));
              const sourceY = Math.min(bitmap.height - 1, Math.floor(row * bitmap.height / height));
              const offset = ((y + row) * this.width + x + column) * 4;
              const sourceOffset = (sourceY * bitmap.width + sourceX) * 4;
              data.set(bitmap.rgba.subarray(sourceOffset, sourceOffset + 4), offset);
            }
          }
        },
      };
    },
  });
  Object.defineProperty(HTMLCanvasElement.prototype, "toDataURL", { configurable: true,
    value: function toDataURL(this: HTMLCanvasElement) {
      encodedPixels.push(new Uint8ClampedArray(canvasPixels(this)));
      return PNG_URL;
    },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: originalContext });
  Object.defineProperty(HTMLCanvasElement.prototype, "toDataURL", { configurable: true, value: originalDataUrl });
});

function documentState(width = 6, height = 4): WorkbenchDocumentState {
  const initial = createInitialWorkbenchState(1, 1);
  const layer = initial.layers[0];
  if (!layer) throw new Error("원고 픽스처가 비어 있어요.");
  return { ...initial, canvasWidth: width, canvasHeight: height, layers: [layer],
    activeLayerId: layer.id, activeStage: layer.stage };
}

function rasterOf(layers: readonly WorkbenchLayer[], index = 0): WorkbenchRasterLayer {
  const layer = layers.filter((item) => item.kind === "raster")[index];
  if (!layer || layer.kind !== "raster") throw new Error("래스터 픽스처가 없어요.");
  return layer;
}

function output(overrides: Partial<IllustrationRenderedLayer> = {}): IllustrationRenderedLayer {
  return { name: "생성한 선화", dataUrl: PNG_URL, width: 2, height: 2, blendMode: "normal", ...overrides };
}

function result(layers: readonly IllustrationRenderedLayer[] = [output()]): IllustrationRenderedResult {
  return { layers, model: "test-model" };
}

function allResourcesClosed(): void {
  for (const bitmap of bitmaps) expect(bitmap.close).toHaveBeenCalledTimes(1);
  for (const canvas of canvases) expect([canvas.width, canvas.height]).toEqual([0, 0]);
}

describe("작화 결과와 원고 레이어 연결", () => {
  it("실제 원고 합성의 영역 픽셀과 알파를 복사하고 원본을 보존한다", () => {
    const doc = documentState(4, 3);
    const rgba = new Uint8Array(4 * 3 * 4);
    rgba.set([200, 100, 50, 128, 10, 20, 30, 255], (1 * 4 + 1) * 4);
    rgba.set([0, 0, 0, 0, 40, 50, 60, 64], (2 * 4 + 1) * 4);
    const layer = { ...rasterOf(doc.layers), width: 4, height: 3, rgba, blendMode: "normal" as const };
    const before = rgba.slice();
    const captured = captureIllustrationSource({ ...doc, layers: [layer] }, { kind: "rect", x: 1, y: 1, width: 2, height: 2 });
    expect(captured).toEqual({ dataUrl: PNG_URL, width: 2, height: 2 });
    expect(Array.from(encodedPixels[0] ?? [])).toEqual([200, 100, 50, 128, 10, 20, 30, 255, 0, 0, 0, 0, 40, 50, 60, 64]);
    expect(rgba).toEqual(before);
    allResourcesClosed();
  });

  it.each([
    { ...FULL, x: -1 }, { ...FULL, x: 0.5 }, { ...FULL, width: 7 }, { ...FULL, height: Number.NaN },
  ])("원고 밖이거나 정수 픽셀이 아닌 영역은 캔버스 할당 전에 거절한다", (region) => {
    expect(() => captureIllustrationSource(documentState(), region)).toThrow();
    expect(canvases).toHaveLength(0);
  });

  it("큰 캔버스와 잘못된 원고 픽셀 버퍼를 합성 전에 거절한다", () => {
    const doc = documentState();
    expect(() => captureIllustrationSource({ ...doc, canvasWidth: 16_385 }, FULL)).toThrow(/16,384/u);
    expect(() => captureIllustrationSource({ ...doc, layers: [{ ...rasterOf(doc.layers), rgba: new Uint8Array(3) }] }, FULL)).toThrow(/픽셀/u);
    expect(canvases).toHaveLength(0);
  });

  it.each([
    ["image/png", PNG], ["image/jpeg", JPEG], ["image/webp", WEBP],
  ])("%s 바이트의 실제 헤더와 디코드 크기를 검사한다", async (contentType, encoded) => {
    const dataUrl = "data:" + contentType + ";base64," + encoded;
    const inspected = inspectIllustrationResultImage(dataUrl);
    expect(inspected).toMatchObject({ contentType, width: 2, height: 2 });
    expect(inspected.bytes.length).toBeGreaterThan(0);
    await prepareIllustrationLayers(documentState(), result([output({ dataUrl })]), FULL, "작화 결과");
    expect(decode.mock.calls[0]?.[0].type).toBe(contentType);
    allResourcesClosed();
  });

  it.each([
    "https://images.example/result.png", "data:image/svg+xml;base64,PHN2Zy8+",
    "data:image/png;base64,not base64", "data:image/jpeg;base64," + PNG,
    "data:image/webp;base64," + PNG,
  ])("외부 URL·잘못된 형식·MIME 불일치를 디코딩 전에 거절한다", async (dataUrl) => {
    await expect(prepareIllustrationLayers(documentState(), result([output({ dataUrl })]), FULL, "작화 결과")).rejects.toThrow();
    expect(decode).not.toHaveBeenCalled();
  });

  it("메타데이터와 헤더 크기가 다르면 브라우저 디코딩을 시작하지 않는다", async () => {
    await expect(prepareIllustrationLayers(documentState(), result([output({ width: 3 })]), FULL, "작화 결과")).rejects.toThrow(/헤더 크기/u);
    expect(decode).not.toHaveBeenCalled();
  });

  it("실제 비트맵 크기가 다르면 비트맵을 해제하고 원고 적용을 거절한다", async () => {
    decode.mockResolvedValueOnce({ ...makeBitmap(), width: 3 });
    await expect(prepareIllustrationLayers(documentState(), result(), FULL, "작화 결과")).rejects.toThrow(/디코딩 크기/u);
    expect(canvases).toHaveLength(0);
    allResourcesClosed();
  });

  it("손상된 PNG CRC와 헤더의 과대 차원을 디코딩 전에 거절한다", async () => {
    const bytes = Uint8Array.from(atob(PNG), (character) => character.charCodeAt(0));
    const broken = bytes.slice();
    broken[broken.length - 1] = (broken[broken.length - 1] ?? 0) ^ 1;
    const encode = (data: Uint8Array) => "data:image/png;base64," + btoa(Array.from(data, (byte) => String.fromCharCode(byte)).join(""));
    await expect(prepareIllustrationLayers(documentState(), result([output({ dataUrl: encode(broken) })]), FULL, "작화 결과")).rejects.toThrow(/CRC/u);
    new DataView(bytes.buffer).setUint32(16, 16_385, false);
    expect(() => inspectIllustrationResultImage(encode(bytes))).toThrow(/16,384/u);
    expect(decode).not.toHaveBeenCalled();
  });

  it("한 장 72MiB와 전체 합계 72MiB를 압축 바이트 할당 전에 검사한다", async () => {
    const read = vi.spyOn(globalThis, "atob");
    const over = "data:image/png;base64," + "A".repeat(Math.ceil(MAX_ILLUSTRATION_RESULT_BYTES / 3) * 4 + 4);
    await expect(prepareIllustrationLayers(documentState(), result([output({ dataUrl: over })]), FULL, "작화 결과")).rejects.toThrow(/72MiB/u);
    const half = "data:image/png;base64," + "A".repeat(Math.ceil(37 * 1024 * 1024 / 3) * 4);
    await expect(prepareIllustrationLayers(documentState(), result([output({ dataUrl: half }), output({ dataUrl: half })]), FULL, "작화 결과")).rejects.toThrow(/전체 합계.*72MiB/u);
    expect(read).not.toHaveBeenCalled();
    expect(decode).not.toHaveBeenCalled();
  });

  it("64MiB보다 큰 결과도 72MiB 안이면 이전 낮은 한도로 거절하지 않는다", () => {
    const read = vi.spyOn(globalThis, "atob").mockImplementation(() => { throw new Error("stop before allocation"); });
    const under = "data:image/png;base64," + "A".repeat(Math.ceil(65 * 1024 * 1024 / 3) * 4);
    expect(() => inspectIllustrationResultImage(under)).toThrow(/압축 데이터/u);
    expect(read).toHaveBeenCalledTimes(1);
    expect(decode).not.toHaveBeenCalled();
  });

  it("원고 노드와 전체 래스터 픽셀 예산을 이미지 디코딩 전에 검사한다", async () => {
    const doc = documentState();
    const folders = Array.from({ length: MAX_WORKBENCH_NODES - 1 }, (_, index): WorkbenchLayer => ({
      kind: "folder", id: "folder-" + index, parentId: null, name: "폴더", stage: "sketch",
      visible: true, opacity: 1, blendMode: "pass-through",
    }));
    await expect(prepareIllustrationLayers({ ...doc, layers: [...doc.layers, ...folders] }, result(), FULL, "작화 결과")).rejects.toThrow(/512/u);
    const large = documentState(4096, 4096);
    const region: RegionRectBounds = { kind: "rect", x: 0, y: 0, width: 4096, height: 4096 };
    await expect(prepareIllustrationLayers(large, result([output(), output()]), region, "작화 결과")).rejects.toThrow(/픽셀 한도/u);
    expect(decode).not.toHaveBeenCalled();
  });

  it("래스터 픽셀 한도 안이어도 폴더·합성 이미지 포함 PSD 예산을 먼저 검사한다", async () => {
    const doc = documentState(4096, 4096);
    const region: RegionRectBounds = { kind: "rect", x: 0, y: 0, width: 1024, height: 1024 };
    await expect(prepareIllustrationLayers(doc, result(Array.from({ length: 16 }, () => output())), region, "작화 결과")).rejects.toThrow(/128MiB/u);
    expect(decode).not.toHaveBeenCalled();
  });

  it("종횡비·투명 여백·알파와 폴더 계층이 PSD 왕복 후에도 남는다", async () => {
    const doc = documentState();
    const original = rasterOf(doc.layers).rgba.slice();
    const layers = await prepareIllustrationLayers(doc, result(), FULL, "선화 만들기");
    expect(drawSmoothing).toEqual([true]);
    const raster = rasterOf(layers);
    expect(layers[0]).toMatchObject({ kind: "folder", parentId: null, name: "선화 만들기" });
    expect(raster).toMatchObject({ x: 0, y: 0, width: 6, height: 4, parentId: layers[0]?.id });
    for (let row = 0; row < 4; row += 1) {
      expect(raster.rgba[(row * 6) * 4 + 3]).toBe(0);
      expect(raster.rgba[(row * 6 + 1) * 4 + 3]).toBe(128);
      expect(raster.rgba[(row * 6 + 5) * 4 + 3]).toBe(0);
    }
    const decoded = decodeLayeredPsdOrPsb(exportWorkbenchToLayeredPsd({ ...doc, layers: [...layers, ...doc.layers] }));
    const decodedLayer = decoded.layers.find((layer) => layer.name === raster.name);
    const decodedFolder = decoded.layers.find((layer) => layer.name === "선화 만들기");
    expect(decodedLayer?.rgba).toEqual(raster.rgba);
    expect(decodedLayer?.parentId).toBe(decodedFolder?.id);
    expect(rasterOf(doc.layers).rgba).toEqual(original);
    allResourcesClosed();
  });

  it("밑색 색상군 확대는 보간을 끄고 인접 색과 반투명 픽셀의 배타성을 유지한다", async () => {
    const red = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 128, 0, 0, 0, 0]);
    const blue = new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 255, 255, 0, 0, 0, 0, 0, 0, 255, 64]);
    decode.mockResolvedValueOnce({ ...makeBitmap(), rgba: red }).mockResolvedValueOnce({ ...makeBitmap(), rgba: blue });
    const doc = documentState(4, 4);
    const region: RegionRectBounds = { kind: "rect", x: 0, y: 0, width: 4, height: 4 };
    const layers = await prepareIllustrationLayers(doc, {
      ...result([output({ name: "빨강" }), output({ name: "파랑" })]), resampling: "nearest",
    }, region, "밑색 칠하기");
    // 실제 브라우저 보간은 색상군마다 알파를 섞으므로, Canvas 경계에서 최근접 샘플링을 요청해야 한다.
    expect(drawSmoothing).toEqual([false, false]);
    const top = [255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255];
    const bottom = [255, 0, 0, 128, 255, 0, 0, 128, 0, 0, 255, 64, 0, 0, 255, 64];
    const composed = renderWorkbenchCompositeRgba({ ...doc, layers });
    expect(composed).toEqual(new Uint8Array([...top, ...top, ...bottom, ...bottom]));
    allResourcesClosed();
  });

  it("입력 순서와 혼합 모드를 유지하고 모든 결과를 같은 폴더 아래 반환한다", async () => {
    const doc = documentState();
    const before = doc.layers;
    const layers = await prepareIllustrationLayers(doc, result([
      output({ name: "빛", blendMode: "screen" }), output({ name: "그림자", blendMode: "multiply" }), output({ name: "원본" }),
    ]), FULL, "빛과 그림자");
    expect(layers.map((layer) => layer.name)).toEqual(["빛과 그림자", "빛", "그림자", "원본"]);
    expect(layers.slice(1).map((layer) => layer.blendMode)).toEqual(["screen", "multiply", "normal"]);
    expect(layers.slice(1).every((layer) => layer.parentId === layers[0]?.id)).toBe(true);
    expect(new Set(layers.map((layer) => layer.id)).size).toBe(4);
    expect(doc.layers).toBe(before);
    allResourcesClosed();
  });

  it("이미 취소된 요청은 디코딩하지 않고 진행 중 취소는 비트맵을 해제한다", async () => {
    const before = new AbortController();
    before.abort();
    await expect(prepareIllustrationLayers(documentState(), result(), FULL, "작화 결과", before.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(decode).not.toHaveBeenCalled();
    const during = new AbortController();
    decode.mockImplementationOnce(async () => { during.abort(); return makeBitmap(); });
    await expect(prepareIllustrationLayers(documentState(), result(), FULL, "작화 결과", during.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(canvases).toHaveLength(0);
    allResourcesClosed();
  });

  it("뒷 이미지 실패 시 앞 결과를 원고에 넣지 않고 모든 준비 자원을 해제한다", async () => {
    const doc = documentState();
    const before = doc.layers;
    decode.mockImplementationOnce(async () => makeBitmap()).mockRejectedValueOnce(new Error("decode failed"));
    await expect(prepareIllustrationLayers(doc, result([output(), output()]), FULL, "작화 결과")).rejects.toThrow("decode failed");
    expect(doc.layers).toBe(before);
    expect(doc.layers).toHaveLength(1);
    allResourcesClosed();
  });

  it("그리기 실패도 bitmap과 canvas를 해제한다", async () => {
    failDraw = true;
    await expect(prepareIllustrationLayers(documentState(), result(), FULL, "작화 결과")).rejects.toThrow("draw failed");
    allResourcesClosed();
  });

  it("비동기 처리 중 호출자의 영역 변경으로 사전 픽셀 예산을 우회할 수 없다", async () => {
    const selection = { kind: "rect" as const, x: 0, y: 0, width: 6, height: 4 };
    decode.mockImplementationOnce(async () => { selection.width = 9999; selection.height = 9999; return makeBitmap(); });
    const layers = await prepareIllustrationLayers(documentState(), result(), selection, "작화 결과");
    expect(rasterOf(layers)).toMatchObject({ width: 6, height: 4 });
    allResourcesClosed();
  });
});
