import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./site-beta-strip.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");
/** 이 글자로 끝나는 선택자의 선언들. */
const declarations = (selectorEnd: string): string =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].find(([, selector = ""]) => selector.trim().endsWith(selectorEnd))?.[2]?.replace(/\s+/gu, " ").trim() ?? "";

describe("첫 방문 안내가 편집기 위에 놓일 때", () => {
  it("안내가 열려 있으면 집중 도구 모음을 편집 영역 상단에 배치한다", () => {
    expect(declarations('.site-notice-slot:not(:empty)) .route-stage > [data-studio-canvas-focus-bar="true"]')).toContain("position: absolute;");
  });

  it("편집기는 화면 전체가 아니라 안내 아래 남은 높이만 쓴다", () => {
    expect(declarations(':has([data-studio-editor="true"])')).toContain("flex-direction: column");
    expect(declarations('.route-stage:has([data-studio-editor="true"])')).toBe("flex: 1 1 0; min-height: 0;");
    // 휴대전화의 편집기에는 `min-height: 100svh`가 따로 걸려 있어 함께 풀어야 한다.
    expect(declarations('.site-notice-slot:not(:empty)) [data-studio-editor="true"]')).toBe("height: 100%; min-height: 0; max-height: 100%;");
    expect(declarations('#main-content > .site-notice-slot:not(:empty)')).toContain("z-index: 140");
  });
});
