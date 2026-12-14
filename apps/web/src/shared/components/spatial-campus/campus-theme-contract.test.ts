import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const campusCss = readFileSync(new URL("./campus.css", import.meta.url), "utf8");
const workspaceCss = readFileSync(new URL("../workspace/workspace-appearance.css", import.meta.url), "utf8");
const fortuneCss = ["fortune-observatory.css", "fortune-cinematic.css"]
  .map((file) => readFileSync(new URL(`../../../domains/fortune/${file}`, import.meta.url), "utf8"))
  .join("\n");

describe("spatial campus theme contract", () => {
  it("keeps the dark observatory palette opaque inside light site themes", () => {
    expect(campusCss).toContain(
      "[data-campus-domain=fortune]{padding:0!important;max-width:none!important;background:var(--fo-bg)!important}",
    );
    expect(campusCss).not.toContain("background:transparent!important");
  });

  it("uses the scene foreground pair for its directory and the gold accent for the selected room", () => {
    // 웨이브 20부터 디렉터리는 관측소 밤 장면 밴드 위에 뜬다 — 장면은 테마 불변이라
    // 본문 전경은 장면 고정 밝은 쌍을 쓰고, 선택된 방만 관측소 골드 액센트를 유지한다.
    // 12-02(8e6019108)부터 흰색 쌍은 따뜻한 미색 쌍으로, 선택 표시는 골드 테두리·안쪽 선으로 바뀌었다.
    expect(campusCss).toContain(".fortune-campus-directory{position:relative");
    expect(campusCss).toContain(".fortune-campus-directory h1{font-size:clamp(24px,3cqi,32px);line-height:1.35;margin:0;color:oklch(0.98 0.008 80)");
    expect(campusCss).toContain(".fortune-campus-directory p{font-size:14px;line-height:1.7;color:oklch(0.92 0.012 80/0.9)");
    expect(campusCss).toContain(
      ".fortune-campus-directory button[aria-pressed=true]{border-color:var(--fo-gold,var(--color-accent));background:oklch(0.22 0.03 236/0.82);color:oklch(0.88 0.12 74);box-shadow:inset 0 0 0 1px var(--fo-gold,var(--color-accent))}",
    );
    // 장면 위 글자는 사이트 테마 토큰을 따르지 않는다. 밝은 테마에서 어두운 글자가 밤 장면에 묻히지 않게 한다.
    const directoryRules = campusCss.match(/\.fortune-campus-directory[^{]*\{[^}]*\}/gu) ?? [];
    expect(directoryRules.length).toBeGreaterThan(0);
    expect(directoryRules.filter((rule) => rule.includes("var(--color-fg"))).toEqual([]);
  });

  it("keeps selected campus modes readable instead of using the bright accent gradient", () => {
    expect(campusCss).toContain(
      "background:color-mix(in srgb,var(--color-accent) 18%,var(--color-panel));color:var(--color-fg)",
    );
    expect(workspaceCss).toContain(
      "background:color-mix(in srgb,var(--color-accent) 20%,var(--color-panel));color:var(--color-fg)",
    );
    expect(workspaceCss).not.toContain(
      '.campus-modes button[aria-pressed="true"]{background:linear-gradient',
    );
  });

  it("does not render readable fortune copy below ten pixels", () => {
    expect(fortuneCss).not.toMatch(/font-size:[6-9]px/u);
  });
});
