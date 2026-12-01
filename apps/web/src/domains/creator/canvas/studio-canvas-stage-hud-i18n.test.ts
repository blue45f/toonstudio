import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { findForbiddenAliases, findToneViolations } from "@/shared/language";
import { resolveI18nValue } from "@/shared/lib/i18n";

import "./studio-canvas-stage-hud-i18n";

// 캔버스 하단 상태 바 전환 버튼 문구 사전의 계약(ai/studio-free-image-layer-edit-i18n.test.ts와 같은 방식): ko/en 키가 짝을
// 이루고(en에 한글 없음), 상태 바가 이 사전을 불러오며, 등록한 두 키는 모두 쓰이고 소스의 한국어 기본 문구와 같다.
// StudioCanvasStageHud는 스튜디오 진입 그래프에 있으므로 이 사전은 그 버튼의 두 키만 갖는다.

const HANGUL = /[가-힣]/u;
const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8");
const DICTIONARY = read("./studio-canvas-stage-hud-i18n.ts");
const CONSUMER = read("./StudioCanvasStageHud.tsx");
const OWNED_KEY = /^studio\.canvas\.canvasOnlyModeShow(?:Tools|CanvasOnly)$/u;
const OWNED_KEY_LITERAL = /"(studio\.canvas\.canvasOnlyModeShow(?:Tools|CanvasOnly))"/gu;

interface Pair {
  readonly key: string;
  readonly fallback: string;
}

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

const isText = (node: ts.Node | undefined): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral =>
  node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node));

/** localizeText(t, "기본 문구", "키")에서 리터럴 키와 기본 문구 짝을 구문 트리로 모은다. */
function consumerPairs(): Pair[] {
  const pairs: Pair[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "localizeText") {
      const [, fallback, key] = node.arguments;
      if (isText(key) && isText(fallback)) pairs.push({ key: key.text, fallback: fallback.text });
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile("StudioCanvasStageHud.tsx", CONSUMER, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  return pairs;
}

describe("캔버스 하단 상태 바 전환 버튼 문구 사전", () => {
  const { ko, en } = blocks();

  it("두 키만 ko/en 짝으로 등록하고 en에는 한글이 없다", () => {
    expect(Object.keys(ko).sort()).toEqual(["studio.canvas.canvasOnlyModeShowCanvasOnly", "studio.canvas.canvasOnlyModeShowTools"]);
    expect(Object.keys(en).sort()).toEqual(Object.keys(ko).sort());
    for (const key of Object.keys(ko)) {
      expect(OWNED_KEY.test(key), `소유하지 않는 키: ${key}`).toBe(true);
      expect((en[key] ?? "").trim(), `빈 en: ${key}`).not.toBe("");
      expect(HANGUL.test(en[key] ?? ""), `en 한글: ${key}`).toBe(false);
    }
  });

  it("ko 문구는 해요체와 정본 용어를 쓴다", () => {
    for (const [key, text] of Object.entries(ko)) {
      expect(findToneViolations(text, "polite").map((entry) => entry.sentence), `합니다체: ${key}`).toEqual([]);
      expect(findForbiddenAliases(text), `금지 별칭: ${key}`).toEqual([]);
    }
  });

  it("모듈을 불러오면 ko·en 사전에 그대로 등록된다", () => {
    for (const key of Object.keys(ko)) {
      expect(resolveI18nValue("ko", key), key).toBe(ko[key]);
      expect(resolveI18nValue("en", key), key).toBe(en[key]);
    }
  });

  it("상태 바가 이 사전을 불러오고 등록한 키를 모두 쓴다", () => {
    expect(CONSUMER).toContain('import "./studio-canvas-stage-hud-i18n";');
    const referenced = new Set([...CONSUMER.matchAll(OWNED_KEY_LITERAL)].map((match) => match[1] ?? ""));
    expect([...referenced].sort()).toEqual(Object.keys(ko).sort());
  });

  it("소스의 한국어 기본 문구는 사전의 ko 값과 같다", () => {
    const pairs = consumerPairs().filter(({ key }) => OWNED_KEY.test(key));
    for (const { key, fallback } of pairs) expect(fallback, key).toBe(ko[key]);
    const compared = new Set(pairs.map(({ key }) => key));
    expect(Object.keys(ko).filter((key) => !compared.has(key)), "기본 문구를 비교하지 못한 키").toEqual([]);
  });
});
