import { describe, expect, it } from "vitest";
import { planStudioAutoColorHints, type StudioAutoColorHintImageDataLike } from "../studio-auto-color-hints";
import { buildStudioAutoColorHintLayerPair } from "./studio-auto-color-layer-pair";
import { buildStudioAutoColorLayerPairCommit, studioAutoColorLayerPairUnsupportedReason, type StudioAutoColorPairImage } from "./studio-auto-color-layer-pair-commit";

function fixture() {
  const width = 7, height = 3;
  const image: StudioAutoColorHintImageDataLike = { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) };
  for (let y = 0; y < height; y += 1) for (const [x, value] of [[2, 128], [3, 0], [4, 128]] as const) {
    image.data.set([value, value, value, 255], (y * width + x) * 4);
  }
  image.data.set([0, 0, 0, 0], 0);
  const plan = planStudioAutoColorHints({ image, seeds: [
    { id: "red", x: 1, y: 1, color: [255, 0, 0, 255] },
    { id: "blue", x: 5, y: 1, color: [0, 0, 255, 255] },
  ] });
  return { image, plan };
}
const pixel = (image: StudioAutoColorHintImageDataLike, x: number, y = 1) => Array.from(image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4));

describe("로컬 채색의 선화·밑색 출력", () => {
  it("같은 계획의 두 독립 버퍼, 흰 바탕/기존 투명도, 안티앨리어싱 선을 보존한다", () => {
    const { image, plan } = fixture();
    const before = image.data.slice();
    const { base, line } = buildStudioAutoColorHintLayerPair(plan, image);
    expect(pixel(line, 1)).toEqual([255, 255, 255, 0]);
    expect(pixel(line, 2)).toEqual([0, 0, 0, 127]);
    expect(pixel(line, 3)).toEqual([0, 0, 0, 255]);
    expect(pixel(line, 0, 0)[3]).toBe(0);
    expect(pixel(base, 1)).toEqual([255, 0, 0, 255]);
    expect(pixel(base, 5)).toEqual([0, 0, 255, 255]);
    expect(pixel(base, 3)).toEqual([255, 0, 0, 255]);
    expect(pixel(base, 4)).toEqual([0, 0, 255, 255]);
    expect(image.data).toEqual(before);
    expect(base.data).not.toBe(line.data);
  });
  it("미채색 반투명 원본의 알파를 두 번 더해 진하게 만들지 않는다", () => {
    const { image } = fixture();
    image.data.set([200, 200, 200, 128], (image.width + 5) * 4);
    image.data.set([0, 0, 0, 128], (image.width + 6) * 4);
    const plan = planStudioAutoColorHints({ image, seeds: [{ id: "red", x: 1, y: 1, color: [255, 0, 0, 255] }] });
    const { base, line } = buildStudioAutoColorHintLayerPair(plan, image);
    const a = pixel(base, 5)[3]! / 255, b = pixel(line, 5)[3]! / 255;
    expect(Math.abs((b + a * (1 - b)) * 255 - 128)).toBeLessThanOrEqual(1);
    const edgeBase = pixel(base, 6)[3]! / 255, edgeLine = pixel(line, 6)[3]! / 255;
    expect(Math.abs((edgeLine + edgeBase * (1 - edgeLine)) * 255 - 128)).toBeLessThanOrEqual(1);
  });
  it("불일치와 차단 계획은 픽셀 적용 전에 거절한다", () => {
    const { image, plan } = fixture();
    expect(() => buildStudioAutoColorHintLayerPair(plan, { ...image, width: 8 })).toThrow();
    expect(() => buildStudioAutoColorHintLayerPair({ ...plan, status: "blocked" }, image)).toThrow();
  });
});

const output = { baseDataUrl: "data:image/png;base64,YmFzZQ==", lineDataUrl: "data:image/png;base64,bGluZQ==", width: 7, height: 3 };
function source(): StudioAutoColorPairImage {
  return { id: "source", type: "image", src: "original.png", x: 10, y: 20, width: 140, height: 60, rotation: 23,
    flipped: true, flippedY: true, skewX: 4, skewY: -2, opacity: 1, groupId: "g", frameClipId: "f", noClip: false, name: "원고" };
}
describe("두 레이어 단일 문서 교체 계획", () => {
  it("원본을 숨겨 보존하고 변형·프레임·역할을 복제해 한 배열로 만든다", () => {
    const original = source();
    const ids = ["base", "line"];
    const result = buildStudioAutoColorLayerPairCommit({ elements: [original], source: original, output, makeId: () => ids.shift()! })!;
    expect(result.elements.map(element => element.id)).toEqual(["source", "base", "line"]);
    expect(result.elements[0]).toEqual({ ...original, hidden: true });
    expect(original.hidden).toBeUndefined();
    expect(result.elements[1]).toMatchObject({ x: 10, y: 20, width: 140, height: 60, rotation: 23,
      flipped: true, flippedY: true, skewX: 4, skewY: -2, frameClipId: "f", groupId: "g", opacity: 1, layerRole: "color" });
    expect(result.elements[2]).toMatchObject({ layerRole: "lineart", fillReference: true });
    expect(result.selectedId).toBe("base");
  });
  it.each([
    { opacity: 0.5 }, { maskSrc: "mask.png" }, { filterMaskSrc: "filter.png" }, { clipBelow: true },
    { blendMode: "multiply" }, { cornerRadius: 8 }, { isAnimatedGif: true },
  ])("재현 불가 상태를 조용히 버리지 않는다: %j", patch => {
    expect(studioAutoColorLayerPairUnsupportedReason({ ...source(), ...patch }, false)).toBeTruthy();
  });
  it("활성 필터, 위쪽 클리핑, 누락 PNG, 중복 ID를 거절한다", () => {
    const original = source();
    expect(studioAutoColorLayerPairUnsupportedReason(original, true)).toBeTruthy();
    const build = (changes: Partial<Parameters<typeof buildStudioAutoColorLayerPairCommit>[0]> = {}) =>
      buildStudioAutoColorLayerPairCommit({ elements: [original], source: original, output, makeId: () => "duplicate", ...changes });
    expect(build()).toBeNull();
    expect(build({ output: { ...output, lineDataUrl: "" } })).toBeNull();
    expect(build({ elements: [original, { ...source(), id: "upper", clipBelow: true }] })).toBeNull();
  });
});
