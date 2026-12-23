import { describe, expect, it } from "vitest";

import { studioDottedTip } from "../__fixtures__/studio-imported-tip.test-support";
import { averageStudioGray } from "./studio-brush-grain-tile-fit";
import { encodeStudioBrushTip } from "./studio-brush-tip-picture-encoder";
import {
  buildStudioBrushTipAlphaMap,
  decodeStudioBrushTipAlphaMapBase64,
  encodeStudioBrushTipAlphaMapBase64,
  normalizeStudioBrushTipSettings,
  sampleStudioBrushTipAlphaMap,
  studioBrushTipSettingsEqual,
  type StudioBrushTipAlphaMap,
  type StudioBrushTipSettings,
} from "./studio-brush-tip-stamp";

const source = studioDottedTip(512);
const tipOf = (parts: StudioBrushTipSettings) => normalizeStudioBrushTipSettings({ shape: "round", softness: 0, ...parts });

/** 지름 256px 도장으로 그렸을 때 원본과 다른 양의 평균(0..1). */
function errorAt256(map: StudioBrushTipAlphaMap): number {
  const truth = averageStudioGray(source, 512, 512, 256, 256);
  let sum = 0;
  for (let index = 0; index < truth.length; index += 1) {
    const x = (index % 256 + 0.5) / 256 * map.size - 0.5, y = (Math.floor(index / 256) + 0.5) / 256 * map.size - 0.5;
    sum += Math.abs(sampleStudioBrushTipAlphaMap(map, x, y) - truth[index]! / 255);
  }
  return sum / truth.length;
}

describe("가져온 촉의 큰 그림", () => {
  it("256칸까지 담아, 64칸으로 줄인 촉보다 원본에 훨씬 가깝다", () => {
    const large = buildStudioBrushTipAlphaMap(tipOf(encodeStudioBrushTip(source, 512)));
    const small = buildStudioBrushTipAlphaMap(tipOf({
      alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(Uint8Array.from(averageStudioGray(source, 512, 512, 64, 64), Math.round)), alphaMapSize: 64,
    }));
    expect([large.size, small.size]).toEqual([256, 64]);
    expect(errorAt256(large)).toBeLessThan(errorAt256(small) / 3);
  });

  it("촉이 닿지 않은 곳에는 아무것도 남기지 않는다", () => {
    const { size, alphas } = buildStudioBrushTipAlphaMap(tipOf(encodeStudioBrushTip(source, 512)));
    const blocks = averageStudioGray(source, 512, 512, size / 8, size / 8);
    const left = Array.from(alphas).filter((_, index) => blocks[(index % size >> 3) + (Math.floor(index / size) >> 3) * (size / 8)] === 0);
    expect(left.length).toBeGreaterThan(5_000);
    expect(Math.max(...left)).toBe(0);
  });

  it("원본이 256칸보다 작으면 원본의 칸 수를 지킨다", () => {
    expect(encodeStudioBrushTip(studioDottedTip(150), 150)).toMatchObject({ alphaMapSize: 32, alphaPicture: { size: 150 } });
  });

  it("64칸까지는 칸마다 그대로 적는다", () => {
    const alpha = studioDottedTip(64), encoded = encodeStudioBrushTip(alpha, 64);
    expect(encoded).toEqual({ alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(alpha), alphaMapSize: 64 });
  });

  it("이 형식을 모르는 편집기가 읽을 32칸 그림을 함께 적는다", () => {
    const { alphaMapBase64, alphaMapSize } = encodeStudioBrushTip(source, 512);
    expect(alphaMapSize).toBe(32);
    expect(decodeStudioBrushTipAlphaMapBase64(alphaMapBase64)).toEqual(Uint8Array.from(averageStudioGray(source, 512, 512, 32, 32), Math.round));
  });

  it("촉이 둘이면 두 그림이 함께 들어갈 만큼 작게 적는다", () => {
    const characters = ({ alphaMapBase64, alphaPicture }: ReturnType<typeof encodeStudioBrushTip>) => alphaMapBase64.length + (alphaPicture?.data.length ?? 0);
    expect(characters(encodeStudioBrushTip(source, 512))).toBeLessThanOrEqual(6_808);
    for (const size of [40, 64, 512]) expect(characters(encodeStudioBrushTip(studioDottedTip(size), size, { paired: true }))).toBeLessThanOrEqual(4_096);
  });

  it("그림이 망가졌으면 작은 그림으로 그리고, 촉을 지우면 큰 그림도 사라진다", () => {
    const encoded = encodeStudioBrushTip(source, 512);
    for (const alphaPicture of [
      { size: 256, data: "글자가 아님" }, { size: 512, data: encoded.alphaPicture!.data }, { size: 256, data: "AAAA".repeat(2_000) }, "그림",
    ]) {
      const tip = tipOf({ ...encoded, alphaPicture: alphaPicture as StudioBrushTipSettings["alphaPicture"] });
      expect(tip).not.toHaveProperty("alphaPicture");
      expect(buildStudioBrushTipAlphaMap(tip).size).toBe(32);
    }
    expect(tipOf({ ...encoded, alphaMapBase64: null })).not.toHaveProperty("alphaPicture");
  });

  it("작은 그림이 같아도 큰 그림이 다르면 다른 촉이다", () => {
    const encoded = encodeStudioBrushTip(source, 512), other = encodeStudioBrushTip(source.toReversed(), 512);
    const first = tipOf(encoded), second = tipOf({ ...encoded, alphaPicture: other.alphaPicture });
    expect(studioBrushTipSettingsEqual(first, second)).toBe(false);
    expect(buildStudioBrushTipAlphaMap(first).revision).not.toBe(buildStudioBrushTipAlphaMap(second).revision);
    expect(buildStudioBrushTipAlphaMap({ ...first })).toBe(buildStudioBrushTipAlphaMap({ ...first }));
  });

  it("가장자리를 풀면 큰 그림에서도 같은 너비로 번진다", () => {
    const alpha = Uint8Array.from({ length: 512 * 512 }, (_, index) => (index % 512 < 256 ? 255 : 0));
    const spread = (parts: StudioBrushTipSettings) => {
      const { size, alphas } = buildStudioBrushTipAlphaMap(tipOf({ ...parts, softness: 1 })), row = alphas.subarray(size * (size / 2), size * (size / 2 + 1));
      return row.filter((value) => value > 0.02 && value < 0.98).length / size;
    };
    const small = spread({ alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(Uint8Array.from(averageStudioGray(alpha, 512, 512, 64, 64), Math.round)), alphaMapSize: 64 });
    expect(spread(encodeStudioBrushTip(alpha, 512)) / small).toBeCloseTo(1, 0);
  });
});
