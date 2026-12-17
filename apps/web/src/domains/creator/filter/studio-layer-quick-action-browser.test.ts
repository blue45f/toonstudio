import { describe, expect, it } from "vitest";

import { STUDIO_BG_REMOVE_MAX_DECODED_AXIS, STUDIO_BG_REMOVE_MAX_DECODED_PIXELS } from "../workspace/bg-remove";
import { selectStudioUploadDecodedPixelLimit } from "../studio-upload-image-safety";
import {
  createStudioQuickActionBrowserDeps,
  fitsStudioQuickActionLimit,
  STUDIO_LAYER_QUICK_ACTION_MAX_AXIS,
} from "./studio-layer-quick-action-browser";

// 브라우저 기본 의존성 계약: 해상도 한도는 캔버스를 만들기 전에 확인하고, 쓴 캔버스는 바로 0×0으로 풀며,
// 인코드는 같은 크기의 캔버스에 픽셀을 올린 뒤 PNG로 만든다. 이미지 로더와 캔버스는 가짜로 주입한다.

interface FakeSurface {
  canvas: { width: number; height: number; toDataURL: (type?: string) => string };
  ctx: {
    drawn: number;
    put: { width: number; height: number; first: number[] } | null;
    clearRect: () => void;
    drawImage: () => void;
    getImageData: (x: number, y: number, width: number, height: number) => { data: Uint8ClampedArray };
    createImageData: (width: number, height: number) => { width: number; height: number; data: Uint8ClampedArray };
    putImageData: (image: { width: number; height: number; data: Uint8ClampedArray }) => void;
  };
}

function fakeCanvasFactory() {
  const surfaces: FakeSurface[] = [];
  const createCanvas = (width: number, height: number) => {
    const surface: FakeSurface = {
      canvas: { width, height, toDataURL: () => "data:image/png;base64,QUJD" },
      ctx: {
        drawn: 0,
        put: null,
        clearRect: () => undefined,
        drawImage: () => {
          surface.ctx.drawn += 1;
        },
        getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(200) }),
        createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: (image) => {
          surface.ctx.put = { width: image.width, height: image.height, first: [...image.data.slice(0, 4)] };
        },
      },
    };
    surfaces.push(surface);
    return surface as unknown as { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
  };
  return { surfaces, createCanvas };
}

function fakeImage(width: number, height: number) {
  return async () => ({ naturalWidth: width, naturalHeight: height, width, height }) as unknown as HTMLImageElement;
}

describe("해상도 한도", () => {
  it("픽셀 수와 축 길이를 모두 확인한다", () => {
    expect(fitsStudioQuickActionLimit(4000, 4000, 16_777_216)).toBe(true);
    expect(fitsStudioQuickActionLimit(5000, 4000, 16_777_216)).toBe(false);
    expect(fitsStudioQuickActionLimit(STUDIO_LAYER_QUICK_ACTION_MAX_AXIS + 1, 10, 16_777_216)).toBe(false);
    expect(fitsStudioQuickActionLimit(0, 10, 16_777_216)).toBe(false);
    expect(fitsStudioQuickActionLimit(Number.NaN, 10, 16_777_216)).toBe(false);
  });

  it("디코드가 받아들인 원본은 피사체 모델의 자체 안전 한도에도 들어간다(한도 불일치로 모델 실패 문구가 나오지 않게)", () => {
    expect(STUDIO_LAYER_QUICK_ACTION_MAX_AXIS).toBe(STUDIO_BG_REMOVE_MAX_DECODED_AXIS);
    for (const coarsePointer of [false, true]) {
      expect(selectStudioUploadDecodedPixelLimit({ coarsePointer })).toBeLessThanOrEqual(STUDIO_BG_REMOVE_MAX_DECODED_PIXELS);
    }
  });
});

describe("브라우저 디코드·인코드", () => {
  const signal = new AbortController().signal;

  it("한도를 넘는 원본은 캔버스를 만들기 전에 too-large로 거절한다", async () => {
    const { surfaces, createCanvas } = fakeCanvasFactory();
    const deps = createStudioQuickActionBrowserDeps({ loadImage: fakeImage(5000, 4000), createCanvas, maxPixels: () => 16_777_216 });
    await expect(deps.decode("data:image/png;base64,AA", signal)).rejects.toMatchObject({ code: "too-large" });
    expect(surfaces).toHaveLength(0);
  });

  it("디코드는 자연 해상도로 그린 RGBA를 돌려주고 캔버스를 바로 푼다", async () => {
    const { surfaces, createCanvas } = fakeCanvasFactory();
    const deps = createStudioQuickActionBrowserDeps({ loadImage: fakeImage(3, 2), createCanvas, maxPixels: () => 100 });
    const raster = await deps.decode("data:image/png;base64,AA", signal);
    expect([raster.width, raster.height, raster.data.length]).toEqual([3, 2, 24]);
    expect(surfaces[0]!.ctx.drawn).toBe(1);
    expect([surfaces[0]!.canvas.width, surfaces[0]!.canvas.height]).toEqual([0, 0]);
  });

  it("캔버스를 만들 수 없으면 decode-failed·encode-failed로 알린다", async () => {
    const deps = createStudioQuickActionBrowserDeps({ loadImage: fakeImage(3, 2), createCanvas: () => null, maxPixels: () => 100 });
    await expect(deps.decode("data:image/png;base64,AA", signal)).rejects.toMatchObject({ code: "decode-failed" });
    const raster = { width: 1, height: 1, data: new Uint8ClampedArray(4) };
    await expect(deps.encode(raster, signal)).rejects.toMatchObject({ code: "encode-failed" });
  });

  it("인코드는 같은 크기 캔버스에 픽셀을 올려 PNG data URL을 만들고 캔버스를 푼다", async () => {
    const { surfaces, createCanvas } = fakeCanvasFactory();
    const deps = createStudioQuickActionBrowserDeps({ createCanvas, maxPixels: () => 100 });
    const data = new Uint8ClampedArray(2 * 1 * 4);
    data.set([1, 2, 3, 4, 5, 6, 7, 8]);
    const src = await deps.encode({ width: 2, height: 1, data }, signal);
    expect(src).toBe("data:image/png;base64,QUJD");
    expect(surfaces[0]!.ctx.put).toEqual({ width: 2, height: 1, first: [1, 2, 3, 4] });
    expect([surfaces[0]!.canvas.width, surfaces[0]!.canvas.height]).toEqual([0, 0]);
  });

  it("모델 로더가 실패하면 그 오류를 그대로 넘겨 실행기가 segment-failed로 감싸게 한다", async () => {
    const failure = new Error("모델 자산 없음");
    const deps = createStudioQuickActionBrowserDeps({
      loadSegmenter: async () => Promise.reject(failure),
    });
    await expect(deps.segment("data:image/png;base64,AA", signal)).rejects.toBe(failure);
  });
});
