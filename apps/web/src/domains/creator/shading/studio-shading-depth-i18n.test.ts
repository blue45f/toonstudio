import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { STUDIO_SHADING_ASSIST_TARGET_COPY } from "./studio-shading-assist-open-request";
import { STUDIO_SHADING_DEPTH_ERROR_COPY } from "./useStudioShadingDepth";

import { findForbiddenAliases, findToneViolations, violatesErrorPattern } from "@/shared/language";
import { resolveI18nValue } from "@/shared/lib/i18n";

import "./studio-shading-depth-i18n";

// 자동 명암 AI 입체 문구 사전의 계약(REA 7·8 i18n 시험과 같은 방식): ko/en 키가 짝을 이루고(en에 한글 없음, 자리표시 같음),
// 화면·훅·문구 표가 쓰는 키는 모두 등록돼 있고 등록한 키는 모두 쓰이며, 소스의 한국어 기본 문구는 사전의 ko 값과 같다.

const HANGUL = /[가-힣]/u;
const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8");
const DICTIONARY = read("./studio-shading-depth-i18n.ts");
const CONSUMERS: Readonly<Record<string, string>> = {
  controls: read("./StudioShadingDepthControls.tsx"),
  preview: read("./StudioShadingPreview.tsx"),
  hook: read("./useStudioShadingDepth.ts"),
  panel: read("./StudioShadingAssistWiredPanel.tsx"),
  messages: read("./studio-shading-assist-messages.ts"),
  request: read("./studio-shading-assist-open-request.ts"),
  modeBoundary: read("../studio-shell/StudioModeExperienceBoundary.tsx"),
  queueNotice: read("../ai/StudioAiQueueMovedSkillsNotice.tsx"),
  queueArtifacts: read("../ai/studio-ai-generation-queue-artifacts.ts"),
  expandedStage: read("../studio-cuttoon-editor/StudioExpandedToolUiStage.tsx"),
  popover: read("../ai/StudioAiToolPopoverBody.tsx"),
};
const ALL_CONSUMERS = Object.values(CONSUMERS).join("\n");
const OWNED_KEY = /^studio\.(?:shadingDepth\.[A-Za-z0-9.]+|aiToolPopover\.shadingDepth(?:Hint)?)$/u;
const OWNED_KEY_LITERAL = /"(studio\.(?:shadingDepth\.[A-Za-z0-9.]+|aiToolPopover\.shadingDepth(?:Hint)?))"/gu;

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

/** t("키", [값,] "기본 문구")·translateNow(…)·["키", "기본 문구"] 문구 표를 모은다. */
function consumerFallbacks(): Array<{ key: string; fallback: string }> {
  const pairs: Array<{ key: string; fallback: string }> = [];
  const patterns = [
    /\b(?:t|translateNow)\(\s*"(studio\.[A-Za-z0-9.]+)",(?:[^"\n]*?)"((?:[^"\\]|\\.)*)"\s*\)/gu,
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

describe("자동 명암 AI 입체 문구 사전", () => {
  const { ko, en } = blocks();

  it("ko/en 키가 짝을 이루고 en에는 한글이 없으며 자리표시가 같다", () => {
    expect(Object.keys(ko).length).toBeGreaterThan(70);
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

  it("거절·실패 사유마다 문구가 있고 자리표시는 정해진 것만 쓴다", () => {
    for (const code of Object.keys(STUDIO_SHADING_ASSIST_TARGET_COPY)) expect(ko[`studio.shadingDepth.target.${code}`], code).toBeTruthy();
    for (const [code, [key]] of Object.entries(STUDIO_SHADING_DEPTH_ERROR_COPY)) expect(ko[key], code).toBeTruthy();
    expect(placeholders(ko["studio.shadingDepth.route.unsupported"] ?? "")).toEqual(["reason"]);
    expect(placeholders(ko["studio.shadingDepth.error.modelLoadStatus"] ?? "")).toEqual(["status"]);
    expect(placeholders(ko["studio.shadingDepth.ai.stage.download"] ?? "")).toEqual(["percent"]);
    expect(placeholders(ko["studio.shadingDepth.layer.shadow"] ?? "")).toEqual(["name"]);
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

  it("소스의 한국어 기본 문구는 사전의 ko 값과 같다", () => {
    const pairs = consumerFallbacks();
    for (const { key, fallback } of pairs) expect(fallback, key).toBe(ko[key]);
    const compared = new Set(pairs.map((pair) => pair.key));
    expect(Object.keys(ko).filter((key) => !compared.has(key)), "기본 문구를 비교하지 못한 키").toEqual([]);
  });
});
