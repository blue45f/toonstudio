import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { findForbiddenAliases, findToneViolations, violatesErrorPattern } from "@/shared/language";
import { resolveI18nValue } from "@/shared/lib/i18n";

import "./studio-production-assist-i18n";

// 제작 보조 문구 사전의 계약(studio-lora-style-i18n.test.ts와 같은 방식): ko/en 키가 짝을 이루고(en에 한글 없음,
// 자리표시 같음), 화면·문구 표가 쓰는 키는 모두 등록돼 있고 등록한 키는 모두 쓰이며, 소스의 한국어 기본 문구는 사전의
// ko 값과 같다. 기본 템플릿의 고정 점수·방패 배지·'원천 차단' 문구가 되살아나지 않는지는 소스 문자열이 아니라 실제로
// 그린 화면으로 확인한다(StudioWebtoonProductionAssistPanel·StudioStoryboardBorderGripStrip·
// StudioWebtoonMasterPipelineCard 테스트, REA 12 후속).

const HANGUL = /[가-힣]/u;
const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8");
const DICTIONARY = read("./studio-production-assist-i18n.ts");
const CONSUMERS: Readonly<Record<string, string>> = {
  tabs: read("./StudioProductionAssistWardrobeWeatherTabs.tsx"),
  schemas: read("./assist/assist-webtoon-production-schemas.ts"),
  strip: read("./StudioStoryboardBorderGripStrip.tsx"),
  panel: read("./StudioWebtoonProductionAssistPanel.tsx"),
};
const ALL_CONSUMERS = Object.values(CONSUMERS).join("\n");
const OWNED_KEY = /^studio\.productionAssist\.[A-Za-z0-9.]+$/u;
const OWNED_KEY_LITERAL = /"(studio\.productionAssist\.[A-Za-z0-9.]+)"/gu;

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

describe("제작 보조 문구 사전", () => {
  const { ko, en } = blocks();

  it("ko/en 키가 짝을 이루고 en에는 한글이 없으며 자리표시가 같다", () => {
    expect(Object.keys(ko).length).toBeGreaterThanOrEqual(6);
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

  it("기본 템플릿 문구는 점수 없음을 밝히고, 점수는 AI 감수 결과 문구에만 있으며 보장 문구가 없다", () => {
    for (const [key, text] of Object.entries(ko)) {
      expect(text, key).not.toMatch(/원천 차단|고정해요|완벽|보장|100%/u);
      if (key.endsWith(".checklistTitle")) expect(text, key).toMatch(/\(기본 템플릿 · 점수 없음\)$/u);
      if (key.endsWith(".liveScore")) expect(text, key).toMatch(/AI 감수 결과|AI 점수/u);
      if (key.endsWith(".templateSummary")) expect(text, key).toMatch(/^아래 .+ 예시 템플릿이에요\. .+확인해 보세요\.$/u);
    }
    for (const [key, text] of Object.entries(en)) {
      if (key.endsWith(".checklistTitle")) expect(text, key).toMatch(/\(basic template · no score\)$/u);
    }
  });

  it("AI 점검 실패 알림은 기본 템플릿을 보인다는 사실과 다음 행동(연결 확인·다시 실행)을 함께 알린다", () => {
    const notice = ko["studio.productionAssist.liveFailed"] ?? "";
    expect(notice).toMatch(/받지 못해 기본 템플릿을 보여 드려요\./u);
    expect(notice).toMatch(/AI 연결을 확인하고 'AI로 점검하기'를 다시 눌러 보세요\.$/u);
    expect(en["studio.productionAssist.liveFailed"]).toMatch(/the basic template is shown instead\. Check your AI connection/u);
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

  it("문구를 그리는 청크가 사전을 등록한다", () => {
    const sideEffect = 'import "./studio-production-assist-i18n";';
    for (const name of ["tabs", "strip", "panel"] as const) expect(CONSUMERS[name], name).toContain(sideEffect);
  });

  it("소스의 한국어 기본 문구는 사전의 ko 값과 같다", () => {
    const pairs = consumerFallbacks();
    for (const { key, fallback } of pairs) expect(fallback, key).toBe(ko[key]);
    const compared = new Set(pairs.map((pair) => pair.key));
    expect(Object.keys(ko).filter((key) => !compared.has(key)), "기본 문구를 비교하지 못한 키").toEqual([]);
  });
});
