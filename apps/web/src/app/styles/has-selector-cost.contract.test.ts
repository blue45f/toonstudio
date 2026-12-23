import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * `:has()` 규칙 하나가 앱의 모든 화면 변경을 느리게 만들지 않게 지킨다. 값은 2026-12-23에 편집기(요소 1,021개)를 Chromium
 * 158에서 잰 것이고, 자세한 설명은 docs/engineering/drawing-frame-cost.md에 있다.
 *
 * 1. `:has()` 안에서 `style`이나 `class` 속성을 보지 않는다. `:has()`가 보는 속성이 화면 어디에서든 바뀌면 브라우저는
 *    조상을 모두 다시 계산한다. 두 속성은 커서·필압 표시·패널이 움직일 때마다 바뀐다(변경마다 24ms → 0.1ms 미만).
 * 2. `:has()` 뒤에 자손을 고를 때 마지막 자리에 태그·클래스·id·속성을 적는다. `:not(…)`이나 `:first-child`만 적으면
 *    `:has()`가 불릴 때마다 문서 전체를 다시 계산한다(24~27ms → 2ms).
 */
const SRC_ROOT = fileURLToPath(new URL("../..", import.meta.url));

const sources = readdirSync(SRC_ROOT, { recursive: true, encoding: "utf8" })
  .filter((path) => path.endsWith(".css"))
  .map((path) => [path, readFileSync(join(SRC_ROOT, path), "utf8")] as const);

/** 선택자에서 `:has(…)` 괄호 안의 글만 꺼낸다. 겹친 괄호도 짝을 맞춘다. */
function hasArguments(css: string): string[] {
  const found: string[] = [];
  for (let start = css.indexOf(":has("); start >= 0; start = css.indexOf(":has(", start + 1)) {
    let depth = 0;
    for (let index = start + 4; index < css.length; index += 1) {
      if (css[index] === "(") depth += 1;
      else if (css[index] === ")") depth -= 1;
      if (depth === 0) { found.push(css.slice(start + 5, index)); break; }
    }
  }
  return found;
}

function watchedStyleOrClass(css: string): string[] {
  return hasArguments(css.replace(/\/\*[\s\S]*?\*\//gu, "")).filter((argument) => /\[\s*(?:style|class)\b/iu.test(argument));
}

/** 괄호와 따옴표 밖에서만 나눈다. */
function splitOutside(text: string, isBoundary: (character: string) => boolean): string[] {
  const parts: string[] = [];
  let part = "", depth = 0, quote = "";
  for (const character of text) {
    if (quote) quote = character === quote ? "" : quote;
    else if (character === '"' || character === "'") quote = character;
    else if (character === "(" || character === "[") depth += 1;
    else if (character === ")" || character === "]") depth -= 1;
    if (!quote && depth === 0 && isBoundary(character)) { parts.push(part); part = ""; }
    else part += character;
  }
  return [...parts, part].map((entry) => entry.trim()).filter(Boolean);
}

const selectorsOf = (list: string) => splitOutside(list, (character) => character === ",");
const compoundsOf = (selector: string) => splitOutside(selector, (character) => /[\s>+~]/u.test(character));

/** 의사 클래스를 걷어 낸 나머지. 괄호 안의 글은 `inside`에 따로 모은다. */
function readCompound(compound: string): { plain: string; inside: { name: string; list: string }[] } {
  let plain = "";
  const inside: { name: string; list: string }[] = [];
  for (let index = 0; index < compound.length;) {
    const pseudo = /^::?[\w-]+/u.exec(compound.slice(index))?.[0];
    if (!pseudo) { plain += compound[index]; index += 1; continue; }
    index += pseudo.length;
    if (compound[index] !== "(") continue;
    const start = index;
    let depth = 0;
    do {
      if (compound[index] === "(") depth += 1;
      else if (compound[index] === ")") depth -= 1;
      index += 1;
    } while (depth > 0 && index < compound.length);
    inside.push({ name: pseudo.replace(/^:+/u, ""), list: compound.slice(start + 1, index - 1) });
  }
  return { plain, inside };
}

/** 브라우저가 "이 요소들만"으로 좁힐 단서(태그·클래스·id·속성)가 있는지. */
function canNarrow(compound: string): boolean {
  const { plain, inside } = readCompound(compound);
  if (/[#.[]|^[a-z]/iu.test(plain)) return true;
  return inside.some(({ name, list }) => (name === "is" || name === "where")
    && selectorsOf(list).every((selector) => canNarrow(compoundsOf(selector).at(-1) ?? "")));
}

/** `:has()` 뒤의 자손을 고르면서 마지막 자리에 단서가 없는 규칙. */
function restylesEverything(css: string): string[] {
  const rules = css.replace(/\/\*[\s\S]*?\*\//gu, "").matchAll(/([^{};]*)\{/gu);
  return [...rules].map(([, prelude = ""]) => prelude.trim()).filter((prelude) => prelude.includes(":has(") && !prelude.startsWith("@"))
    .flatMap(selectorsOf)
    .filter((selector) => {
      const compounds = compoundsOf(selector);
      return compounds.slice(0, -1).some((compound) => compound.includes(":has(")) && !canNarrow(compounds.at(-1) ?? "");
    });
}

/**
 * 가상 작업실 화면에만 실리는 규칙. 새로 늘리지 않는다. 고치면 여기서도 지운다.
 * 이 화면을 거쳐 온 뒤에는 시트가 문서에 남아 다른 화면에도 비용이 든다.
 */
const KNOWN_RESTYLES: Readonly<Record<string, number>> = {
  "domains/creator/virtual-space/hud/space-hud.css": 7,
  "domains/creator/virtual-space/hud/space-top-left-work-drawer.css": 1,
};

describe(":has()가 보는 속성", () => {
  it("괄호가 겹친 규칙에서도 style·class 속성을 찾는다", () => {
    expect(watchedStyleOrClass('html:has(> body[style*="overflow: hidden"]) { color: red }')).toHaveLength(1);
    expect(watchedStyleOrClass('.chip:not(:has(:is(span, [class*="pulse"]))) { display: none }')).toHaveLength(1);
    expect(watchedStyleOrClass('html[style*="hidden"]:has(> body[data-locked]) .grid[class*="cols"] { color: red }')).toEqual([]);
    expect(watchedStyleOrClass('/* :has([style]) */ .card:has(.badge, [data-classy]) { color: red }')).toEqual([]);
  });

  it("앱의 CSS에는 그런 규칙이 없다", () => {
    expect(sources.length).toBeGreaterThan(300);
    expect(sources.flatMap(([path, css]) => watchedStyleOrClass(css).map((argument) => `${path}: :has(${argument})`))).toEqual([]);
  });
});

describe(":has() 뒤에서 고르는 요소", () => {
  it.each([
    [".shell:has([data-dock]) .rail > :not([data-lane])", true],
    [".list:has(input) :is(.header > :first-child, .details)", true],
    [".hud:has(.pad) .slot > *", true],
    [".shell:has([data-dock]) .rail > [data-notice]", false],
    [".list:has(input) :is(.header > .title, .details)", false],
    [".shell:has([data-dock]) .rail > svg", false],
    [".shell:has([data-dock]):not([data-mobile])", false],
    [".rail > :not([data-lane])", false],
  ])("%s → 문서 전체 계산 %s", (selector, everything) => {
    expect(restylesEverything(`${selector} { color: red }`)).toEqual(everything ? [selector] : []);
  });

  it("앱의 CSS는 마지막 자리에 단서를 적는다", () => {
    const found = sources.flatMap(([path, css]) => restylesEverything(css).map((selector) => ({ path, selector })));
    expect(found.filter(({ path }) => !(path in KNOWN_RESTYLES))).toEqual([]);
    for (const [path, count] of Object.entries(KNOWN_RESTYLES)) expect(found.filter((entry) => entry.path === path), path).toHaveLength(count);
  });
});
