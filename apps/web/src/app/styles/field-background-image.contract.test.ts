import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const root = join(process.cwd(), "apps/web/src");
const sheets = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".css"));

/** 색을 강제한 화면은 운영체제가 입력 칸을 직접 그리고, 찾기 칸은 바깥 상자가 대신 그려서 일부러 비운다. */
const ON_PURPOSE = /^(?:ButtonFace|Canvas|Field|transparent)\b/u;

describe("입력 칸의 배경 그림", () => {
  it("선택 상자의 화살표와 색 막대의 무지개는 배경 그림이라서, 배경을 통째로 덮어쓰는 규칙을 두지 않는다", () => {
    const wiping = sheets.flatMap((path) => {
      const css = readFileSync(join(root, path), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");
      return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
        .filter(([, selector = "", body = ""]) => {
          const background = /(?:^|[;\s])background\s*:\s*([^;]*)!important/u.exec(body)?.[1];
          return /(?<![\w-])(?:select|input(?!\[))(?![\w-])/u.test(selector) && background !== undefined && !ON_PURPOSE.test(background);
        })
        .map(([, selector = ""]) => `${path}: ${selector.trim()}`);
    });
    expect(sheets.length).toBeGreaterThan(50);
    expect(wiping).toEqual([]);
  });
});
