import { describe, expect, it } from "vitest";

import { CUT_PSD_FOLDERS, type CutRgbaBuffer } from "./cut-production-types";
import {
  CUT_DAY_PHASE_IDS,
  CUT_DAY_PHASE_LABELS,
  CUT_SEASON_IDS,
  CUT_SEASON_LABELS,
  generateSeasonEnvironmentLayers,
} from "./cut-season-environment-engine";

function meanRgb(buf: CutRgbaBuffer, yStart = 0, yEnd = buf.height): { r: number; g: number; b: number } {
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (let y = yStart; y < yEnd; y += 1) {
    for (let x = 0; x < buf.width; x += 1) {
      const idx = (y * buf.width + x) * 4;
      r += buf.data[idx]!;
      g += buf.data[idx + 1]!;
      b += buf.data[idx + 2]!;
      count += 1;
    }
  }
  return count > 0 ? { r: r / count, g: g / count, b: b / count } : { r: 0, g: 0, b: 0 };
}

function countFxPixels(buf: CutRgbaBuffer): number {
  let count = 0;
  for (let i = 3; i < buf.data.length; i += 4) if (buf.data[i]! > 0) count += 1;
  return count;
}

describe("cut-season-environment-engine", () => {
  it("계절 4종과 시간대 4종 라벨이 모두 정의되어 있다", () => {
    expect(CUT_SEASON_IDS).toEqual(["spring-blossom", "summer-foliage", "autumn-maple", "winter-snow"]);
    expect(CUT_DAY_PHASE_IDS).toEqual(["dawn", "noon", "dusk", "night"]);
    for (const season of CUT_SEASON_IDS) expect(CUT_SEASON_LABELS[season].length).toBeGreaterThan(0);
    for (const day of CUT_DAY_PHASE_IDS) expect(CUT_DAY_PHASE_LABELS[day].length).toBeGreaterThan(0);
  });

  it("계절·시간대 배경과 투명 오버레이 대기 레이어를 로컬 출처와 결정적 버퍼로 만든다", () => {
    const springNoon = generateSeasonEnvironmentLayers({
      width: 160, height: 120, season: "spring-blossom", dayPhase: "noon", baseThemeNameKo: "학교 언덕길", seed: 77,
    });
    const springRepeat = generateSeasonEnvironmentLayers({
      width: 160, height: 120, season: "spring-blossom", dayPhase: "noon", baseThemeNameKo: "학교 언덕길", seed: 77,
    });
    expect(springNoon.backdropLayer.role).toBe("background");
    expect(springNoon.backdropLayer.folder).toBe(CUT_PSD_FOLDERS.backgroundCrowd);
    expect(springNoon.backdropLayer.source.isServerAi).toBe(false);
    expect(springNoon.backdropLayer.aiProvenance).toBeUndefined();
    expect(springNoon.backdropLayer.name).toContain("학교 언덕길");
    expect(springNoon.weatherFxLayer.role).toBe("foreground-fx");
    expect(springNoon.weatherFxLayer.folder).toBe(CUT_PSD_FOLDERS.foregroundFx);
    expect(springNoon.weatherFxLayer.blendMode).toBe("screen");
    expect(springNoon.weatherFxLayer.source.isServerAi).toBe(false);
    expect(springNoon.weatherFxLayer.aiProvenance).toBeUndefined();
    expect(springNoon.backdropLayer.rgba.data).toEqual(springRepeat.backdropLayer.rgba.data);
    expect(springNoon.weatherFxLayer.rgba.data).toEqual(springRepeat.weatherFxLayer.rgba.data);
    expect(springNoon.linkedMood).toBe("neutral-day");
    const fxPixels = countFxPixels(springNoon.weatherFxLayer.rgba);
    expect(fxPixels).toBeGreaterThan(0);
    expect(fxPixels).toBeLessThan(160 * 120);
  });

  it("16개 조합이 모두 유효한 조명 무드·대기 효과를 만들고 계절·시간대 색감이 구분된다", () => {
    const moodByDay = { dawn: "soft-romance", noon: "neutral-day", dusk: "warm-sunset", night: "cool-night" } as const;
    for (const season of CUT_SEASON_IDS) {
      for (const day of CUT_DAY_PHASE_IDS) {
        const res = generateSeasonEnvironmentLayers({ width: 96, height: 72, season, dayPhase: day, seed: 12 });
        expect(res.linkedMood).toBe(moodByDay[day]);
        expect(countFxPixels(res.weatherFxLayer.rgba)).toBeGreaterThan(0);
      }
    }
    const autumnDusk = generateSeasonEnvironmentLayers({ width: 120, height: 90, season: "autumn-maple", dayPhase: "dusk", seed: 12 });
    const winterNight = generateSeasonEnvironmentLayers({ width: 120, height: 90, season: "winter-snow", dayPhase: "night", seed: 12 });
    const autumnSky = meanRgb(autumnDusk.backdropLayer.rgba, 0, 50);
    const winterSky = meanRgb(winterNight.backdropLayer.rgba, 0, 50);
    expect(autumnSky.r).toBeGreaterThan(winterSky.r + 30);
    expect(winterSky.b).toBeGreaterThan(winterSky.r);
    expect(() =>
      generateSeasonEnvironmentLayers({ width: -1, height: 80, season: "summer-foliage", dayPhase: "noon" }),
    ).toThrow(RangeError);
  });
});
