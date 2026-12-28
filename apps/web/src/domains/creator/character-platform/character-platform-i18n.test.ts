import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { findForbiddenAliases, findToneViolations } from "@/shared/language";
import { resolveI18nValue } from "@/shared/lib/i18n";

import "./character-platform-i18n";

// 캐릭터 플랫폼 포즈 v3·헤어 패널 문구 사전의 계약(ai/studio-free-image-layer-edit-i18n.test.ts와 같은 방식): ko/en 키가 짝을
// 이루고(en에 한글 없음, 자리표시 같음), 두 패널이 이 사전을 불러오며, 패널이 쓰는 키는 모두 등록돼 있고 등록한 키는 모두
// 쓰이고, 소스의 한국어 기본 문구(동적 키는 끝 관절 표 LABELS와 이동 축 배열의 항목)는 사전의 ko 값과 같다.

const HANGUL = /[가-힣]/u;
const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8");
const DICTIONARY = read("./character-platform-i18n.ts");
const CONSUMERS = {
  pose: read("./pose-document/CharacterPosePanel.tsx"),
  groom: read("./ui/CharacterGroomPanel.tsx"),
  locks: read("./ui/CharacterGroomLockPicker.tsx"),
} as const;
const POSE_ADAPTER = read("./pose-document/character-pose-runtime-adapter.ts");
const ALL_CONSUMERS = Object.values(CONSUMERS).join("\n");
const OWNED = String.raw`studio\.character\.(?:poseV3\.(?:leftHand|rightHand|leftFoot|rightFoot|offset[0-2]|mirrorPose|shaperFixVector|cycleFixVector)|groom\.(?:lock[A-Z][A-Za-z]*|previewControl))`;
const OWNED_KEY = new RegExp(`^${OWNED}$`, "u");
const OWNED_KEY_LITERAL = new RegExp(`"(${OWNED})"`, "gu");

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
const sourceFile = (name: string, source: string) =>
  ts.createSourceFile(`${name}.tsx`, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

/** 파일 전체를 돌며 방문 함수를 부른다. */
function walk(name: string, source: string, visitNode: (node: ts.Node) => void): void {
  const visit = (node: ts.Node): void => {
    visitNode(node);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile(name, source));
}

/** t("키", [값,] "기본 문구")에서 리터럴 키와 기본 문구 짝을 구문 트리로 모은다(여러 줄 호출도 포함). */
function consumerPairs(): Pair[] {
  const pairs: Pair[] = [];
  for (const [name, source] of Object.entries(CONSUMERS)) {
    walk(name, source, (node) => {
      if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression) || node.expression.text !== "t") return;
      const [key, second, third] = node.arguments;
      const fallback = second && ts.isObjectLiteralExpression(second) ? third : second;
      if (isText(key) && isText(fallback)) pairs.push({ key: key.text, fallback: fallback.text });
    });
  }
  return pairs;
}

/** 상수 초기값(`as const`는 벗긴다). */
function constantInitializer(name: string, source: string, constant: string): ts.Expression {
  let found: ts.Expression | undefined;
  walk(name, source, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === constant) found = node.initializer;
  });
  while (found && ts.isAsExpression(found)) found = found.expression;
  if (!found) throw new Error(`${name}에 ${constant}가 없어요`);
  return found;
}

/** 끝 관절 표(LABELS: 관절 → 한국어 이름)의 [관절, 이름]. */
function boneLabels(): Array<readonly [string, string]> {
  const table = constantInitializer("pose", CONSUMERS.pose, "LABELS");
  if (!ts.isObjectLiteralExpression(table)) throw new Error("LABELS가 객체 표가 아니에요");
  return table.properties.flatMap((property) =>
    ts.isPropertyAssignment(property) && ts.isIdentifier(property.name) && isText(property.initializer)
      ? [[property.name.text, property.initializer.text] as const]
      : []);
}

/** t(`studio.character.poseV3.offset${axis}`, ["좌우 이동", …][axis])의 축마다 기본 문구. */
function offsetPairs(): Pair[] {
  const pairs: Pair[] = [];
  walk("pose", CONSUMERS.pose, (node) => {
    if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression) || node.expression.text !== "t") return;
    const [key, fallback] = node.arguments;
    if (!key || !ts.isTemplateExpression(key) || key.head.text !== "studio.character.poseV3.offset") return;
    if (!fallback || !ts.isElementAccessExpression(fallback) || !ts.isArrayLiteralExpression(fallback.expression)) return;
    fallback.expression.elements.forEach((label, axis) => {
      if (isText(label)) pairs.push({ key: `studio.character.poseV3.offset${axis}`, fallback: label.text });
    });
  });
  return pairs;
}

function dynamicPairs(): Pair[] {
  return [
    ...boneLabels().map(([bone, fallback]) => ({ key: `studio.character.poseV3.${bone}`, fallback })),
    ...offsetPairs(),
  ];
}

describe("캐릭터 플랫폼 포즈 v3·헤어 패널 문구 사전", () => {
  const { ko, en } = blocks();

  it("ko/en 키가 짝을 이루고 en에는 한글이 없으며 자리표시가 같다", () => {
    expect(Object.keys(ko).length).toBeGreaterThan(10);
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

  it("문구를 그리는 패널은 모두 이 사전을 불러온다", () => {
    for (const [name, source] of Object.entries(CONSUMERS)) {
      expect(source, name).toContain('import "../character-platform-i18n";');
    }
  });

  it("끝 관절·이동 축 동적 키는 패널이 부르는 항목마다 등록돼 있다", () => {
    expect(CONSUMERS.pose).toContain("t(`studio.character.poseV3.${bone}`, LABELS[bone])");
    const bones = constantInitializer("adapter", POSE_ADAPTER, "CHARACTER_POSE_EFFECTOR_BONES");
    if (!ts.isArrayLiteralExpression(bones)) throw new Error("CHARACTER_POSE_EFFECTOR_BONES가 배열이 아니에요");
    expect(boneLabels().map(([bone]) => bone).sort()).toEqual(bones.elements.filter(isText).map((bone) => bone.text).sort());
    expect([...new Set(offsetPairs().map(({ key }) => key))]).toEqual([
      "studio.character.poseV3.offset0", "studio.character.poseV3.offset1", "studio.character.poseV3.offset2",
    ]);
    expect(dynamicPairs().filter(({ key }) => !(key in ko)).map(({ key }) => key), "등록되지 않은 동적 키").toEqual([]);
  });

  it("패널이 쓰는 키는 모두 등록돼 있고 등록한 키는 모두 쓰인다", () => {
    const referenced = new Set([
      ...[...ALL_CONSUMERS.matchAll(OWNED_KEY_LITERAL)].map((match) => match[1] ?? ""),
      ...dynamicPairs().map(({ key }) => key),
    ]);
    expect([...referenced].filter((key) => !(key in ko)).sort(), "등록되지 않은 키").toEqual([]);
    expect(Object.keys(ko).filter((key) => !referenced.has(key)).sort(), "쓰이지 않는 키").toEqual([]);
  });

  it("소스의 한국어 기본 문구는 사전의 ko 값과 같다", () => {
    const pairs = [...consumerPairs().filter(({ key }) => OWNED_KEY.test(key)), ...dynamicPairs()];
    for (const { key, fallback } of pairs) expect(fallback, key).toBe(ko[key]);
    const compared = new Set(pairs.map(({ key }) => key));
    expect(Object.keys(ko).filter((key) => !compared.has(key)), "기본 문구를 비교하지 못한 키").toEqual([]);
  });
});
