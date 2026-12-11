import { Image, encodePng } from "image-js";
import { describe, expect, it } from "vitest";
import { dataUrlToBlob } from "../ai/studio-ai-reference-images";
import { creativeBytesDataUrl } from "./creative-workspace/creative-workspace-model";
import { decodeCreativeLayerPng } from "./creative-tools/creative-layer-png";
import {
  prepareCreativeRegion, exportCreativeRegion, compositeCreativeRegion, creativeRegionDirection,
} from "./creative-region";
import { canSelectCreativeRegion } from "./creative-region-limits";

const size = { width: 2, height: 2 };
const white = [255, 255, 255, 255]; const black = [0, 0, 0, 255]; const clear = [0, 0, 0, 0];
const a = [3, 251, 17, 0]; const b = [19, 80, 201, 5];
const c = [246, 12, 78, 127]; const d = [34, 67, 190, 255];

function png(rgba: readonly number[], width = 2) {
  return creativeBytesDataUrl(encodePng(new Image(width, rgba.length / 4 / width, {
    colorModel: "RGBA", data: Uint8Array.from(rgba),
  })), "image/png");
}
const source = png([...a, ...b, ...c, ...d]);
const mask = png([...black, ...white, ...white, ...black]);

async function pixels(dataUrl: string): Promise<number[]> {
  return Array.from(await decodeCreativeLayerPng(dataUrlToBlob(dataUrl), size, new AbortController().signal));
}

describe("이미지 편집 영역의 픽셀 보존", () => {
  it("선택한 두 픽셀만 바꾸고 선택 밖의 투명 RGB와 원본을 그대로 둔다", async () => {
    const signal = new AbortController().signal;
    const region = await prepareCreativeRegion(source, mask, size, signal);
    const edited = png([...d, ...c, ...a, ...b]);
    const output = await compositeCreativeRegion(region, { dataUrl: edited, ...size }, signal);
    expect(await pixels(output)).toEqual([...a, ...c, ...a, ...d]);
    const other = await compositeCreativeRegion(region, { dataUrl: source, ...size }, signal);
    expect(await pixels(other)).toEqual([...a, ...b, ...c, ...d]);
    expect(Array.from(region.original)).toEqual([...a, ...b, ...c, ...d]);
  });

  it("선택·나머지 PNG는 원래 크기를 지키며 제외된 픽셀의 숨은 RGB까지 비운다", async () => {
    const signal = new AbortController().signal;
    const region = await prepareCreativeRegion(source, mask, size, signal);
    expect(await pixels(await exportCreativeRegion(region, "selection", signal))).toEqual([...clear, ...b, ...c, ...clear]);
    expect(await pixels(await exportCreativeRegion(region, "remainder", signal))).toEqual([...a, ...clear, ...clear, ...d]);
  });

  it("한 픽셀을 선택할 때 원본 기준 좌표만 안내하고 마스크 데이터는 프롬프트에 섞지 않는다", async () => {
    const one = png([...black, ...black, ...white, ...black]);
    const region = await prepareCreativeRegion(source, one, size, new AbortController().signal);
    expect(region.bounds).toEqual({ left: 0, top: 1, right: 0, bottom: 1 });
    expect(creativeRegionDirection(region)).toContain("(0, 1) to (0, 1)");
    expect(creativeRegionDirection(region)).not.toContain("data:image");
  });

  it.each([
    ["빈 선택", png([...black, ...black, ...black, ...black])],
    ["반투명 마스크", png([...clear, ...white, ...white, ...black])],
    ["색상 마스크", png([3, 251, 17, 255, ...white, ...white, ...black])],
    ["회색 마스크", png([33, 33, 33, 255, ...white, ...white, ...black])],
    ["크기 불일치", png([...white, ...black], 1)],
    ["형식 불일치", mask.replace("image/png", "image/jpeg")],
  ])("%s일 때 전체 편집으로 넘어가지 않는다", async (_, value) => {
    await expect(prepareCreativeRegion(source, value, size, new AbortController().signal)).rejects.toThrow();
  });

  it("무손실 출력의 원본 픽셀 한도를 생성 전에 거부한다", async () => {
    expect(canSelectCreativeRegion({ dataUrl: source, width: 1920, height: 1500 })).toBe(true);
    expect(canSelectCreativeRegion({ dataUrl: source, width: 1920, height: 1501 })).toBe(false);
    await expect(prepareCreativeRegion(source, mask, { width: 2048, height: 2048 }, new AbortController().signal)).rejects.toThrow();
  });

  it("중단된 요청의 선택·합성·다운로드를 모두 거부한다", async () => {
    const controller = new AbortController();
    const region = await prepareCreativeRegion(source, mask, size, controller.signal);
    controller.abort();
    await expect(prepareCreativeRegion(source, mask, size, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    await expect(exportCreativeRegion(region, "selection", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    await expect(compositeCreativeRegion(region, { ...size, dataUrl: source }, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
