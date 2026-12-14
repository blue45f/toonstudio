import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");

describe("floating controls startup boundary", () => {
  it("keeps public controls out of the eager application entry", () => {
    expect(source).not.toMatch(/import\s+\{[^}]*FloatingControls[^}]*\}\s+from/u);
    expect(source).not.toContain('import("@/shared/components/FloatingControls")');
    expect(source).not.toContain("<WebFloatingControls");
  });

  it("숨겨진 설정 대신 공개 머리글의 전체 메뉴와 테마 대화상자를 유지한다", () => {
    const header = readFileSync(new URL("../shared/components/site-header.tsx", import.meta.url), "utf8");
    expect(header).toContain('data-site-menu-entry="available"');
    expect(source).toContain("<SiteHeader");
    expect(source).toContain("<AppearanceBridge studio={isStudioRoutePathname(pathname)} />");
    expect(source).not.toContain("floatingControls=");
  });
});
