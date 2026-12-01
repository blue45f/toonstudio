// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { normalizeStudioBrushDynamicsSettings, studioBrushDynamicsPresetSettings } from "./studio-brush-dynamics";
import { STUDIO_BRUSH_INPUT_COLOR_I18N_EN, STUDIO_BRUSH_INPUT_COLOR_I18N_KO } from "./studio-brush-input-color-i18n";
import { StudioBrushInputColorSection } from "./StudioBrushInputColorSection";

import { registersInFlow } from "@/shared/language/tone-policy";

afterEach(cleanup);

describe("StudioBrushInputColorSection", () => {
  it("필압·기울기·펜 회전마다 색조·채도·밝기·보조색 슬라이더를 두고, 바꾼 값을 colorDynamics.inputColor 에 쓴다", () => {
    const settings = normalizeStudioBrushDynamicsSettings(studioBrushDynamicsPresetSettings("ink-particle"));
    const onSettingsChange = vi.fn();
    const view = render(<StudioBrushInputColorSection settings={settings} onSettingsChange={onSettingsChange} />);
    expect(screen.getAllByRole("slider")).toHaveLength(12);
    const pressureLightness = screen.getByLabelText("필압 → 밝기") as HTMLInputElement;
    expect([pressureLightness.min, pressureLightness.max, pressureLightness.value]).toEqual(["-1", "1", "0"]);
    expect((screen.getByLabelText("기울기 → 보조색") as HTMLInputElement).min).toBe("0");

    fireEvent.change(pressureLightness, { target: { value: "-1" } });
    const darker = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(darker.colorDynamics.inputColor).toEqual({ pressure: { lightness: -1 } });

    view.rerender(<StudioBrushInputColorSection settings={darker} onSettingsChange={onSettingsChange} />);
    fireEvent.change(screen.getByLabelText("펜 회전 → 색조"), { target: { value: "0.5" } });
    const both = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(both.colorDynamics.inputColor).toEqual({ pressure: { lightness: -1 }, twist: { hue: 0.5 } });

    view.rerender(<StudioBrushInputColorSection settings={both} onSettingsChange={onSettingsChange} />);
    fireEvent.change(screen.getByLabelText("필압 → 밝기"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("펜 회전 → 색조"), { target: { value: "0" } });
    expect(onSettingsChange.mock.calls.at(-1)?.[0].colorDynamics.inputColor).toEqual({ pressure: { lightness: -1 } });
    view.rerender(<StudioBrushInputColorSection settings={darker} onSettingsChange={onSettingsChange} />);
    fireEvent.change(screen.getByLabelText("필압 → 밝기"), { target: { value: "0" } });
    expect(onSettingsChange.mock.calls.at(-1)?.[0].colorDynamics).not.toHaveProperty("inputColor");
  });

  it("문구는 ko·en 에 같은 키로 등록되고, 한국어 문장은 해요체다(말투 정책)", () => {
    expect([...registersInFlow(Object.values(STUDIO_BRUSH_INPUT_COLOR_I18N_KO))]).toEqual(["polite"]);
    expect(Object.keys(STUDIO_BRUSH_INPUT_COLOR_I18N_EN).sort()).toEqual(Object.keys(STUDIO_BRUSH_INPUT_COLOR_I18N_KO).sort());
    for (const text of [...Object.values(STUDIO_BRUSH_INPUT_COLOR_I18N_KO), ...Object.values(STUDIO_BRUSH_INPUT_COLOR_I18N_EN)]) {
      expect(text.trim()).not.toBe("");
    }
  });
});
