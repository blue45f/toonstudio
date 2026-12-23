// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { extractPalette } from "./color-palette";

type Pixel = readonly [r: number, g: number, b: number, a?: number];

/** 브라우저의 이미지 읽기와 캔버스만 흉내 낸다. 색을 고르는 계산은 실제 코드가 한다. */
function showImage(pixels: readonly Pixel[], [width, height] = [pixels.length, 1]) {
  const data = new Uint8ClampedArray(pixels.flatMap(([r, g, b, a = 255]) => [r, g, b, a]));
  class LoadedImage {
    onload: (() => void) | null = null;
    crossOrigin = "";
    naturalWidth = width;
    naturalHeight = height;
    set src(_value: string) {
      queueMicrotask(() => this.onload?.());
    }
  }
  const context = { imageSmoothingEnabled: true, drawImage: vi.fn(), getImageData: () => ({ data }) };
  vi.stubGlobal("Image", LoadedImage);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
  return context;
}

const repeat = (pixel: Pixel, times: number): Pixel[] => Array.from({ length: times }, () => pixel);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("그림에서 주요 색 뽑기", () => {
  it("그림에 칠한 색을 그대로, 많이 쓴 순서로 돌려준다", async () => {
    showImage([...repeat([242, 201, 168], 50), ...repeat([58, 43, 34], 30), ...repeat([255, 255, 255], 20)]);
    await expect(extractPalette("blob:art")).resolves.toEqual(["#f2c9a8", "#3a2b22", "#ffffff"]);
  });

  it("가장자리가 번진 픽셀이 섞여도 칠한 색을 돌려준다", async () => {
    showImage([...repeat([242, 201, 168], 40), [238, 197, 164], [236, 195, 163], [233, 193, 160], [231, 194, 161]]);
    await expect(extractPalette("blob:art")).resolves.toEqual(["#f2c9a8"]);
  });

  it("사진처럼 픽셀마다 조금씩 다르면 그 평균을 돌려준다", async () => {
    showImage(Array.from({ length: 90 }, (_, index): Pixel => [100 + (index % 9), 160 + (index % 5), 196 + (index % 7)]));
    const [color, ...rest] = await extractPalette("blob:photo");
    expect(rest).toEqual([]);
    const channels = [1, 3, 5].map((start) => Number.parseInt(color!.slice(start, start + 2), 16));
    [104, 162, 199].forEach((expected, channel) => expect(Math.abs(channels[channel]! - expected)).toBeLessThanOrEqual(1));
  });

  it("눈으로 구별되지 않는 색이 두 칸을 차지하지 않는다", async () => {
    showImage([...repeat([241, 200, 168], 30), ...repeat([238, 200, 168], 25), ...repeat([40, 60, 120], 45)]);
    await expect(extractPalette("blob:jpeg")).resolves.toEqual(["#f1c8a8", "#283c78"]);
  });

  it("살색과 그 그림자처럼 다른 색은 따로 남긴다", async () => {
    showImage([...repeat([242, 201, 168], 60), ...repeat([224, 169, 138], 40)]);
    await expect(extractPalette("blob:art")).resolves.toEqual(["#f2c9a8", "#e0a98a"]);
  });

  it("투명한 곳은 세지 않고, 달라는 개수까지만 돌려준다", async () => {
    showImage([...repeat([10, 200, 10, 0], 50), ...repeat([200, 30, 30], 30), ...repeat([30, 30, 200], 20), ...repeat([240, 220, 40], 10)]);
    await expect(extractPalette("blob:cutout", 2)).resolves.toEqual(["#c81e1e", "#1e1ec8"]);
  });

  it("그림을 줄일 때 이웃한 색을 섞지 않는다", async () => {
    const context = showImage(repeat([0, 0, 0], 10));
    await extractPalette("blob:lineart");
    expect(context.imageSmoothingEnabled).toBe(false);
  });

  it("세로로 긴 웹툰도 정사각형 그림만큼 고르게 살펴본다", async () => {
    const square = showImage(repeat([0, 0, 0], 10), [2000, 2000]);
    await extractPalette("blob:square");
    expect(square.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 100, 100);

    const strip = showImage(repeat([0, 0, 0], 10), [800, 20_000]);
    await extractPalette("blob:strip");
    expect(strip.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 20, 500);
  });
});
