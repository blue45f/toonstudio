import { describe, expect, it } from "vitest";

import {
  STUDIO_BRUSH_COLOR_JITTER_I18N_EN,
  STUDIO_BRUSH_COLOR_JITTER_I18N_KO,
} from "./studio-brush-color-jitter-i18n";
import {
  normalizeStudioBrushColorDynamicsSettings,
  resolveNormalizedStudioBrushDabColor,
  studioBrushColorDynamicsIsActive,
  studioBrushValueJitterFromLightnessDarkness,
  studioBrushValueJitterLightnessDarkness,
} from "./studio-brush-material-dynamics";

/** #rrggbb 의 HSV 명도(0~1). */
function valueOf(hex: string): number {
  return Math.max(Number.parseInt(hex.slice(1, 3), 16), Number.parseInt(hex.slice(3, 5), 16), Number.parseInt(hex.slice(5, 7), 16)) / 255;
}

const BASE = "#806040"; // 명도 0.502
const dabValues = (settings: ReturnType<typeof normalizeStudioBrushColorDynamicsSettings>): number[] =>
  Array.from({ length: 400 }, (_, dab) => valueOf(resolveNormalizedStudioBrushDabColor(BASE, dab, 0x5eed, settings)));

describe("명도 지터 밝게·어둡게 치우침(valueJitterBalance)", () => {
  it("0 이면 키를 빼 기존 정본 JSON 을 그대로 두고, 범위 밖·숫자가 아닌 값은 자르거나 버린다", () => {
    expect(normalizeStudioBrushColorDynamicsSettings({ valueJitter: 0.2 })).not.toHaveProperty("valueJitterBalance");
    expect(normalizeStudioBrushColorDynamicsSettings({ valueJitter: 0.2, valueJitterBalance: 0 })).not.toHaveProperty("valueJitterBalance");
    expect(normalizeStudioBrushColorDynamicsSettings({ valueJitterBalance: 3 }).valueJitterBalance).toBe(1);
    expect(normalizeStudioBrushColorDynamicsSettings({ valueJitterBalance: -0.5 }).valueJitterBalance).toBe(-0.5);
    expect(normalizeStudioBrushColorDynamicsSettings({ valueJitterBalance: "밝게" })).not.toHaveProperty("valueJitterBalance");
    const normalized = normalizeStudioBrushColorDynamicsSettings({ valueJitter: 0.3, valueJitterBalance: 0.4 });
    expect(normalizeStudioBrushColorDynamicsSettings(normalized)).toEqual(normalized);
  });

  it("명도 지터가 0 이면 치우침만으로는 색이 바뀌지 않는다(정지색 판정과 맞다)", () => {
    const settings = normalizeStudioBrushColorDynamicsSettings({ valueJitterBalance: 1 });
    expect(studioBrushColorDynamicsIsActive(settings)).toBe(false);
    for (let dab = 0; dab < 20; dab += 1) expect(resolveNormalizedStudioBrushDabColor(BASE, dab, 7, settings)).toBe(BASE);
  });

  it("+1 은 밝게만, −1 은 어둡게만, 0 은 양쪽으로 같은 폭이고 범위는 명도 지터 × [b − 1, b + 1] 이다", () => {
    const base = valueOf(BASE);
    const lighter = dabValues(normalizeStudioBrushColorDynamicsSettings({ valueJitter: 0.2, valueJitterBalance: 1 }));
    const darker = dabValues(normalizeStudioBrushColorDynamicsSettings({ valueJitter: 0.2, valueJitterBalance: -1 }));
    const both = dabValues(normalizeStudioBrushColorDynamicsSettings({ valueJitter: 0.2 }));
    for (const value of lighter) expect(value).toBeGreaterThanOrEqual(base - 1 / 255);
    for (const value of darker) expect(value).toBeLessThanOrEqual(base + 1 / 255);
    expect(Math.max(...lighter)).toBeGreaterThan(base + 0.35);
    expect(Math.min(...darker)).toBeLessThan(base - 0.35);
    expect(Math.max(...both)).toBeGreaterThan(base + 0.15);
    expect(Math.min(...both)).toBeLessThan(base - 0.15);
    expect(Math.max(...both)).toBeLessThanOrEqual(base + 0.2 + 1 / 255);
    // 같은 시드 표본을 쓰므로 밝게만 = 양쪽 + 명도 지터(0.2) 만큼 민 값이다(위쪽 잘림 전).
    for (let dab = 0; dab < 400; dab += 1) {
      if (both[dab]! + 0.2 < 0.99) expect(lighter[dab]!).toBeCloseTo(both[dab]! + 0.2, 1);
    }
  });

  it("밝게·어둡게 범위와 (명도 지터, 치우침)은 서로 바꿔도 같다", () => {
    for (const [lightness, darkness] of [[0, 0], [0.2, 0.2], [0.4, 0], [0, 0.6], [0.3, 0.1], [1, 1]] as const) {
      const fields = studioBrushValueJitterFromLightnessDarkness(lightness, darkness);
      const back = studioBrushValueJitterLightnessDarkness(fields);
      expect(back.lightness).toBeCloseTo(lightness, 12);
      expect(back.darkness).toBeCloseTo(darkness, 12);
    }
    expect(studioBrushValueJitterFromLightnessDarkness(0, 0)).toEqual({ valueJitter: 0, valueJitterBalance: 0 });
    expect(studioBrushValueJitterFromLightnessDarkness(5, Number.NaN)).toEqual({ valueJitter: 0.5, valueJitterBalance: 1 });
    // 예전 명도 지터만 있는 설정은 밝게·어둡게가 같은 값으로 보인다.
    expect(studioBrushValueJitterLightnessDarkness({ valueJitter: 0.25 })).toEqual({ lightness: 0.25, darkness: 0.25 });
  });

  it("문구는 ko·en 에 같은 키로 등록된다", () => {
    expect(Object.keys(STUDIO_BRUSH_COLOR_JITTER_I18N_EN).sort()).toEqual(Object.keys(STUDIO_BRUSH_COLOR_JITTER_I18N_KO).sort());
    for (const text of [...Object.values(STUDIO_BRUSH_COLOR_JITTER_I18N_KO), ...Object.values(STUDIO_BRUSH_COLOR_JITTER_I18N_EN)]) {
      expect(text.trim()).not.toBe("");
    }
  });
});
