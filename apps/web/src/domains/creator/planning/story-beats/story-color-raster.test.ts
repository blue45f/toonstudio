import { describe, expect, it } from "vitest";
import { decodePng, encodePng, Image } from "image-js";
import { decodeStoryColorPixels, storyColorPng } from "./story-color-raster";
import { compositeStoryColorLayers, type StoryColorPixelLayer } from "./story-color-composite";
import { calculateStudioCrc32 } from "../../wasm64/core-runtime/studio-crc32";

describe("채색 PNG의 원래 RGBA 보존", () => {
  it("반투명과 완전 투명의 색상 샘플을 Canvas 양자화 없이 왕복한다", async () => {
    const data = new Uint8ClampedArray([33, 52, 59, 0, 150, 90, 60, 1, 33, 52, 59, 64, 150, 90, 60, 128, 11, 174, 99, 166, 81, 30, 213, 254, 19, 44, 71, 255]);
    const blob = await storyColorPng({ width: 7, height: 1, data });
    expect(Array.from(decodePng(new Uint8Array(await blob.arrayBuffer())).getRawImage().data)).toEqual(Array.from(data));
    expect(Array.from((await decodeStoryColorPixels(blob, 7, 1)).data)).toEqual(Array.from(data));
  });

  it("각 레이어의 PNG 왕복 뒤에도 같은 합성 RGBA를 만든다", async () => {
    const make = (role: "base" | "shadow", blendMode: "normal" | "multiply", clipping: boolean, data: number[]): StoryColorPixelLayer => ({ role, name: role, blendMode, clipping, opacity: 1, locked: false, visible: true, imageData: { width: 2, height: 1, data: new Uint8ClampedArray(data) } });
    const layers = [make("shadow", "multiply", true, [33, 52, 59, 64, 150, 90, 60, 128]), make("base", "normal", false, [201, 164, 99, 166, 19, 81, 122, 255])];
    const expected = compositeStoryColorLayers(2, 1, layers);
    const restored = await Promise.all(layers.map(async layer => ({ ...layer, imageData: await decodeStoryColorPixels(await storyColorPng(layer.imageData), 2, 1) })));
    expect(Array.from(compositeStoryColorLayers(2, 1, restored).data)).toEqual(Array.from(expected.data));
  });

  it("이전 RGB PNG를 불투명 RGBA로 읽고 크기 불일치와 잘린 파일은 거절한다", async () => {
    const png = encodePng(new Image(2, 1, { colorModel: "RGB", data: new Uint8Array([11, 32, 75, 92, 41, 10]) }));
    const blob = new Blob([Uint8Array.from(png).buffer], { type: "image/png" });
    expect(Array.from((await decodeStoryColorPixels(blob, 2, 1)).data)).toEqual([11, 32, 75, 255, 92, 41, 10, 255]);
    await expect(decodeStoryColorPixels(blob, 3, 1)).rejects.toThrow();
    await expect(decodeStoryColorPixels(new Blob([Uint8Array.from(png.subarray(0, 30)).buffer], { type: "image/png" }), 2, 1)).rejects.toThrow();
  });

  it("작은 IHDR 뒤에 숨긴 과도한 압축 해제 데이터를 픽셀 코덱 전에 거절한다", async () => {
    const png = Uint8Array.from(encodePng(new Image(1000, 1, { colorModel: "RGBA", data: new Uint8Array(4000) })));
    const view = new DataView(png.buffer); view.setUint32(16, 1); view.setUint32(29, calculateStudioCrc32(png.subarray(12, 29)));
    await expect(decodeStoryColorPixels(new Blob([png.buffer], { type: "image/png" }), 1, 1)).rejects.toThrow(/압축 해제.*예산/u);
    view.setUint32(16, 2000); view.setUint32(29, calculateStudioCrc32(png.subarray(12, 29)));
    await expect(decodeStoryColorPixels(new Blob([png.buffer], { type: "image/png" }), 2000, 1)).rejects.toThrow(/행.*길이/u);
  });
});
