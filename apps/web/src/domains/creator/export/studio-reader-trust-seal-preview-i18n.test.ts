import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { DERIVATIVE_IP_MEDIUM_LABELS, type DerivativeIpMedium } from "./studio-derivative-ip-chain-bridge";

import { findForbiddenAliases, findToneViolations, violatesErrorPattern } from "@/shared/language";
import { resolveI18nValue } from "@/shared/lib/i18n";

import "./studio-reader-trust-seal-preview-i18n";

// 독자 배지 미리보기 문구 사전의 계약(REA 10 studio-shading-lineart-i18n 시험과 같은 방식): ko/en 키가 짝을 이루고(en에 한글 없음,
// 자리표시 같음), 화면이 쓰는 키는 모두 등록돼 있고 등록한 키는 모두 쓰이며, 소스의 한국어 기본 문구는 사전의 ko 값과 같다.
// 이 카드는 실제 인증이 아니므로 ko 문구가 인증·검증을 단정하지 않고 예시·시뮬레이션임을 밝히는지도 고정한다.

const HANGUL = /[가-힣]/u;
const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8");
const DICTIONARY = read("./studio-reader-trust-seal-preview-i18n.ts");
const CONSUMER = read("./StudioReaderTrustSealPreviewCard.tsx");
const OWNED_KEY = /^studio\.trustSealPreview\.[A-Za-z0-9.]+$/u;
const OWNED_KEY_LITERAL = /"(studio\.trustSealPreview\.[A-Za-z0-9.]+)"/gu;
const MEDIUM_KEYS: Readonly<Record<DerivativeIpMedium, string>> = {
  "movingtoon-shortform": "studio.trustSealPreview.medium.movingtoonShortform",
  "merchandise-goods": "studio.trustSealPreview.medium.merchandiseGoods",
  novelization: "studio.trustSealPreview.medium.novelization",
  "video-adaptation": "studio.trustSealPreview.medium.videoAdaptation",
};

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
  const pattern = /\bt\(\s*"(studio\.trustSealPreview\.[A-Za-z0-9.]+)",[^"]*?"((?:[^"\\]|\\.)*)",?\s*\)/gu;
  for (const match of CONSUMER.matchAll(pattern)) {
    pairs.push({ key: match[1] ?? "", fallback: unescapeLiteral(match[2] ?? "") });
  }
  return pairs;
}

describe("독자 배지 미리보기 문구 사전", () => {
  const { ko, en } = blocks();

  it("ko/en 키가 짝을 이루고 en에는 한글이 없으며 자리표시가 같다", () => {
    expect(Object.keys(ko).length).toBeGreaterThan(15);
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
    expect(placeholders(ko["studio.trustSealPreview.reissuedBanner"] ?? "")).toEqual(["from", "label", "to"]);
    expect(placeholders(ko["studio.trustSealPreview.hashes"] ?? "")).toEqual(["derivative", "seal"]);
  });

  it("상태 문구는 어떤 상태에서도 실제 인증이 아니라고 밝히고, 검증·승계를 단정하지 않는다", () => {
    for (const key of [
      "studio.trustSealPreview.status.example",
      "studio.trustSealPreview.status.revoked",
      "studio.trustSealPreview.status.reissued",
    ]) {
      expect(ko[key], key).toContain("실제 인증이 아니에요");
      expect(en[key], key).toContain("Not a real certification");
    }
    for (const [key, text] of Object.entries(ko)) {
      expect(text, key).not.toMatch(/검증됨|승계 가능|인증 완료/u);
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
    // 파생 매체 이름은 카드가 DERIVATIVE_IP_MEDIUM_LABELS를 기본 문구로 넘긴다.
    for (const [medium, key] of Object.entries(MEDIUM_KEYS) as Array<[DerivativeIpMedium, string]>) {
      expect(CONSUMER, `카드가 쓰는 매체 키: ${key}`).toContain(`"${key}"`);
      expect(DERIVATIVE_IP_MEDIUM_LABELS[medium], key).toBe(ko[key]);
    }
    const compared = new Set([...pairs.map((pair) => pair.key), ...Object.values(MEDIUM_KEYS)]);
    expect(Object.keys(ko).filter((key) => !compared.has(key)), "기본 문구를 비교하지 못한 키").toEqual([]);
  });
});
