/**
 * 필터 갤러리 매개변수 명세 · 조건부 표시(visibleWhen) 시험.
 *
 * - isStudioFilterGalleryParamVisible: 규칙이 없으면 늘 보이고, 기준(토글·선택) 값이 equals 에 들 때만 보인다. 기준 값이 없거나
 *   틀리면 기본값으로 읽고, 기준 키가 명세에 없거나 토글·선택이 아니면 숨기지 않는다.
 * - paramVisibleWhen: 명세에 규칙 자료만 붙인다(함수 없음, 원본 명세는 그대로).
 * - 등록부의 모든 규칙: 기준이 같은 효과 안의 조건 없는 토글·선택이고, equals 가 그 기준이 가질 수 있는 값의 일부다.
 */
import { describe, expect, it } from "vitest";

import {
  isStudioFilterGalleryParamVisible,
  paramChoices,
  paramColor,
  paramSelect,
  paramSlider,
  paramText,
  paramToggle,
  paramVisibleWhen,
} from "./studio-filter-gallery-param-specs";
import { STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";

import type { StudioFilterGalleryParamSpec, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const FLAG = paramToggle("flag", "켜기", false);
const MODE = paramSelect("mode", "방식", paramChoices(["a", "가"], ["b", "나"], ["c", "다"]), "a");
const AMOUNT = paramSlider("amount", "양", 0, 100, 50);
const TINT = paramColor("tint", "색", "#102030");
const NOTE = paramText("note", "글자", "", 10);

/** specs 의 마지막 명세가 params 에서 보이는지. */
const shown = (specs: readonly StudioFilterGalleryParamSpec[], params: StudioFilterGalleryParams): boolean =>
  isStudioFilterGalleryParamVisible(specs[specs.length - 1]!, specs, params);

describe("isStudioFilterGalleryParamVisible", () => {
  it("규칙이 없는 명세는 값이 무엇이든 늘 보인다", () => {
    const specs = [FLAG, MODE, AMOUNT, TINT, NOTE];
    for (const spec of specs) {
      expect(isStudioFilterGalleryParamVisible(spec, specs, {}), spec.key).toBe(true);
      expect(isStudioFilterGalleryParamVisible(spec, specs, { flag: true, mode: "c", amount: 0 }), spec.key).toBe(true);
    }
  });

  it("토글 기준: 값이 equals 에 들 때만 보이고, 없거나 불리언이 아니면 기본값으로 읽는다", () => {
    const whenOn = [FLAG, paramVisibleWhen(AMOUNT, "flag", true)];
    expect(shown(whenOn, { flag: true })).toBe(true);
    expect(shown(whenOn, { flag: false })).toBe(false);
    expect(shown(whenOn, {})).toBe(false);
    expect(shown(whenOn, { flag: "true" })).toBe(false);
    expect(shown(whenOn, { flag: 1 })).toBe(false);
    // 기본값이 켜짐인 토글은 값이 없거나 틀려도 켜진 것으로 본다.
    const defaultOn = [paramToggle("flag", "켜기", true), paramVisibleWhen(AMOUNT, "flag", true)];
    expect(shown(defaultOn, {})).toBe(true);
    expect(shown(defaultOn, { flag: "no" })).toBe(true);
    expect(shown(defaultOn, { flag: false })).toBe(false);
    // 꺼졌을 때만 보이는 규칙.
    const whenOff = [FLAG, paramVisibleWhen(AMOUNT, "flag", false)];
    expect(shown(whenOff, {})).toBe(true);
    expect(shown(whenOff, { flag: true })).toBe(false);
  });

  it("선택 기준: equals 가운데 하나면 보이고, 없거나 선택지 밖이면 기본값으로 읽는다", () => {
    const rule = [MODE, paramVisibleWhen(TINT, "mode", "b", "c")];
    expect(shown(rule, { mode: "b" })).toBe(true);
    expect(shown(rule, { mode: "c" })).toBe(true);
    expect(shown(rule, { mode: "a" })).toBe(false);
    expect(shown(rule, {})).toBe(false);
    expect(shown(rule, { mode: "zzz" })).toBe(false);
    expect(shown(rule, { mode: true })).toBe(false);
    const defaultB = [paramSelect("mode", "방식", paramChoices(["a", "가"], ["b", "나"], ["c", "다"]), "b"), paramVisibleWhen(TINT, "mode", "b", "c")];
    expect(shown(defaultB, {})).toBe(true);
    expect(shown(defaultB, { mode: "zzz" })).toBe(true);
    expect(shown(defaultB, { mode: "a" })).toBe(false);
  });

  it("기준 키가 명세에 없거나 토글·선택이 아니면 숨기지 않는다", () => {
    const cases: readonly StudioFilterGalleryParams[] = [{}, { flag: true, amount: 0, tint: "#000000", note: "x" }];
    for (const params of cases) {
      expect(shown([FLAG, paramVisibleWhen(AMOUNT, "missing", true)], params)).toBe(true);
      expect(shown([AMOUNT, paramVisibleWhen(TINT, "amount", true)], params)).toBe(true);
      expect(shown([TINT, paramVisibleWhen(AMOUNT, "tint", "#000000")], params)).toBe(true);
      expect(shown([NOTE, paramVisibleWhen(AMOUNT, "note", "x")], params)).toBe(true);
    }
  });

  it("equals 의 형식이 기준 값과 다르면 맞지 않는다(글자 'true' 는 켜짐이 아니다)", () => {
    expect(shown([FLAG, paramVisibleWhen(AMOUNT, "flag", "true")], { flag: true })).toBe(false);
    expect(shown([MODE, paramVisibleWhen(AMOUNT, "mode", true)], { mode: "b" })).toBe(false);
  });

  it("기준 컨트롤이 숨어 있어도 저장된 값으로 판단한다(한 단계 규칙)", () => {
    const hiddenFlag = paramVisibleWhen(FLAG, "mode", "b");
    const specs = [MODE, hiddenFlag, paramVisibleWhen(AMOUNT, "flag", true)];
    expect(isStudioFilterGalleryParamVisible(hiddenFlag, specs, { mode: "a", flag: true })).toBe(false);
    expect(shown(specs, { mode: "a", flag: true })).toBe(true);
    expect(shown(specs, { mode: "b", flag: false })).toBe(false);
  });
});

describe("paramVisibleWhen", () => {
  it("규칙 자료만 붙이고 원본 명세는 그대로 둔다", () => {
    const ruled = paramVisibleWhen(AMOUNT, "mode", "b", "c");
    expect(ruled).toEqual({ ...AMOUNT, visibleWhen: { key: "mode", equals: ["b", "c"] } });
    expect(AMOUNT).not.toHaveProperty("visibleWhen");
    // 함수가 없는 자료라 JSON 으로 옮겨도 그대로다.
    expect(JSON.parse(JSON.stringify(ruled))).toEqual(ruled);
  });
});

/** 조건부 표시 규칙의 결함 목록(없으면 빈 배열). 기준은 같은 효과 안의 조건 없는 토글·선택이어야 하고 equals 는 그 값의 일부여야 한다. */
function visibilityRuleProblems(effects: readonly { readonly id: string; readonly params: readonly StudioFilterGalleryParamSpec[] }[]): string[] {
  const problems: string[] = [];
  for (const effect of effects) {
    for (const spec of effect.params) {
      const rule = spec.visibleWhen;
      if (!rule) continue;
      const where = `${effect.id}.${spec.key}`;
      const controller = effect.params.find((candidate) => candidate.key === rule.key);
      if (!controller) {
        problems.push(`${where}: 기준이 없다`);
        continue;
      }
      if (controller === spec) problems.push(`${where}: 자기 자신이 기준이다`);
      if (controller.visibleWhen) problems.push(`${where}: 기준에도 규칙이 있다`);
      const domain: readonly (string | boolean)[] =
        controller.control === "toggle" ? [true, false]
        : controller.control === "select" ? controller.options.map((option) => option.value)
        : [];
      if (domain.length === 0) {
        problems.push(`${where}: 기준이 토글·선택이 아니다`);
        continue;
      }
      if (rule.equals.length === 0) problems.push(`${where}: equals 가 비었다`);
      if (new Set(rule.equals).size !== rule.equals.length) problems.push(`${where}: equals 에 같은 값이 겹친다`);
      if (rule.equals.some((value) => !domain.includes(value))) problems.push(`${where}: equals 에 기준이 가질 수 없는 값이 있다`);
      if (domain.every((value) => rule.equals.includes(value))) problems.push(`${where}: 늘 보이는 규칙이다`);
    }
  }
  return problems;
}

describe("등록부의 조건부 표시 규칙", () => {
  it("규칙 검사가 잘못 적은 규칙을 종류별로 잡아낸다", () => {
    const bad = (id: string, ...params: StudioFilterGalleryParamSpec[]) => ({ id, params });
    expect(visibilityRuleProblems([
      bad("ok", FLAG, MODE, paramVisibleWhen(AMOUNT, "flag", true), paramVisibleWhen(TINT, "mode", "b", "c")),
      bad("missing", FLAG, paramVisibleWhen(AMOUNT, "nope", true)),
      bad("self", paramVisibleWhen(FLAG, "flag", true)),
      bad("chain", MODE, paramVisibleWhen(FLAG, "mode", "b"), paramVisibleWhen(AMOUNT, "flag", true)),
      bad("slider", AMOUNT, paramVisibleWhen(TINT, "amount", true)),
      bad("empty", FLAG, paramVisibleWhen(AMOUNT, "flag")),
      bad("twice", MODE, paramVisibleWhen(AMOUNT, "mode", "b", "b")),
      bad("outside", MODE, paramVisibleWhen(AMOUNT, "mode", "z"), FLAG, paramVisibleWhen(TINT, "flag", "true")),
      bad("always", FLAG, paramVisibleWhen(AMOUNT, "flag", true, false), MODE, paramVisibleWhen(TINT, "mode", "a", "b", "c")),
    ])).toEqual([
      "missing.amount: 기준이 없다",
      "self.flag: 자기 자신이 기준이다",
      "self.flag: 기준에도 규칙이 있다",
      "chain.amount: 기준에도 규칙이 있다",
      "slider.tint: 기준이 토글·선택이 아니다",
      "empty.amount: equals 가 비었다",
      "twice.amount: equals 에 같은 값이 겹친다",
      "outside.amount: equals 에 기준이 가질 수 없는 값이 있다",
      "outside.tint: equals 에 기준이 가질 수 없는 값이 있다",
      "always.amount: 늘 보이는 규칙이다",
      "always.tint: 늘 보이는 규칙이다",
    ]);
  });

  it("모든 규칙은 같은 효과의 조건 없는 토글·선택을 기준으로 삼고 그 값의 일부만 고른다", () => {
    expect(visibilityRuleProblems(STUDIO_FILTER_GALLERY_EFFECTS)).toEqual([]);
  });

  it("지금 조건부 표시를 쓰는 효과는 그라데이션 칠하기 하나다(다른 효과에 더하면 이 목록도 함께 고친다)", () => {
    const using = STUDIO_FILTER_GALLERY_EFFECTS
      .map((effect) => [effect.id, effect.params.filter((spec) => spec.visibleWhen).map((spec) => spec.key)] as const)
      .filter(([, keys]) => keys.length > 0);
    expect(using).toEqual([[
      "render.gradient",
      ["aspect", "middlePosition", "color3", "opacity3", "middle2Position", "color4", "opacity4", "middle3Position", "color5", "opacity5", "blend"],
    ]]);
  });
});
