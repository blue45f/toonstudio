import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const CSS = readFileSync(resolve(__dirname, "create-start-mobile-first.css"), "utf8");

function ruleBody(selector: string): string | null {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, "u").exec(CSS);
  return match ? match[1] ?? "" : null;
}

describe("/create 시작 카드 강조", () => {
  it("채운 강조는 '바로 그리기'(그림 카드) 하나이고 이야기 카드 단추는 외곽선 보조다", () => {
    const base = ruleBody(".create-start-choice-action");
    expect(base).toMatch(/background:\s*var\(--color-accent\)/u);

    const story = ruleBody(".create-start-choice-story .create-start-choice-action");
    expect(story).not.toBeNull();
    expect(story).toMatch(/background:\s*var\(--color-card\)/u);
    expect(story).toMatch(/border-color:\s*var\(--color-line-strong\)/u);

    // 그림 카드 단추를 보조로 덮어쓰는 규칙이 남아 있으면 강조가 다시 뒤집힌다.
    expect(CSS).not.toMatch(/\.create-start-choice-drawing\s+\.create-start-choice-action/u);
  });
});
