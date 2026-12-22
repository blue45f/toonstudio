// @vitest-environment jsdom
/**
 * 질감 섹션의 "깊이를 바꾸는 입력" 시험: 입력을 고르면 도장마다 적용되는 컨트롤이 올라가고, 고른 뒤에만 세기·곡선·
 * 뒤집기가 보이며, 안내 한 줄이 방식과 뒤집기에 맞는 말을 한다.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { studioBrushDynamicsPresetSettings, type NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsGrain } from "./studio-brush-dynamics-editor";
import { STUDIO_BRUSH_GRAIN_TEXTURE_I18N_KO as KO } from "./studio-brush-grain-texture-i18n";
import { StudioBrushGrainTextureSection } from "./StudioBrushGrainTextureSection";

import type { StudioBrushGrainSettings } from "./studio-brush-material-dynamics";
import type { StudioBrushTextureCombineModeV1, StudioBrushTextureDepthControlSettingsV1 } from "./studio-brush-texture-combine";

afterEach(cleanup);

type SettingsListener = (next: NormalizedStudioBrushDynamicsSettings) => void;

function brush(grain: StudioBrushGrainSettings): NormalizedStudioBrushDynamicsSettings {
  return updateStudioBrushDynamicsGrain(studioBrushDynamicsPresetSettings("ink-particle"), { amount: 0.6, source: null, texture: null, ...grain });
}

function Host({ initial, onSettingsChange }: { initial: NormalizedStudioBrushDynamicsSettings; onSettingsChange: SettingsListener }) {
  const [settings, setSettings] = useState(initial);
  return (
    <StudioBrushGrainTextureSection
      settings={settings}
      onSettingsChange={(next) => {
        onSettingsChange(next);
        setSettings(next);
      }}
    />
  );
}

function setup(grain: StudioBrushGrainSettings = {}) {
  const onSettingsChange = vi.fn<SettingsListener>();
  render(<Host initial={brush(grain)} onSettingsChange={onSettingsChange} />);
  const grainNow = () => {
    const call = onSettingsChange.mock.calls.at(-1);
    if (!call) throw new Error("onSettingsChange 가 불리지 않았습니다.");
    return call[0].grain;
  };
  return { onSettingsChange, grainNow };
}

const sourceSelect = () => screen.getByLabelText<HTMLSelectElement>("깊이를 바꾸는 입력");
const minimumDepthSlider = () => screen.getByLabelText<HTMLInputElement>("최소 깊이");
const responseControls = () => ["깊이 반응 세기", "깊이 반응 곡선", "깊이 반응 뒤집기"].map((label) => screen.queryByLabelText<HTMLInputElement>(label));
/** 고르기 칸의 접근성 설명 = 안내 한 줄. */
const hint = () => document.getElementById(sourceSelect().getAttribute("aria-describedby") ?? "")?.textContent;

describe("깊이를 바꾸는 입력", () => {
  it("펜 입력 일곱 가지를 다른 브러시 조절과 같은 이름으로 고르게 하고, 처음에는 쓰지 않는다", () => {
    const { onSettingsChange } = setup();
    expect(Array.from(sourceSelect().options, (option) => [option.value, option.textContent])).toEqual([
      ["off", "사용 안 함"],
      ["pressure", "필압"],
      ["tangential-pressure", "배럴 압력"],
      ["speed", "속도"],
      ["tilt-magnitude", "기울기"],
      ["tilt-azimuth", "기울기 방향"],
      ["twist", "펜 회전"],
      ["direction", "획 방향"],
    ]);
    expect(sourceSelect().value).toBe("off");
    // 터치 대상 44px.
    expect(sourceSelect().className).toContain("min-h-11");
    expect(sourceSelect().hasAttribute("aria-describedby")).toBe(false);
    expect(responseControls()).toEqual([null, null, null]);
    expect(onSettingsChange).not.toHaveBeenCalled();
  });

  it("입력을 고르면 도장마다 적용되고 세기·곡선·뒤집기를 고칠 수 있으며, 쓰지 않으면 사라진다", () => {
    const { grainNow } = setup();
    fireEvent.change(sourceSelect(), { target: { value: "pressure" } });
    expect(grainNow().texture?.depthControl).toEqual({ source: "pressure", strength: 1, curve: 1, invert: false, perDab: true });
    expect(sourceSelect().value).toBe("pressure");

    const [strength, curve, invert] = responseControls();
    if (!strength || !curve || !invert) throw new Error("반응 조절이 보이지 않습니다.");
    expect([strength.min, strength.max, strength.value]).toEqual(["0", "1", "1"]);
    expect([curve.min, curve.max, curve.value]).toEqual(["0.05", "4", "1"]);
    expect(invert.checked).toBe(false);

    fireEvent.change(strength, { target: { value: "0.4" } });
    expect(screen.getByText("40%")).toBeTruthy();
    fireEvent.change(curve, { target: { value: "2" } });
    expect(screen.getByText("2.00×")).toBeTruthy();
    fireEvent.click(invert);
    fireEvent.change(sourceSelect(), { target: { value: "speed" } });
    expect(grainNow().texture?.depthControl).toEqual({ source: "speed", strength: 0.4, curve: 2, invert: true, perDab: true });

    fireEvent.change(sourceSelect(), { target: { value: "off" } });
    expect(grainNow()).not.toHaveProperty("texture");
    expect(responseControls()).toEqual([null, null, null]);
  });

  it("목록에 없는 값은 설정을 바꾸지 않는다", () => {
    const { onSettingsChange } = setup();
    const stray = document.createElement("option");
    stray.value = "random";
    sourceSelect().append(stray);
    fireEvent.change(sourceSelect(), { target: { value: "random" } });
    expect(onSettingsChange).not.toHaveBeenCalled();
  });

  it("그림을 바꾼 적 없는 예전 컨트롤은 쓰지 않는 것으로 보인다", () => {
    setup({ texture: { mode: "multiply", depth: 0.6, depthControl: { source: "pressure" } } });
    expect(sourceSelect().value).toBe("off");
    expect(minimumDepthSlider().disabled).toBe(true);
  });

  it("안내는 방식과 뒤집기에 맞는 방향을 말한다", () => {
    const shown = (mode: StudioBrushTextureCombineModeV1, control: StudioBrushTextureDepthControlSettingsV1, soft = false) => {
      cleanup();
      setup({ texture: { mode, depth: 0.6, soft, depthControl: { ...control, perDab: true } } });
      return hint();
    };
    expect(shown("multiply", { source: "pressure" })).toBe("세게 누를수록 질감이 뚜렷해져요.");
    expect(shown("subtract", { source: "pressure", invert: true })).toBe("살살 누를수록 질감이 뚜렷해져요.");
    expect(shown("height", { source: "pressure" })).toBe("세게 누를수록 색이 넓게 묻어요. 질감 진하기가 20% 안팎일 때 차이가 가장 잘 보여요.");
    expect(shown("linear-height", { source: "pressure", invert: true }))
      .toBe("살살 누를수록 색이 넓게 묻어요. 질감 진하기가 20% 안팎일 때 차이가 가장 잘 보여요.");
    // 부드러운 높이 계열은 진하기가 높을 때 차이가 나므로 20% 안내를 붙이지 않는다.
    expect(shown("height", { source: "pressure" }, true)).toBe("세게 누를수록 색이 넓게 묻어요.");
    expect(shown("multiply", { source: "speed" })).toBe("입력값이 커질수록 질감이 뚜렷해져요.");
    expect(shown("height", { source: "direction", invert: true }))
      .toBe("입력값이 작아질수록 색이 넓게 묻어요. 질감 진하기가 20% 안팎일 때 차이가 가장 잘 보여요.");
    // 마우스에는 없는 입력은 지원하는 펜이 있어야 한다고 알린다.
    for (const source of ["tangential-pressure", "tilt-magnitude", "tilt-azimuth", "twist"] as const) {
      expect(shown("multiply", { source })).toBe("입력값이 커질수록 질감이 뚜렷해져요. 이 입력을 지원하는 펜으로 그릴 때만 달라져요.");
    }
  });

  it("입력을 고르면 최소 깊이가 풀리고, 높이 계열은 하한과 그 이유를 함께 알린다", () => {
    const { grainNow } = setup({ texture: { mode: "height", depth: 0.6 } });
    expect(minimumDepthSlider().disabled).toBe(true);
    expect(screen.getByText("깊이 흔들림을 올리거나 깊이를 바꾸는 입력을 고르면 조절할 수 있어요.")).toBeTruthy();

    fireEvent.change(sourceSelect(), { target: { value: "pressure" } });
    expect(grainNow().texture).toMatchObject({ mode: "height", depth: 0.6, minimumDepth: 0.02 });
    expect(minimumDepthSlider().disabled).toBe(false);
    expect([minimumDepthSlider().min, minimumDepthSlider().value]).toEqual(["0.02", "0.02"]);
    expect(document.getElementById(minimumDepthSlider().getAttribute("aria-describedby") ?? "")?.textContent)
      .toBe(KO["studio.brushGrainTexture.minimumDepthHeightFloor"]);
  });
});
