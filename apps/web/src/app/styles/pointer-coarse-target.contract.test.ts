import { readdirSync, readFileSync } from "node:fs";
import { sep } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * 굵은 포인터(손가락) 터치 대상 44px 계약.
 *
 * 조작 요소는 폰에서 44px(`min-h-11`)로 두고 넓은 화면에서 `sm:min-h-9` 같은 클래스로 줄인다.
 * 폭만 보고 줄이면 768~1366px 터치 태블릿에서도 36px가 된다(반응형 감사 D: `/cuts`@768 CTA 165×36).
 * `pointer-coarse-targets.css`가 `(pointer: coarse)`에서 그 축소를 44px로 되돌린다.
 * 이 규칙은 Tailwind `@layer utilities` 밖에 있어야 특이성과 무관하게 유틸리티를 이긴다.
 */
const STYLES_DIR = fileURLToPath(new URL(".", import.meta.url));
const RULE_CSS = readFileSync(`${STYLES_DIR}pointer-coarse-targets.css`, "utf8");
const GLOBALS_CSS = readFileSync(`${STYLES_DIR}globals.css`, "utf8");

const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//gu, "");
const RULE = withoutComments(RULE_CSS);

/** `apps/web/src` 루트. 시험이 소스를 훑어 축소 클래스 사용을 모은다. */
const SRC_DIR = fileURLToPath(new URL("../../", import.meta.url));

/**
 * 넓은 화면에서 조작 요소를 44px 아래로 줄이는 반응형 클래스(5~10 = 20~40px).
 * 손 목록 대신 소스를 훑으므로, 규칙에 없는 축소 클래스가 새로 쓰이면 이 시험이 실패한다.
 */
const SHRINK_CLASS = /(?<![\w:-])(?:sm|md|lg):(min-h|h|size|w|min-w)-(?:5|6|7|8|9|10)(?![\w./-])/gu;
/** 폭 축소 클래스가 "줄인 것"인지 가르는 폰 기본 44px 짝. */
const WIDTH_PHONE_BASE = /(?<![\w:-])(?:w-11|min-w-11)(?![\w./-])/u;

/**
 * 규칙이 일부러 되돌리지 않는 폭 클래스 사용. `파일|클래스` → 이유.
 * 폭 규칙은 폰 기본이 44px(`w-11`·`min-w-11`)인 요소만 되돌리므로, 짝이 없는 폭 축소는 여기 이유를 적어야 한다.
 * 쓰지 않게 된 항목은 아래 시험이 낡았다고 알린다.
 */
const WIDTH_EXCLUSIONS: Readonly<Record<string, string>> = {
  "shared/components/adaptation-graph.tsx|sm:w-7": "aria-hidden 장식 연결선(span). 누르는 대상이 아니다",
};

interface ShrinkUsage {
  readonly file: string;
  readonly line: number;
  readonly token: string;
  readonly property: string;
  readonly text: string;
}

// 축소 클래스가 줄어도 검사가 느슨해지지 않도록, 전체 원문에서 토큰을 직접 세어 줄별 수집 결과와 대조한다.
const SHRINK_TOKENS = new Set(
  ["sm", "md", "lg"].flatMap((breakpoint) =>
    ["min-h", "h", "size", "w", "min-w"].flatMap((property) =>
      [5, 6, 7, 8, 9, 10].map((size) => `${breakpoint}:${property}-${size}`),
    ),
  ),
);

function collectShrinkUsages() {
  const usages: ShrinkUsage[] = [];
  const sourceTokens: string[] = [];
  const files = readdirSync(SRC_DIR, { recursive: true, encoding: "utf8" }).filter(
    (file) => /\.tsx?$/u.test(file) && !/\.(?:test|spec)\.tsx?$/u.test(file) && !file.includes("node_modules"),
  );
  for (const file of files) {
    const source = readFileSync(`${SRC_DIR}${file}`, "utf8");
    if (!/(?:sm|md|lg):/u.test(source)) continue;
    for (const [token] of source.matchAll(/(?<![\w:-])(?:sm|md|lg):[\w./-]+/gu)) {
      if (SHRINK_TOKENS.has(token)) sourceTokens.push(token);
    }
    source.split("\n").forEach((text, index) => {
      for (const match of text.matchAll(SHRINK_CLASS)) {
        usages.push({ file: file.split(sep).join("/"), line: index + 1, token: match[0], property: match[1] ?? "", text });
      }
    });
  }
  return { usages, sourceTokens };
}

const { usages: USAGES, sourceTokens: SOURCE_TOKENS } = collectShrinkUsages();

/** `@media (pointer: coarse) { … }` 블록 하나의 본문을 중괄호 짝으로 꺼낸다. */
function coarseMediaBody(css: string): string {
  const start = css.search(/@media\s*\(\s*pointer\s*:\s*coarse\s*\)\s*\{/u);
  expect(start, "(pointer: coarse) 미디어 블록이 있어야 한다").toBeGreaterThanOrEqual(0);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === "{") depth += 1;
    else if (css[index] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, index);
    }
  }
  throw new Error("(pointer: coarse) 블록이 닫히지 않았다");
}

/** `(pointer: coarse)` 블록 안 규칙들을 선택자·선언부 쌍으로 꺼낸다. */
function coarseRules(): Array<{ selector: string; declarations: string }> {
  return [...coarseMediaBody(RULE).matchAll(/([^{}]+)\{([^{}]*)\}/gu)].map(([, selector, declarations]) => ({
    selector: selector ?? "",
    declarations: declarations ?? "",
  }));
}

/** 선택자에 `[class~="token"]`이 있는 모든 규칙의 선택자와 선언부를 모아 돌려준다. */
function rulesFor(token: string): { selectors: string; declarations: string } {
  const matched = coarseRules().filter(({ selector }) => selector.includes(`[class~="${token}"]`));
  return {
    selectors: matched.map(({ selector }) => selector).join("\n"),
    declarations: matched.map(({ declarations }) => declarations).join("\n"),
  };
}

describe("굵은 포인터 터치 대상 44px", () => {
  it("규칙은 어떤 @layer에도 들어 있지 않다(유틸리티 레이어를 이겨야 한다)", () => {
    expect(RULE).not.toMatch(/@layer\b/u);
    expect(RULE).not.toMatch(/!important/u);
  });

  it("globals.css가 규칙 파일을 레이어 지정 없이 불러온다", () => {
    const imports = [...withoutComments(GLOBALS_CSS).matchAll(/@import\s+["']([^"']+)["']([^;]*);/gu)];
    const ruleImport = imports.find(([, path]) => path === "./pointer-coarse-targets.css");
    expect(ruleImport, "globals.css에 @import \"./pointer-coarse-targets.css\";가 있어야 한다").toBeDefined();
    expect(ruleImport?.[2] ?? "").not.toMatch(/layer/u);
  });

  it("굵은 포인터에서만 적용된다(마우스 크기는 그대로)", () => {
    const outside = RULE.replace(coarseMediaBody(RULE), "");
    expect(outside).not.toMatch(/\[class~=/u);
    expect(RULE).not.toMatch(/pointer\s*:\s*fine/u);
  });

  it("소스에서 축소 클래스 사용을 실제로 찾는다(스캔이 비어 통과하지 않게)", () => {
    const collected = USAGES.map(({ token }) => token);
    expect(collected).toEqual(SOURCE_TOKENS);
    const tokens = new Set(collected);
    for (const known of ["sm:min-h-9", "sm:h-8", "sm:size-9", "sm:w-10", "md:min-h-9", "lg:size-5"]) {
      expect(tokens.has(known), `${known} 사용을 찾아야 한다`).toBe(true);
    }
    expect(USAGES.some(({ token, text }) => token === "sm:w-10" && WIDTH_PHONE_BASE.test(text))).toBe(true);
  });

  it("모든 화면 폭과 속성에서 5~10만 축소 클래스로 찾는다", () => {
    const sample = [...SHRINK_TOKENS].join(" ");
    expect([...sample.matchAll(SHRINK_CLASS)].map(([token]) => token)).toEqual([...SHRINK_TOKENS]);
    expect("sm:min-h-4 sm:h-11 md:w-4 md:min-w-11 lg:size-11").not.toMatch(SHRINK_CLASS);
  });

  it("폭을 줄이는 단추의 44px 규칙이 기존 크기에도 남고 배치용 큰 폭은 무시한다", () => {
    const sample = "w-11 sm:w-8 sm:w-9 sm:w-10 sm:w-80 sm:w-96 sm:w-1/2 min-w-11 sm:min-w-7 sm:min-w-8 sm:min-w-72 max-sm:min-w-7";
    const sizes = [...sample.matchAll(SHRINK_CLASS)].map(([token]) => token);
    expect(sizes).toEqual(["sm:w-8", "sm:w-9", "sm:w-10", "sm:min-w-7", "sm:min-w-8"]);
    for (const token of sizes) {
      const rule = rulesFor(token);
      expect(rule.selectors).toContain('[class~="w-11"]');
      expect(rule.selectors).toContain('[class~="min-w-11"]');
      expect(rule.declarations).toMatch(/min-width:\s*2\.75rem/u);
    }
  });

  it("높이를 줄이는 클래스(min-h·h)는 모두 최소 높이 44px로 되돌린다", () => {
    const tokens = [...new Set(USAGES.filter(({ property }) => property === "min-h" || property === "h").map(({ token }) => token))];
    const missing = tokens.filter((token) => !/min-height:\s*2\.75rem/u.test(rulesFor(token).declarations));
    expect(missing, "pointer-coarse-targets.css에 없는 높이 축소 클래스").toEqual([]);
  });

  it("크기를 줄이는 클래스(size)는 모두 최소 폭·높이 44px로 되돌린다", () => {
    const tokens = [...new Set(USAGES.filter(({ property }) => property === "size").map(({ token }) => token))];
    const missing = tokens.filter((token) => {
      const { declarations } = rulesFor(token);
      return !/min-width:\s*2\.75rem/u.test(declarations) || !/min-height:\s*2\.75rem/u.test(declarations);
    });
    expect(missing, "pointer-coarse-targets.css에 없는 크기 축소 클래스").toEqual([]);
  });

  it("폭을 줄이는 클래스(w·min-w)는 폰 기본 44px 짝이 있을 때 최소 폭 44px로 되돌린다", () => {
    const tokens = [...new Set(USAGES.filter(({ property }) => property === "w" || property === "min-w").map(({ token }) => token))];
    const missing = tokens.filter((token) => {
      const { selectors, declarations } = rulesFor(token);
      return (
        !/min-width:\s*2\.75rem/u.test(declarations) ||
        !selectors.includes('[class~="w-11"]') ||
        !selectors.includes('[class~="min-w-11"]')
      );
    });
    expect(missing, "pointer-coarse-targets.css에 없는 폭 축소 클래스").toEqual([]);
  });

  it("폰 기본 44px 짝이 없는 폭 축소는 이유를 적은 제외 목록에만 있다", () => {
    const unpaired = USAGES.filter(({ property, text }) => (property === "w" || property === "min-w") && !WIDTH_PHONE_BASE.test(text))
      .map(({ file, token }) => `${file}|${token}`)
      .filter((key) => !(key in WIDTH_EXCLUSIONS));
    expect(unpaired, "w-11·min-w-11 없이 폭을 줄이는 곳: 44px 짝을 주거나 WIDTH_EXCLUSIONS에 이유를 적는다").toEqual([]);
  });

  it("폭 제외 목록에 더 쓰이지 않는 항목이 없다", () => {
    const used = new Set(USAGES.map(({ file, token }) => `${file}|${token}`));
    const stale = Object.keys(WIDTH_EXCLUSIONS).filter((key) => !used.has(key));
    expect(stale).toEqual([]);
  });

  it("누르는 요소에만 건다(장식 아이콘 칸·목록 행의 모양은 그대로)", () => {
    const rules = [...coarseMediaBody(RULE).matchAll(/([^{}]+)\{[^{}]*\}/gu)].map(([, selector]) => selector ?? "");
    expect(rules.length).toBeGreaterThan(0);
    for (const selector of rules) {
      expect(selector).not.toMatch(/(?:^|[\s,(])(?:span|div)(?:[\s,)]|$)/u);
      // 크기 클래스·포털 규칙은 누르는 요소 목록 전체를 대상으로 한다.
      // 슬라이더·체크박스 전용 규칙은 입력 종류로 이미 좁혀져 있다.
      if (!selector.includes("[class~=") && !selector.includes('[role="dialog"]')) continue;
      for (const interactive of ["a[href]", "button", "input", "select", "textarea", '[role="tab"]', '[role="button"]']) {
        expect(selector, `${interactive}가 대상에 있어야 한다`).toContain(interactive);
      }
    }
  });

  it("접두사 없는 작은 기본 높이·크기·폭도 44px로 받친다", () => {
    for (const token of ["h-5", "h-8", "h-10", "min-h-6", "min-h-9", "min-h-10"]) {
      expect(rulesFor(token).declarations, token).toMatch(/min-height:\s*2\.75rem/u);
    }
    for (const token of ["size-5", "size-8", "size-10"]) {
      const { declarations } = rulesFor(token);
      expect(declarations, token).toMatch(/min-width:\s*2\.75rem/u);
      expect(declarations, token).toMatch(/min-height:\s*2\.75rem/u);
    }
    for (const token of ["w-5", "w-8", "w-10", "min-w-6", "min-w-9"]) {
      expect(rulesFor(token).declarations, token).toMatch(/min-width:\s*2\.75rem/u);
    }
    // 기본 크기 규칙은 스스로 크기를 정하는 몰입형 범위를 면제하고 체크박스 상자는 키우지 않는다.
    const baseSelectors = rulesFor("h-8").selectors;
    expect(baseSelectors).toContain("[data-own-control-size]");
    expect(baseSelectors).toContain(':not([type="checkbox"])');
  });

  it("포털 대화상자·메뉴 안쪽과 슬라이더·체크박스에도 바닥이 있다", () => {
    const body = coarseMediaBody(RULE);
    expect(body).toMatch(/\[role="dialog"\][\s\S]*?min-height:\s*2\.75rem/u);
    expect(body).toMatch(/\[role="menu"\]/u);
    expect(body).toMatch(/input\[type="range"\][^{]*\{[^}]*min-height:\s*2\.75rem/u);
    expect(body).toMatch(/input\[type="checkbox"\][^{]*\{[^}]*min-width:\s*1\.5rem/u);
  });

  it("부분 문자열 선택자를 쓰지 않는다(sm:min-h-80 같은 다른 클래스를 잡지 않게)", () => {
    expect(RULE).not.toMatch(/\[class\*=/u);
  });
});
