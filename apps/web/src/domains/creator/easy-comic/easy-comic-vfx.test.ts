import { describe, expect, it } from "vitest";

import {
  EASY_COMIC_VFX_PRESETS,
  buildPanelVfxSvgMarkup,
  clampVfxIntensity,
  getEasyComicVfxPreset,
  type EasyComicVfxId,
} from "./easy-comic-vfx";

describe("쉬운 웹툰 제작실 실시간 장면 효과(VFX) 엔진", () => {
  it("6종 VFX 프리셋 메타데이터와 기본 강도를 완비한다", () => {
    expect(EASY_COMIC_VFX_PRESETS).toHaveLength(6);
    const ids = EASY_COMIC_VFX_PRESETS.map((item) => item.id);
    expect(ids).toEqual([
      "none",
      "sakura-petals",
      "rain-streaks",
      "golden-bokeh",
      "noir-halftone",
      "action-speedlines",
    ]);

    for (const preset of EASY_COMIC_VFX_PRESETS) {
      expect(preset.labelKo.length).toBeGreaterThan(1);
      expect(preset.labelEn.length).toBeGreaterThan(1);
      expect(preset.badgeKo.length).toBeGreaterThan(1);
      expect(preset.accentHint.length).toBeGreaterThan(4);
      expect(preset.defaultIntensity).toBeGreaterThanOrEqual(0);
      expect(preset.defaultIntensity).toBeLessThanOrEqual(100);
    }

    expect(getEasyComicVfxPreset("sakura-petals").labelKo).toBe("벚꽃 흩날림");
    expect(getEasyComicVfxPreset(undefined).id).toBe("none");
  });

  it("강도 0 또는 none 일 때는 빈 문자열을 반환하고 그 외에는 결정론적 SVG 마크업을 생성한다", () => {
    expect(buildPanelVfxSvgMarkup("none", 75, 420, 330)).toBe("");
    expect(buildPanelVfxSvgMarkup("sakura-petals", 0, 420, 330)).toBe("");
    expect(clampVfxIntensity(180)).toBe(100);
    expect(clampVfxIntensity(-20)).toBe(0);
    expect(clampVfxIntensity(Number.NaN)).toBe(0);

    const activeIds: readonly EasyComicVfxId[] = [
      "sakura-petals",
      "rain-streaks",
      "golden-bokeh",
      "noir-halftone",
      "action-speedlines",
    ];
    for (const id of activeIds) {
      const first = buildPanelVfxSvgMarkup(id, 70, 420, 330, `panel-1`);
      const repeat = buildPanelVfxSvgMarkup(id, 70, 420, 330, `panel-1`);
      expect(first).toBe(repeat);
      expect(first).toContain(`data-vfx-id="${id}"`);
      expect(first).toContain(`data-vfx-intensity="70"`);
      expect(first).not.toContain("backdrop-blur");
      expect(first).not.toContain("backdrop-filter");
    }
  });

  it("각 효과별로 기대하는 SVG 시각 요소를 포함하고 강도에 따라 밀도가 달라진다", () => {
    const sakuraLow = buildPanelVfxSvgMarkup("sakura-petals", 20, 420, 330);
    const sakuraHigh = buildPanelVfxSvgMarkup("sakura-petals", 95, 420, 330);
    expect(sakuraHigh.length).toBeGreaterThan(sakuraLow.length);
    expect(sakuraHigh).toContain("feGaussianBlur");

    const rain = buildPanelVfxSvgMarkup("rain-streaks", 75, 420, 330);
    expect(rain).toContain("<line ");
    expect(rain).toContain("rain-mist");

    const bokeh = buildPanelVfxSvgMarkup("golden-bokeh", 70, 420, 330);
    expect(bokeh).toContain("bokeh-rim");
    expect(bokeh).toContain("bokeh-disc");

    const noir = buildPanelVfxSvgMarkup("noir-halftone", 80, 420, 330);
    expect(noir).toContain("<circle ");
    expect(noir).toContain("noir-vignette");

    const speed = buildPanelVfxSvgMarkup("action-speedlines", 85, 420, 330);
    expect(speed).toContain("<polygon ");
    expect(speed).toContain("speed-focus");
  });
});
