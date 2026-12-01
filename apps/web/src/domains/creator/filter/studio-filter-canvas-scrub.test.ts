import { describe, expect, it } from "vitest";

import {
  studioFilterCanvasScrubDraft,
  studioFilterCanvasScrubReadout,
  studioFilterCanvasScrubTarget,
} from "./studio-filter-canvas-scrub";
import { STUDIO_FILTER_CANVAS_SCRUB_I18N_EN, STUDIO_FILTER_CANVAS_SCRUB_I18N_KO } from "./studio-filter-canvas-scrub-i18n";

describe("필터 캔버스 끌기 조절(Procreate Slide to adjust)", () => {
  it("가우시안 반지름은 구멍 너비만큼 끌면 범위 전체가 바뀌고 끝에서 멈춘다", () => {
    const start = { kind: "gaussian-blur", radius: 10 } as const;
    expect(studioFilterCanvasScrubDraft(start, 225, 40, 900)).toEqual({ kind: "gaussian-blur", radius: 20 });
    expect(studioFilterCanvasScrubDraft(start, -225, 0, 900)).toEqual({ kind: "gaussian-blur", radius: 1 });
    expect(studioFilterCanvasScrubDraft(start, 5000, 0, 900)).toEqual({ kind: "gaussian-blur", radius: 40 });
    expect(studioFilterCanvasScrubDraft(start, 10, 0, 0)).toBeNull();
  });

  it("모션 블러는 끈 방향이 각도, 끈 길이가 거리다", () => {
    const start = { kind: "motion-blur", distance: 10, angle: -45 } as const;
    expect(studioFilterCanvasScrubDraft(start, 300, 300, 900)).toEqual({ kind: "motion-blur", distance: 19, angle: 45 });
    expect(studioFilterCanvasScrubDraft(start, 0, -450, 900)).toEqual({ kind: "motion-blur", distance: 21, angle: -90 });
    // -180 과 180 은 같은 방향이라 180 으로 둔다.
    expect(studioFilterCanvasScrubDraft(start, -900, 0, 900)).toEqual({ kind: "motion-blur", distance: 40, angle: 180 });
  });

  it("필터 팩은 양에 가까운 슬라이더를 고르고 단계에 맞춰 반올림한다", () => {
    const vignette = { kind: "vignette", values: { darkness: 40, size: 60, roundness: 50, feather: 50 } } as const;
    expect(studioFilterCanvasScrubTarget(vignette)).toEqual({ label: "어둡기" });
    expect(studioFilterCanvasScrubDraft(vignette, 90, 0, 900)).toEqual({ ...vignette, values: { ...vignette.values, darkness: 50 } });
    const tiltShift = { kind: "tilt-shift-blur", values: { axis: 0, focusWidth: 20, feather: 30, maximumBlurRadius: 6, sampleCount: 16 } } as const;
    expect(studioFilterCanvasScrubTarget(tiltShift)).toEqual({ label: "최대 블러" });
    // 0.25~18px 를 0.25 단계로: 6 + 0.1 × 17.75 = 7.775 → 7.75
    expect(studioFilterCanvasScrubDraft(tiltShift, 90, 0, 900)).toEqual({ ...tiltShift, values: { ...tiltShift.values, maximumBlurRadius: 7.75 } });
    expect(studioFilterCanvasScrubReadout({ ...vignette, values: { ...vignette.values, darkness: 50 } })).toBe("어둡기 50%");
  });

  it("여러 값을 함께 고르는 보정은 끌기로 바꾸지 않는다", () => {
    expect(studioFilterCanvasScrubTarget({ kind: "hue-saturation-brightness", hue: 0, saturation: 0, brightness: 0 })).toBeNull();
    expect(studioFilterCanvasScrubTarget({ kind: "brightness-contrast", brightness: 0, contrast: 0 })).toBeNull();
    expect(studioFilterCanvasScrubDraft({ kind: "brightness-contrast", brightness: 0, contrast: 0 }, 100, 0, 900)).toBeNull();
    expect(studioFilterCanvasScrubTarget({ kind: "duotone", values: { shadow: "#000000", highlight: "#ffffff" } })).toBeNull();
  });

  it("문구는 한국어·영어 키가 같다", () => {
    expect(Object.keys(STUDIO_FILTER_CANVAS_SCRUB_I18N_EN).sort()).toEqual(Object.keys(STUDIO_FILTER_CANVAS_SCRUB_I18N_KO).sort());
  });
});
