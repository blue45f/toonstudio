import { initializeCanvas, readPsd } from "ag-psd";
import { describe, expect, it } from "vitest";

import { buildStudioBg3dShotLayeredPsd } from "./studio-bg3d-shot-psd";
import {
  STUDIO_BG3D_SHOT_PSD_MAX_CANVAS_PIXELS,
  admitStudioBg3dShotPsdLayers,
} from "./studio-bg3d-shot-psd-contract";

import type { StudioBg3dLtRasterLayer } from "./studio-bg3d-lt-render";

initializeCanvas(
  () => { throw new Error("Expected direct PSD pixel decode"); },
  (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4), colorSpace: "srgb" }),
);

function layer(role: StudioBg3dLtRasterLayer["role"], value: number): StudioBg3dLtRasterLayer {
  return {
    role,
    width: 2,
    height: 2,
    data: new Uint8ClampedArray([
      value, 0, 0, 255, value, 0, 0, 255,
      value, 0, 0, 255, value, 0, 0, 255,
    ]),
  };
}

describe("Studio BG3D bounded layered PSD", () => {
  it("합성본만 읽는 뷰어에도 원래 작화 순서와 투명도를 보존한다", async () => {
    const color = layer("color", 0), line = layer("main-line", 0);
    color.data.set([0, 0, 255, 255, 20, 40, 60, 0, 20, 40, 60, 255, 0, 0, 0, 0]);
    line.data.set([255, 0, 0, 128, 255, 255, 255, 128, 0, 0, 0, 0, 0, 0, 0, 0]);
    const before = [color.data.slice(), line.data.slice()];
    const blob = buildStudioBg3dShotLayeredPsd([color, line]);
    const parsed = readPsd(await blob.arrayBuffer(), { useImageData: true, skipThumbnail: true });
    expect(Array.from(parsed.imageData?.data ?? [])).toEqual([
      128, 0, 127, 255, 255, 255, 255, 128, 20, 40, 60, 255, 0, 0, 0, 0,
    ]);
    expect(parsed.children?.map(child => new Uint8ClampedArray(child.imageData?.data ?? []))).toEqual(before);
    expect([color.data, line.data]).toEqual(before);
  });

  it("단일 컬러도 미리보기 픽셀을 남기며 지원하지 않는 혼합 속성을 버리지 않는다", async () => {
    const color = layer("color", 117);
    const blob = buildStudioBg3dShotLayeredPsd([color]);
    const parsed = readPsd(await blob.arrayBuffer(), { useImageData: true, skipLayerImageData: true, skipThumbnail: true });
    expect(new Uint8ClampedArray(parsed.imageData?.data ?? [])).toEqual(color.data);
    for (const settings of [{ visible: false }, { opacity: 0.5 }, { blendMode: "multiply" as const }]) {
      expect(() => buildStudioBg3dShotLayeredPsd([{ ...color, ...settings }])).toThrow(/혼합/);
    }
  });

  it("writes native bottom-first PSD records with real unmodified layer pixels", async () => {
    const source = [layer("color", 10), layer("texture-line", 20), layer("main-line", 30)];
    source[1]!.data.set([20, 25, 30, 96, 0, 0, 0, 0]);
    source[2]!.data.set([30, 10, 5, 128, 0, 0, 0, 0]);
    const before = source.map(({ data }) => data.slice());
    const blob = buildStudioBg3dShotLayeredPsd(source);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const parsed = readPsd(bytes, {
      useImageData: true,
      skipCompositeImageData: true,
      skipThumbnail: true,
    });

    expect(blob.type).toBe("image/vnd.adobe.photoshop");
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe("8BPS");
    expect(new DataView(bytes.buffer).getUint16(4, false)).toBe(1);
    expect(parsed.children?.map(({ name }) => name)).toEqual([
      "3D LT · 컬러 렌더",
      "3D LT · 질감선",
      "3D LT · 주선",
    ]);
    expect(parsed.children?.map((layer) => new Uint8ClampedArray(layer.imageData?.data ?? []))).toEqual(before);
    expect(parsed.children?.every((layer) => !layer.hidden && layer.opacity === 1 && layer.blendMode === "normal")).toBe(true);
    expect(source.map(({ role }) => role)).toEqual(["color", "texture-line", "main-line"]);
    expect(source.map(({ data }) => data)).toEqual(before);
  });

  it("rejects duplicate roles, malformed layers, and 1080p-class budget overflow", () => {
    expect(() => buildStudioBg3dShotLayeredPsd([layer("color", 1), layer("color", 2)]))
      .toThrow(/중복/u);
    expect(admitStudioBg3dShotPsdLayers([])).toEqual({ ok: false, reason: "empty" });
    expect(admitStudioBg3dShotPsdLayers([{
      role: "color",
      width: STUDIO_BG3D_SHOT_PSD_MAX_CANVAS_PIXELS + 1,
      height: 1,
      data: new Uint8ClampedArray(),
    }])).toEqual({ ok: false, reason: "shape" });
    const tooLarge = {
      role: "color" as const,
      width: 2_048,
      height: 1_025,
      data: new Uint8ClampedArray(2_048 * 1_025 * 4),
    };
    expect(admitStudioBg3dShotPsdLayers([tooLarge])).toEqual({
      ok: false,
      reason: "canvas-budget",
    });
  });
});
