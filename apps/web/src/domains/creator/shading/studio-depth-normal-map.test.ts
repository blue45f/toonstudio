import { describe, expect, it } from "vitest";

import { createStudioDepthNormalRaster } from "./studio-depth-normal-map";
import { normalLightingNormalMap } from "./studio-normal-lighting";
import { encodeStudioShadingNormalPreview } from "./studio-shading-depth-geometry";

import type { StudioShadingNormalField } from "../studio-shading-assist";

const field: StudioShadingNormalField = {
  width: 2, height: 1, normals: new Float32Array([1, 0, 0, 0, 1, 0]),
};

describe("읽은 형태의 원본 크기 RGB 노멀맵", () => {
  it("원본 픽셀 중심에서 보간·정규화하고 기존 RGB 인코더와 같은 규약을 쓴다", async () => {
    const image = await createStudioDepthNormalRaster(field, 3, 2, new AbortController().signal);
    expect([image.width, image.height, image.data.length]).toEqual([3, 2, 24]);
    expect([...image.data.slice(0, 12)]).toEqual([255, 128, 128, 255, 218, 218, 128, 255, 128, 255, 128, 255]);
    expect([...image.data.slice(12)]).toEqual([...image.data.slice(0, 12)]);
    expect([...field.normals]).toEqual([1, 0, 0, 0, 1, 0]);
    const exact = await createStudioDepthNormalRaster(field, 2, 1, new AbortController().signal);
    expect(exact.data).toEqual(encodeStudioShadingNormalPreview(field).data);
  });
  it("녹색의 위 방향은 OpenGL 입력에서 워커의 Y 아래 방향으로 한 번만 뒤집는다", async () => {
    const image = await createStudioDepthNormalRaster({
      width: 1, height: 1, normals: new Float32Array([0, 0.6, 0.8]),
    }, 1, 1, new AbortController().signal);
    const source = { width: 1, height: 1, data: new Uint8ClampedArray([100, 100, 100, 255]) };
    const decoded = normalLightingNormalMap(source, image, "opengl");
    expect(decoded.data[1]).toBeCloseTo(-0.6, 2);
    expect(decoded.data[2]).toBeCloseTo(0.8, 2);
  });
  it.each([[0, 1], [2_049, 2_048], [16_385, 1], [1.5, 2]])("상한을 벗어난 원본 %s×%s는 자동 축소하지 않는다", async (width, height) => {
    await expect(createStudioDepthNormalRaster(field, width, height, new AbortController().signal)).rejects.toThrow("invalid-image");
  });
  it("손상된 법선을 평면으로 숨기지 않는다", async () => {
    for (const normals of [new Float32Array([0, 0, 0]), new Float32Array([0, Number.NaN, 1]), new Float32Array([0, 1])]) {
      await expect(createStudioDepthNormalRaster({ width: 1, height: 1, normals }, 1, 1, new AbortController().signal))
        .rejects.toThrow("normal-vector");
    }
  });
  it("원본 변환 중 취소하면 뒤늦은 PNG 입력을 만들지 않는다", async () => {
    const controller = new AbortController();
    const pending = createStudioDepthNormalRaster(field, 64, 64, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
