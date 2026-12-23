import { describe, expect, it } from "vitest";

import { studioBrushTipRequestsFullTextureAuthority, studioBrushTipUsesAnalyticSoftFalloff } from "./studio-brush-antigrid-parity";
import { studioHardCenterTip } from "./studio-brush-hard-center-tip";
import { encodeStudioBrushTip } from "./studio-brush-tip-picture-encoder";
import { buildStudioBrushTipAlphaMap, normalizeStudioBrushTipSettings, studioBrushTipUsesSolidEllipse } from "./studio-brush-tip-stamp";

/** 가운데에서 오른쪽으로 `distance`(반지름=1)만큼 떨어진 칸의 진하기. */
function inkAt(hardness: number, distance: number): number {
  const { size, alphas } = buildStudioBrushTipAlphaMap(studioHardCenterTip(hardness)), row = size / 2;
  return alphas[row * size + Math.min(size - 1, Math.floor((distance + 1) / 2 * size))]!;
}

describe("경도로 정한 둥근 촉", () => {
  it("경도만큼 꽉 차고, 그 바깥은 가장자리까지 부드럽게 옅어진다", () => {
    for (const hardness of [0, 0.3, 0.5, 0.8]) {
      expect(inkAt(hardness, hardness * 0.95)).toBeGreaterThan(0.98);
      expect(inkAt(hardness, (1 + hardness) / 2)).toBeCloseTo(0.5, 1);
      expect(inkAt(hardness, 0.99)).toBeLessThan(0.02);
    }
    const profile = Array.from({ length: 100 }, (_, index) => inkAt(0.3, index / 100));
    expect(profile.every((value, index) => index === 0 || value <= profile[index - 1]!)).toBe(true);
  });

  it("경도 100%는 도형으로 그리는 원이고, 나머지는 도장마다 그림 한 장이다", () => {
    expect(studioBrushTipUsesSolidEllipse(studioHardCenterTip(1))).toBe(true);
    for (const hardness of [0, 0.5, 0.94]) {
      const tip = normalizeStudioBrushTipSettings(studioHardCenterTip(hardness));
      expect(studioBrushTipUsesSolidEllipse(tip)).toBe(false);
      expect(studioBrushTipRequestsFullTextureAuthority(tip)).toBe(true);
      expect(studioBrushTipUsesAnalyticSoftFalloff(tip, true, undefined, true)).toBe(false);
    }
  });

  it("이 값을 모르는 편집기에서도 가장 가까운 둥근 촉이 나온다", () => {
    expect([1, 0.7, 0.3, 0].map((hardness) => studioHardCenterTip(hardness).shape)).toEqual(["round", "round", "soft", "soft"]);
  });

  it("다른 모양이나 직접 만든 촉에는 남지 않는다", () => {
    const tip = studioHardCenterTip(0.5);
    expect(normalizeStudioBrushTipSettings(tip)).toEqual(tip);
    expect(normalizeStudioBrushTipSettings({ ...tip, shape: "star" })).not.toHaveProperty("edge");
    expect(normalizeStudioBrushTipSettings({ ...tip, ...encodeStudioBrushTip(new Uint8Array(32 * 32).fill(9), 32) })).not.toHaveProperty("edge");
    expect(normalizeStudioBrushTipSettings({ shape: "round", softness: 0.5 })).not.toHaveProperty("edge");
  });
});
