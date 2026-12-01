// @vitest-environment jsdom
/**
 * 시작·끝 테이퍼 길이 연동(Procreate Brush Studio › Taper › Link Tip Sizes) 시험: 끄면 움직인 쪽만, 켜면 두 길이를 같은 값으로
 * 바꾸고, 켜는 순간에는 값을 바꾸지 않는다.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { studioBrushDynamicsPresetSettings, type NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsTaper } from "./studio-brush-dynamics-editor";
import { STUDIO_BRUSH_TAPER_I18N_EN, STUDIO_BRUSH_TAPER_I18N_KO } from "./studio-brush-taper-i18n";
import { StudioBrushTaperLengthControls } from "./StudioBrushTaperLengthControls";

afterEach(cleanup);

function setup() {
  const settings = updateStudioBrushDynamicsTaper(studioBrushDynamicsPresetSettings("ink-particle"), {
    enabled: true,
    startLength: 0.1,
    endLength: 0.3,
  });
  const onSettingsChange = vi.fn<(next: NormalizedStudioBrushDynamicsSettings) => void>();
  render(<StudioBrushTaperLengthControls settings={settings} onSettingsChange={onSettingsChange} />);
  return { onSettingsChange };
}

describe("StudioBrushTaperLengthControls", () => {
  it("연동을 끄면 움직인 쪽 길이만 바뀐다", () => {
    const { onSettingsChange } = setup();
    fireEvent.change(screen.getByLabelText("시작 테이퍼 길이"), { target: { value: "0.2" } });
    const next = onSettingsChange.mock.calls.at(-1)![0];
    expect(next.taper.startLength).toBeCloseTo(0.2, 6);
    expect(next.taper.endLength).toBeCloseTo(0.3, 6);
  });

  it("연동을 켜면 켜는 순간은 그대로이고, 어느 쪽을 움직여도 두 길이가 같은 값이 된다", () => {
    const { onSettingsChange } = setup();
    const toggle = screen.getByRole("switch", { name: /시작·끝 길이 연동/ });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(onSettingsChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("끝 테이퍼 길이"), { target: { value: "0.25" } });
    const fromEnd = onSettingsChange.mock.calls.at(-1)![0];
    expect(fromEnd.taper.startLength).toBeCloseTo(0.25, 6);
    expect(fromEnd.taper.endLength).toBeCloseTo(0.25, 6);
    fireEvent.change(screen.getByLabelText("시작 테이퍼 길이"), { target: { value: "0.05" } });
    const fromStart = onSettingsChange.mock.calls.at(-1)![0];
    expect(fromStart.taper.startLength).toBeCloseTo(0.05, 6);
    expect(fromStart.taper.endLength).toBeCloseTo(0.05, 6);
  });

  it("연동 문구는 한국어·영어 키가 같다", () => {
    expect(Object.keys(STUDIO_BRUSH_TAPER_I18N_EN)).toEqual(Object.keys(STUDIO_BRUSH_TAPER_I18N_KO));
    expect(STUDIO_BRUSH_TAPER_I18N_KO["studio.brushTaper.linkLengths"]).toBe("시작·끝 길이 연동");
  });
});
