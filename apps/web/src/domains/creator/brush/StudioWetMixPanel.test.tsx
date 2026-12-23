// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { studioRetouchToolHelp } from "../workspace/retouch-help";
import { StudioWetMixPanel, type StudioWetMixPanelProps } from "../workspace/StudioWetMixPanel";

import { getStudioRebelleEnvironment, resetStudioRebelleEnvironmentForTests as resetPaperEnvironment } from "./studio-rebelle-physics-store";
import { getStudioWetMixModelPreference, resetStudioWetMixModelPreference } from "./studio-wet-mix-model";
import { STUDIO_WET_MIX_PANEL_I18N_KO } from "./studio-wet-mix-panel-i18n";
import { STUDIO_WET_MIX_PREFERENCE_STORAGE_KEY } from "./studio-wet-mix-preference-storage";
import { getStudioWetMixTexturePreference, resetStudioWetMixTexturePreference } from "./studio-wet-mix-texture";
import { STUDIO_WET_MIX_TEXTURE_I18N_EN, STUDIO_WET_MIX_TEXTURE_I18N_KO } from "./studio-wet-mix-texture-i18n";

import { i18nDict, registerI18nLocaleEntries, useI18n } from "@/shared/lib/i18n";

const INITIAL_LANGUAGE = useI18n.getState().lang;

function baseProps(overrides: Partial<StudioWetMixPanelProps> = {}): StudioWetMixPanelProps {
  return {
    active: false,
    radius: 32,
    strength: 60,
    wetness: 55,
    pickup: 45,
    hardness: 0.5,
    paintColor: "#7c5cfc",
    onToggleActive: vi.fn(),
    onRadiusChange: vi.fn(),
    onStrengthChange: vi.fn(),
    onWetnessChange: vi.fn(),
    onPickupChange: vi.fn(),
    onHardnessChange: vi.fn(),
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  resetStudioWetMixModelPreference();
  resetStudioWetMixTexturePreference();
  resetPaperEnvironment();
  useI18n.setState({ lang: INITIAL_LANGUAGE });
  // 섞는 방식·물감 질감 선택은 브라우저에 기억되므로, 다음 시험이 빈 저장소에서 시작하도록 지운다.
  window.localStorage.clear();
});

describe("StudioWetMixPanel", () => {
  it("fires the armed toggle and reflects the pressed state", () => {
    const onToggleActive = vi.fn();
    const { rerender } = render(<StudioWetMixPanel {...baseProps({ onToggleActive })} />);

    const toggle = screen.getByRole("button", { name: "물감 섞어 칠하기 켜기" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(onToggleActive).toHaveBeenCalledOnce();

    rerender(<StudioWetMixPanel {...baseProps({ onToggleActive, active: true })} />);
    const off = screen.getByRole("button", { name: "물감 섞어 칠하기 끄기" });
    expect(off.getAttribute("aria-pressed")).toBe("true");
  });

  it("forwards slider changes for size, strength, wetness, pickup, hardness and the texture sliders with readouts", () => {
    const onRadiusChange = vi.fn();
    const onStrengthChange = vi.fn();
    const onWetnessChange = vi.fn();
    const onPickupChange = vi.fn();
    const onHardnessChange = vi.fn();
    render(
      <StudioWetMixPanel
        {...baseProps({
          wetness: 70,
          pickup: 30,
          onRadiusChange,
          onStrengthChange,
          onWetnessChange,
          onPickupChange,
          onHardnessChange,
        })}
      />
    );

    const sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    expect(sliders).toHaveLength(11);
    expect(screen.getByText("32px")).toBeTruthy();
    expect(screen.getByText("60%")).toBeTruthy(); // 도포량 readout
    expect(screen.getByText("70%")).toBeTruthy(); // 혼색율 readout
    expect(screen.getByText("30%")).toBeTruthy(); // 묻힘율 readout
    expect(screen.getAllByText("50%")).toHaveLength(2); // 경도 0.5 readout, 물감 양 기본 50%

    fireEvent.change(sliders[0]!, { target: { value: "64" } });
    expect(onRadiusChange).toHaveBeenLastCalledWith(64);
    fireEvent.change(sliders[1]!, { target: { value: "80" } });
    expect(onStrengthChange).toHaveBeenLastCalledWith(80);
    fireEvent.change(sliders[2]!, { target: { value: "100" } });
    expect(onWetnessChange).toHaveBeenLastCalledWith(100);
    fireEvent.change(sliders[3]!, { target: { value: "10" } });
    expect(onPickupChange).toHaveBeenLastCalledWith(10);
    fireEvent.change(sliders[4]!, { target: { value: "0.85" } });
    expect(onHardnessChange).toHaveBeenLastCalledWith(0.85);

    // Procreate Wet Mix › Dilution·Charge·Grade·Blur·Blur Jitter·Wetness Jitter: 탭 단위 선택에 쓰고, 호스트가 획을 보낼 때 읽는다.
    expect(screen.getByText("물감 흐림")).toBeTruthy();
    expect(screen.getByText("물감 양")).toBeTruthy();
    fireEvent.change(sliders[5]!, { target: { value: "30" } });
    fireEvent.change(sliders[6]!, { target: { value: "80" } });
    fireEvent.change(sliders[7]!, { target: { value: "20" } });
    fireEvent.change(sliders[8]!, { target: { value: "40" } });
    fireEvent.change(sliders[9]!, { target: { value: "25" } });
    fireEvent.change(sliders[10]!, { target: { value: "60" } });
    expect(getStudioWetMixTexturePreference()).toEqual({
      dilution: 0.3, charge: 0.8, grade: 0.2, blur: 0.4, blurJitter: 0.25, wetnessJitter: 0.6,
    });
    expect(Object.keys(STUDIO_WET_MIX_TEXTURE_I18N_EN).sort()).toEqual(Object.keys(STUDIO_WET_MIX_TEXTURE_I18N_KO).sort());
  });

  it("shows the current paint color as the pigment swatch", () => {
    render(<StudioWetMixPanel {...baseProps({ paintColor: "#ff0044" })} />);
    const swatch = screen.getByTestId("wet-mix-paint-swatch");
    expect(swatch.style.backgroundColor).toBe("rgb(255, 0, 68)");
  });

  it("announces state through the aria-live status line", () => {
    const { rerender } = render(<StudioWetMixPanel {...baseProps()} />);
    expect(screen.getByRole("status").textContent).toContain("준비됨");
    expect(screen.getByRole("status").textContent).toContain("현재 색을 새로 칠");

    rerender(<StudioWetMixPanel {...baseProps({ active: true })} />);
    expect(screen.getByRole("status").textContent).toContain("바닥색 위를 드래그");

    rerender(<StudioWetMixPanel {...baseProps({ active: true, busy: true })} />);
    expect(screen.getByRole("status").textContent).toContain("반영 중");
  });

  it("disables every control at the panel boundary and swallows interactions", () => {
    const props = baseProps({ disabled: true });
    render(<StudioWetMixPanel {...props} />);

    const toggle = screen.getByRole("button", { name: "물감 섞어 칠하기 켜기" }) as HTMLButtonElement;
    const sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    expect(toggle.disabled).toBe(true);
    expect(sliders.every((slider) => slider.disabled)).toBe(true);
    expect(toggle.className).toContain("pointer-coarse:min-h-11");
    expect(sliders[0]?.className).toContain("pointer-coarse:h-11");

    fireEvent.click(toggle);
    fireEvent.change(sliders[0]!, { target: { value: "64" } });
    expect(props.onToggleActive).not.toHaveBeenCalled();
    expect(props.onRadiusChange).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("편집용 이미지 복사본");
  });

  it("shows the four mixing models with Korean labels and keeps the default lerp pressed", () => {
    render(<StudioWetMixPanel {...baseProps()} />);
    const group = screen.getByRole("group", { name: "섞는 방식" });
    const chips = Array.from(group.querySelectorAll("button"));
    expect(chips.map((chip) => chip.textContent)).toEqual(["RGB 평균", "분광 물감", "잠재 안료", "빨노파 색상환"]);
    expect(screen.getByRole("button", { name: "섞는 방식: RGB 평균" }).getAttribute("aria-pressed")).toBe("true");
    expect(chips.filter((chip) => chip.getAttribute("aria-pressed") === "true")).toHaveLength(1);
    expect(screen.getByTestId("wet-mix-model-description").textContent).toContain("RGB 값을 그대로 평균");
    // The model chips add no sliders: five base sliders plus the six paint-control sliders.
    expect(screen.getAllByRole("slider")).toHaveLength(11);
  });

  it("selecting a model updates the shared preference read by the stroke host", () => {
    const onMixModelChange = vi.fn();
    render(<StudioWetMixPanel {...baseProps({ onMixModelChange })} />);
    fireEvent.click(screen.getByRole("button", { name: "섞는 방식: 잠재 안료" }));
    expect(getStudioWetMixModelPreference()).toBe("latent-pigment");
    expect(onMixModelChange).toHaveBeenCalledWith("latent-pigment");
    expect(screen.getByRole("button", { name: "섞는 방식: 잠재 안료" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "섞는 방식: RGB 평균" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("wet-mix-model-description").textContent).toContain("파랑과 노랑을 섞으면 맑은 초록");
  });

  it("supports a controlled model and locks the model chips with the rest of the panel", () => {
    const onMixModelChange = vi.fn();
    const { rerender } = render(
      <StudioWetMixPanel {...baseProps({ mixModel: "spectral-wgm", onMixModelChange })} />,
    );
    expect(screen.getByRole("button", { name: "섞는 방식: 분광 물감" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "섞는 방식: 빨노파 색상환" }));
    expect(onMixModelChange).toHaveBeenCalledWith("ryb");
    expect(getStudioWetMixModelPreference()).toBe("lerp");

    rerender(<StudioWetMixPanel {...baseProps({ mixModel: "spectral-wgm", onMixModelChange, busy: true })} />);
    const chip = screen.getByRole("button", { name: "섞는 방식: 잠재 안료" }) as HTMLButtonElement;
    expect(chip.disabled).toBe(true);
    fireEvent.click(chip);
    expect(onMixModelChange).toHaveBeenCalledTimes(1);
  });

  it("locks controls while busy without losing the current values", () => {
    const props = baseProps({ active: true, busy: true });
    render(<StudioWetMixPanel {...props} />);

    const sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    expect(sliders.every((slider) => slider.disabled)).toBe(true);
    expect((screen.getByRole("button", { name: "물감 섞어 칠하기 끄기" }) as HTMLButtonElement).disabled).toBe(true);
    expect(sliders[0]!.value).toBe("32");

    fireEvent.change(sliders[2]!, { target: { value: "90" } });
    expect(props.onWetnessChange).not.toHaveBeenCalled();
  });
});

/** 슬라이더마다 그 줄 맨 앞에 적힌 이름. */
function sliderLabels(sliders: readonly Element[]): (string | null | undefined)[] {
  return sliders.map((slider) => slider.closest("label")?.firstChild?.textContent);
}

function paperSection(): HTMLDetailsElement {
  return screen.getByTestId("wet-mix-gravity-tilt-section") as HTMLDetailsElement;
}

/** 종이 기울기·건조 구역의 접힌 줄에 보이는 [구역 제목, 지금 상태]. */
function paperSummary(): (string | null)[] {
  return Array.from(paperSection().querySelectorAll("summary > span"), (node) => node.textContent);
}

/** 브라우저가 구역을 펼 때처럼 open 을 켜고 toggle 을 알린다. */
function openPaperSection(): void {
  const details = paperSection();
  details.open = true;
  fireEvent(details, new Event("toggle"));
}

/** 섞는 방식 묶음의 칩마다 [보이는 이름, 읽어 주는 이름, 설명(title)] 과 선택된 방식 아래의 설명 한 줄. */
function modelGroupCopy(groupName: string): { readonly chips: (string | null)[][]; readonly description: string | null } {
  const group = screen.getByRole("group", { name: groupName });
  return {
    chips: Array.from(group.querySelectorAll("button"), (chip) => [
      chip.textContent, chip.getAttribute("aria-label"), chip.getAttribute("title"),
    ]),
    description: screen.getByTestId("wet-mix-model-description").textContent,
  };
}

/** 펼친 종이 기울기·건조 구역의 슬라이더 이름과 칩마다 [보이는 이름, 읽어 주는 이름]. */
function paperSectionCopy(): { readonly sliders: (string | null | undefined)[]; readonly chips: (string | null)[][] } {
  return {
    sliders: sliderLabels(Array.from(paperSection().querySelectorAll('input[type="range"]'))),
    chips: Array.from(paperSection().querySelectorAll("button"), (chip) => [chip.textContent, chip.getAttribute("aria-label")]),
  };
}

/** 칩을 눌러 가며 접힌 줄의 상태 표시를 모은다: 말리기 → 다시 적시기 → 수평 복원. */
function paperStatusesAfterEachChip(): (string | null | undefined)[] {
  return Array.from(paperSection().querySelectorAll("button"), (chip) => {
    fireEvent.click(chip);
    return paperSummary()[1];
  });
}

const KOREAN_MODEL_GROUP = {
  chips: [
    ["RGB 평균", "섞는 방식: RGB 평균", "지금까지 쓰던 방식이에요. 두 색의 RGB 값을 그대로 평균해요."],
    ["분광 물감", "섞는 방식: 분광 물감", "빛의 파장별 반사율로 섞어서 실제 물감처럼 깊고 어둡게 섞여요."],
    ["잠재 안료", "섞는 방식: 잠재 안료", "물감 네 가지의 농도로 섞어서 파랑과 노랑을 섞으면 맑은 초록이 돼요. 처음 쓸 때 혼합표를 한 번 만들어요."],
    ["빨노파 색상환", "섞는 방식: 빨노파 색상환", "빨강, 노랑, 파랑 전통 색상환을 따라 섞어요."],
  ],
  description: "지금까지 쓰던 방식이에요. 두 색의 RGB 값을 그대로 평균해요.",
};
const KOREAN_PAPER_SECTION = {
  sliders: ["좌우 기울기", "상하 기울기"],
  chips: [["말리기", "종이 말리기"], ["다시 적시기", "종이 다시 적시기"], ["수평 복원", "기울기 및 건조 초기화"]],
};

describe("StudioWetMixPanel · 번역 키로 읽는 문구", () => {
  const help = studioRetouchToolHelp("wet-mix");

  /** 패널 문구 키가 아직 등록되지 않았거나 누락된 상황을 만든다. 지우기 전 상태로 되돌리는 함수를 돌려준다. */
  function removePanelKeys(): () => void {
    const removed: Record<"ko" | "en", Record<string, string>> = { ko: {}, en: {} };
    for (const locale of ["ko", "en"] as const) {
      const dictionary = i18nDict[locale];
      if (!dictionary) continue;
      for (const key of Object.keys(STUDIO_WET_MIX_PANEL_I18N_KO)) {
        const value = dictionary[key];
        if (value !== undefined) removed[locale][key] = value;
        delete dictionary[key];
      }
    }
    return () => {
      registerI18nLocaleEntries("ko", removed.ko);
      registerI18nLocaleEntries("en", removed.en);
    };
  }

  it("한국어 화면은 사전의 한국어 문구를 그대로 보여 준다", () => {
    const { rerender } = render(<StudioWetMixPanel {...baseProps()} />);

    const swatch = screen.getByTestId("wet-mix-paint-swatch");
    expect(swatch.getAttribute("aria-label")).toBe("현재 칠할 색");
    expect(swatch.getAttribute("title")).toBe("현재 그리기 색이에요. 이 색이 안료로 섞여요.");

    const toggle = screen.getByRole("button", { name: `${help.actionName} 켜기` });
    expect(toggle.textContent).toBe("섞어 칠하기 시작");
    expect(toggle.getAttribute("title")).toBe(`${help.summary} 결과는 손을 뗄 때 한 획으로 반영돼요.`);
    expect(sliderLabels(screen.getAllByRole("slider")).slice(0, 5)).toEqual([
      "브러시 크기", "칠하는 양", "바닥색 섞기", "색 줍기", "가장자리 단단함",
    ]);
    expect(screen.getByText("칠하는 양(새 색)과 바닥색 섞기·색 줍기(이전 색 끌어오기)를 조절해 자연스럽게 블렌딩해요.")).toBeTruthy();

    expect(modelGroupCopy("섞는 방식")).toEqual(KOREAN_MODEL_GROUP);
    expect(paperSummary()).toEqual(["중력 번짐 기울기 · 건조 조절", "수평"]);
    openPaperSection();
    expect(paperSectionCopy()).toEqual(KOREAN_PAPER_SECTION);
    expect(paperStatusesAfterEachChip()).toEqual(["건조", "재적심", "수평"]);
    // 기울어 있으면 상태 자리에 각도를 그대로 보여 준다(번역할 문구가 아니다).
    fireEvent.change(screen.getAllByRole("slider")[11]!, { target: { value: "12" } });
    expect(paperSummary()[1]).toBe("12°/0°");

    rerender(<StudioWetMixPanel {...baseProps({ active: true })} />);
    expect(screen.getByRole("button", { name: `${help.actionName} 끄기` }).textContent).toBe("섞어 칠하기 끝내기");
  });

  it.each(["ko", "en"])("키가 사전에 없으면(%s 화면) 섞는 방식 칩과 종이 기울기·건조 구역이 한국어 문구로 보인다", (lang) => {
    const restorePanelKeys = removePanelKeys();
    try {
      useI18n.setState({ lang });
      render(<StudioWetMixPanel {...baseProps()} />);

      expect(modelGroupCopy("섞는 방식")).toEqual(KOREAN_MODEL_GROUP);
      fireEvent.click(screen.getByRole("button", { name: "섞는 방식: 빨노파 색상환" }));
      expect(screen.getByTestId("wet-mix-model-description").textContent).toBe("빨강, 노랑, 파랑 전통 색상환을 따라 섞어요.");

      expect(paperSummary()).toEqual(["중력 번짐 기울기 · 건조 조절", "수평"]);
      openPaperSection();
      expect(paperSectionCopy()).toEqual(KOREAN_PAPER_SECTION);
      expect(paperStatusesAfterEachChip()).toEqual(["건조", "재적심", "수평"]);

      // 나머지 문구도 키 이름이 아니라 한국어 문구로 보인다(자리 표시도 채워진다).
      expect(screen.getByTestId("wet-mix-paint-swatch").getAttribute("aria-label")).toBe("현재 칠할 색");
      const toggle = screen.getByRole("button", { name: `${help.actionName} 켜기` });
      expect(toggle.textContent).toBe("섞어 칠하기 시작");
      expect(toggle.getAttribute("title")).toBe(`${help.summary} 결과는 손을 뗄 때 한 획으로 반영돼요.`);
      expect(sliderLabels(screen.getAllByRole("slider")).slice(0, 5)).toEqual([
        "브러시 크기", "칠하는 양", "바닥색 섞기", "색 줍기", "가장자리 단단함",
      ]);
    } finally {
      cleanup();
      restorePanelKeys();
    }
  });

  it("영어 화면에서는 등록된 영어 문구로 보이고, 도구 이름과 요약은 자리에 끼워 넣는다", () => {
    useI18n.setState({ lang: "en" });
    const { rerender } = render(<StudioWetMixPanel {...baseProps()} />);

    const swatch = screen.getByTestId("wet-mix-paint-swatch");
    expect(swatch.getAttribute("aria-label")).toBe("Current paint color");
    expect(swatch.getAttribute("title")).toBe("This is the current drawing color. It mixes in as the pigment.");
    const toggle = screen.getByRole("button", { name: `Turn on ${help.actionName}` });
    expect(toggle.textContent).toBe("Start mix painting");
    expect(toggle.getAttribute("title")).toBe(`${help.summary} The result is applied as one stroke when you release.`);
    expect(sliderLabels(screen.getAllByRole("slider")).slice(0, 5)).toEqual([
      "Brush size", "Paint amount", "Canvas color mix", "Color pickup", "Edge hardness",
    ]);
    expect(screen.getByText(
      "Adjust paint amount (new color), canvas color mix and color pickup (pulling in earlier color) for a natural blend.",
    )).toBeTruthy();

    expect(modelGroupCopy("Mixing method")).toEqual({
      chips: [
        ["RGB average", "Mixing method: RGB average", "The method used until now. It averages the RGB values of the two colors."],
        ["Spectral paint", "Mixing method: Spectral paint", "Mixes by reflectance at each wavelength of light, so colors blend deep and dark like real paint."],
        ["Latent pigment", "Mixing method: Latent pigment", "Mixes by the concentration of four paints, so blue and yellow make a clear green. It builds a mixing table once on first use."],
        ["RYB color wheel", "Mixing method: RYB color wheel", "Mixes along the traditional red, yellow and blue color wheel."],
      ],
      description: "The method used until now. It averages the RGB values of the two colors.",
    });
    expect(screen.getByRole("button", { name: "Mixing method: RGB average" }).getAttribute("aria-pressed")).toBe("true");

    expect(paperSummary()).toEqual(["Gravity bleed tilt · Drying", "Level"]);
    openPaperSection();
    expect(paperSectionCopy()).toEqual({
      sliders: ["Left–right tilt", "Up–down tilt"],
      chips: [["Dry", "Dry the paper"], ["Rewet", "Rewet the paper"], ["Reset to level", "Reset tilt and drying"]],
    });
    expect(paperStatusesAfterEachChip()).toEqual(["Dry", "Rewet", "Level"]);

    rerender(<StudioWetMixPanel {...baseProps({ active: true })} />);
    expect(screen.getByRole("button", { name: `Turn off ${help.actionName}` }).textContent).toBe("Stop mix painting");
  });

  it("펼친 종이 기울기·건조 구역만 다음 획부터 적용된다고 알려 주고, 키가 없으면 한국어 문구로 보인다", () => {
    const hint = (): string | null | undefined => screen.queryByTestId("wet-mix-paper-environment-hint")?.textContent;
    const korean = "다음에 그리는 획부터 적용돼요. 이미 그린 획은 바뀌지 않아요.";

    render(<StudioWetMixPanel {...baseProps()} />);
    expect(hint()).toBeUndefined();
    openPaperSection();
    expect(hint()).toBe(korean);
    cleanup();

    useI18n.setState({ lang: "en" });
    render(<StudioWetMixPanel {...baseProps()} />);
    openPaperSection();
    expect(hint()).toBe("Applies to the strokes you draw next. Strokes you already drew stay the same.");
    cleanup();

    const restorePanelKeys = removePanelKeys();
    try {
      for (const lang of ["ko", "en"]) {
        useI18n.setState({ lang });
        render(<StudioWetMixPanel {...baseProps()} />);
        openPaperSection();
        expect(hint()).toBe(korean);
        cleanup();
      }
    } finally {
      cleanup();
      restorePanelKeys();
    }
  });
});

describe("StudioWetMixPanel · 말리기·다시 적시기 칩", () => {
  it.each([
    ["종이 말리기", "dry", "건조"],
    ["종이 다시 적시기", "rewet", "재적심"],
  ] as const)("켜진 '%s' 칩을 다시 누르면 기울기는 그대로 두고 자동 건조로 돌아간다", (chipName, mode, status) => {
    render(<StudioWetMixPanel {...baseProps()} />);
    openPaperSection();
    const chip = (): HTMLElement => screen.getByRole("button", { name: chipName });

    fireEvent.click(chip());
    expect(getStudioRebelleEnvironment().dryingMode).toBe(mode);
    expect(paperSummary()[1]).toBe(status);
    expect(chip().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(chip());
    expect(getStudioRebelleEnvironment().dryingMode).toBe("auto");
    expect(paperSummary()[1]).toBe("수평");
    expect(chip().getAttribute("aria-pressed")).toBe("false");

    // 수평 복원과 달리 기울기를 지우지 않는다.
    fireEvent.change(screen.getAllByRole("slider")[11]!, { target: { value: "12" } });
    fireEvent.click(chip());
    fireEvent.click(chip());
    expect(getStudioRebelleEnvironment()).toMatchObject({ tiltXDeg: 12, tiltYDeg: 0, dryingMode: "auto" });
    expect(paperSummary()[1]).toBe("12°/0°");
  });

  it("꺼진 칩을 누르면 지금처럼 물 펄스를 한 번 보내고, 끌 때는 보내지 않는다", () => {
    render(<StudioWetMixPanel {...baseProps()} />);
    openPaperSection();
    const before = getStudioRebelleEnvironment().wetPulseCount;

    fireEvent.click(screen.getByRole("button", { name: "종이 말리기" }));
    expect(getStudioRebelleEnvironment()).toMatchObject({ dryingMode: "dry", wetPulseCount: before + 1 });
    fireEvent.click(screen.getByRole("button", { name: "종이 다시 적시기" }));
    expect(getStudioRebelleEnvironment()).toMatchObject({ dryingMode: "rewet", wetPulseCount: before + 2 });
    fireEvent.click(screen.getByRole("button", { name: "종이 다시 적시기" }));
    expect(getStudioRebelleEnvironment()).toMatchObject({ dryingMode: "auto", wetPulseCount: before + 2 });
  });
});

describe("StudioWetMixPanel · 브라우저에 기억하는 선택", () => {
  const storedRecord = (): string | null => window.localStorage.getItem(STUDIO_WET_MIX_PREFERENCE_STORAGE_KEY);

  it("패널을 여는 것만으로는 저장소에 쓰지 않고, 고른 섞는 방식과 물감 질감은 바로 기억한다", () => {
    render(<StudioWetMixPanel {...baseProps()} />);
    expect(storedRecord()).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "섞는 방식: 분광 물감" }));
    expect(storedRecord()).toBe('{"version":1,"mixModel":"spectral-wgm"}');
    fireEvent.change(screen.getAllByRole("slider")[8]!, { target: { value: "40" } }); // 물감 흐림
    expect(JSON.parse(storedRecord() ?? "null")).toEqual({
      version: 1,
      mixModel: "spectral-wgm",
      texture: { dilution: 0, charge: 0.5, grade: 0, blur: 0.4, blurJitter: 0, wetnessJitter: 0 },
    });
  });

  it("호스트가 섞는 방식을 넘겨 주는 패널은 기억된 선택을 바꾸지 않는다", () => {
    render(<StudioWetMixPanel {...baseProps({ mixModel: "spectral-wgm", onMixModelChange: vi.fn() })} />);
    fireEvent.click(screen.getByRole("button", { name: "섞는 방식: 빨노파 색상환" }));
    expect(storedRecord()).toBeNull();
  });

  it("고른 섞는 방식과 물감 질감이 다시 연 패널에 그대로 나온다", async () => {
    render(<StudioWetMixPanel {...baseProps()} />);
    fireEvent.click(screen.getByRole("button", { name: "섞는 방식: 잠재 안료" }));
    fireEvent.change(screen.getAllByRole("slider")[8]!, { target: { value: "40" } }); // 물감 흐림
    cleanup();

    // 저장소는 그대로 두고 모듈 상태만 새로 만든다 — 탭을 다시 연 것과 같다.
    vi.resetModules();
    const reopened = await import("../workspace/StudioWetMixPanel");
    expect(reopened.StudioWetMixPanel).not.toBe(StudioWetMixPanel);
    render(<reopened.StudioWetMixPanel {...baseProps()} />);

    expect(screen.getByRole("button", { name: "섞는 방식: 잠재 안료" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "섞는 방식: RGB 평균" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("wet-mix-model-description").textContent).toContain("파랑과 노랑을 섞으면 맑은 초록");
    const sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    expect(sliders[8]!.value).toBe("40");
    expect(sliderLabels(sliders)[8]).toBe("물감 흐림");
    expect(sliders[6]!.value).toBe("50"); // 물감 양은 기본값 그대로
  });

  it("기억된 값을 읽을 수 없으면 다시 연 패널은 기본 선택으로 시작한다", async () => {
    window.localStorage.setItem(STUDIO_WET_MIX_PREFERENCE_STORAGE_KEY, '{"version":1,"mixModel":"oil","texture":"thick"}');
    vi.resetModules();
    const reopened = await import("../workspace/StudioWetMixPanel");
    render(<reopened.StudioWetMixPanel {...baseProps()} />);

    expect(screen.getByRole("button", { name: "섞는 방식: RGB 평균" }).getAttribute("aria-pressed")).toBe("true");
    const sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    expect(sliders.slice(5).map((slider) => slider.value)).toEqual(["0", "50", "0", "0", "0", "0"]);
  });

  /** 읽을 수는 있지만 다시 직렬화하지는 못할 만큼 깊게 중첩된 배열(손으로 고친 기록이나 같은 출처의 다른 스크립트가 남길 수 있다). */
  const DEEP = `${"[".repeat(100_000)}${"]".repeat(100_000)}`;

  /** 섞는 방식 칩 가운데 눌려 있는 것의 이름. */
  function pressedModelChips(): (string | null)[] {
    return Array.from(screen.getByTestId("wet-mix-model-group").querySelectorAll('button[aria-pressed="true"]'), (chip) => chip.textContent);
  }

  it("기억된 기록의 질감 자리에 다시 쓸 수 없는 값이 있어도, 고른 섞는 방식이 칩에 바로 반영되고 기억된다", async () => {
    window.localStorage.setItem(STUDIO_WET_MIX_PREFERENCE_STORAGE_KEY, `{"version":1,"mixModel":"ryb","texture":${DEEP}}`);
    vi.resetModules();
    const reopened = await import("../workspace/StudioWetMixPanel");
    render(<reopened.StudioWetMixPanel {...baseProps()} />);
    expect(pressedModelChips()).toEqual(["빨노파 색상환"]);

    fireEvent.click(screen.getByRole("button", { name: "섞는 방식: 분광 물감" }));
    expect(pressedModelChips()).toEqual(["분광 물감"]);
    expect(screen.getByTestId("wet-mix-model-description").textContent).toContain("빛의 파장별 반사율");
    expect(storedRecord()).toBe('{"version":1,"mixModel":"spectral-wgm"}');
  });

  it("기억된 기록의 섞는 방식 자리에 다시 쓸 수 없는 값이 있어도, 옮긴 물감 질감 슬라이더가 바로 반영되고 기억된다", async () => {
    window.localStorage.setItem(STUDIO_WET_MIX_PREFERENCE_STORAGE_KEY, `{"version":1,"mixModel":${DEEP},"texture":{"blur":0.4}}`);
    vi.resetModules();
    const reopened = await import("../workspace/StudioWetMixPanel");
    render(<reopened.StudioWetMixPanel {...baseProps()} />);
    const sliders = screen.getAllByRole("slider") as HTMLInputElement[];
    expect(sliderLabels(sliders).slice(7, 9)).toEqual(["결 깊이", "물감 흐림"]);
    expect(sliders[8]!.value).toBe("40");

    fireEvent.change(sliders[7]!, { target: { value: "20" } });
    expect(sliders[7]!.value).toBe("20");
    expect(storedRecord()).toBe('{"version":1,"texture":{"dilution":0,"charge":0.5,"grade":0.2,"blur":0.4,"blurJitter":0,"wetnessJitter":0}}');
  });
});
