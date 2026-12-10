import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { STUDIO_LAYER_QUICK_ACTION_CATEGORIES, STUDIO_LAYER_QUICK_ACTION_IDS } from "./studio-layer-quick-action-kernels";
import {
  QUICK_ACTION_CATEGORY_COPY,
  QUICK_ACTION_HINT_COPY,
  QUICK_ACTION_LABEL_COPY,
  QUICK_ACTION_RESULT_COPY,
} from "./studio-layer-quick-actions-copy";

import { findForbiddenAliases, findToneViolations, violatesErrorPattern } from "@/shared/language";
import { resolveI18nValue } from "@/shared/lib/i18n";

import "./studio-photo-filter-actions-i18n";

// 포토 필터 스위트 퀵 액션·예시 미리보기 문구 사전의 계약(studio-expanded-tool-sample-i18n.test.ts와 같은 방식): ko/en 키가
// 짝을 이루고(en에 한글 없음, 자리표시 같음), 화면·문구 표가 쓰는 키는 모두 등록돼 있고 등록한 키는 모두 쓰이며, 소스의
// 한국어 기본 문구는 사전의 ko 값과 같다. "적용됨"류 문구는 반영을 확인한 뒤 보이는 status.applied* 키에만 있고,
// 예시 미리보기 문구는 레이어에 쓰지 않는다고 밝힌다.

const HANGUL = /[가-힣]/u;
const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8");
const DICTIONARY = read("./studio-photo-filter-actions-i18n.ts");
const CONSUMERS: Readonly<Record<string, string>> = {
  section: read("./StudioLayerQuickActionsSection.tsx"),
  copy: read("./studio-layer-quick-actions-copy.ts"),
  suite: read("./StudioPhotoshopFeatureSuitePanel.tsx"),
};
const ALL_CONSUMERS = Object.values(CONSUMERS).join("\n");
const OWNED_KEY = /^studio\.photoFilterActions\.[A-Za-z0-9.]+$/u;
const OWNED_KEY_LITERAL = /"(studio\.photoFilterActions\.[A-Za-z0-9.]+)"/gu;
const APPLIED_KO = /적용됨|적용했어요|바꿨어요|가렸어요/u;
const APPLIED_EN = /\bapplied\b|\bchanged \{percent\}/iu;

function unescapeLiteral(raw: string): string {
  const value: unknown = JSON.parse(`"${raw}"`);
  if (typeof value !== "string") throw new Error(`문자열이 아니에요: ${raw}`);
  return value;
}

function blocks(): Record<"ko" | "en", Record<string, string>> {
  const result: Record<string, Record<string, string>> = {};
  for (const match of DICTIONARY.matchAll(/registerI18nLocaleEntries\("(ko|en)", \{([\s\S]*?)\}\);/gu)) {
    const entries: Record<string, string> = {};
    for (const entry of (match[2] ?? "").matchAll(/"([^"]+)":\s*"((?:[^"\\]|\\.)*)"/gu)) {
      entries[entry[1] ?? ""] = unescapeLiteral(entry[2] ?? "");
    }
    result[match[1] ?? ""] = entries;
  }
  return { ko: result.ko ?? {}, en: result.en ?? {} };
}

const placeholders = (text: string) => [...text.matchAll(/\{([A-Za-z0-9_]+)\}/gu)].map((match) => match[1]).sort();

/** t("키", [값,] "기본 문구")·["키", "기본 문구"] 문구 표를 모은다. */
function consumerFallbacks(): Array<{ key: string; fallback: string }> {
  const pairs: Array<{ key: string; fallback: string }> = [];
  const patterns = [
    /\bt\(\s*"(studio\.[A-Za-z0-9.]+)",(?:[^"\n]*?)"((?:[^"\\]|\\.)*)"\s*\)/gu,
    /\["(studio\.[A-Za-z0-9.]+)",\s*"((?:[^"\\]|\\.)*)"\]/gu,
  ];
  for (const pattern of patterns) {
    for (const match of ALL_CONSUMERS.matchAll(pattern)) {
      const key = match[1] ?? "";
      if (OWNED_KEY.test(key)) pairs.push({ key, fallback: unescapeLiteral(match[2] ?? "") });
    }
  }
  return pairs;
}

describe("포토 필터 스위트 퀵 액션 문구 사전", () => {
  const { ko, en } = blocks();

  it("ko/en 키가 짝을 이루고 en에는 한글이 없으며 자리표시가 같다", () => {
    expect(Object.keys(ko).length).toBeGreaterThan(60);
    expect(Object.keys(en).sort()).toEqual(Object.keys(ko).sort());
    for (const key of Object.keys(ko)) {
      expect(OWNED_KEY.test(key), `소유하지 않는 키: ${key}`).toBe(true);
      expect((ko[key] ?? "").trim(), `빈 ko: ${key}`).not.toBe("");
      expect((en[key] ?? "").trim(), `빈 en: ${key}`).not.toBe("");
      expect(HANGUL.test(en[key] ?? ""), `en 한글: ${key}`).toBe(false);
      expect(placeholders(en[key] ?? ""), `자리표시: ${key}`).toEqual(placeholders(ko[key] ?? ""));
    }
  });

  it("ko 문구는 해요체·정본 용어를 쓰고, 실패를 알리는 문구는 다음 행동을 함께 안내한다", () => {
    for (const [key, text] of Object.entries(ko)) {
      expect(findToneViolations(text, "polite").map((entry) => entry.sentence), `합니다체: ${key}`).toEqual([]);
      expect(findForbiddenAliases(text), `금지 별칭: ${key}`).toEqual([]);
      expect(violatesErrorPattern(text), `다음 행동 없음: ${key}`).toBe(false);
    }
  });

  it("적용됨·바꿨어요류 문구는 반영 확인 뒤에만 쓰는 status.applied* 키에만 있다", () => {
    const appliedKeys: readonly string[] = Object.values(QUICK_ACTION_RESULT_COPY)
      .map(([key]) => key)
      .filter((key) => key.includes(".status.applied"));
    expect(appliedKeys).toHaveLength(3);
    for (const [key, text] of Object.entries(ko)) {
      expect(APPLIED_KO.test(text), `ko 적용 주장: ${key}`).toBe(appliedKeys.includes(key));
    }
    for (const [key, text] of Object.entries(en)) {
      expect(APPLIED_EN.test(text), `en 적용 주장: ${key}`).toBe(appliedKeys.includes(key));
    }
  });

  it("예시 미리보기 문구는 레이어에 쓰지 않는다고 밝힌다", () => {
    for (const key of ["studio.photoFilterActions.webFilter.sampleNote", "studio.photoFilterActions.adjustmentSample.readout"]) {
      expect(ko[key], key).toContain("레이어에는 쓰지 않아요");
      expect(en[key], key).toMatch(/not written to your layer/u);
    }
  });

  it("퀵 액션 13종·분류 4종마다 이름과 설명 문구가 있다", () => {
    for (const actionId of STUDIO_LAYER_QUICK_ACTION_IDS) {
      expect(ko[QUICK_ACTION_LABEL_COPY[actionId][0]], `${actionId} 이름`).toBe(QUICK_ACTION_LABEL_COPY[actionId][1]);
      expect(ko[QUICK_ACTION_HINT_COPY[actionId][0]], `${actionId} 설명`).toBe(QUICK_ACTION_HINT_COPY[actionId][1]);
    }
    for (const category of STUDIO_LAYER_QUICK_ACTION_CATEGORIES) {
      expect(ko[QUICK_ACTION_CATEGORY_COPY[category.id][0]], category.id).toBe(QUICK_ACTION_CATEGORY_COPY[category.id][1]);
    }
  });

  it("모듈을 불러오면 ko·en 사전에 그대로 등록된다", () => {
    for (const key of Object.keys(ko)) {
      expect(resolveI18nValue("ko", key), key).toBe(ko[key]);
      expect(resolveI18nValue("en", key), key).toBe(en[key]);
    }
  });

  it("화면이 쓰는 키는 모두 등록돼 있고 등록한 키는 모두 쓰인다", () => {
    const referenced = new Set([...ALL_CONSUMERS.matchAll(OWNED_KEY_LITERAL)].map((match) => match[1] ?? ""));
    expect([...referenced].filter((key) => !(key in ko)).sort(), "등록되지 않은 키").toEqual([]);
    expect(Object.keys(ko).filter((key) => !referenced.has(key)).sort(), "쓰이지 않는 키").toEqual([]);
  });

  it("퀵 액션 화면·스위트 청크가 사전을 등록하고, 문구 표 모듈은 사전을 싣지 않는다", () => {
    const sideEffect = 'import "./studio-photo-filter-actions-i18n";';
    expect(CONSUMERS.section).toContain(sideEffect);
    expect(CONSUMERS.suite).toContain(sideEffect);
    expect(CONSUMERS.copy).not.toContain(sideEffect);
  });

  it("소스의 한국어 기본 문구는 사전의 ko 값과 같다", () => {
    const pairs = consumerFallbacks();
    for (const { key, fallback } of pairs) expect(fallback, key).toBe(ko[key]);
    const compared = new Set(pairs.map((pair) => pair.key));
    expect(Object.keys(ko).filter((key) => !compared.has(key)), "기본 문구를 비교하지 못한 키").toEqual([]);
  });
});
