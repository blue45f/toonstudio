import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./site-beta-strip.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");
/** 이 글자로 끝나는 선택자의 선언들. */
const declarations = (selectorEnd: string): string =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].find(([, selector = ""]) => selector.trim().endsWith(selectorEnd))?.[2]?.replace(/\s+/gu, " ").trim() ?? "";

describe("첫 방문 안내가 편집기 위에 놓일 때", () => {
  it("경로와 도구 사이에 래퍼가 있어도 고정된 집중 도구 모음만 안내 아래에 맞춘다", () => {
    expect(declarations('.site-notice-slot:not(:empty)) .route-stage [data-studio-focus-pinned="true"]')).toContain("position: absolute;");
  });

  it("본문 밖에 뜨는 모바일 편집 창도 첫 안내와 하단 안전 영역을 비운다", () => {
    const rule = declarations('> [data-studio-tool-popover]:not([data-studio-workspace-tool-popover])');
    expect(rule).toContain("top: calc(var(--site-strip-height, 0px) + 0.5rem)");
    expect(rule).toContain("max-height: calc(100dvh - var(--site-strip-height, 0px) - 1rem - env(safe-area-inset-bottom, 0px))");
  });

  it("편집기는 화면 전체가 아니라 안내 아래 남은 높이만 쓴다", () => {
    expect(declarations(':has([data-studio-editor="true"])')).toContain("flex-direction: column");
    expect(declarations('.route-stage:has([data-studio-editor="true"])')).toBe("flex: 1 1 0; min-height: 0;");
    // 휴대전화의 편집기에는 `min-height: 100svh`가 따로 걸려 있어 함께 풀어야 한다.
    expect(declarations('.site-notice-slot:not(:empty)) [data-studio-editor="true"]')).toBe("height: 100%; min-height: 0; max-height: 100%;");
    expect(declarations('#main-content > .site-notice-slot:not(:empty)')).toContain("z-index: 140");
  });
});
