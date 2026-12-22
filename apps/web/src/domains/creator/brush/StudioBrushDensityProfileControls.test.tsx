// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_BRUSH_DENSITY_PROFILE_I18N_EN,
  STUDIO_BRUSH_DENSITY_PROFILE_I18N_KO,
} from "./studio-brush-density-profile-i18n";
import {
  normalizeStudioBrushDynamicsSettings,
  studioBrushDynamicsPresetSettings,
  type NormalizedStudioBrushDynamicsSettings,
} from "./studio-brush-dynamics";
import { StudioBrushDensityProfileControls } from "./StudioBrushDensityProfileControls";
import { StudioBrushTaperAdvancedControls } from "./StudioBrushDynamicsControls";

afterEach(cleanup);

const preset = studioBrushDynamicsPresetSettings("ink-particle");
const DEFAULT_ON = {
  enabled: true, start: 1, middle: 0.6, end: 0.2, middlePosition: 0.5, endDistance: 20, jitter: 0,
};
const SLIDERS: ReadonlyArray<readonly [string, readonly string[], string]> = [
  ["시작 농도", ["0", "1", "0.01", "1"], "100%"],
  ["중간 농도", ["0", "1", "0.01", "0.6"], "60%"],
  ["끝 농도", ["0", "1", "0.01", "0.2"], "20%"],
  ["중간 지점", ["0.05", "0.95", "0.01", "0.5"], "50%"],
  ["끝 지점 거리", ["1", "200", "1", "20"], "20×"],
  ["농도 무작위", ["0", "1", "0.01", "0"], "0%"],
];

function show(settings: NormalizedStudioBrushDynamicsSettings) {
  const onSettingsChange = vi.fn<(next: NormalizedStudioBrushDynamicsSettings) => void>();
  const view = render(<StudioBrushDensityProfileControls settings={settings} onSettingsChange={onSettingsChange} />);
  return { view, last: () => onSettingsChange.mock.calls.at(-1)?.[0] };
}

const withProfile = (densityProfile: object, extra: { strokeFalloff?: number } = {}) =>
  normalizeStudioBrushDynamicsSettings({ ...preset, ...extra, densityProfile });
const toggle = () => screen.getByRole("switch", { name: /거리 농도 곡선/ });

describe("거리 농도 곡선 조절", () => {
  it("꺼져 있으면 스위치 하나만 보이고 숫자는 없다", () => {
    const { view } = show(preset);
    expect(screen.getAllByRole("switch")).toHaveLength(1);
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(screen.queryAllByRole("slider")).toHaveLength(0);
    expect(view.container.textContent).not.toMatch(/[%×]/);
  });

  it("처음 켜면 기본 곡선을 넣고, 여섯 막대가 그 값을 보여 준다", () => {
    const { last } = show(preset);
    fireEvent.click(toggle());
    expect(last()?.densityProfile).toEqual(DEFAULT_ON);
    cleanup();
    show(withProfile(DEFAULT_ON));
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    expect(screen.getAllByRole("slider")).toHaveLength(SLIDERS.length);
    for (const [label, expected, display] of SLIDERS) {
      const slider = screen.getByRole("slider", { name: label });
      expect(["min", "max", "step", "value"].map((name) => slider.getAttribute(name))).toEqual(expected);
      expect(slider.closest("label")?.textContent).toBe(`${label}${display}`);
    }
  });

  it("막대 하나를 움직이면 그 칸만 바뀐다", () => {
    const { last } = show(withProfile(DEFAULT_ON));
    const edits = [
      ["시작 농도", "0.9", { start: 0.9 }], ["중간 농도", "0.7", { middle: 0.7 }], ["끝 농도", "0.35", { end: 0.35 }],
      ["중간 지점", "0.25", { middlePosition: 0.25 }], ["끝 지점 거리", "64", { endDistance: 64 }], ["농도 무작위", "0.4", { jitter: 0.4 }],
    ] as const;
    for (const [label, value, changed] of edits) {
      fireEvent.change(screen.getByRole("slider", { name: label }), { target: { value } });
      expect(last()?.densityProfile).toEqual({ ...DEFAULT_ON, ...changed });
    }
  });

  it("값을 바꾼 뒤 끄면 값이 남고, 손대지 않고 끄면 설정에서 빠진다", () => {
    const tuned = show(withProfile({ ...DEFAULT_ON, end: 0.35 }));
    fireEvent.click(toggle());
    expect(tuned.last()?.densityProfile).toEqual({ ...DEFAULT_ON, enabled: false, end: 0.35 });
    cleanup();
    const untouched = show(withProfile(DEFAULT_ON));
    fireEvent.click(toggle());
    expect(untouched.last()).not.toHaveProperty("densityProfile");
  });

  it("획 진행 감쇠도 켜져 있을 때만 두 효과가 곱해진다고 알린다", () => {
    const note = STUDIO_BRUSH_DENSITY_PROFILE_I18N_KO["studio.brushDensityProfile.falloffNote"];
    show(withProfile(DEFAULT_ON));
    expect(screen.queryByText(note)).toBeNull();
    cleanup();
    show(withProfile(DEFAULT_ON, { strokeFalloff: 0.4 }));
    expect(screen.getByText(note)).toBeTruthy();
    cleanup();
    show(withProfile({ ...DEFAULT_ON, enabled: false, end: 0.35 }, { strokeFalloff: 0.4 }));
    expect(screen.queryByText(note)).toBeNull();
  });

  it("브러시 편집기의 테이퍼 세부 조정 안에 획 진행 감쇠와 함께 있다", () => {
    render(<StudioBrushTaperAdvancedControls settings={preset} onSettingsChange={vi.fn()} />);
    expect(screen.getByLabelText("획 진행 감쇠 (Fall Off)")).toBeTruthy();
    expect(toggle()).toBeTruthy();
  });

  it("한국어와 영어 문구의 키가 같고 빈 문구가 없다", () => {
    expect(Object.keys(STUDIO_BRUSH_DENSITY_PROFILE_I18N_EN)).toEqual(Object.keys(STUDIO_BRUSH_DENSITY_PROFILE_I18N_KO));
    for (const copy of [STUDIO_BRUSH_DENSITY_PROFILE_I18N_KO, STUDIO_BRUSH_DENSITY_PROFILE_I18N_EN]) {
      for (const sentence of Object.values(copy)) expect(sentence.trim()).not.toBe("");
    }
  });
});
