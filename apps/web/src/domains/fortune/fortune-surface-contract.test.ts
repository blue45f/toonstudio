import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const observatoryCss = readFileSync(new URL("./fortune-observatory.css", import.meta.url), "utf8");

describe("운세 발견 무대의 조작 면", () => {
  it("검색창·단추·분류 칩은 그림 위에서도 유리(backdrop blur) 대신 불투명한 스크림 면을 쓴다", () => {
    expect(observatoryCss).not.toMatch(/backdrop-filter/u);
    const stageControls = observatoryCss.match(/\.fo-discover-stage \.fo-(?:search|button|filters)[^{]*\{[^}]*\}/gu) ?? [];
    expect(stageControls.length).toBeGreaterThan(0);
    for (const rule of stageControls) expect(rule).not.toMatch(/transparent\)/u);
  });

  it("선택한 분류는 금색 채움이 아니라 중립 면 + 금색 테두리로 보인다", () => {
    const pressed = observatoryCss.match(/\.fo-discover-stage \.fo-filters button\[aria-pressed="true"\]\{([^}]*)\}/u)?.[1] ?? "";
    expect(pressed).toContain("border-color:var(--fo-gold)");
    expect(pressed).not.toContain("background:var(--fo-gold)");
  });
});
