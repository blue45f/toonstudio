import { describe, expect, it } from "vitest";
import type { ImageEl } from "../studio-element-model";
import { planStudioAutoColorHints, type StudioAutoColorHintImageDataLike } from "../studio-auto-color-hints";
import { extractStudioAutoColorHintImageSeeds } from "./studio-auto-color-hint-image-seeds";

function raster(width = 3, height = 1, transparent = false): StudioAutoColorHintImageDataLike {
  return { width, height, data: new Uint8ClampedArray(width * height * 4).fill(transparent ? 0 : 255) };
}
function layer(id: string, patch: Partial<ImageEl> = {}): ImageEl {
  return { id, type: "image", src: id + ".png", x: 10, y: 20, width: 6, height: 2, rotation: 0, ...patch };
}
function setup() {
  const source = raster(), hint = raster(3, 1, true);
  hint.data.set([200, 40, 80, 255], 0);
  return { source, hint, sourceLayer: layer("source"), hintLayer: layer("hint"),
    plan: planStudioAutoColorHints({ image: source, seeds: [] }), role: "character" as const };
}
describe("투명 힌트 이미지의 정본 좌표와 영역 seed", () => {
  it.each([
    { patch: {}, x: 0 },
    { patch: { x: 12 }, x: 1 },
    { patch: { flipped: true }, x: 2 },
    { patch: { x: 12, rotation: 90 }, x: 0 },
  ])("페이지 배치 %j를 선화 픽셀에 맞추고 이미지 전체를 늘려 덮지 않는다", ({ patch, x }) => {
    const f = setup();
    const result = extractStudioAutoColorHintImageSeeds({ ...f, hintLayer: layer("hint", patch) });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ x, y: 0, color: [200, 40, 80, 255] });
  });
  it("source와 hint의 다른 자연 해상도를 표시 크기로 맞춘다", () => {
    const f = setup(), hint = raster(6, 2, true);
    hint.data.set([20, 80, 200, 255], (1 * 6 + 3) * 4);
    const result = extractStudioAutoColorHintImageSeeds({ ...f, hint });
    expect(result[0]).toMatchObject({ x: 1, y: 0, color: [20, 80, 200, 255] });
  });
  it("흰색 표시도 읽고 반투명 가장자리·선 위 표시·바깥 표시는 제외한다", () => {
    const f = setup();
    f.hint.data.set([255, 255, 255, 255], 0);
    f.hint.data.set([10, 20, 30, 249], 4);
    expect(extractStudioAutoColorHintImageSeeds(f)[0]?.color).toEqual([255, 255, 255, 255]);
    expect(extractStudioAutoColorHintImageSeeds({ ...f, hintLayer: layer("hint", { x: 50 }) })).toEqual([]);
    f.source.data.set([0, 0, 0, 255], 0);
    expect(extractStudioAutoColorHintImageSeeds({ ...f, plan: planStudioAutoColorHints({ image: f.source, seeds: [] }) })).toEqual([]);
  });
  it("불투명 바탕·같은 영역의 서로 다른 색·지원하지 않는 skew를 명시 거절한다", () => {
    const f = setup();
    expect(() => extractStudioAutoColorHintImageSeeds({ ...f, hint: raster() })).toThrow("투명 바탕");
    f.hint.data.set([20, 80, 200, 255], 8);
    expect(() => extractStudioAutoColorHintImageSeeds(f)).toThrow("캐릭터 영역");
    expect(() => extractStudioAutoColorHintImageSeeds({ ...f, hintLayer: layer("hint", { skewX: 1 }) })).toThrow("기울이기");
  });
});
