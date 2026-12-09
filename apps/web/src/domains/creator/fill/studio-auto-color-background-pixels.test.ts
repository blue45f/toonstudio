import { describe, expect, it } from "vitest";
import { planStudioAutoColorHints, type StudioAutoColorHintImageDataLike, type StudioAutoColorHintSeed } from "../studio-auto-color-hints";
import { buildStudioAutoColorHintLayerPair } from "./studio-auto-color-layer-pair";
import { planStudioAutoColorBackgroundRegions } from "./studio-auto-color-hint-image-seeds";

function fixture() {
  const width = 7, height = 3, data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y += 1) for (const [x, value] of [[2, 128], [3, 0], [4, 128]]) {
    if (x !== undefined && value !== undefined) data.set([value, value, value, 255], (y * width + x) * 4);
  }
  const source: StudioAutoColorHintImageDataLike = { width, height, data };
  const character: StudioAutoColorHintSeed = { id: "character", x: 1, y: 1, color: [220, 40, 60, 255] };
  const background: StudioAutoColorHintSeed = { id: "background", x: 5, y: 1, color: [30, 90, 210, 255] };
  return { source, character, background, plan: planStudioAutoColorHints({ image: source, seeds: [character] }) };
}
function pixel(image: StudioAutoColorHintImageDataLike, x: number, y = 1) {
  return Array.from(image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4));
}
describe("배경 힌트의 독립 PNG 출력", () => {
  it("캐릭터·배경 alpha가 겹치지 않고 같은 선화와 입력 버퍼를 보존한다", () => {
    const f = fixture(), before = f.source.data.slice();
    const plain = buildStudioAutoColorHintLayerPair(f.plan, f.source);
    const result = buildStudioAutoColorHintLayerPair(f.plan, f.source, [f.background]);
    if (!result.background) throw new Error("배경 출력 없음");
    expect(pixel(result.base, 1)).toEqual([220, 40, 60, 255]);
    expect(pixel(result.base, 5)[3]).toBe(0);
    expect(pixel(result.background, 1)).toEqual([0, 0, 0, 0]);
    expect(pixel(result.background, 5)).toEqual([30, 90, 210, 255]);
    expect(pixel(result.background, 4)).toEqual([30, 90, 210, 255]);
    expect(pixel(result.base, 4)[3]).toBe(0);
    expect(pixel(result.base, 3)).toEqual([220, 40, 60, 255]);
    expect(result.line.data).toEqual(plain.line.data);
    expect(result.base.data).not.toBe(result.background.data);
    expect(result.background.data).not.toBe(result.line.data);
    expect(f.source.data).toEqual(before);
    expect(result.jobCount).toBe(2);
  });
  it("없는·바깥·선 위·완전 투명 배경 표시는 기존 두 출력과 바이트가 같다", () => {
    const f = fixture(), expected = buildStudioAutoColorHintLayerPair(f.plan, f.source);
    for (const seeds of [[], [{ ...f.background, x: -1 }], [{ ...f.background, x: 3 }],
      [{ ...f.background, color: [30, 90, 210, 0] as const }]]) {
      const result = buildStudioAutoColorHintLayerPair(f.plan, f.source, seeds);
      expect(result.background).toBeUndefined();
      expect(result.base.data).toEqual(expected.base.data);
      expect(result.line.data).toEqual(expected.line.data);
    }
  });
  it("캐릭터가 없는 유효 배경 지시도 세 출력으로 만들고 미채색 원본 alpha를 보존한다", () => {
    const f = fixture();
    f.source.data.set([255, 255, 255, 128], (f.source.width + 1) * 4);
    const plan = planStudioAutoColorHints({ image: f.source, seeds: [] });
    const result = buildStudioAutoColorHintLayerPair(plan, f.source, [f.background]);
    expect(result.background).toBeDefined();
    const baseAlpha = (pixel(result.base, 1)[3] ?? 0) / 255, lineAlpha = (pixel(result.line, 1)[3] ?? 0) / 255;
    expect(Math.abs((lineAlpha + baseAlpha * (1 - lineAlpha)) * 255 - 128)).toBeLessThanOrEqual(1);
    expect(result.jobCount).toBe(1);
  });
  it("역할 겹침·동일 배경 영역의 다중색·차단 계획은 적용 전에 거절한다", () => {
    const f = fixture();
    expect(() => buildStudioAutoColorHintLayerPair(f.plan, f.source, [{ ...f.background, x: 1 }])).toThrow("캐릭터와 배경");
    expect(() => buildStudioAutoColorHintLayerPair(f.plan, f.source, [f.background, { ...f.background, id: "other", color: [0, 200, 0, 255] }])).toThrow("배경 영역");
    expect(() => buildStudioAutoColorHintLayerPair({ ...f.plan, status: "blocked" }, f.source, [f.background])).toThrow();
    expect(() => planStudioAutoColorBackgroundRegions(f.plan, [{ ...f.background, x: 1.5 }])).toThrow("좌표");
  });
  it("같은 영역의 같은 배경색은 하나의 연산으로 묶는다", () => {
    const f = fixture();
    expect(planStudioAutoColorBackgroundRegions(f.plan, [f.background, { ...f.background, id: "second", x: 6 }]).size).toBe(1);
    expect(buildStudioAutoColorHintLayerPair(f.plan, f.source, [f.background, { ...f.background, id: "second", x: 6 }]).jobCount).toBe(2);
  });
});
