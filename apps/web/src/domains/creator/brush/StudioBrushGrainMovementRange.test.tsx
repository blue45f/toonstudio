// @vitest-environment jsdom
/**
 * 그레인 움직임 슬라이더 시험: 값이 grain.movement 로 들어가고, 양 끝에 질감 고정·굴리기 이름이 붙는다.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { studioBrushDynamicsPresetSettings, type NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsGrain } from "./studio-brush-dynamics-editor";
import {
  STUDIO_BRUSH_GRAIN_MOVEMENT_I18N_EN,
  STUDIO_BRUSH_GRAIN_MOVEMENT_I18N_KO,
} from "./studio-brush-grain-movement-i18n";
import { StudioBrushGrainMovementRange } from "./StudioBrushGrainMovementRange";

afterEach(cleanup);

function setup(movement?: number) {
  const base = updateStudioBrushDynamicsGrain(studioBrushDynamicsPresetSettings("ink-particle"), {
    amount: 0.6,
    ...(movement === undefined ? {} : { movement }),
  });
  const onSettingsChange = vi.fn<(next: NormalizedStudioBrushDynamicsSettings) => void>();
  render(<StudioBrushGrainMovementRange settings={base} onSettingsChange={onSettingsChange} />);
  return { onSettingsChange };
}

describe("StudioBrushGrainMovementRange", () => {
  it("슬라이더를 움직이면 grain.movement 가 바뀐다", () => {
    const { onSettingsChange } = setup();
    expect(screen.getByText("0% · 질감 고정")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("그레인 움직임"), { target: { value: "0.4" } });
    const next = onSettingsChange.mock.calls.at(-1)![0];
    expect(next.grain.movement).toBeCloseTo(0.4, 6);
    expect(next.grain.amount).toBeCloseTo(0.6, 6);
  });

  it("100% 에는 굴리기 이름이 붙는다", () => {
    setup(1);
    expect(screen.getByText("100% · 굴리기")).toBeTruthy();
  });

  it("문구는 한국어·영어 키가 같다", () => {
    expect(Object.keys(STUDIO_BRUSH_GRAIN_MOVEMENT_I18N_EN)).toEqual(Object.keys(STUDIO_BRUSH_GRAIN_MOVEMENT_I18N_KO));
  });
});
