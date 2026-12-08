// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  normalizeStudioBrushDynamicsSettings,
  studioBrushDynamicsPresetSettings,
} from "./studio-brush-dynamics";
import { findStudioBrushDynamicsMapping } from "./studio-brush-dynamics-editor";
import {
  STUDIO_BRUSH_PRESSURE_SMOOTHING_I18N_EN,
  STUDIO_BRUSH_PRESSURE_SMOOTHING_I18N_KO,
} from "./studio-brush-pressure-smoothing-i18n";
import { STUDIO_BRUSH_COLOR_JITTER_I18N_EN, STUDIO_BRUSH_COLOR_JITTER_I18N_KO } from "./studio-brush-color-jitter-i18n";
import { STUDIO_BRUSH_TAPER_I18N_EN, STUDIO_BRUSH_TAPER_I18N_KO } from "./studio-brush-taper-i18n";
import {
  StudioBrushColorDynamicsControls,
  StudioBrushDynamicsInputMatrix,
  StudioBrushGrainControls,
  StudioBrushTaperAdvancedControls,
} from "./StudioBrushDynamicsControls";

afterEach(cleanup);

describe("StudioBrushDynamicsInputMatrix", () => {
  it("keeps the common path compact while exposing every commercial-grade input source", () => {
    const html = renderToStaticMarkup(
      <StudioBrushDynamicsInputMatrix
        settings={studioBrushDynamicsPresetSettings("ink-particle")}
        onSettingsChange={vi.fn()}
      />
    );

    expect(html).toContain("입력원별 반응");
    expect(html).toContain("굵기");
    expect(html).toContain("불투명도");
    expect(html).toContain("유량");
    expect(html).toContain("간격");
    expect(html).toContain("산포");
    expect(html).toContain("각도");
    expect(html).toContain("원형도");
    expect(html).toContain("필압");
    expect(html).toContain("속도");
    expect(html).toContain("기울기");
    expect(html).toContain("랜덤");
    expect(html).toContain("배럴 압력");
    expect(html).toContain("펜 회전");
    expect(html).toContain("획 방향");
    expect(html).toContain("획 무작위");
    expect(html).not.toContain("<details open");
  });

  it("필압 평활 슬라이더는 0~100% 로 값을 쓰고 0 이면 키를 지우며, 해요체 안내를 보인다", () => {
    const settings = studioBrushDynamicsPresetSettings("ink-particle");
    const onSettingsChange = vi.fn();
    const view = render(<StudioBrushDynamicsInputMatrix settings={settings} onSettingsChange={onSettingsChange} />);
    const slider = screen.getByLabelText("필압 평활") as HTMLInputElement;
    expect([slider.min, slider.max, slider.value]).toEqual(["0", "1", "0"]);
    fireEvent.change(slider, { target: { value: "0.35" } });
    const smoothed = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(smoothed.pressureSmoothing).toBe(0.35);
    view.rerender(<StudioBrushDynamicsInputMatrix settings={smoothed} onSettingsChange={onSettingsChange} />);
    expect(screen.getByText("35%")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("필압 평활"), { target: { value: "0" } });
    expect(onSettingsChange.mock.calls.at(-1)?.[0]).not.toHaveProperty("pressureSmoothing");
    expect(screen.getByText(/필압이 갑자기 튀지 않게/).textContent).toMatch(/요\.$/);
    expect(Object.keys(STUDIO_BRUSH_PRESSURE_SMOOTHING_I18N_EN)).toEqual(Object.keys(STUDIO_BRUSH_PRESSURE_SMOOTHING_I18N_KO));
  });

  it("maps stroke random onto angle as a whole-turn rotation drawn once per stroke", () => {
    const initial = normalizeStudioBrushDynamicsSettings({
      angle: { base: 0, mappings: [], jitter: null },
    });
    const onSettingsChange = vi.fn();
    render(
      <StudioBrushDynamicsInputMatrix
        settings={initial}
        onSettingsChange={onSettingsChange}
      />
    );

    fireEvent.click(screen.getByText("입력원별 반응").closest("summary")!);
    fireEvent.click(screen.getByText("납작한 펜촉이 향하는 방향").closest("summary")!);
    fireEvent.click(screen.getByRole("switch", { name: "각도 · 획 무작위 입력 켜기" }));

    const connected = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(findStudioBrushDynamicsMapping(connected, "angle", "stroke-random")).toMatchObject({
      mode: "add",
      from: -180,
      to: 180,
      amount: 1,
    });
    expect(connected.width).toEqual(initial.width);
  });

  it("connects, edits, inverts and removes one source without changing unrelated outputs", () => {
    const preset = studioBrushDynamicsPresetSettings("ink-particle");
    const initial = normalizeStudioBrushDynamicsSettings({
      ...preset,
      width: { ...preset.width, mappings: [], jitter: null },
    });
    const onSettingsChange = vi.fn();
    const view = render(
      <StudioBrushDynamicsInputMatrix
        settings={initial}
        onSettingsChange={onSettingsChange}
      />
    );

    fireEvent.click(screen.getByText("입력원별 반응").closest("summary")!);
    fireEvent.click(screen.getByText("선과 펜촉의 지름 크기").closest("summary")!);
    fireEvent.click(screen.getByRole("switch", { name: "굵기 · 속도 입력 켜기" }));

    const connected = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(findStudioBrushDynamicsMapping(connected, "width", "speed")).toMatchObject({
      from: 0.8,
      to: 1.4,
    });
    expect(connected.opacity).toEqual(initial.opacity);

    view.rerender(
      <StudioBrushDynamicsInputMatrix
        settings={connected}
        onSettingsChange={onSettingsChange}
      />
    );
    fireEvent.change(screen.getByLabelText("굵기 · 속도 입력 시작값"), {
      target: { value: "0.45" },
    });
    const tuned = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(findStudioBrushDynamicsMapping(tuned, "width", "speed")?.from).toBe(0.45);

    view.rerender(
      <StudioBrushDynamicsInputMatrix
        settings={tuned}
        onSettingsChange={onSettingsChange}
      />
    );
    fireEvent.click(screen.getByRole("switch", { name: "굵기 · 속도 입력 방향 반전" }));
    const inverted = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(findStudioBrushDynamicsMapping(inverted, "width", "speed")?.invert).toBe(true);

    view.rerender(
      <StudioBrushDynamicsInputMatrix
        settings={inverted}
        onSettingsChange={onSettingsChange}
      />
    );
    fireEvent.click(screen.getByRole("switch", { name: "굵기 · 속도 입력 끄기" }));
    const removed = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(findStudioBrushDynamicsMapping(removed, "width", "speed")).toBeNull();
    expect(removed.opacity).toEqual(initial.opacity);
  });

  it("uses seeded property jitter for the random source and can disable it atomically", () => {
    const preset = studioBrushDynamicsPresetSettings("ink-particle");
    const initial = normalizeStudioBrushDynamicsSettings({
      ...preset,
      flow: { ...preset.flow, jitter: null },
    });
    const onSettingsChange = vi.fn();
    const view = render(
      <StudioBrushDynamicsInputMatrix
        settings={initial}
        onSettingsChange={onSettingsChange}
      />
    );

    fireEvent.click(screen.getByText("입력원별 반응").closest("summary")!);
    fireEvent.click(screen.getByText("덧칠할수록 쌓이는 색의 진하기").closest("summary")!);
    fireEvent.click(screen.getByRole("switch", { name: "물감 나오는 양(유량) · 랜덤 입력 켜기" }));
    const enabled = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(enabled.flow.jitter).toEqual({ mode: "multiply", amount: 0.12 });

    view.rerender(
      <StudioBrushDynamicsInputMatrix
        settings={enabled}
        onSettingsChange={onSettingsChange}
      />
    );
    fireEvent.change(screen.getByLabelText("물감 나오는 양(유량) · 랜덤 입력 변화량"), {
      target: { value: "0.31" },
    });
    const tuned = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(tuned.flow.jitter).toEqual({ mode: "multiply", amount: 0.31 });

    view.rerender(
      <StudioBrushDynamicsInputMatrix
        settings={tuned}
        onSettingsChange={onSettingsChange}
      />
    );
    fireEvent.click(screen.getByRole("switch", { name: "물감 나오는 양(유량) · 랜덤 입력 끄기" }));
    expect(onSettingsChange.mock.calls.at(-1)?.[0].flow.jitter).toBeNull();
  });
});

describe("advanced brush material controls", () => {
  it("edits the hidden taper opacity and curve settings", () => {
    const settings = studioBrushDynamicsPresetSettings("dry-media");
    const onSettingsChange = vi.fn();
    render(
      <StudioBrushTaperAdvancedControls
        settings={settings}
        onSettingsChange={onSettingsChange}
      />
    );

    fireEvent.change(screen.getByLabelText("테이퍼 끝 최소 불투명도"), {
      target: { value: "0.18" },
    });
    expect(onSettingsChange.mock.calls.at(-1)?.[0].taper.minOpacityRatio).toBe(0.18);
    fireEvent.change(screen.getByLabelText("테이퍼 반응 곡선"), {
      target: { value: "2.4" },
    });
    expect(onSettingsChange.mock.calls.at(-1)?.[0].taper.curve).toBe(2.4);
  });

  it("edits the Procreate-style stroke fall-off and removes the key at zero", () => {
    const settings = studioBrushDynamicsPresetSettings("ink-particle");
    const onSettingsChange = vi.fn();
    const view = render(<StudioBrushTaperAdvancedControls settings={settings} onSettingsChange={onSettingsChange} />);
    const slider = screen.getByLabelText("획 진행 감쇠 (Fall Off)") as HTMLInputElement;
    expect([slider.min, slider.max, slider.value]).toEqual(["0", "1", "0"]);
    fireEvent.change(slider, { target: { value: "0.4" } });
    const faded = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(faded.strokeFalloff).toBe(0.4);
    view.rerender(<StudioBrushTaperAdvancedControls settings={faded} onSettingsChange={onSettingsChange} />);
    expect(screen.getByText("40%")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("획 진행 감쇠 (Fall Off)"), { target: { value: "0" } });
    expect(onSettingsChange.mock.calls.at(-1)?.[0]).not.toHaveProperty("strokeFalloff");
    expect(Object.keys(STUDIO_BRUSH_TAPER_I18N_EN)).toEqual(Object.keys(STUDIO_BRUSH_TAPER_I18N_KO));
  });

  it("edits grain strength, scale, contrast and coordinate space through normalized settings", () => {
    const settings = studioBrushDynamicsPresetSettings("ink-particle");
    const onSettingsChange = vi.fn();
    const view = render(
      <StudioBrushGrainControls
        settings={settings}
        onSettingsChange={onSettingsChange}
      />
    );

    fireEvent.click(screen.getByRole("radio", { name: /획 고정/ }));
    const strokeFixed = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(strokeFixed.grain.space).toBe("stroke-fixed");

    view.rerender(
      <StudioBrushGrainControls
        settings={strokeFixed}
        onSettingsChange={onSettingsChange}
      />
    );
    fireEvent.change(screen.getByLabelText("질감 진하기"), {
      target: { value: "0.48" },
    });
    const textured = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(textured.grain).toMatchObject({ space: "stroke-fixed", amount: 0.48 });
  });

  it("edits color jitter (hue, saturation, value) through StudioBrushColorDynamicsControls", () => {
    const settings = studioBrushDynamicsPresetSettings("ink-particle");
    const onSettingsChange = vi.fn();
    render(
      <StudioBrushColorDynamicsControls
        settings={settings}
        onSettingsChange={onSettingsChange}
      />
    );

    expect(screen.getByText("색상 흔들림(지터)")).toBeDefined();

    fireEvent.change(screen.getByLabelText("색조 지터 (Hue Jitter)"), {
      target: { value: "45" },
    });
    const withHue = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(withHue.colorDynamics.hueJitter).toBe(45);

    fireEvent.change(screen.getByLabelText("채도 지터 (Saturation Jitter)"), {
      target: { value: "0.35" },
    });
    const withSat = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(withSat.colorDynamics.saturationJitter).toBe(0.35);
  });

  it("획마다 보조색 슬라이더는 0~100% 로 값을 쓰고 0 이면 키를 지우며, 켜면 활성으로 표시한다", () => {
    const settings = studioBrushDynamicsPresetSettings("ink-particle");
    const onSettingsChange = vi.fn();
    const view = render(<StudioBrushColorDynamicsControls settings={settings} onSettingsChange={onSettingsChange} />);
    const slider = screen.getByLabelText("획마다 보조색 (Stroke secondary)") as HTMLInputElement;
    expect([slider.min, slider.max, slider.value]).toEqual(["0", "1", "0"]);
    fireEvent.change(slider, { target: { value: "0.45" } });
    const jittered = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(jittered.colorDynamics.strokeSecondaryJitter).toBe(0.45);
    view.rerender(<StudioBrushColorDynamicsControls settings={jittered} onSettingsChange={onSettingsChange} />);
    expect(screen.getByText("45%")).toBeTruthy();
    expect(screen.getByText("활성")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("획마다 보조색 (Stroke secondary)"), { target: { value: "0" } });
    expect(onSettingsChange.mock.calls.at(-1)?.[0].colorDynamics).not.toHaveProperty("strokeSecondaryJitter");
    expect(Object.keys(STUDIO_BRUSH_COLOR_JITTER_I18N_EN)).toEqual(Object.keys(STUDIO_BRUSH_COLOR_JITTER_I18N_KO));
  });

  it("splits value jitter into lightness and darkness ranges (Procreate Color dynamics)", () => {
    const settings = normalizeStudioBrushDynamicsSettings({
      ...studioBrushDynamicsPresetSettings("ink-particle"),
      colorDynamics: { valueJitter: 0.2 },
    });
    const onSettingsChange = vi.fn();
    const view = render(
      <StudioBrushColorDynamicsControls settings={settings} onSettingsChange={onSettingsChange} />
    );
    // 예전 명도 지터 0.2 는 밝게·어둡게 20% 씩이다.
    expect((screen.getByLabelText("밝게 지터 (Lightness)") as HTMLInputElement).value).toBe("0.2");
    expect((screen.getByLabelText("어둡게 지터 (Darkness)") as HTMLInputElement).value).toBe("0.2");

    fireEvent.change(screen.getByLabelText("어둡게 지터 (Darkness)"), { target: { value: "0" } });
    const lighterOnly = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(lighterOnly.colorDynamics.valueJitter).toBeCloseTo(0.1, 9);
    expect(lighterOnly.colorDynamics.valueJitterBalance).toBe(1);

    view.rerender(<StudioBrushColorDynamicsControls settings={lighterOnly} onSettingsChange={onSettingsChange} />);
    expect((screen.getByLabelText("밝게 지터 (Lightness)") as HTMLInputElement).value).toBe("0.2");
    fireEvent.change(screen.getByLabelText("어둡게 지터 (Darkness)"), { target: { value: "0.2" } });
    const symmetric = onSettingsChange.mock.calls.at(-1)?.[0];
    expect(symmetric.colorDynamics.valueJitter).toBeCloseTo(0.2, 9);
    expect(symmetric.colorDynamics).not.toHaveProperty("valueJitterBalance");
  });
});
