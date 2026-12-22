import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearStudioRasterEditSurfaces,
  getStudioRasterEditSurfaceSnapshot,
  rememberStudioRasterEditSurface,
} from "../render/studio-raster-edit-surface-cache";

import { STUDIO_SELECTION_BORDER_DRAW_BROWSER_IO } from "./studio-selection-border-draw-browser";

const host = vi.hoisted(() => ({
  createCanvas: vi.fn(),
  encodePng: vi.fn<(canvas: HTMLCanvasElement, signal?: AbortSignal) => Promise<string>>(),
}));

vi.mock("../studio-legacy-editor-runtime-helpers", () => ({
  createStudioPixelEditCanvas: host.createCanvas,
  encodeStudioPixelEditResultPng: host.encodePng,
  yieldStudioPixelEditMainThread: async () => undefined,
}));

const RESULT = "data:image/png;base64,Ym9yZGVy";
const WIDTH = 24;
const HEIGHT = 16;

/** 크기만 기억하고 그리기는 흘려보내는 가짜 캔버스. */
function fakeSurface(width: number, height: number) {
  return { canvas: { width, height }, ctx: { drawImage: vi.fn(), putImageData: vi.fn() } };
}

let surfaces: Array<ReturnType<typeof fakeSurface>>;
const sizes = () => surfaces.map(({ canvas }) => [canvas.width, canvas.height]);

function compose(signal = new AbortController().signal): Promise<string> {
  const image = { naturalWidth: WIDTH, naturalHeight: HEIGHT } as HTMLImageElement;
  return STUDIO_SELECTION_BORDER_DRAW_BROWSER_IO.compose(image, new Uint8ClampedArray(WIDTH * HEIGHT * 4), signal);
}

beforeEach(() => {
  surfaces = [];
  vi.stubGlobal("ImageData", class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
  host.createCanvas.mockReset().mockImplementation((width: number, height: number) => {
    const surface = fakeSurface(width, height);
    surfaces.push(surface);
    return surface;
  });
  // 실제 인코더처럼 성공한 캔버스를 래스터 편집 표면 캐시에 올린다.
  host.encodePng.mockReset().mockImplementation(async (canvas) => {
    rememberStudioRasterEditSurface(RESULT, canvas);
    return RESULT;
  });
});

afterEach(() => {
  clearStudioRasterEditSurfaces();
  vi.unstubAllGlobals();
});

describe("선택 테두리 그리기의 캔버스 정리", () => {
  it("성공하면 화면이 이어서 그릴 캔버스는 남기고 덧그리기용 캔버스만 비운다", async () => {
    const src = await compose();

    expect(src).toBe(RESULT);
    expect(getStudioRasterEditSurfaceSnapshot(src)).toBe(surfaces[0]?.canvas);
    expect(sizes()).toEqual([[WIDTH, HEIGHT], [0, 0]]);
  });

  it("인코딩에 실패하면 두 캔버스를 모두 비운다", async () => {
    host.encodePng.mockRejectedValueOnce(new Error("encode"));

    await expect(compose()).rejects.toThrow("encode");
    expect(sizes()).toEqual([[0, 0], [0, 0]]);
  });

  it("인코딩 전에 취소하면 인코딩하지 않고 두 캔버스를 모두 비운다", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(compose(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(host.encodePng).not.toHaveBeenCalled();
    expect(sizes()).toEqual([[0, 0], [0, 0]]);
  });

  it("캔버스를 하나라도 만들지 못하면 만든 쪽을 비우고 알린다", async () => {
    host.createCanvas.mockImplementationOnce((width: number, height: number) => {
      const surface = fakeSurface(width, height);
      surfaces.push(surface);
      return surface;
    }).mockImplementationOnce(() => null);

    await expect(compose()).rejects.toThrow("캔버스를 만들지 못했어요");
    expect(sizes()).toEqual([[0, 0]]);
  });
});
