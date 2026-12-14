import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");

describe("public floating controls startup boundary", () => {
  it("전체 메뉴가 제공하는 설정의 숨겨진 복제본을 내려받거나 마운트하지 않는다", () => {
    expect(source).not.toContain("@/shared/components/FloatingControls");
    expect(source).not.toContain("<WebFloatingControls");
    expect(source).not.toContain("floatingControls=");
  });

  it("공개 머리글과 설정 대화상자의 연결은 유지한다", () => {
    expect(source).toContain("const isolatedChrome = studioImmersive || adminChrome || READER_PATTERN.test(pathname);");
    expect(source).toContain("<SiteHeader");
    expect(source).toContain("<AppearanceBridge studio={isStudioRoutePathname(pathname)} />");
  });

  it("촉각 런타임은 첫 화면 이후에 기존 공개 크롬 범위에서만 연결한다", () => {
    expect(source).toMatch(/const PublicTactileRuntime = lazy\(\(\) =>\s*afterPublicFirstPaint\(\(\) => import\("\.\/PublicTactileRuntime"\)/u);
    expect(source).not.toMatch(/import\s+\{[^}]*PublicTactileRuntime[^}]*\}\s+from/u);
    expect(source).toMatch(/chromeOverlay=\{[\s\S]*?\{!isolatedChrome \? \(\s*<>\s*<Suspense fallback=\{null\}>\s*<PublicTactileRuntime \/>/u);
    const shell = readFileSync(new URL("./AppShell.tsx", import.meta.url), "utf8");
    expect(shell).toContain("{immersiveVirtualExperience ? null : chromeOverlay}");
  });
});
