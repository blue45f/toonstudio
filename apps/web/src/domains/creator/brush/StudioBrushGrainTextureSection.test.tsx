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
  type StudioBrushTextureCombineModeV1,
} from "./studio-brush-texture-combine";
import { StudioBrushGrainTextureSection } from "./StudioBrushGrainTextureSection";

import type { NormalizedStudioBrushGrainSettings, StudioBrushGrainSettings } from "./studio-brush-material-dynamics";
import type { StudioBrushR8TextureGrainSource } from "./studio-brush-r8-grain-asset-contract";

afterEach(cleanup);

type SettingsListener = (next: NormalizedStudioBrushDynamicsSettings) => void;
type GrainTextureKey = keyof typeof KO;

/** 계약을 통과하는 종이 질감(R8) 소스. 정규화는 계약 모양만 보므로 레지스트리에 올리지 않아도 그레인 소스가 된다. */
const PAPER_SOURCE: StudioBrushR8TextureGrainSource = {
  kind: "r8-texture-v1",
  asset: {
    assetId: "grain-texture-section-paper",
    encodedSha256: `sha256:${"e".repeat(64)}`,
    decodedSha256: `sha256:${"d".repeat(64)}`,
    byteLength: 64,
    mediaType: "image/png",
    width: 16,
    height: 16,
    channel: "luminance",
    encoding: "r8-unorm",
  },
};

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
      // 편집하면 고쳐질 저장본(1% 밑의 높이 계열, 하한 밑의 최소 깊이)도 보는 것만으로는 고치지 않는다.
      { amount: 0.005, texture: { mode: "height", depth: 0.005 } },
      { amount: 0.02, texture: { mode: "linear-height", depth: 0.02, depthJitter: 1 } },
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

  it("절차적 노이즈에서 곱하기와 같거나 질감이 보이지 않거나 아주 좁게 남는 방식은 그 사실을 방식 고르기의 접근성 설명으로 알린다", () => {
    // 절차적 노이즈는 커버리지 1 에 질감을 섞어 이 다섯 방식이 다른 그림과 같아지고, 하드 믹스는 가장 어두운 점에만
    // 질감을 남긴다(렌더러 근거는 편집 규칙 시험). 여기 브러시의 그레인 대비는 프리셋 값 35% 다.
    const expected: Readonly<Record<StudioBrushTextureCombineModeV1, GrainTextureKey | null>> = {
      multiply: null,
      subtract: null,
      darken: "studio.brushGrainTexture.proceduralSameAsMultiply",
      overlay: "studio.brushGrainTexture.proceduralNoTexture",
      "color-dodge": "studio.brushGrainTexture.proceduralNoTexture",
      "color-burn": "studio.brushGrainTexture.proceduralNoTexture",
      "linear-burn": "studio.brushGrainTexture.proceduralSameAsMultiply",
      "hard-mix": "studio.brushGrainTexture.proceduralDarkestSpecks",
      height: "studio.brushGrainTexture.heightHint",
      "linear-height": "studio.brushGrainTexture.heightHint",
    };
    const proceduralKeys = [
      "studio.brushGrainTexture.proceduralSameAsMultiply",
      "studio.brushGrainTexture.proceduralNoTexture",
      "studio.brushGrainTexture.proceduralSoftNoTexture",
      "studio.brushGrainTexture.proceduralDarkestSpecks",
    ] as const;
    const described = () => document.getElementById(modeSelect().getAttribute("aria-describedby") ?? "")?.textContent;
    expect(brush({ source: PAPER_SOURCE }).grain.source).toBeDefined();
    for (const source of [null, PAPER_SOURCE]) {
      for (const mode of STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1) {
        const view = render(
          <StudioBrushGrainTextureSection settings={brush({ source, texture: { mode, depth: 0.6 } })} onSettingsChange={vi.fn<SettingsListener>()} />,
        );
        // 종이 질감(R8)은 팁 알파를 커버리지로 섞어 방식마다 그림이 달라, 높이 계열 안내만 남는다.
        const key = source === null || expected[mode] === "studio.brushGrainTexture.heightHint" ? expected[mode] : null;
        if (key === null) {
          expect(modeSelect().hasAttribute("aria-describedby")).toBe(false);
        } else {
          expect(described()).toBe(KO[key]);
        }
        for (const procedural of proceduralKeys) expect(screen.queryAllByText(KO[procedural])).toHaveLength(key === procedural ? 1 : 0);
        view.unmount();
      }
      // 부드러운 높이 계열은 절차적 노이즈에서 질감이 아예 없어 높이 안내 대신 그 사실을 알린다. 종이 질감에서는 높이 안내다.
      for (const mode of ["height", "linear-height"] as const) {
        const view = render(
          <StudioBrushGrainTextureSection settings={brush({ source, texture: { mode, depth: 0.6, soft: true } })} onSettingsChange={vi.fn<SettingsListener>()} />,
        );
        expect(described()).toBe(KO[source === null ? "studio.brushGrainTexture.proceduralSoftNoTexture" : "studio.brushGrainTexture.heightHint"]);
        view.unmount();
      }
    }
    // 하드 믹스는 그레인 대비(질감 선명도)가 0 이면 절차적 노이즈에서 질감이 아예 보이지 않는다. 종이 질감에서는 알릴 것이 없다.
    for (const source of [null, PAPER_SOURCE]) {
      const view = render(
        <StudioBrushGrainTextureSection settings={brush({ source, contrast: 0, texture: { mode: "hard-mix", depth: 0.6 } })} onSettingsChange={vi.fn<SettingsListener>()} />,
      );
      if (source === null) {
        expect(described()).toBe(KO["studio.brushGrainTexture.proceduralNoTexture"]);
      } else {
        expect(modeSelect().hasAttribute("aria-describedby")).toBe(false);
      }
      view.unmount();
    }

    // 고르는 대로 안내가 바뀐다.
    setup();
    fireEvent.change(modeSelect(), { target: { value: "overlay" } });
    expect(described()).toBe(KO["studio.brushGrainTexture.proceduralNoTexture"]);
    fireEvent.change(modeSelect(), { target: { value: "linear-burn" } });
    expect(described()).toBe(KO["studio.brushGrainTexture.proceduralSameAsMultiply"]);
    fireEvent.change(modeSelect(), { target: { value: "hard-mix" } });
    expect(described()).toBe(KO["studio.brushGrainTexture.proceduralDarkestSpecks"]);
    fireEvent.change(modeSelect(), { target: { value: "height" } });
    expect(described()).toBe(KO["studio.brushGrainTexture.heightHint"]);
    fireEvent.click(checkbox(KO["studio.brushGrainTexture.soft"]));
    expect(described()).toBe(KO["studio.brushGrainTexture.proceduralSoftNoTexture"]);
    fireEvent.click(checkbox(KO["studio.brushGrainTexture.soft"]));
    fireEvent.change(modeSelect(), { target: { value: "subtract" } });
    expect(modeSelect().hasAttribute("aria-describedby")).toBe(false);
    for (const procedural of proceduralKeys) expect(screen.queryByText(KO[procedural])).toBeNull();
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

  it("도장마다 적용하는 깊이 컨트롤이 걸린 섹션은 흔들림이 0 이어도 최소 깊이를 풀어 둔다", () => {
    const { grainNow } = setup({ texture: { mode: "multiply", depth: 0.6, depthControl: { source: "pressure", strength: 0.8, perDab: true } } });
    const slider = minimumDepthSlider();
    expect(slider.disabled).toBe(false);
    expect(slider.hasAttribute("aria-describedby")).toBe(false);
    fireEvent.change(slider, { target: { value: "0.3" } });
    expect(grainNow().texture).toMatchObject({
      minimumDepth: 0.3,
      depthControl: { source: "pressure", strength: 0.8, curve: 1, invert: false, perDab: true },
    });
  });

  it("높이 계열에서 흔들림이 획을 비울 수 있으면 최소 깊이의 하한을 올리고, 그 이유와 한계를 접근성 설명으로 알린다", () => {
    const note = KO["studio.brushGrainTexture.minimumDepthHeightFloor"];
    const { grainNow } = setup({ amount: 0.02, texture: { mode: "height", depth: 0.02 } });
    expect(minimumDepthSlider().disabled).toBe(true);
    expect(screen.queryByText(note)).toBeNull();

    // 흔들림 100% 면 획 깊이가 0 까지 뽑힐 수 있어, 깊이 2% × 최소 깊이 50% = 1% 를 지키도록 올린다.
    fireEvent.change(jitterSlider(), { target: { value: "1" } });
    expect(grainNow()).toMatchObject({ amount: 0.02, texture: { mode: "height", depth: 0.02, depthJitter: 1, minimumDepth: 0.5 } });
    const raised = minimumDepthSlider();
    expect(raised.disabled).toBe(false);
    expect([raised.min, raised.max, raised.value]).toEqual(["0.5", String(STUDIO_BRUSH_TEXTURE_LIMITS_V1.minimumDepth.max), "0.5"]);
    expect(screen.getByText("50%")).toBeTruthy();
    expect(document.getElementById(raised.getAttribute("aria-describedby") ?? "")?.textContent).toBe(note);

    // 하한 위로는 그대로 쓴다.
    fireEvent.change(raised, { target: { value: "0.8" } });
    expect(grainNow().texture).toMatchObject({ depth: 0.02, depthJitter: 1, minimumDepth: 0.8 });

    // 설명은 하한이 막지 못하는 경우를 숨기지 않는다: 높이 방식은 매끄러운 질감에서 깊이가 얕으면 색이 묻지 않을 수 있다.
    expect(note).toContain("높이 방식은 질감이 매끄러우면 깊이가 얕을 때 색이 묻지 않을 수 있어요");
    expect(STUDIO_BRUSH_GRAIN_TEXTURE_I18N_EN["studio.brushGrainTexture.minimumDepthHeightFloor"])
      .toContain("In Height, a smooth texture can still take no ink where the depth is shallow");

    // 선형 높이도 하한이 올라가면 같은 설명으로 그 이유를 알린다.
    cleanup();
    const linear = setup({ amount: 0.02, texture: { mode: "linear-height", depth: 0.02 } });
    fireEvent.change(jitterSlider(), { target: { value: "1" } });
    expect(linear.grainNow().texture).toMatchObject({ mode: "linear-height", depth: 0.02, depthJitter: 1, minimumDepth: 0.5 });
    expect(minimumDepthSlider().min).toBe("0.5");
    expect(document.getElementById(minimumDepthSlider().getAttribute("aria-describedby") ?? "")?.textContent).toBe(note);

    // 하한이 엔진 하한 그대로여도, 흔들림이 높이 방식 획의 깊이를 1/12 밑(여기서는 10% × 15% = 1.5%)으로 내릴 수
    // 있으면 같은 설명을 붙인다.
    const unraised: readonly StudioBrushGrainSettings[] = [
      { amount: 0.1, texture: { mode: "height", depth: 0.1, depthJitter: 0.85 } },
      { amount: 0.1, source: PAPER_SOURCE, texture: { mode: "height", depth: 0.1, depthJitter: 0.85 } },
    ];
    for (const grain of unraised) {
      cleanup();
      setup(grain);
      const slider = minimumDepthSlider();
      expect(slider.disabled).toBe(false);
      expect(slider.min).toBe(String(STUDIO_BRUSH_TEXTURE_LIMITS_V1.minimumDepth.min));
      expect(document.getElementById(slider.getAttribute("aria-describedby") ?? "")?.textContent).toBe(note);
    }

    // 진하기가 충분하면(가장 얕은 획도 1/12 이상이면) 하한도 설명도 없다. 높이 계열이 아닌 방식과 부드러운 높이 계열,
    // 하한이 그대로인 선형 높이도 마찬가지다.
    const unfloored: readonly StudioBrushGrainSettings[] = [
      { texture: { mode: "height", depth: 0.6, depthJitter: 0.5 } },
      { amount: 0.02, texture: { mode: "subtract", depth: 0.02, depthJitter: 1 } },
      // 부드러운 질감은 깊이가 얕을수록 질감 없이 칠해 획이 비지 않는다.
      { amount: 0.02, texture: { mode: "height", depth: 0.02, depthJitter: 1, soft: true } },
      // 선형 높이는 닿는 높이가 낮아도 패턴만큼 옅게 칠할 뿐 비지 않는다.
      { amount: 0.1, texture: { mode: "linear-height", depth: 0.1, depthJitter: 0.85 } },
    ];
    for (const grain of unfloored) {
      cleanup();
      setup(grain);
      const slider = minimumDepthSlider();
      expect(slider.disabled).toBe(false);
      expect(slider.min).toBe(String(STUDIO_BRUSH_TEXTURE_LIMITS_V1.minimumDepth.min));
      expect(slider.hasAttribute("aria-describedby")).toBe(false);
      expect(screen.queryByText(note)).toBeNull();
    }
  });

  it("가져온 브러시처럼 최소 깊이가 하한 밑에 저장돼 있으면 손잡이·접근성 값이 저장된 값을 보이고, 그 값을 고치면 하한으로 올린다", () => {
    // ABR 가져오기는 높이 방식과 깊이 흔들림·최소 깊이를 그대로 옮긴다: 깊이 5%·흔들림 100% 의 하한은 20% 다.
    const { onSettingsChange, grainNow } = setup({
      amount: 0.05,
      texture: { mode: "height", depth: 0.05, depthJitter: 1, minimumDepth: 0 },
    });
    expect(onSettingsChange).not.toHaveBeenCalled();
    // 트랙이 저장된 값까지 열려 손잡이·접근성 값·읽기값이 모두 엔진이 쓰는 0 이다(예전에는 하한 20% 로 잘려 보였다).
    expect([minimumDepthSlider().min, minimumDepthSlider().value]).toEqual(["0", "0"]);
    expect(screen.getByText("0%")).toBeTruthy();

    // 하한 밑으로 고치면 하한으로 올리고, 그 뒤로는 트랙이 하한에서 시작한다.
    fireEvent.change(minimumDepthSlider(), { target: { value: "0.1" } });
    expect(grainNow().texture).toMatchObject({ mode: "height", depth: 0.05, depthJitter: 1, minimumDepth: 0.2 });
    expect([minimumDepthSlider().min, minimumDepthSlider().value]).toEqual(["0.2", "0.2"]);
    expect(screen.getByText("20%")).toBeTruthy();
    cleanup();

    // 선형 높이도 같다: 깊이 2%·흔들림 100% 의 하한 50% 밑에 저장된 30% 를 그대로 보인다.
    const linear = setup({ amount: 0.02, texture: { mode: "linear-height", depth: 0.02, depthJitter: 1, minimumDepth: 0.3 } });
    expect(linear.onSettingsChange).not.toHaveBeenCalled();
    expect([minimumDepthSlider().min, minimumDepthSlider().value]).toEqual(["0.3", "0.3"]);
    expect(screen.getByText("30%")).toBeTruthy();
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
