// @vitest-environment jsdom
/**
 * 질감 섹션 조절 시험: 조작마다 섹션 값이 올라가고, 그리기만 해서는 설정을 건드리지 않는다.
 * 설정을 상태로 쥔 작은 호스트에 올려, 올라간 값이 다시 화면에 반영되는 것까지 본다.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { studioBrushDynamicsPresetSettings, type NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsGrain } from "./studio-brush-dynamics-editor";
import {
  STUDIO_BRUSH_GRAIN_TEXTURE_I18N_EN,
  STUDIO_BRUSH_GRAIN_TEXTURE_I18N_KO as KO,
} from "./studio-brush-grain-texture-i18n";
import {
  STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1,
  STUDIO_BRUSH_TEXTURE_LIMITS_V1,
} from "./studio-brush-texture-combine-v1";
import { StudioBrushGrainTextureSection } from "./StudioBrushGrainTextureSection";

import type { NormalizedStudioBrushGrainSettings, StudioBrushGrainSettings } from "./studio-brush-material-dynamics";

afterEach(cleanup);

type SettingsListener = (next: NormalizedStudioBrushDynamicsSettings) => void;

function brush(grain: StudioBrushGrainSettings = {}): NormalizedStudioBrushDynamicsSettings {
  return updateStudioBrushDynamicsGrain(studioBrushDynamicsPresetSettings("ink-particle"), {
    amount: 0.6,
    source: null,
    texture: null,
    ...grain,
  });
}

function Host({ initial, onSettingsChange }: { initial: NormalizedStudioBrushDynamicsSettings; onSettingsChange: SettingsListener }) {
  const [settings, setSettings] = useState(initial);
  return (
    <div className="grid gap-1.5 sm:grid-cols-2">
      <StudioBrushGrainTextureSection
        settings={settings}
        onSettingsChange={(next) => {
          onSettingsChange(next);
          setSettings(next);
        }}
      />
    </div>
  );
}

function setup(grain: StudioBrushGrainSettings = {}) {
  const onSettingsChange = vi.fn<SettingsListener>();
  render(<Host initial={brush(grain)} onSettingsChange={onSettingsChange} />);
  /** 마지막으로 올라간 그레인 설정. */
  const grainNow = (): NormalizedStudioBrushGrainSettings => {
    const call = onSettingsChange.mock.calls.at(-1);
    if (!call) throw new Error("onSettingsChange 가 불리지 않았습니다.");
    return call[0].grain;
  };
  return { onSettingsChange, grainNow };
}

const modeSelect = () => screen.getByLabelText<HTMLSelectElement>(KO["studio.brushGrainTexture.mode"]);
const jitterSlider = () => screen.getByLabelText<HTMLInputElement>(KO["studio.brushGrainTexture.depthJitter"]);
const minimumDepthSlider = () => screen.getByLabelText<HTMLInputElement>(KO["studio.brushGrainTexture.minimumDepth"]);
const checkbox = (label: string) => screen.getByLabelText<HTMLInputElement>(label);

describe("StudioBrushGrainTextureSection", () => {
  it("그리기만 해서는 설정을 바꾸지 않는다", () => {
    const grains: readonly StudioBrushGrainSettings[] = [
      {},
      { amount: 0 },
      { texture: { mode: "height", depth: 0.6, depthJitter: 0.4, minimumDepth: 0.2, invert: true } },
      // amount 와 깊이가 어긋난 예전 저장본도 보는 것만으로는 맞추지 않는다.
      { amount: 0.3, texture: { mode: "multiply", depth: 0.5, soft: true, invertForEraser: true } },
      { texture: { mode: "multiply", depth: 0.6, brightness: 0.2, depthControl: { source: "pressure" } } },
    ];
    for (const grain of grains) {
      const onSettingsChange = vi.fn<SettingsListener>();
      const settings = brush(grain);
      const view = render(<StudioBrushGrainTextureSection settings={settings} onSettingsChange={onSettingsChange} />);
      view.rerender(<StudioBrushGrainTextureSection settings={settings} onSettingsChange={onSettingsChange} />);
      expect(onSettingsChange).not.toHaveBeenCalled();
      view.unmount();
    }
  });

  it("방식 열 가지를 엔진 순서대로, 레이어 혼합 모드와 같은 이름으로 고르게 한다", () => {
    setup();
    const select = modeSelect();
    expect(select.value).toBe("multiply");
    expect(Array.from(select.options, (option) => [option.value, option.textContent])).toEqual([
      ["multiply", "곱하기"],
      ["subtract", "빼기"],
      ["darken", "어둡게"],
      ["overlay", "오버레이"],
      ["color-dodge", "색상 닷지"],
      ["color-burn", "색상 번"],
      ["linear-burn", "선형 번"],
      ["hard-mix", "하드 믹스"],
      ["height", "높이"],
      ["linear-height", "선형 높이"],
    ]);
    expect(Array.from(select.options, (option) => option.value)).toEqual([...STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1]);
    // 터치 대상 44px.
    expect(select.className).toContain("min-h-11");
  });

  it("방식을 고르면 지금 진하기를 깊이로 섹션이 생기고, 곱하기로 되돌리면 사라진다", () => {
    const { onSettingsChange, grainNow } = setup();
    fireEvent.change(modeSelect(), { target: { value: "height" } });
    expect(onSettingsChange).toHaveBeenCalledTimes(1);
    expect(grainNow().amount).toBe(0.6);
    expect(grainNow().texture).toMatchObject({ mode: "height", depth: 0.6, depthJitter: 0, minimumDepth: 0, invert: false });
    expect(modeSelect().value).toBe("height");

    fireEvent.change(modeSelect(), { target: { value: "hard-mix" } });
    expect(grainNow().texture).toMatchObject({ mode: "hard-mix", depth: 0.6 });

    fireEvent.change(modeSelect(), { target: { value: "multiply" } });
    expect(grainNow()).not.toHaveProperty("texture");
    expect(grainNow().amount).toBe(0.6);
    expect(modeSelect().value).toBe("multiply");
  });

  it("진하기가 0 인 브러시에서 방식을 고르면 기본 진하기로 함께 켠다", () => {
    const { grainNow } = setup({ amount: 0 });
    fireEvent.change(modeSelect(), { target: { value: "subtract" } });
    expect(grainNow().amount).toBe(0.5);
    expect(grainNow().texture).toMatchObject({ mode: "subtract", depth: 0.5 });
  });

  it("목록에 없는 값은 설정을 바꾸지 않는다", () => {
    const { onSettingsChange } = setup();
    const select = modeSelect();
    const stray = document.createElement("option");
    stray.value = "screen";
    select.append(stray);
    fireEvent.change(select, { target: { value: "screen" } });
    expect(onSettingsChange).not.toHaveBeenCalled();
  });

  it("높이 계열 방식에서만 안내 한 줄을 보인다", () => {
    const hint = KO["studio.brushGrainTexture.heightHint"];
    for (const mode of STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1) {
      const view = render(
        <StudioBrushGrainTextureSection settings={brush({ texture: { mode, depth: 0.6 } })} onSettingsChange={vi.fn<SettingsListener>()} />,
      );
      expect(screen.queryAllByText(hint)).toHaveLength(mode === "height" || mode === "linear-height" ? 1 : 0);
      view.unmount();
    }
  });

  it("깊이 흔들림은 엔진 범위 0~100% 로 값을 쓰고 안내를 보인다", () => {
    const { grainNow } = setup();
    const slider = jitterSlider();
    expect([slider.min, slider.max, slider.value]).toEqual([
      String(STUDIO_BRUSH_TEXTURE_LIMITS_V1.depthJitter.min),
      String(STUDIO_BRUSH_TEXTURE_LIMITS_V1.depthJitter.max),
      "0",
    ]);
    expect(screen.getByText(KO["studio.brushGrainTexture.depthJitterHint"])).toBeTruthy();

    fireEvent.change(slider, { target: { value: "0.35" } });
    expect(grainNow().amount).toBe(0.6);
    expect(grainNow().texture).toMatchObject({ mode: "multiply", depth: 0.6, depthJitter: 0.35, minimumDepth: 0 });
    expect(jitterSlider().value).toBe("0.35");
    expect(screen.getByText("35%")).toBeTruthy();

    fireEvent.change(jitterSlider(), { target: { value: "0" } });
    expect(grainNow()).not.toHaveProperty("texture");
  });

  it("최소 깊이는 엔진 범위 0~100% 로 값을 쓴다", () => {
    const { grainNow } = setup({ texture: { mode: "multiply", depth: 0.6, depthJitter: 0.5 } });
    const slider = minimumDepthSlider();
    expect(slider.disabled).toBe(false);
    expect([slider.min, slider.max, slider.value]).toEqual([
      String(STUDIO_BRUSH_TEXTURE_LIMITS_V1.minimumDepth.min),
      String(STUDIO_BRUSH_TEXTURE_LIMITS_V1.minimumDepth.max),
      "0",
    ]);
    fireEvent.change(slider, { target: { value: "0.4" } });
    expect(grainNow().amount).toBe(0.6);
    expect(grainNow().texture).toMatchObject({ mode: "multiply", depth: 0.6, depthJitter: 0.5, minimumDepth: 0.4 });
    expect(minimumDepthSlider().value).toBe("0.4");
    expect(screen.getByText("40%")).toBeTruthy();
  });

  it("깊이 흔들림이 0 이면 최소 깊이를 잠그고 이유를 접근성 설명으로 알린다", () => {
    const reason = KO["studio.brushGrainTexture.minimumDepthInactive"];
    setup({ texture: { mode: "height", depth: 0.6, minimumDepth: 0.25 } });
    const locked = minimumDepthSlider();
    // 숨기지 않고 잠근다: 값은 그대로 보인다.
    expect(locked.disabled).toBe(true);
    expect(locked.value).toBe("0.25");
    expect(screen.getByText("25%")).toBeTruthy();
    const reasonId = locked.getAttribute("aria-describedby");
    expect(reasonId).toBeTruthy();
    expect(document.getElementById(reasonId ?? "")?.textContent).toBe(reason);

    // 흔들림을 올리면 풀리고 이유도 사라진다.
    fireEvent.change(jitterSlider(), { target: { value: "0.2" } });
    const unlocked = minimumDepthSlider();
    expect(unlocked.disabled).toBe(false);
    expect(unlocked.hasAttribute("aria-describedby")).toBe(false);
    expect(screen.queryByText(reason)).toBeNull();

    // 다시 0 으로 내리면 잠긴다.
    fireEvent.change(jitterSlider(), { target: { value: "0" } });
    expect(minimumDepthSlider().disabled).toBe(true);
    expect(screen.getByText(reason)).toBeTruthy();
  });

  it("깊이 컨트롤이 걸린 섹션은 흔들림이 0 이어도 최소 깊이를 풀어 둔다", () => {
    const { grainNow } = setup({ texture: { mode: "multiply", depth: 0.6, depthControl: { source: "pressure", strength: 0.8 } } });
    const slider = minimumDepthSlider();
    expect(slider.disabled).toBe(false);
    expect(slider.hasAttribute("aria-describedby")).toBe(false);
    fireEvent.change(slider, { target: { value: "0.3" } });
    expect(grainNow().texture).toMatchObject({
      minimumDepth: 0.3,
      depthControl: { source: "pressure", strength: 0.8, curve: 1, invert: false },
    });
  });

  it("체크박스 셋은 각자 값만 켜고, 끄면 섹션이 사라진다", () => {
    const boxes = [
      { label: "질감 뒤집기", on: { invert: true } },
      { label: "부드러운 질감", on: { soft: true } },
      { label: "지우개에서 질감 반전", on: { invertForEraser: true } },
    ];
    for (const { label, on } of boxes) {
      const { grainNow } = setup();
      expect(checkbox(label).checked).toBe(false);
      fireEvent.click(checkbox(label));
      expect(grainNow().amount).toBe(0.6);
      expect(grainNow().texture).toEqual({
        depthControl: null,
        mode: "multiply",
        depth: 0.6,
        depthJitter: 0,
        minimumDepth: 0,
        brightness: 0,
        contrast: 0,
        invert: false,
        ...on,
      });
      expect(checkbox(label).checked).toBe(true);
      for (const other of boxes) expect(checkbox(other.label).checked).toBe(other.label === label);

      fireEvent.click(checkbox(label));
      expect(grainNow()).not.toHaveProperty("texture");
      expect(grainNow().amount).toBe(0.6);
      expect(checkbox(label).checked).toBe(false);
      cleanup();
    }
  });

  it("옮겨 온 두 체크박스는 저장된 섹션 값을 그대로 보인다", () => {
    setup({ texture: { mode: "multiply", depth: 0.6, soft: true, invertForEraser: true } });
    expect(checkbox("부드러운 질감").checked).toBe(true);
    expect(checkbox("지우개에서 질감 반전").checked).toBe(true);
    expect(checkbox("질감 뒤집기").checked).toBe(false);
  });

  it("문구는 한국어·영어 키가 같고 빈 문구가 없다", () => {
    expect(Object.keys(STUDIO_BRUSH_GRAIN_TEXTURE_I18N_EN)).toEqual(Object.keys(KO));
    for (const text of [...Object.values(KO), ...Object.values(STUDIO_BRUSH_GRAIN_TEXTURE_I18N_EN)]) {
      expect(text.trim().length).toBeGreaterThan(0);
    }
  });
});
