// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { normalizeStudioBrushDynamicsSettings, studioBrushDynamicsPresetSettings } from "./studio-brush-dynamics";
import { STUDIO_BRUSH_SCATTER_COUNT_I18N_KO } from "./studio-brush-scatter-count-i18n";
import { StudioBrushScatterControls } from "./StudioBrushScatterControls";

import { registersInFlow } from "@/shared/language/tone-policy";

afterEach(cleanup);

describe("StudioBrushScatterControls · 옆·진행 방향 흩어짐", () => {
  it("두 슬라이더가 몫을 쓰고 100% 로 돌리면 키를 지우며, 한국어 문구는 해요체다", () => {
    const settings = normalizeStudioBrushDynamicsSettings(studioBrushDynamicsPresetSettings("ink-particle"));
    const onSettingsChange = vi.fn();
    const view = render(<StudioBrushScatterControls settings={settings} onSettingsChange={onSettingsChange} />);
    fireEvent.change(screen.getByLabelText("옆 방향 흩어짐"), { target: { value: "0.3" } });
    const lateral = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(lateral.scatterLateral).toBe(0.3);
    expect(lateral).not.toHaveProperty("scatterLinear");
    view.rerender(<StudioBrushScatterControls settings={lateral} onSettingsChange={onSettingsChange} />);
    fireEvent.change(screen.getByLabelText("진행 방향 흩어짐"), { target: { value: "0" } });
    expect(onSettingsChange.mock.calls.at(-1)?.[0]).toMatchObject({ scatterLateral: 0.3, scatterLinear: 0 });
    fireEvent.change(screen.getByLabelText("옆 방향 흩어짐"), { target: { value: "1" } });
    expect(onSettingsChange.mock.calls.at(-1)?.[0]).not.toHaveProperty("scatterLateral");
    expect([...registersInFlow(Object.values(STUDIO_BRUSH_SCATTER_COUNT_I18N_KO))]).toEqual(["polite"]);
  });
});

describe("StudioBrushScatterControls · 팁 뒤집기", () => {
  it("좌우·상하 뒤집기 슬라이더가 확률을 쓰고 0 이면 키를 지운다", () => {
    const settings = normalizeStudioBrushDynamicsSettings(studioBrushDynamicsPresetSettings("ink-particle"));
    const onSettingsChange = vi.fn();
    const view = render(<StudioBrushScatterControls settings={settings} onSettingsChange={onSettingsChange} />);
    fireEvent.change(screen.getByLabelText("좌우 뒤집기"), { target: { value: "1" } });
    const flipped = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(flipped.tipFlipX).toBe(1);
    view.rerender(<StudioBrushScatterControls settings={flipped} onSettingsChange={onSettingsChange} />);
    fireEvent.change(screen.getByLabelText("상하 뒤집기"), { target: { value: "0.5" } });
    expect(onSettingsChange.mock.calls.at(-1)?.[0]).toMatchObject({ tipFlipX: 1, tipFlipY: 0.5 });
    fireEvent.change(screen.getByLabelText("좌우 뒤집기"), { target: { value: "0" } });
    expect(onSettingsChange.mock.calls.at(-1)?.[0]).not.toHaveProperty("tipFlipX");
  });
});
