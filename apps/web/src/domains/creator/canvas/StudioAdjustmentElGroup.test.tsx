import { Rect } from "react-konva/lib/ReactKonvaCore";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { StudioAdjustmentElGroup } from "./StudioAdjustmentElGroup";

import type { AdjustmentElement } from "../layer/studio-adjustment-element-guard";

const invert: AdjustmentElement = { id: "반전", type: "adjustment", adjustment: "invert", parameters: {}, clipToBelow: false, x: 0, y: 0, width: 8, height: 4, rotation: 0 };

/** 회색 `page` 위에, 회색 `base`를 `opacity`만큼 얹고 반전한 색. */
function inverted(page: number, base: number, composite: string | undefined, opacity = 1): readonly number[] {
  const pixels = createStudioKonvaPixels(8, 4);
  const gray = (value: number) => `rgb(${value},${value},${value})`;
  pixels.render(
    <>
      <Rect width={8} height={4} fill={gray(page)} />
      <StudioAdjustmentElGroup element={invert} composite={composite} width={8} height={4} cacheKey="반전">
        <Rect width={4} height={4} fill={gray(base)} opacity={opacity} />
      </StudioAdjustmentElGroup>
    </>,
  );
  return [pixels.pixel(1, 1)[0], pixels.pixel(6, 1)[0]];
}

describe("StudioAdjustmentElGroup", () => {
  it("보정한 그림을 주어진 합성 모드로 바탕에 얹는다", () => {
    // 200을 뒤집으면 55다. 곱하기로 얹으면 바탕 180에 55/255를 곱한다.
    expect(inverted(180, 200, undefined)).toEqual([55, 180]);
    expect(inverted(180, 200, "multiply")).toEqual([39, 180]);
    expect(inverted(180, 200, "screen")).toEqual([196, 180]);
  });

  it("보정한 그림의 투명도만큼만 섞는다", () => {
    const [value = 0] = inverted(180, 200, "multiply", 0.5);
    expect(Math.abs(value - (180 + 39) / 2)).toBeLessThanOrEqual(1);
  });
});

describe("보정이 걸리는 자리를 정하는 마스크", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  /** 위쪽 반은 비우고 아래쪽 반만 칠한 마스크 그림. */
  function lowerHalfMask(width: number, height: number): string {
    const canvas = studioKonvaRuntime.Util.createCanvasElement();
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#ffffff";
    context.fillRect(0, height / 2, width, height / 2);
    return canvas.toDataURL();
  }

  /** 회색 200을 55로 뒤집는 보정을 8×16 페이지에 그려, 위에서부터 줄마다 뒤집혔는지 읽는다. 마스크의 가장자리는 두 값 사이로 번진다. */
  async function invertedRows(box: Pick<AdjustmentElement, "x" | "y" | "width" | "height">, scale = 1): Promise<string> {
    vi.stubGlobal("document", { createElement: () => studioKonvaRuntime.Util.createCanvasElement() });
    vi.stubGlobal("Image", function FakeImage() { return studioKonvaRuntime.Util.createImageElement(); });
    const pixels = createStudioKonvaPixels(8, 16);
    pixels.render(
      <StudioAdjustmentElGroup element={{ ...invert, ...box, maskSrc: lowerHalfMask(8, 8) }} width={8} height={16} cacheKey="마스크">
        <Rect width={8} height={16} fill="rgb(200,200,200)" />
      </StudioAdjustmentElGroup>,
    );
    const rows = () => Array.from({ length: 16 }, (_, y) => ((scale === 1 ? pixels.pixel(4, y) : pixels.exportedPixel(4, y, scale))[0] < 128 ? "#" : ".")).join("");
    await vi.waitFor(() => { expect(pixels.pixel(4, 0)).toBeDefined(); expect(rows()).toMatch(/#\.*/u); expect(rows()).toContain("."); });
    return rows();
  }

  it("페이지를 위로 늘려 보정의 칸이 내려가면 마스크도 그 칸을 따라간다", async () => {
    expect(await invertedRows({ x: 0, y: 0, width: 8, height: 16 })).toBe("........########");
    expect(await invertedRows({ x: 0, y: 8, width: 8, height: 8 })).toBe("............####");
    // 칸 밖에는 보정이 걸리지 않는다.
    expect(await invertedRows({ x: 0, y: 0, width: 8, height: 8 })).toBe("....####........");
    expect(await invertedRows({ x: 0, y: -4, width: 8, height: 16 })).toBe("....########....");
  });
});
