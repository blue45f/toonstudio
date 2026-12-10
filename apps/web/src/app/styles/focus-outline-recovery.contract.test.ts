import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * 키보드 초점 테두리 복구 규칙의 소스 계약.
 *
 * Tailwind v4의 `outline-none`은 `--tw-outline-style` 변수까지 none 으로 고정한다. 같은 요소에
 * `focus-visible:outline-2`를 함께 쓰면 초점 테두리가 조용히 사라진다(`summary`에서 실제로 사라졌다).
 * `globals.css`는 레이어 밖에서 `:focus-visible`일 때만 그 변수를 solid 로 되돌린다.
 * 이 규칙이 지워지거나 `@layer` 안으로 들어가면 유틸리티 레이어에 져서 다시 사라진다.
 */
const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//gu, "");

/** 중괄호 깊이 0(어떤 `@layer`·`@media`·다른 규칙에도 싸이지 않은 자리)에 있는 규칙의 선택자와 본문을 모은다. */
function topLevelRules(css: string): { selector: string; body: string }[] {
  const source = stripComments(css);
  const rules: { selector: string; body: string }[] = [];
  let depth = 0;
  let preludeStart = 0;
  let bodyStart = -1;
  let selector = "";
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") {
      if (depth === 0) {
        selector = source.slice(preludeStart, index).trim();
        bodyStart = index + 1;
      }
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        rules.push({ selector, body: source.slice(bodyStart, index).trim() });
        preludeStart = index + 1;
      }
    } else if (char === ";" && depth === 0) {
      preludeStart = index + 1;
    }
  }
  return rules;
}

const restoresFocusOutline = (css: string) =>
  topLevelRules(css).some(
    (rule) => rule.selector === ":focus-visible" && /--tw-outline-style\s*:\s*solid\s*;?/u.test(rule.body),
  );

describe("키보드 초점 테두리 복구 계약", () => {
  it("판정기는 레이어 밖 규칙만 통과시킨다(레이어 안·규칙 없음은 실패)", () => {
    expect(restoresFocusOutline(":focus-visible { --tw-outline-style: solid; }")).toBe(true);
    expect(restoresFocusOutline("@layer base { :focus-visible { --tw-outline-style: solid; } }")).toBe(false);
    expect(restoresFocusOutline("@media (hover: hover) { :focus-visible { --tw-outline-style: solid; } }")).toBe(false);
    expect(restoresFocusOutline(":focus-visible { --tw-outline-style: none; }")).toBe(false);
    expect(restoresFocusOutline("/* :focus-visible { --tw-outline-style: solid; } */ a { color: red; }")).toBe(false);
  });

  it("globals.css는 레이어 밖에서 :focus-visible의 --tw-outline-style을 solid로 되돌린다", () => {
    const globals = readFileSync(new URL("./globals.css", import.meta.url), "utf8");
    expect(
      restoresFocusOutline(globals),
      "globals.css 최상위에 `:focus-visible { --tw-outline-style: solid; }` 가 있어야 한다(@layer 안이면 outline-none 유틸리티에 진다)",
    ).toBe(true);
  });
});
