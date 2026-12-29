// @vitest-environment jsdom
/// <reference types="node" />
import { readFileSync } from "node:fs";

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { auditZeroVioletSlop } from "@/shared/lib/spectrum-editorial-tokens";

import { SITE_NAVIGATION_ITEMS } from "../site-navigation";
import { resolveSpectrumNavDomain } from "./spectrum-nav-domain";
import { SpectrumNavIcon } from "./SpectrumNavIcon";

const readRelative = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//gu, "");

const CORE_NAV_GLYPH_IDS = [
  "home", "make", "studio", "explore", "market", "community", "learn",
  "virtual-studio", "production", "publish", "all-menu", "rest", "personal",
  "library", "comic", "shaper", "bg3d", "studio-assets", "workspace-team",
  "motion", "brush", "write", "animation", "palette",
] as const;

afterEach(cleanup);

describe("SpectrumNavIcon & 공용 내비 다층 컬러 SVG 아이콘 계약", () => {
  it("42개 정본 내비 목적지가 모두 5대 Zero-Violet 도메인 안료에 매핑된다", () => {
    const items = Object.values(SITE_NAVIGATION_ITEMS);
    expect(items.length).toBeGreaterThanOrEqual(42);
    const valid = new Set(["draw", "3d", "character", "market", "collab"]);
    for (const item of items) {
      expect(valid.has(resolveSpectrumNavDomain(item.id, item.href)), item.id).toBe(true);
    }
  });

  it("핵심 24개 내비 커스텀 글리프가 3계층(wash·secondary·primary) 고유 SVG로 렌더되고 img는 0개다", () => {
    const outlines = new Set<string>();
    for (const id of CORE_NAV_GLYPH_IDS) {
      const { container, unmount } = render(
        <SpectrumNavIcon id={id} fallbackIcon={SITE_NAVIGATION_ITEMS.home.icon} badge />,
      );
      expect(container.querySelectorAll("img")).toHaveLength(0);
      const badge = container.querySelector(".spectrum-duotone-icon.spectrum-nav-badge");
      expect(badge?.getAttribute("data-spectrum-domain")).toBeTruthy();
      const svg = badge?.querySelector("svg");
      expect(svg?.getAttribute("viewBox")).toBe("0 0 24 24");
      expect(svg?.getAttribute("aria-hidden")).toBe("true");
      expect(svg?.querySelector('[data-duotone-layer="wash"]')).not.toBeNull();
      expect(svg?.querySelector('[data-duotone-layer="secondary"]')).not.toBeNull();
      expect(svg?.querySelector('[data-duotone-layer="primary"]')).not.toBeNull();
      outlines.add(svg!.innerHTML);
      unmount();
    }
    expect(outlines.size).toBe(CORE_NAV_GLYPH_IDS.length);
  });

  it("작은 버튼 틀의 크기와 안쪽 그림의 비율을 각각 한 번만 적용한다", () => {
    const css = readRelative("./spectrum-nav-icon.css");
    expect(css).toContain("inline-size: var(--spectrum-duotone-box)");
    expect(css).toContain("block-size: var(--spectrum-duotone-box)");
    expect(css).not.toContain("radial-gradient");
  });

  it("bare 모드는 래퍼 span 없이 SVG만 직접 반환해 레일·모바일 유틸 계약을 유지한다", () => {
    const { container } = render(
      <SpectrumNavIcon id="studio" fallbackIcon={SITE_NAVIGATION_ITEMS.studio.icon} size={17} bare />,
    );
    expect(container.querySelector("span")).toBeNull();
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("width")).toBe("17");
    expect(svg?.getAttribute("data-spectrum-domain")).toBe("draw");
  });

  it("공용 내비 아이콘 CSS가 Zero-Violet · 원시색 0건 · transition-all 0건 · 3중 접근성 계약을 충족한다", () => {
    const cssFiles = [
      "./spectrum-nav-icon.css",
      "../site-menu-progressive.css",
    ];
    for (const rel of cssFiles) {
      const raw = readRelative(rel);
      const css = stripComments(raw);
      expect(raw, `${rel} transition-all 금지`).not.toMatch(/\btransition-all\b|\btransition(?:-property)?\s*:\s*all\b/iu);
      expect(css, `${rel} 원시 hex/rgb 금지`).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(/iu);
      const audit = auditZeroVioletSlop(css);
      expect(audit.ok, `${rel} Zero-Violet: ${audit.violetViolations.join(", ")}`).toBe(true);
      expect(css, `${rel} contrast 테마 해제`).toContain(':root[data-design-theme="contrast"]');
      expect(css, `${rel} forced-colors 해제`).toMatch(/@media[^{]*forced-colors:\s*active/u);
      expect(css, `${rel} reduced-motion 해제`).toMatch(/@media[^{]*prefers-reduced-motion:\s*reduce/u);
    }
  });
});
