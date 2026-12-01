// @vitest-environment jsdom
/**
 * 입력 필터 슬라이더 시험: 모션 필터링이 켜져야 표현 되살리기가 보이고, 값이 동역학 설정으로 들어간다.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { studioBrushDynamicsPresetSettings, type NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import { STUDIO_BRUSH_MOTION_FILTER_I18N_EN, STUDIO_BRUSH_MOTION_FILTER_I18N_KO } from "./studio-brush-motion-filter-i18n";
import { StudioBrushStrokeInputFilterControls } from "./StudioBrushStrokeInputFilterControls";

afterEach(cleanup);

describe("StudioBrushStrokeInputFilterControls", () => {
  it("모션 필터링을 켜면 표현 되살리기 슬라이더가 생기고 값이 설정으로 들어간다", () => {
    const onSettingsChange = vi.fn<(next: NormalizedStudioBrushDynamicsSettings) => void>();
    const { rerender } = render(
      <StudioBrushStrokeInputFilterControls
        settings={studioBrushDynamicsPresetSettings("ink-particle")}
        onSettingsChange={onSettingsChange}
      />,
    );
    expect(screen.queryByLabelText("표현 되살리기")).toBeNull();
    fireEvent.change(screen.getByLabelText("모션 필터링"), { target: { value: "0.6" } });
    const next = onSettingsChange.mock.calls.at(-1)![0];
    expect(next.motionFilter).toBeCloseTo(0.6, 6);
    rerender(<StudioBrushStrokeInputFilterControls settings={next} onSettingsChange={onSettingsChange} />);
    fireEvent.change(screen.getByLabelText("표현 되살리기"), { target: { value: "0.3" } });
    const expressed = onSettingsChange.mock.calls.at(-1)![0];
    expect(expressed.motionFilter).toBeCloseTo(0.6, 6);
    expect(expressed.motionFilterExpression).toBeCloseTo(0.3, 6);
  });

  it("문구는 한국어·영어 키가 같다", () => {
    expect(Object.keys(STUDIO_BRUSH_MOTION_FILTER_I18N_EN)).toEqual(Object.keys(STUDIO_BRUSH_MOTION_FILTER_I18N_KO));
  });
});
