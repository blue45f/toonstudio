// @vitest-environment jsdom

/**
 * 문지르기 패널의 "색 섞기" 칩과 "가장자리 단단함" 슬라이더 시험.
 *
 * 두 조절은 props 가 아니라 설정 모듈(`studio-smudge-mix-settings`)을 직접 읽고 쓴다. 그래서 여기서는 조작이 설정 모듈과
 * 브라우저 저장소(jsdom localStorage)에 닿는지, 패널을 다시 마운트하거나 모듈을 새로 불러와도 값이 이어지는지,
 * 문구가 번역 키로 읽히는지(ko·en·키 누락 시 한국어 폴백)를 본다.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioSmudgePanel, type StudioSmudgePanelProps } from "../workspace/StudioSmudgePanel";

import { STUDIO_SMUDGE_MIX_I18N_EN, STUDIO_SMUDGE_MIX_I18N_KO } from "./studio-smudge-mix-i18n";
import {
  createStudioSmudgeMixSettingsStore,
  DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS,
  getStudioSmudgeMixSettings,
  getStudioSmudgeStrokeMixOptions,
  setStudioSmudgeMixSettings,
  STUDIO_SMUDGE_MIX_SETTINGS_STORAGE_KEY,
} from "./studio-smudge-mix-settings";

import { i18nDict, registerI18nLocaleEntries, useI18n } from "@/shared/lib/i18n";

const INITIAL_LANGUAGE = useI18n.getState().lang;
const KEY = STUDIO_SMUDGE_MIX_SETTINGS_STORAGE_KEY;
const PIGMENT_HINT_KO = "물감은 파랑과 노랑이 만나면 초록이 돼요. 기본보다 조금 느려요.";

/** 이 붓만의 슬라이더. 함께 쓰는 "펜 필압" 칸은 StudioRetouchPressureControls 의 시험이 본다. */
const brushSliders = (): HTMLInputElement[] =>
  screen.getAllByRole<HTMLInputElement>("slider").filter((slider) => !slider.closest('[data-testid="retouch-pressure"]'));

function baseProps(overrides: Partial<StudioSmudgePanelProps> = {}): StudioSmudgePanelProps {
  return {
    active: false,
    radius: 28,
    strength: 45,
    onToggleActive: vi.fn(),
    onRadiusChange: vi.fn(),
    onStrengthChange: vi.fn(),
    ...overrides,
  };
}

function chip(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>("button", { name });
}

function hardnessSlider(label = "가장자리 단단함"): HTMLInputElement {
  // 라벨 글자 뒤에 읽기 값(예: "40%")이 이어지므로 앞부분으로 찾는다.
  return screen.getByRole<HTMLInputElement>("slider", { name: (accessibleName) => accessibleName.startsWith(label) });
}

/** 슬라이더 줄의 [라벨, 읽기 값]. */
function sliderRow(slider: HTMLInputElement): (string | null | undefined)[] {
  const label = slider.closest("label");
  return [label?.firstChild?.textContent, label?.querySelector("span > span")?.textContent];
}

/** 색 섞기 묶음의 화면 문구: [칩 글자, aria-label, title, 눌림] 목록과 설명 한 줄. */
function mixGroupCopy(groupName: string) {
  const group = screen.getByRole("group", { name: groupName });
  return {
    chips: within(group).getAllByRole("button").map((button) => [
      button.textContent,
      button.getAttribute("aria-label"),
      button.getAttribute("title"),
      button.getAttribute("aria-pressed"),
    ]),
    hint: within(group).getByTestId("smudge-mix-model-hint").textContent,
  };
}

afterEach(() => {
  cleanup();
  setStudioSmudgeMixSettings(DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS);
  useI18n.setState({ lang: INITIAL_LANGUAGE });
  // 선택은 브라우저에 기억되므로, 다음 시험이 빈 저장소에서 시작하도록 지운다.
  window.localStorage.clear();
});

describe("StudioSmudgePanel · 색 섞기와 가장자리 단단함", () => {
  it("기본 상태: 기본 칩이 눌려 있고, 물감 설명 한 줄과 0 % 단단함 슬라이더가 보인다", () => {
    render(<StudioSmudgePanel {...baseProps()} />);

    expect(mixGroupCopy("색 섞기")).toEqual({
      chips: [
        ["기본", "색 섞기: 기본", "지금까지 쓰던 방식이에요. 두 색의 중간 색으로 섞여요.", "true"],
        ["물감", "색 섞기: 물감", PIGMENT_HINT_KO, "false"],
      ],
      hint: PIGMENT_HINT_KO,
    });
    const slider = hardnessSlider();
    expect([slider.min, slider.max, slider.step, slider.value]).toEqual(["0", "100", "1", "0"]);
    expect(sliderRow(slider)).toEqual(["가장자리 단단함", "0%"]);
    // 슬라이더는 브러시 크기·밀기 강도 다음, 세 번째다.
    expect(brushSliders().map((item) => sliderRow(item)[0]))
      .toEqual(["브러시 크기", "밀기 강도", "가장자리 단단함"]);
    // 아무것도 고르지 않았으면 저장소에 쓰지 않는다.
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("물감을 고르면 설정 모듈과 브라우저 저장소가 바뀌고 눌림 표시가 옮겨 간다", () => {
    const props = baseProps();
    render(<StudioSmudgePanel {...props} />);

    fireEvent.click(chip("색 섞기: 물감"));
    expect(getStudioSmudgeMixSettings()).toEqual({ mixModel: "pigment", hardnessPercent: 0 });
    expect(getStudioSmudgeStrokeMixOptions()).toStrictEqual({ mixModel: "pigment" });
    expect(window.localStorage.getItem(KEY)).toBe('{"version":1,"mixModel":"pigment","hardnessPercent":0}');
    expect(chip("색 섞기: 물감").getAttribute("aria-pressed")).toBe("true");
    expect(chip("색 섞기: 기본").getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(chip("색 섞기: 기본"));
    expect(getStudioSmudgeMixSettings()).toEqual({ mixModel: "rgb", hardnessPercent: 0 });
    expect(getStudioSmudgeStrokeMixOptions()).toStrictEqual({});
    expect(chip("색 섞기: 기본").getAttribute("aria-pressed")).toBe("true");
    expect(chip("색 섞기: 물감").getAttribute("aria-pressed")).toBe("false");

    // 패널의 다른 콜백(무장·크기·강도)은 건드리지 않는다.
    expect(props.onToggleActive).not.toHaveBeenCalled();
    expect(props.onRadiusChange).not.toHaveBeenCalled();
    expect(props.onStrengthChange).not.toHaveBeenCalled();
  });

  it("단단함 슬라이더를 움직이면 설정 모듈과 브라우저 저장소가 바뀌고 읽기 값이 따라온다", () => {
    const props = baseProps();
    render(<StudioSmudgePanel {...props} />);

    fireEvent.change(hardnessSlider(), { target: { value: "40" } });
    expect(getStudioSmudgeMixSettings()).toEqual({ mixModel: "rgb", hardnessPercent: 40 });
    expect(getStudioSmudgeStrokeMixOptions()).toStrictEqual({ hardness: 0.4 });
    expect(window.localStorage.getItem(KEY)).toBe('{"version":1,"mixModel":"rgb","hardnessPercent":40}');
    expect(hardnessSlider().value).toBe("40");
    expect(sliderRow(hardnessSlider())).toEqual(["가장자리 단단함", "40%"]);

    fireEvent.change(hardnessSlider(), { target: { value: "100" } });
    expect(getStudioSmudgeStrokeMixOptions()).toStrictEqual({ hardness: 1 });
    fireEvent.change(hardnessSlider(), { target: { value: "0" } });
    expect(getStudioSmudgeStrokeMixOptions()).toStrictEqual({});
    expect(sliderRow(hardnessSlider())).toEqual(["가장자리 단단함", "0%"]);

    expect(props.onRadiusChange).not.toHaveBeenCalled();
    expect(props.onStrengthChange).not.toHaveBeenCalled();
  });

  it("브러시 크기·밀기 강도 슬라이더는 예전처럼 props 콜백으로만 나가고 설정 모듈을 건드리지 않는다", () => {
    const props = baseProps();
    render(<StudioSmudgePanel {...props} />);
    // 슬라이더 순서는 [브러시 크기, 밀기 강도, 가장자리 단단함] 이다(첫 시험이 순서를 고정한다).
    const sliders = brushSliders();

    fireEvent.change(sliders[0]!, { target: { value: "60" } });
    fireEvent.change(sliders[1]!, { target: { value: "80" } });
    expect(props.onRadiusChange).toHaveBeenCalledExactlyOnceWith(60);
    expect(props.onStrengthChange).toHaveBeenCalledExactlyOnceWith(80);
    expect(getStudioSmudgeMixSettings()).toEqual(DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS);
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("패널을 닫았다 다시 열어도(다시 마운트) 고른 값이 그대로다", () => {
    const first = render(<StudioSmudgePanel {...baseProps()} />);
    fireEvent.click(chip("색 섞기: 물감"));
    fireEvent.change(hardnessSlider(), { target: { value: "65" } });
    first.unmount();
    expect(screen.queryByRole("group", { name: "색 섞기" })).toBeNull();

    render(<StudioSmudgePanel {...baseProps()} />);
    expect(chip("색 섞기: 물감").getAttribute("aria-pressed")).toBe("true");
    expect(chip("색 섞기: 기본").getAttribute("aria-pressed")).toBe("false");
    expect(hardnessSlider().value).toBe("65");
    expect(sliderRow(hardnessSlider())).toEqual(["가장자리 단단함", "65%"]);
  });

  it("브라우저에 기억해, 모듈을 새로 불러온 패널(= 다시 연 탭)도 같은 값으로 시작한다", async () => {
    render(<StudioSmudgePanel {...baseProps()} />);
    fireEvent.click(chip("색 섞기: 물감"));
    fireEvent.change(hardnessSlider(), { target: { value: "65" } });
    expect(window.localStorage.getItem(KEY)).toBe('{"version":1,"mixModel":"pigment","hardnessPercent":65}');
    // 같은 브라우저 저장소를 읽는 새 저장소 객체.
    expect(createStudioSmudgeMixSettingsStore().get()).toEqual({ mixModel: "pigment", hardnessPercent: 65 });
    cleanup();

    vi.resetModules();
    try {
      const reloadedSettings = await import("./studio-smudge-mix-settings");
      const reloadedPanel = await import("../workspace/StudioSmudgePanel");
      expect(reloadedSettings.getStudioSmudgeMixSettings).not.toBe(getStudioSmudgeMixSettings);

      render(<reloadedPanel.StudioSmudgePanel {...baseProps()} />);
      expect(chip("색 섞기: 물감").getAttribute("aria-pressed")).toBe("true");
      expect(hardnessSlider().value).toBe("65");
      expect(reloadedSettings.getStudioSmudgeStrokeMixOptions()).toStrictEqual({ hardness: 0.65, mixModel: "pigment" });
    } finally {
      cleanup();
      vi.resetModules();
    }
  });

  it("열려 있는 패널은 설정 모듈이 밖에서 바뀌어도 따라 바뀐다", () => {
    render(<StudioSmudgePanel {...baseProps()} />);
    act(() => {
      setStudioSmudgeMixSettings({ mixModel: "pigment", hardnessPercent: 20 });
    });
    expect(chip("색 섞기: 물감").getAttribute("aria-pressed")).toBe("true");
    expect(hardnessSlider().value).toBe("20");
    expect(sliderRow(hardnessSlider())).toEqual(["가장자리 단단함", "20%"]);
  });

  it("상위에서 잠그면(disabled) 칩과 슬라이더가 잠기고 눌러도 설정이 바뀌지 않는다", () => {
    render(<StudioSmudgePanel {...baseProps({ disabled: true })} />);

    const controls = [chip("색 섞기: 기본"), chip("색 섞기: 물감"), hardnessSlider()];
    expect(controls.map((control) => control.disabled)).toEqual([true, true, true]);
    fireEvent.click(chip("색 섞기: 물감"));
    fireEvent.change(hardnessSlider(), { target: { value: "40" } });

    expect(getStudioSmudgeMixSettings()).toEqual(DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS);
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("기존 '섞기 방식 · 다른 레이어 색 참조' 구역은 그대로 있다", () => {
    const onBlendOptionsChange = vi.fn();
    const { container } = render(<StudioSmudgePanel {...baseProps({ onBlendOptionsChange })} />);

    const details = container.querySelectorAll('details[data-studio-blend-refer-options="true"]');
    expect(details).toHaveLength(1);
    expect(Array.from(details[0]!.querySelectorAll("summary > span")).map((span) => span.textContent))
      .toEqual(["섞기 방식 · 다른 레이어 색 참조", "문지르기"]);
    const select = screen.getByLabelText<HTMLSelectElement>("브러시 동작");
    expect(Array.from(select.options).map((option) => [option.value, option.textContent])).toEqual([
      ["smudge", "문질러 색 밀기"],
      ["blur", "경계 부드럽게 흐리기"],
      ["sharpen", "경계 또렷하게 살리기"],
    ]);
    expect(screen.getByLabelText<HTMLInputElement>("보이는 다른 레이어 색 함께 참조").checked).toBe(false);

    // 이 구역의 조작은 색 섞기 설정과 서로 섞이지 않는다.
    fireEvent.change(select, { target: { value: "blur" } });
    expect(onBlendOptionsChange).toHaveBeenCalledOnce();
    expect(getStudioSmudgeMixSettings()).toEqual(DEFAULT_STUDIO_SMUDGE_MIX_SETTINGS);
    fireEvent.click(chip("색 섞기: 물감"));
    expect(onBlendOptionsChange).toHaveBeenCalledOnce();
  });
});

describe("StudioSmudgePanel · 번역 키로 읽는 문구", () => {
  const KEYS = Object.keys(STUDIO_SMUDGE_MIX_I18N_KO).toSorted();
  // 키를 문자열로 읽으려고 넓힌 사전(값은 같은 객체다).
  const KO: Readonly<Record<string, string>> = STUDIO_SMUDGE_MIX_I18N_KO;
  const EN: Readonly<Record<string, string>> = STUDIO_SMUDGE_MIX_I18N_EN;
  const placeholders = (text: string): string[] => (text.match(/\{[A-Za-z]+\}/gu) ?? []).toSorted();

  /** 문구 키가 아직 등록되지 않았거나 누락된 상황을 만든다. 지우기 전 상태로 되돌리는 함수를 돌려준다. */
  function removeMixKeys(): () => void {
    const removed: Record<"ko" | "en", Record<string, string>> = { ko: {}, en: {} };
    for (const locale of ["ko", "en"] as const) {
      const dictionary = i18nDict[locale];
      if (!dictionary) continue;
      for (const key of KEYS) {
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

  it("한국어·영어 사전의 키 목록과 자리 표시가 같다", () => {
    expect(Object.keys(STUDIO_SMUDGE_MIX_I18N_EN).toSorted()).toEqual(KEYS);
    expect(KEYS).toHaveLength(7);
    for (const key of KEYS) {
      // 키가 한쪽에 없으면 빈 문구로 읽혀 아래 한글·빈 문구 확인에서 걸린다.
      const ko = KO[key] ?? "";
      const en = EN[key] ?? "";
      expect(key.startsWith("studio.smudgeMix.")).toBe(true);
      expect(placeholders(en)).toEqual(placeholders(ko));
      expect(ko).toMatch(/[가-힣]/u);
      expect(en).not.toMatch(/[가-힣]/u);
      expect(en.trim()).not.toBe("");
    }
    expect(placeholders(STUDIO_SMUDGE_MIX_I18N_KO["studio.smudgeMix.chipLabel"])).toEqual(["{label}"]);
    expect(Object.isFrozen(STUDIO_SMUDGE_MIX_I18N_KO) && Object.isFrozen(STUDIO_SMUDGE_MIX_I18N_EN)).toBe(true);
  });

  it("패널 모듈을 불러오면 두 로케일 사전에 등록된다", () => {
    for (const key of KEYS) {
      expect(KO[key]).toBeTypeOf("string");
      expect(i18nDict.ko?.[key]).toBe(KO[key]);
      expect(i18nDict.en?.[key]).toBe(EN[key]);
    }
  });

  it("영어 화면에서는 등록된 영어 문구로 보이고, 칩 이름을 자리에 끼워 넣는다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioSmudgePanel {...baseProps()} />);

    const pigmentHint = "With Pigment, blue and yellow meet as green. It is a little slower than Standard.";
    expect(mixGroupCopy("Color mixing")).toEqual({
      chips: [
        ["Standard", "Color mixing: Standard", "The mixing used so far. Two colors meet at the color halfway between them.", "true"],
        ["Pigment", "Color mixing: Pigment", pigmentHint, "false"],
      ],
      hint: pigmentHint,
    });
    expect(sliderRow(hardnessSlider("Edge hardness"))).toEqual(["Edge hardness", "0%"]);

    fireEvent.click(chip("Color mixing: Pigment"));
    expect(getStudioSmudgeMixSettings().mixModel).toBe("pigment");
  });

  it.each(["ko", "en"])("키가 사전에 없으면(%s 화면) 키 이름이 아니라 한국어 문구가 보인다", (lang) => {
    const restoreMixKeys = removeMixKeys();
    try {
      useI18n.setState({ lang });
      render(<StudioSmudgePanel {...baseProps()} />);

      expect(mixGroupCopy("색 섞기")).toEqual({
        chips: [
          ["기본", "색 섞기: 기본", "지금까지 쓰던 방식이에요. 두 색의 중간 색으로 섞여요.", "true"],
          ["물감", "색 섞기: 물감", PIGMENT_HINT_KO, "false"],
        ],
        hint: PIGMENT_HINT_KO,
      });
      expect(sliderRow(hardnessSlider())).toEqual(["가장자리 단단함", "0%"]);
    } finally {
      cleanup();
      restoreMixKeys();
    }
  });
});
