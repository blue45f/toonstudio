// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPixelEditImage } from "../canvas/studio-canvas-image-io";
import {
  clearStudioRasterEditSurfaces,
  getStudioRasterEditSurfaceSnapshot,
  rememberStudioRasterEditSurface,
} from "../render/studio-raster-edit-surface-cache";
import { encodeStudioPixelEditResultPng } from "../studio-legacy-editor-runtime-helpers";
import {
  encodeStudioColorMatchImage,
  loadStudioColorMatchImage,
  loadStudioColorMatchReference,
} from "./studio-color-match-image";

vi.mock("../canvas/studio-canvas-image-io", async (importOriginal) => ({
  ...await importOriginal<typeof import("../canvas/studio-canvas-image-io")>(),
  loadPixelEditImage: vi.fn(),
  studioCanvasDecodedPixelLimit: () => 4096,
}));
vi.mock("../studio-legacy-editor-runtime-helpers", () => ({ encodeStudioPixelEditResultPng: vi.fn() }));

function referencePngBytes(): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEUlEQVR4nGOIqtjyH4YZkDkAvh8PHyMxcY4AAAAASUVORK5CYII="), (character) => character.charCodeAt(0));
}

function referenceFile(bytes = referencePngBytes(), type = "image/png"): File {
  const file = new File([bytes], "reference.png", { type });
  // jsdom의 File에도 브라우저의 실제 Blob.arrayBuffer 계약을 제공한다.
  Object.defineProperty(file, "arrayBuffer", { configurable: true, value: async () => bytes.slice().buffer });
  return file;
}

function decodedImage(width = 3, height = 2): HTMLImageElement {
  const image = document.createElement("img");
  image.src = "blob:readable";
  Object.defineProperties(image, { naturalWidth: { value: width }, naturalHeight: { value: height } });
  return image;
}

function pending<T>() {
  let resolve: (value: T) => void = () => { throw new Error("대기 중인 요청이 없어요."); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("색감 편집 원본 읽기와 PNG 기록", () => {
  const canvasDescriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");
  let canvases: HTMLCanvasElement[];
  let input: Uint8ClampedArray;
  let written: Uint8ClampedArray | null;

  beforeEach(() => {
    canvases = [];
    input = new Uint8ClampedArray([20, 40, 60, 0, 90, 100, 110, 128, 160, 170, 180, 255, 20, 30, 40, 64, 50, 60, 70, 32, 100, 120, 140, 173]);
    written = null;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      value: function (this: HTMLCanvasElement) {
        canvases.push(this);
        return {
          drawImage: () => undefined,
          getImageData: () => ({ data: input }),
          createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
          putImageData: (pixels: { data: Uint8ClampedArray }) => { written = pixels.data.slice(); },
        };
      },
    });
    vi.mocked(loadPixelEditImage).mockReset().mockResolvedValue(decodedImage());
    vi.mocked(encodeStudioPixelEditResultPng).mockReset().mockResolvedValue("data:image/png;base64,cG5n");
  });
  afterEach(() => {
    clearStudioRasterEditSurfaces();
    if (canvasDescriptor) Object.defineProperty(HTMLCanvasElement.prototype, "getContext", canvasDescriptor);
    vi.restoreAllMocks();
  });

  it("native 크기와 투명 알파를 보존하고 임시 캔버스와 이미지 참조를 해제한다", async () => {
    const image = decodedImage();
    vi.mocked(loadPixelEditImage).mockResolvedValueOnce(image);
    const original = input.slice();
    const result = await loadStudioColorMatchImage("blob:approved");
    expect(result).toEqual({ width: 3, height: 2, data: original });
    expect(input).toEqual(original);
    expect(image.getAttribute("src")).toBeNull();
    expect(canvases).toHaveLength(1);
    expect(canvases[0]?.width).toBe(0);
    expect(canvases[0]?.height).toBe(0);
  });

  it("안전 한도를 넘으면 자동 축소나 큰 캔버스 할당 없이 거절한다", async () => {
    const image = decodedImage(4097, 1);
    vi.mocked(loadPixelEditImage).mockResolvedValueOnce(image);
    await expect(loadStudioColorMatchImage("blob:large")).rejects.toMatchObject({ code: "size" });
    expect(canvases).toHaveLength(0);
    expect(image.getAttribute("src")).toBeNull();
  });

  it("취소 뒤 늦게 디코드되어도 픽셀을 읽거나 임시 원본을 남기지 않는다", async () => {
    const ready = pending<HTMLImageElement>();
    const image = decodedImage();
    vi.mocked(loadPixelEditImage).mockReturnValueOnce(ready.promise);
    const controller = new AbortController();
    const result = loadStudioColorMatchImage("blob:late", controller.signal);
    controller.abort();
    ready.resolve(image);
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(canvases).toHaveLength(0);
    expect(image.getAttribute("src")).toBeNull();
  });

  it("픽셀 읽기 오류에서도 임시 캔버스를 해제한다", async () => {
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      value: function (this: HTMLCanvasElement) {
        canvases.push(this);
        return { drawImage: () => undefined, getImageData: () => { throw new DOMException("Tainted", "SecurityError"); } };
      },
    });
    await expect(loadStudioColorMatchImage("https://example.invalid/image.png")).rejects.toMatchObject({ code: "decode" });
    expect(canvases[0]?.width).toBe(0);
    expect(canvases[0]?.height).toBe(0);
  });

  it("원본 RGBA를 같은 크기로 기존 PNG 인코더에 전달하고, 화면이 이어서 그릴 캔버스는 비우지 않는다", async () => {
    // 실제 인코더는 성공한 캔버스를 래스터 편집 표면 캐시에 올리고, 화면은 그 캔버스를 그대로 그린다.
    vi.mocked(encodeStudioPixelEditResultPng).mockImplementationOnce(async (canvas) => {
      rememberStudioRasterEditSurface("data:image/png;base64,cG5n", canvas);
      return "data:image/png;base64,cG5n";
    });
    const result = await encodeStudioColorMatchImage({ width: 3, height: 2, data: input });
    expect(result).toBe("data:image/png;base64,cG5n");
    expect(written).toEqual(input);
    expect(encodeStudioPixelEditResultPng).toHaveBeenCalledTimes(1);
    expect(getStudioRasterEditSurfaceSnapshot(result)).toBe(canvases[0]);
    expect([canvases[0]?.width, canvases[0]?.height]).toEqual([3, 2]);
  });

  it("PNG 인코딩에 실패하면 캔버스를 비운다", async () => {
    vi.mocked(encodeStudioPixelEditResultPng).mockRejectedValueOnce(new Error("encode"));
    await expect(encodeStudioColorMatchImage({ width: 3, height: 2, data: input })).rejects.toThrow("encode");
    expect([canvases[0]?.width, canvases[0]?.height]).toEqual([0, 0]);
  });

  it("PNG 인코딩 취소의 늦은 결과를 버리며 다른 인코더로 재시도하지 않는다", async () => {
    const pendingPng = pending<string>();
    vi.mocked(encodeStudioPixelEditResultPng).mockReturnValueOnce(pendingPng.promise);
    const controller = new AbortController();
    const result = encodeStudioColorMatchImage({ width: 3, height: 2, data: input }, controller.signal);
    controller.abort();
    pendingPng.resolve("data:image/png;base64,bGF0ZQ==");
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(encodeStudioPixelEditResultPng).toHaveBeenCalledTimes(1);
    expect(canvases[0]?.width).toBe(0);
  });

  it.each(["data:image/jpeg;base64,aW52YWxpZA==", ""])("PNG가 아닌 결과는 원본 대체에 사용하지 않는다: %s", async (result) => {
    vi.mocked(encodeStudioPixelEditResultPng).mockResolvedValueOnce(result);
    await expect(encodeStudioColorMatchImage({ width: 3, height: 2, data: input })).rejects.toMatchObject({ code: "encode" });
    expect(canvases[0]?.height).toBe(0);
  });

  it("손상된 RGBA 길이를 캔버스 생성 전에 거절한다", async () => {
    await expect(encodeStudioColorMatchImage({ width: 3, height: 2, data: new Uint8ClampedArray(4) })).rejects.toMatchObject({ code: "encode" });
    expect(canvases).toHaveLength(0);
    expect(encodeStudioPixelEditResultPng).not.toHaveBeenCalled();
  });

  it.each(["geometry", "mime", "bytes", "damaged"])("참고 사진 %s는 Image 디코더나 object URL 생성 전에 거부한다", async (reason) => {
    const bytes = referencePngBytes();
    if (reason === "geometry") new DataView(bytes.buffer).setUint32(16, 4097);
    if (reason === "damaged") bytes[0] = 0;
    const file = referenceFile(bytes, reason === "mime" ? "image/jpeg" : "image/png");
    if (reason === "bytes") Object.defineProperty(file, "size", { value: 12 * 1024 * 1024 + 1 });
    const oldCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const create = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: create });
    try {
      await expect(loadStudioColorMatchReference(file)).rejects.toMatchObject({ code: "decode" });
      expect(create).not.toHaveBeenCalled();
      expect(loadPixelEditImage).not.toHaveBeenCalled();
      expect(canvases).toHaveLength(0);
    } finally {
      if (oldCreate) Object.defineProperty(URL, "createObjectURL", oldCreate);
      else Reflect.deleteProperty(URL, "createObjectURL");
    }
  });

  it("참고 파일 헤더를 읽는 동안 취소하면 늦은 파일 완료도 디코딩하지 않는다", async () => {
    const file = referenceFile();
    const ready = pending<ArrayBuffer>();
    Object.defineProperty(file, "arrayBuffer", { value: () => ready.promise });
    const controller = new AbortController();
    const result = loadStudioColorMatchReference(file, controller.signal);
    controller.abort(); ready.resolve(referencePngBytes().buffer);
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(loadPixelEditImage).not.toHaveBeenCalled();
    expect(canvases).toHaveLength(0);
  });

  it.each(["success", "failure", "cancel"])("참고 사진 %s 경로에서 object URL을 정확히 해제한다", async (outcome) => {
    const createUrl = vi.fn(() => "blob:reference");
    const revokeUrl = vi.fn();
    const oldCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const oldRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createUrl });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeUrl });
    const controller = new AbortController();
    try {
      if (outcome === "failure") vi.mocked(loadPixelEditImage).mockRejectedValueOnce(new Error("decode"));
      if (outcome === "cancel") vi.mocked(loadPixelEditImage).mockImplementationOnce(async () => { controller.abort(); return decodedImage(); });
      const result = loadStudioColorMatchReference(referenceFile(), controller.signal);
      if (outcome === "success") await expect(result).resolves.toMatchObject({ width: 3, height: 2 });
      else if (outcome === "cancel") await expect(result).rejects.toMatchObject({ name: "AbortError" });
      else await expect(result).rejects.toBeInstanceOf(Error);
      expect(createUrl).toHaveBeenCalledTimes(1);
      expect(revokeUrl).toHaveBeenCalledTimes(1);
      expect(revokeUrl).toHaveBeenCalledWith("blob:reference");
    } finally {
      if (oldCreate) Object.defineProperty(URL, "createObjectURL", oldCreate);
      else Reflect.deleteProperty(URL, "createObjectURL");
      if (oldRevoke) Object.defineProperty(URL, "revokeObjectURL", oldRevoke);
      else Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });
});
