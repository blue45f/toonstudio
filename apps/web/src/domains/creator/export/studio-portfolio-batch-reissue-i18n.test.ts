import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { findForbiddenAliases, findToneViolations, violatesErrorPattern } from "@/shared/language";
import { resolveI18nValue } from "@/shared/lib/i18n";

import "./studio-portfolio-batch-reissue-i18n";

// 포트폴리오 일괄 재발급 예시 카드 문구 사전의 계약(독자 배지 미리보기 사전 시험과 같은 방식): ko/en 키가 짝을 이루고(en에
// 한글 없음, 자리표시 같음), 화면이 쓰는 키는 모두 등록돼 있고 등록한 키는 모두 쓰이며, 소스의 한국어 기본 문구는 사전의 ko
// 값과 같다. 이 카드는 실제 인증을 다루지 않으므로 상태 문구가 늘 예시임을 밝히고 복구·인증을 단정하지 않는지도 고정한다.

const HANGUL = /[가-힣]/u;
const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8");
const DICTIONARY = read("./studio-portfolio-batch-reissue-i18n.ts");
const CONSUMER = read("./StudioPortfolioBatchReissuanceCard.tsx");
const OWNED_KEY = /^studio\.portfolioBatchReissue\.[A-Za-z0-9.]+$/u;
const OWNED_KEY_LITERAL = /"(studio\.portfolioBatchReissue\.[A-Za-z0-9.]+)"/gu;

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

/** t("키", [값,] "기본 문구") 호출을 모은다. 값 객체와 줄바꿈이 사이에 있어도 읽는다. */
function consumerFallbacks(): Array<{ key: string; fallback: string }> {
  const pairs: Array<{ key: string; fallback: string }> = [];
  const pattern = /\bt\(\s*"(studio\.portfolioBatchReissue\.[A-Za-z0-9.]+)",[^"]*?"((?:[^"\\]|\\.)*)",?\s*\)/gu;
  for (const match of CONSUMER.matchAll(pattern)) {
    pairs.push({ key: match[1] ?? "", fallback: unescapeLiteral(match[2] ?? "") });
  }
  return pairs;
}

describe("포트폴리오 일괄 재발급 예시 카드 문구 사전", () => {
  const { ko, en } = blocks();

  it("ko/en 키가 짝을 이루고 en에는 한글이 없으며 자리표시가 같다", () => {
    expect(Object.keys(ko).length).toBeGreaterThan(5);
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
    expect(placeholders(ko["studio.portfolioBatchReissue.status.scanned"] ?? "")).toEqual(["active", "revoked", "total"]);
    expect(placeholders(ko["studio.portfolioBatchReissue.status.reissued"] ?? "")).toEqual(["reissued", "total"]);
  });

  it("상태 문구는 어떤 상태에서도 실제 인증이 아니라고 밝히고, 복구·인증을 단정하지 않는다", () => {
    for (const key of ["studio.portfolioBatchReissue.status.scanned", "studio.portfolioBatchReissue.status.reissued"]) {
      expect(ko[key], key).toContain("실제 인증이 아니에요");
      expect(en[key], key).toContain("Not a real certification");
    }
    for (const [key, text] of Object.entries(ko)) {
      expect(text, key).not.toMatch(/일괄 복구 완료|복구 완료|재발급 완료됨|검증됨|인증 완료/u);
    }
  });

  it("모듈을 불러오면 ko·en 사전에 그대로 등록된다", () => {
    for (const key of Object.keys(ko)) {
      expect(resolveI18nValue("ko", key), key).toBe(ko[key]);
      expect(resolveI18nValue("en", key), key).toBe(en[key]);
    }
  });

  it("화면이 쓰는 키는 모두 등록돼 있고 등록한 키는 모두 쓰인다", () => {
    const referenced = new Set([...CONSUMER.matchAll(OWNED_KEY_LITERAL)].map((match) => match[1] ?? ""));
    expect([...referenced].filter((key) => !(key in ko)).sort(), "등록되지 않은 키").toEqual([]);
    expect(Object.keys(ko).filter((key) => !referenced.has(key)).sort(), "쓰이지 않는 키").toEqual([]);
  });

  it("소스의 한국어 기본 문구는 사전의 ko 값과 같다", () => {
    const pairs = consumerFallbacks();
    for (const { key, fallback } of pairs) expect(fallback, key).toBe(ko[key]);
    expect(Object.keys(ko).filter((key) => !pairs.some((pair) => pair.key === key)), "기본 문구를 비교하지 못한 키").toEqual(
      [],
    );
  });
});
