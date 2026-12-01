import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { findForbiddenAliases, findToneViolations } from "@/shared/language";
import { resolveI18nValue } from "@/shared/lib/i18n";

import "./studio-lt-convert-i18n";

// LT 변환·사진 선화 배경 문구 사전의 계약(ai/studio-free-image-layer-edit-i18n.test.ts와 같은 방식): ko/en 키가 짝을 이루고
// (en에 한글 없음, 자리표시 같음), 문구를 그리는 화면마다 이 사전을 불러오며, 화면이 쓰는 키는 모두 등록돼 있고 등록한
// 키는 모두 쓰이고, 소스의 한국어 기본 문구는 사전의 ko 값과 같다.

const HANGUL = /[가-힣]/u;
const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8");
const DICTIONARY = read("./studio-lt-convert-i18n.ts");
/** 소비 파일과 그 파일이 이 사전을 불러오는 지정자. */
const CONSUMERS = {
  dialog: { source: read("./StudioLtConvertDialog.tsx"), specifier: "./studio-lt-convert-i18n" },
  photoBackground: { source: read("./StudioPhotoLtBackgroundPanel.tsx"), specifier: "./studio-lt-convert-i18n" },
  lineExtract: { source: read("../StudioOnnxLineExtractPanel.tsx"), specifier: "./lt-convert/studio-lt-convert-i18n" },
} as const;
const ALL_CONSUMERS = Object.values(CONSUMERS).map(({ source }) => source).join("\n");
const OWNED_KEY = /^studio\.(?:ltConvert|photoLtBackground)\.[A-Za-z0-9]+$/u;
const OWNED_KEY_LITERAL = /"(studio\.(?:ltConvert|photoLtBackground)\.[A-Za-z0-9]+)"/gu;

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

const placeholders = (text: string) => [...text.matchAll(/\{([A-Za-z0-9_]+)\}/gu)].map((match) => match[1]).sort();
const isText = (node: ts.Node | undefined): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral =>
  node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node));

/** t("키", [값,] "기본 문구")에서 리터럴 키와 기본 문구 짝을 구문 트리로 모은다(여러 줄 호출도 포함). */
function consumerPairs(): Pair[] {
  const pairs: Pair[] = [];
  for (const [name, { source }] of Object.entries(CONSUMERS)) {
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "t") {
        const [key, second, third] = node.arguments;
        const fallback = second && ts.isObjectLiteralExpression(second) ? third : second;
        if (isText(key) && isText(fallback)) pairs.push({ key: key.text, fallback: fallback.text });
      }
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(`${name}.tsx`, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  }
  return pairs;
}

describe("LT 변환·사진 선화 배경 문구 사전", () => {
  const { ko, en } = blocks();

  it("ko/en 키가 짝을 이루고 en에는 한글이 없으며 자리표시가 같다", () => {
    expect(Object.keys(ko).length).toBeGreaterThan(45);
    expect(Object.keys(en).sort()).toEqual(Object.keys(ko).sort());
    for (const key of Object.keys(ko)) {
      expect(OWNED_KEY.test(key), `소유하지 않는 키: ${key}`).toBe(true);
      expect((ko[key] ?? "").trim(), `빈 ko: ${key}`).not.toBe("");
      expect((en[key] ?? "").trim(), `빈 en: ${key}`).not.toBe("");
      expect(HANGUL.test(en[key] ?? ""), `en 한글: ${key}`).toBe(false);
      expect(placeholders(en[key] ?? ""), `자리표시: ${key}`).toEqual(placeholders(ko[key] ?? ""));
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

  it("문구를 그리는 화면은 모두 이 사전을 불러온다", () => {
    for (const [name, { source, specifier }] of Object.entries(CONSUMERS)) {
      expect(source, name).toContain(`import "${specifier}";`);
    }
  });

  it("화면이 쓰는 키는 모두 등록돼 있고 등록한 키는 모두 쓰인다", () => {
    const referenced = new Set([...ALL_CONSUMERS.matchAll(OWNED_KEY_LITERAL)].map((match) => match[1] ?? ""));
    expect([...referenced].filter((key) => !(key in ko)).sort(), "등록되지 않은 키").toEqual([]);
    expect(Object.keys(ko).filter((key) => !referenced.has(key)).sort(), "쓰이지 않는 키").toEqual([]);
  });

  it("소스의 한국어 기본 문구는 사전의 ko 값과 같다", () => {
    const pairs = consumerPairs().filter(({ key }) => OWNED_KEY.test(key));
    for (const { key, fallback } of pairs) expect(fallback, key).toBe(ko[key]);
    const compared = new Set(pairs.map(({ key }) => key));
    expect(Object.keys(ko).filter((key) => !compared.has(key)), "기본 문구를 비교하지 못한 키").toEqual([]);
  });
});
