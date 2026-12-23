// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "apps/web/src");
const sitewide = readFileSync(join(SRC, "app/styles/sitewide-visual-ux.css"), "utf8");
/** 공용 시트에서 선택 상자의 위아래 여백을 정하는 규칙만, 적힌 순서대로. */
const SELECT_PADDING_RULES = sitewide.replace(/\/\*[\s\S]*?\*\//gu, "")
  .match(/[^{}]*\bselect\b[^{}]*\{[^{}]*padding-block:[^{}]*\}/gu) ?? [];
const LOW_HEIGHT = /(?:^|\s)(?:[\w-]+:)*h-[5-9](?=\s|$)/u;

/** 이 클래스를 단 선택 상자에 실제로 걸리는 위아래 여백(px). */
function blockPadding(className: string): number {
  const select = document.createElement("select");
  select.className = className;
  document.body.append(select);
  const padding = Number.parseFloat(getComputedStyle(select).getPropertyValue("padding-block"));
  select.remove();
  return padding;
}

/** `<select>`의 className. 같은 파일에 상수로 뺀 클래스는 펼친다. */
function selectClassNames(source: string): string[] {
  const literals = (code: string) => [...code.matchAll(/"([^"]*)"|'([^']*)'/gu)].map(([, a, b]) => a ?? b).join(" ");
  return [...source.matchAll(/<select\b([\s\S]*?)(?=<option|<\/select>|\/>)/gu)].map(([, head]) => {
    const written = /className="([^"]*)"/u.exec(head!)?.[1];
    if (written !== undefined) return written;
    const code = /className=\{([\s\S]*?)\}\s*(?=\n|>|[\w-]+=)/u.exec(head!)?.[1] ?? "";
    const constants = (code.replace(/"[^"]*"|'[^']*'/gu, "").match(/\b[A-Za-z_]\w{3,}\b/gu) ?? [])
      .map((name) => literals(new RegExp(`const\\s+${name}\\b[^=]*=([^;]*);`, "u").exec(source)?.[1] ?? ""));
    return [literals(code), ...constants].join(" ").trim();
  });
}

describe("높이를 직접 정한 선택 상자", () => {
  let sheet: HTMLStyleElement;
  beforeEach(() => {
    document.documentElement.dataset.designTheme = "light";
    sheet = document.createElement("style");
    sheet.textContent = SELECT_PADDING_RULES.join("\n");
    document.head.append(sheet);
  });
  afterEach(() => {
    sheet.remove();
    delete document.documentElement.dataset.designTheme;
  });

  it("위아래 여백을 없애 글자 자리를 남기고, 높이를 정하지 않은 상자의 여백은 그대로 둔다", () => {
    for (const fixed of ["h-7 w-full", "w-full h-8 text-xs", "mb-1 h-5", "h-11 min-w-0 sm:h-8"]) {
      expect(blockPadding(fixed), fixed).toBe(0);
    }
    // 높이가 내용에서 나오면 여백이 있어야 납작해지지 않는다.
    for (const natural of ["", "w-full text-xs", "min-h-9", "rounded max-h-40", "h-auto", "h-full", "h-fit"]) {
      expect(blockPadding(natural), natural).toBe(8);
    }
  });

  it("저장소의 낮은 선택 상자(h-5~h-9)에 모두 걸린다", () => {
    const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"));
    const short = files.flatMap((file) => {
      const source = readFileSync(join(SRC, file), "utf8");
      return source.includes("<select")
        ? selectClassNames(source).filter((className) => LOW_HEIGHT.test(className)).map((className) => ({ file, className }))
        : [];
    });
    expect(short.length).toBeGreaterThan(0);
    // `sm:h-8`처럼 화면 폭에 따라서만 높이를 정하면 규칙이 닿지 않는다. 기본 높이(`h-*`)도 함께 적는다.
    expect(short.filter(({ className }) => blockPadding(className) !== 0)).toEqual([]);
  });
});
