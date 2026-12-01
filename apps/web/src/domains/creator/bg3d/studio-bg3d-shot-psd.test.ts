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
