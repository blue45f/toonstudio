import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const CSS = readFileSync(resolve(__dirname, "create-start-visual.css"), "utf8");

function ruleBody(selector: string): string | null {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, "u").exec(CSS);
  return match ? match[1] ?? "" : null;
}

describe("/create 시작 카드 강조", () => {
  it("그리기 한 곳만 채운 강조를 쓰고 전체 카드의 키보드 초점을 구분한다", () => {
    const drawing = ruleBody(".create-start-choice-drawing .create-start-choice-label");
    expect(drawing).toMatch(/background:\s*var\(--color-accent\)/u);
    expect(drawing).toMatch(/color:\s*var\(--color-on-accent\)/u);
    expect(ruleBody(".create-start-choice-select")).toMatch(/background:\s*transparent/u);
    expect(ruleBody(".create-start-choice-select:focus-visible")).toMatch(/outline:\s*3px solid var\(--color-accent\)/u);
    expect(CSS).not.toMatch(/\.create-start-choice-story\s+\.create-start-choice-label\s*\{[^}]*background:\s*var\(--color-accent\)/u);
  });
});
