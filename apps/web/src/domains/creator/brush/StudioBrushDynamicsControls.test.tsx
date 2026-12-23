// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  normalizeStudioBrushDynamicsSettings,
  studioBrushDynamicsPresetSettings,
  type NormalizedStudioBrushDynamicsSettings,
} from "./studio-brush-dynamics";
import { findStudioBrushDynamicsMapping, updateStudioBrushDynamicsGrain } from "./studio-brush-dynamics-editor";
import { STUDIO_BRUSH_GRAIN_MOVEMENT_I18N_KO } from "./studio-brush-grain-movement-i18n";
import { STUDIO_BRUSH_GRAIN_TEXTURE_I18N_KO } from "./studio-brush-grain-texture-i18n";
import {
  resolveNormalizedStudioBrushGrainAlphaMultiplierAt,
  type NormalizedStudioBrushGrainSettings,
  type StudioBrushGrainSettings,
} from "./studio-brush-material-dynamics";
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

describe("종이 결 무늬의 질감 진하기와 질감 섹션", () => {
  type SettingsListener = (next: NormalizedStudioBrushDynamicsSettings) => void;
  const TEXTURE = STUDIO_BRUSH_GRAIN_TEXTURE_I18N_KO;

  function grainBrush(grain: StudioBrushGrainSettings): NormalizedStudioBrushDynamicsSettings {
    return updateStudioBrushDynamicsGrain(studioBrushDynamicsPresetSettings("ink-particle"), {
      space: "canvas-fixed", amount: 0.6, scale: 3, contrast: 0.8, seed: 7, movement: 0, source: null, texture: null,
      ...grain,
    });
  }

  function GrainHost({ initial, onSettingsChange }: { initial: NormalizedStudioBrushDynamicsSettings; onSettingsChange: SettingsListener }) {
    const [settings, setSettings] = useState(initial);
    return (
      <StudioBrushGrainControls
        settings={settings}
        onSettingsChange={(next) => {
          onSettingsChange(next);
          setSettings(next);
        }}
      />
    );
  }

  /** 설정을 상태로 쥔 호스트에 올린다. grainNow 는 마지막으로 올라간 그레인 설정이다. */
  function setup(grain: StudioBrushGrainSettings) {
    const onSettingsChange = vi.fn<SettingsListener>();
    render(<GrainHost initial={grainBrush(grain)} onSettingsChange={onSettingsChange} />);
    const grainNow = (): NormalizedStudioBrushGrainSettings => {
      const call = onSettingsChange.mock.calls.at(-1);
      if (!call) throw new Error("onSettingsChange 가 불리지 않았습니다.");
      return call[0].grain;
    };
    return { onSettingsChange, grainNow };
  }

  const strengthSlider = () => screen.getByLabelText<HTMLInputElement>("질감 진하기");
  const modeSelect = () => screen.getByLabelText<HTMLSelectElement>(TEXTURE["studio.brushGrainTexture.mode"]);
  /** 첫 번째 종이 질감(절차적 노이즈 다음 단추). */
  const firstPaper = () => within(screen.getByRole("radiogroup", { name: "그레인 소스" })).getAllByRole("radio")[1];
  /** 고정 씨앗·고정 격자에서 샘플러가 내는 그레인 배수 64개. */
  const samples = (grain: NormalizedStudioBrushGrainSettings): number[] => Array.from({ length: 64 }, (_, index) =>
    resolveNormalizedStudioBrushGrainAlphaMultiplierAt((index % 8) * 3.7 + 0.4, Math.floor(index / 8) * 2.9 + 0.8, 0, 0, 77, grain));

  it("부드러운 질감을 켠 뒤에도 질감 진하기가 그림을 바꾼다", () => {
    const { grainNow } = setup({});
    fireEvent.click(screen.getByLabelText(TEXTURE["studio.brushGrainTexture.soft"]));
    const ticked = grainNow();
    expect(ticked).toMatchObject({ amount: 0.6, texture: { mode: "multiply", depth: 0.6, soft: true } });

    fireEvent.change(strengthSlider(), { target: { value: "0.2" } });
    const moved = grainNow();
    // 예전 화면은 amount 만 0.2 로 쓰고, 샘플러가 읽는 texture.depth 는 0.6 인 채였다.
    expect(moved).toMatchObject({ amount: 0.2, texture: { mode: "multiply", depth: 0.2, soft: true } });
    expect(strengthSlider().value).toBe("0.2");
    // 요약 칩과 슬라이더 값 표시가 같은 수를 보인다.
    expect(screen.getAllByText("20%")).toHaveLength(2);
    const before = samples(ticked);
    const after = samples(moved);
    expect(after.filter((value, index) => value > before[index] + 0.05).length).toBeGreaterThan(8);
  });

  it("amount 와 깊이가 어긋난 저장본은 섹션 깊이를 진하기로 보이고, 보기만 해서는 고치지 않는다", () => {
    const { onSettingsChange, grainNow } = setup({ amount: 0.3, texture: { mode: "multiply", depth: 0.5, soft: true } });
    expect(strengthSlider().value).toBe("0.5");
    expect(screen.getAllByText("50%")).toHaveLength(2);
    expect(screen.queryByText("30%")).toBeNull();
    expect(onSettingsChange).not.toHaveBeenCalled();

    // 섹션과 무관한 조절은 두 값을 건드리지 않는다.
    fireEvent.change(screen.getByLabelText("질감 크기"), { target: { value: "5" } });
    expect(grainNow()).toMatchObject({ amount: 0.3, scale: 5, texture: { depth: 0.5, soft: true } });
  });

  it("요약 칩은 슬라이더와 같은 진하기로 켜짐을 정한다: amount 가 0 이어도 섹션 깊이가 있으면 켜짐이다", () => {
    const chip = () => {
      const summary = screen.getByText("종이 결 무늬").closest("summary");
      if (!summary) throw new Error("요약 줄을 찾지 못했습니다.");
      return within(summary);
    };
    // 예전 화면에서 amount 만 0 으로 내린 저장본: 발자국 경로는 섹션을 그대로 그리고 슬라이더도 50% 다.
    const { onSettingsChange } = setup({ amount: 0, texture: { mode: "multiply", depth: 0.5, soft: true } });
    expect(strengthSlider().value).toBe("0.5");
    expect(chip().getByText("50%")).toBeTruthy();
    expect(screen.getAllByText("50%")).toHaveLength(2);
    expect(screen.queryByText("꺼짐")).toBeNull();
    expect(onSettingsChange).not.toHaveBeenCalled();
    cleanup();

    // amount 만 남고 깊이가 0 인 저장본: 슬라이더가 0% 이고 그림에도 질감이 없으니 꺼짐이다.
    setup({ amount: 0.4, texture: { mode: "subtract", depth: 0 } });
    expect(chip().getByText("꺼짐")).toBeTruthy();
    cleanup();

    // 높이 계열의 깊이 0 은 질감이 없는 것이 아니라 색이 묻지 않는 것이라 꺼짐 대신 0% 를 보인다.
    setup({ amount: 0.4, texture: { mode: "height", depth: 0 } });
    expect(chip().getByText("0%")).toBeTruthy();
    expect(screen.queryByText("꺼짐")).toBeNull();
  });

  it("종이 질감 브러시는 amount 가 0 이면 섹션 깊이가 남아 있어도 꺼짐·진하기 0 으로 보이고, 진하기가 아닌 조절로 켜지지 않는다", () => {
    const chip = () => {
      const summary = screen.getByText("종이 결 무늬").closest("summary");
      if (!summary) throw new Error("요약 줄을 찾지 못했습니다.");
      return within(summary);
    };
    // 화면에 있는 첫 번째 종이 질감을 얻는다.
    const picked = setup({});
    fireEvent.click(firstPaper());
    const { tile } = picked.grainNow();
    if (!tile) throw new Error("종이 질감을 얻지 못했습니다.");
    cleanup();

    // 예전 화면에서 종이 질감을 고르고 부드러운 질감을 켠 뒤 amount 만 0 으로 내린 저장본: 렌더러는 그레인을 쓰지 않는다.
    const { onSettingsChange, grainNow } = setup({ amount: 0, tile, texture: { mode: "multiply", depth: 0.6, soft: true } });
    expect(chip().getByText("꺼짐")).toBeTruthy();
    expect(strengthSlider().value).toBe("0");
    expect(strengthSlider().min).toBe("0");
    expect(screen.queryByText("60%")).toBeNull();
    expect(onSettingsChange).not.toHaveBeenCalled();

    // 질감 뒤집기를 켜도 섹션에 숨어 있던 깊이로 켜지지 않는다.
    fireEvent.click(screen.getByLabelText(TEXTURE["studio.brushGrainTexture.invert"]));
    expect(grainNow()).toMatchObject({ amount: 0, texture: { mode: "multiply", depth: 0, soft: true, invert: true } });
    expect(chip().getByText("꺼짐")).toBeTruthy();

    // 진하기를 올리면 그 진하기로 켠다.
    fireEvent.change(strengthSlider(), { target: { value: "0.3" } });
    expect(grainNow()).toMatchObject({ amount: 0.3, texture: { mode: "multiply", depth: 0.3, soft: true, invert: true } });
    expect(chip().getByText("30%")).toBeTruthy();
  });

  it("꺼진 종이 질감 브러시는 높이 계열 섹션이어도 체크박스로 켜지지 않고, 절차적 노이즈로 바꿔도 꺼진 채로 옮겨 간다", () => {
    const chip = () => {
      const summary = screen.getByText("종이 결 무늬").closest("summary");
      if (!summary) throw new Error("요약 줄을 찾지 못했습니다.");
      return within(summary);
    };
    const proceduralNoise = () => within(screen.getByRole("radiogroup", { name: "그레인 소스" })).getAllByRole("radio")[0];
    const picked = setup({});
    fireEvent.click(firstPaper());
    const { tile } = picked.grainNow();
    if (!tile) throw new Error("종이 질감을 얻지 못했습니다.");
    cleanup();

    // 예전 화면에서 높이 레시피를 고른 뒤 amount 만 0 으로 내린 저장본: 어느 체크박스도 숨어 있던 깊이로 켜지 않는다.
    const boxes = [
      TEXTURE["studio.brushGrainTexture.invert"],
      TEXTURE["studio.brushGrainTexture.soft"],
      TEXTURE["studio.brushGrainTexture.invertForEraser"],
    ];
    for (const texture of [{ mode: "height", depth: 0.06 }, { mode: "linear-height", depth: 0.4 }] as const) {
      for (const box of boxes) {
        const { grainNow } = setup({ amount: 0, tile, texture });
        expect(chip().getByText("꺼짐")).toBeTruthy();
        fireEvent.click(screen.getByLabelText(box));
        expect(grainNow()).toMatchObject({ amount: 0, texture: { mode: texture.mode, depth: 0 } });
        expect(chip().getByText("꺼짐")).toBeTruthy();
        expect(strengthSlider().value).toBe("0");
        cleanup();
      }
    }

    // 절차적 노이즈로 바꿔도 꺼진 채다. 남길 수 있는 섹션은 깊이 0 으로 남는다.
    const softPaper = setup({ amount: 0, tile, texture: { mode: "multiply", depth: 0.5, soft: true } });
    fireEvent.click(proceduralNoise());
    expect(softPaper.grainNow()).toMatchObject({ amount: 0, texture: { mode: "multiply", depth: 0, soft: true } });
    expect(softPaper.grainNow()).not.toHaveProperty("tile");
    expect(chip().getByText("꺼짐")).toBeTruthy();
    expect(strengthSlider().value).toBe("0");
    cleanup();

    // 부드럽지 않은 높이 계열은 절차적 노이즈에서 깊이 0 이면 빈 획이라 섹션을 지운다.
    const heightPaper = setup({ amount: 0, tile, texture: { mode: "height", depth: 0.06 } });
    fireEvent.click(proceduralNoise());
    expect(heightPaper.grainNow()).toMatchObject({ amount: 0 });
    expect(heightPaper.grainNow()).not.toHaveProperty("tile");
    expect(heightPaper.grainNow()).not.toHaveProperty("texture");
    expect(chip().getByText("꺼짐")).toBeTruthy();
    cleanup();

    // 켜진 종이 질감 브러시는 진하기와 섹션을 그대로 둔 채 소스만 바뀐다.
    const livePaper = setup({ amount: 0.4, tile, texture: { mode: "height", depth: 0.4 } });
    fireEvent.click(proceduralNoise());
    expect(livePaper.grainNow()).toMatchObject({ amount: 0.4, texture: { mode: "height", depth: 0.4 } });
    expect(livePaper.grainNow()).not.toHaveProperty("tile");
    expect(chip().getByText("40%")).toBeTruthy();
  });

  it("질감 섹션 조절은 그레인 움직임 바로 뒤에 정해진 순서로 놓인다", () => {
    setup({});
    const grid = strengthSlider().closest("label")?.parentElement;
    if (!grid) throw new Error("질감 조절 그리드를 찾지 못했습니다.");
    expect(Array.from(grid.querySelectorAll("input, select"), (control) => control.getAttribute("aria-label"))).toEqual([
      "질감 진하기",
      "질감 크기",
      "질감 선명도(대비)",
      STUDIO_BRUSH_GRAIN_MOVEMENT_I18N_KO["studio.brushGrain.movement"],
      TEXTURE["studio.brushGrainTexture.mode"],
      TEXTURE["studio.brushGrainTexture.penDepth"],
      TEXTURE["studio.brushGrainTexture.depthJitter"],
      TEXTURE["studio.brushGrainTexture.minimumDepth"],
      TEXTURE["studio.brushGrainTexture.invert"],
      "부드러운 질감",
      "지우개에서 질감 반전",
    ]);
  });

  it("높이 계열 방식에서는 질감 진하기가 0 까지 내려가지 않는다", () => {
    const { grainNow } = setup({});
    expect(strengthSlider().min).toBe("0");
    fireEvent.change(modeSelect(), { target: { value: "height" } });
    expect(grainNow()).toMatchObject({ amount: 0.6, texture: { mode: "height", depth: 0.6 } });
    expect(strengthSlider().min).toBe("0.01");

    fireEvent.change(strengthSlider(), { target: { value: "0" } });
    expect(grainNow()).toMatchObject({ amount: 0.01, texture: { mode: "height", depth: 0.01 } });
    expect(screen.getAllByText("1%")).toHaveLength(2);
    expect(screen.queryByText("꺼짐")).toBeNull();

    fireEvent.change(modeSelect(), { target: { value: "subtract" } });
    expect(strengthSlider().min).toBe("0");
    fireEvent.change(strengthSlider(), { target: { value: "0" } });
    expect(grainNow()).toMatchObject({ amount: 0, texture: { mode: "subtract", depth: 0 } });
    expect(screen.getByText("꺼짐")).toBeTruthy();
  });

  it("종이 질감을 고르면 꺼진 그레인을 켜되, 섹션이 있으면 amount 와 깊이를 함께 켠다", () => {
    const cases: readonly { grain: StudioBrushGrainSettings; expected: object }[] = [
      // 섹션 없는 꺼진 브러시: 예전 화면과 같다.
      { grain: { amount: 0 }, expected: { amount: 0.5 } },
      { grain: { amount: 0, texture: { mode: "subtract", depth: 0 } }, expected: { amount: 0.5, texture: { mode: "subtract", depth: 0.5 } } },
      // 예전 화면에서 amount 만 0 으로 내린 브러시: 섹션에 남은 진하기로 켠다.
      { grain: { amount: 0, texture: { mode: "multiply", depth: 0.8, soft: true } }, expected: { amount: 0.8, texture: { depth: 0.8, soft: true } } },
      // 노이즈에서 옅게 쓰던 진하기로는 종이 질감이 거의 보이지 않아 기본 진하기까지 올린다.
      { grain: { amount: 0.3 }, expected: { amount: 0.5 } },
      // 이미 그만큼 진하거나 높이 계열이면 진하기를 건드리지 않는다.
      { grain: { amount: 0.7 }, expected: { amount: 0.7 } },
      { grain: { amount: 0.6, texture: { mode: "height", depth: 0.6 } }, expected: { amount: 0.6, texture: { mode: "height", depth: 0.6 } } },
    ];
    for (const { grain, expected } of cases) {
      const { grainNow } = setup(grain);
      fireEvent.click(firstPaper());
      expect(grainNow().tile).toBeDefined();
      expect(grainNow()).toMatchObject(expected);
      expect("texture" in grainNow()).toBe("texture" in expected);
      cleanup();
    }
  });
});
