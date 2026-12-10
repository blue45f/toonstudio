import { describe, expect, it } from "vitest";

import { characterOutputFrameRect } from "./character-output-size";
import { DEFAULT_CHARACTER_OUTPUT_FRAMING } from "./character-shaper-framing";

import {
  containBackplateInFrame,
  extractBackplateOutline,
  linkedCutFrameRect,
  resolveBackplateOutputFrame,
} from "./backplate-frame";

describe("백플레이트 프레임 정렬", () => {
  it("연결 컷 프레임은 세로 화각을 공유해 높이 전체 · 가로는 종횡비 비율이다", () => {
    // 1000×800 캔버스, 3:4 컷 → 폭 0.75/1.25 = 0.6, 가운데.
    expect(linkedCutFrameRect(1000, 800, 3 / 4)).toEqual({ x: 0.2, y: 0, width: 0.6, height: 1 });
    // 컷이 캔버스보다 넓으면 캔버스 밖으로 나간다(찍히는 영역 그대로).
    const wide = linkedCutFrameRect(600, 800, 16 / 9);
    expect(wide.height).toBe(1);
    expect(wide.width).toBeCloseTo((16 / 9) / 0.75, 12);
    expect(wide.x).toBeLessThan(0);
    expect(() => linkedCutFrameRect(0, 800, 1)).toThrow();
  });

  it("컷 프레임 사각형의 캔버스 픽셀이 컷 캡처 카메라의 화면과 일치한다", () => {
    // cameraForLinkedCut: 같은 세로 fov, aspect = 컷 render 종횡비. 수평 반폭 = tan(fov/2)·aspect.
    const surface = { width: 1180, height: 760 };
    const cutAspect = 900 / 1300;
    const rect = linkedCutFrameRect(surface.width, surface.height, cutAspect);
    const tanHalf = Math.tan((40 * Math.PI) / 360);
    const cutHalfWidthInViewportNdc = (tanHalf * cutAspect) / (tanHalf * (surface.width / surface.height));
    expect(rect.width).toBeCloseTo(cutHalfWidthInViewportNdc, 12);
  });

  it("연결 컷이 아니면 출력 구도를 따른다", () => {
    expect(resolveBackplateOutputFrame({ surfaceWidth: 1600, surfaceHeight: 900, cutAspect: null, aspect: "square" }))
      .toEqual({ x: 0.21875, y: 0, width: 0.5625, height: 1 });
    expect(resolveBackplateOutputFrame({ surfaceWidth: 1600, surfaceHeight: 900, cutAspect: null, aspect: "viewport" }))
      .toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  it.each([[1600, 900], [600, 800]])("화면 %i×%i에서 픽셀 출력 프레임을 배경과 투시선이 공유한다", (surfaceWidth, surfaceHeight) => {
    const pixels = { width: 720, height: 960 };
    const framing = { ...DEFAULT_CHARACTER_OUTPUT_FRAMING, pixels };
    const output = characterOutputFrameRect(surfaceWidth, surfaceHeight, framing);
    const aligned = resolveBackplateOutputFrame({ surfaceWidth, surfaceHeight, cutAspect: null, ...framing });
    expect(aligned).toEqual(output);
    expect((aligned.width * surfaceWidth) / (aligned.height * surfaceHeight)).toBeCloseTo(720 / 960, 12);
    expect(resolveBackplateOutputFrame({ surfaceWidth, surfaceHeight, cutAspect: 16 / 9, ...framing }))
      .toEqual(linkedCutFrameRect(surfaceWidth, surfaceHeight, 16 / 9));
  });

  it("외부 이미지는 종횡비를 유지해 프레임 가운데 담는다", () => {
    const frame = { x: 0, y: 0, width: 1, height: 1 };
    const fitted = containBackplateInFrame(frame, 1000, 500, 400, 400);
    expect(fitted).toEqual({ x: 0.25, y: 0, width: 0.5, height: 1 });
    expect(fitted.x + fitted.width / 2).toBeCloseTo(0.5, 12);
  });
});

describe("윤곽만 보기", () => {
  it("밝기 경계에만 선을 남기고 평평한 곳은 투명하다", () => {
    const width = 8;
    const height = 6;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const value = x < 4 ? 0 : 255;
        data.set([value, value, value, 255], (y * width + x) * 4);
      }
    }
    const outline = extractBackplateOutline({ width, height, data });
    const alphaAt = (x: number, y: number) => outline[(y * width + x) * 4 + 3]!;
    expect(alphaAt(3, 2)).toBeGreaterThan(0);
    expect(alphaAt(4, 2)).toBeGreaterThan(0);
    expect(alphaAt(1, 2)).toBe(0);
    expect(alphaAt(6, 2)).toBe(0);
  });
});
