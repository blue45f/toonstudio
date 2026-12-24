// @vitest-environment jsdom

import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EXPRESSION_PRESETS } from "../studio-pose-presets";

import { useFaceNames } from "./studio-vrm-face-i18n";
import { STUDIO_VRM_CUSTOM_EXPRESSION_TEMPLATES } from "./studio-vrm-generate-expressions";
import { setTestLanguage } from "./studio-vrm-language.test-fixture";
import { CHARACTER_PANEL_SECTIONS, EXPRESSION_ORDER, NEUTRAL_EXPRESSION_ACTION } from "./studio-vrm-poser-catalogs";
import { formatExpressionLabel } from "./studio-vrm-poser-helpers";

import { useI18n } from "@/shared/lib/i18n";

const originalLang = useI18n.getState().lang;
const namesNow = () => renderHook(() => useFaceNames()).result.current;
const TONES = ["리셋", "기본", "눈", "입모양", "시선", "커스텀", "표정"];
const EXPRESSIONS = [
  NEUTRAL_EXPRESSION_ACTION,
  ...[...EXPRESSION_ORDER, ...STUDIO_VRM_CUSTOM_EXPRESSION_TEMPLATES.map(({ id }) => id), "wink_2"]
    .map((id) => ({ id, label: formatExpressionLabel(id) })),
];

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setTestLanguage("ko");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setTestLanguage(originalLang);
});

describe("단계 · 표정 이름의 언어", () => {
  it("한국어는 데이터 표의 이름을 그대로 보인다", () => {
    const names = namesNow();
    for (const section of CHARACTER_PANEL_SECTIONS) expect(names.section(section.id)).toBe(section.label);
    for (const action of EXPRESSIONS) expect(names.expression(action)).toBe(action.label);
    for (const tone of TONES) expect(names.tone({ tone })).toBe(tone);
    for (const preset of EXPRESSION_PRESETS) {
      expect([names.preset(preset, "name"), names.preset(preset, "mood")]).toEqual([preset.label, preset.tone]);
    }
  });

  it("영어에는 빠진 이름이 없다", () => {
    setTestLanguage("en");
    const names = namesNow();
    const shown = [
      ...CHARACTER_PANEL_SECTIONS.map(({ id }) => names.section(id)),
      ...EXPRESSIONS.map(names.expression),
      ...TONES.map((tone) => names.tone({ tone })),
      ...EXPRESSION_PRESETS.flatMap((preset) => [names.preset(preset, "name"), names.preset(preset, "mood")]),
    ];
    for (const name of shown) expect(name).not.toMatch(/[가-힣]|studio\.vrm/u);
    expect(names.expression({ id: "wink_2", label: "윙크 2" })).toBe("Wink 2");
  });

  it("모델 고유 표정은 파일에 적힌 이름을 그대로 쓴다", () => {
    setTestLanguage("en");
    expect(namesNow().expression({ id: "내 얼굴_2", label: "내 얼굴 2" })).toBe("내 얼굴 2");
  });
});
