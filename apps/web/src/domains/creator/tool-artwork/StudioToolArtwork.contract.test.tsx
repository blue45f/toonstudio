// @vitest-environment jsdom
/// <reference types="node" />
import { readFileSync } from "node:fs";

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { auditZeroVioletSlop } from "@/shared/lib/spectrum-editorial-tokens";

import { StudioBrushPresetIcon } from "../brush/StudioBrushPresetIcon";
import { BlendModeOverlapIcon } from "../components/StudioDrawingConceptIcons";
import { ManualCategoryIcon } from "../manual/ManualCategoryIcon";
import { STUDIO_3D_TOOL_ICON_NAMES } from "../scene-3d/viewport-ui/studio-3d-tool-icons";
import { Studio3dToolIcon } from "../scene-3d/viewport-ui/Studio3dToolIcon";
import { StudioToolArtwork, type StudioArtworkTool } from "./StudioToolArtwork";

const readRelative = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//gu, "");

const CORE_STUDIO_TOOLS: readonly StudioArtworkTool[] = [
  "pen", "eraser", "brush", "color", "layers", "select", "fill", "frame",
  "bubble", "bg3d", "character", "mannequin", "pin", "tools", "save",
  "search", "history", "export", "share",
];

afterEach(cleanup);

describe("StudioToolArtwork & 크리에이터 도메인 다층 컬러 SVG 아이콘 계약", () => {
  it("StudioToolArtwork 핵심 19종은 3계층 듀오톤 SVG(stroke-width=1.75)이며 윤곽이 100% 고유하다", () => {
    const outlines = new Set<string>();
    for (const tool of CORE_STUDIO_TOOLS) {
      const { container, unmount } = render(<StudioToolArtwork tool={tool} />);
      const host = container.querySelector(`[data-studio-tool-art="${tool}"]`);
      expect(host?.getAttribute("aria-hidden")).toBe("true");
      expect(host?.getAttribute("data-studio-tool-art-layer")).toBe("tri");
      expect(host?.getAttribute("data-tool-family")).toBeTruthy();
      expect(host?.querySelectorAll("img")).toHaveLength(0);
      const svg = host?.querySelector(":scope > svg");
      expect(svg?.getAttribute("stroke-width")).toBe("1.75");
      expect(svg?.querySelector("image")?.getAttribute("data-icon-art")).toBeTruthy();
      expect(svg?.querySelector('[data-tool-layer="wash"]')).not.toBeNull();
      expect(svg?.querySelector('[data-tool-layer="secondary"]')).not.toBeNull();
      expect(svg?.querySelector('[data-tool-layer="primary"]')).not.toBeNull();
      outlines.add(svg!.querySelector('[data-tool-layer="primary"]')!.getAttribute("d")!);
      unmount();
    }
    expect(outlines.size).toBe(CORE_STUDIO_TOOLS.length);
  });

  it("Studio3dToolIcon 21종은 4대 카테고리 안료 속성을 노출한다", () => {
    const categories = new Set<string>();
    for (const name of STUDIO_3D_TOOL_ICON_NAMES) {
      const { container, unmount } = render(<Studio3dToolIcon name={name} />);
      const category = container.querySelector("svg")?.getAttribute("data-studio-3d-category");
      expect(category).toMatch(/^(?:face|outfit|stage|surface)$/u);
      if (category) categories.add(category);
      unmount();
    }
    expect(categories.size).toBe(4);
  });

  it("잔여 슬롭(Sparkles)과 원시 HEX(#a855f7 포함)가 완전히 제거되었다", () => {
    const manualSrc = readRelative("../manual/ManualCategoryIcon.tsx");
    const brushSrc = readRelative("../brush/StudioBrushPresetIcon.tsx");
    const conceptSrc = readRelative("../components/StudioDrawingConceptIcons.tsx");

    expect(manualSrc).not.toMatch(/\bSparkles\b/u);
    expect(brushSrc).not.toMatch(/\bSparkles\b/u);
    expect(conceptSrc).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);

    const { container: manualDom } = render(<ManualCategoryIcon categoryId="ai-tools" />);
    expect(manualDom.querySelector("svg")?.getAttribute("data-spectrum-domain")).toBe("collab");

    const { container: brushDom } = render(<StudioBrushPresetIcon brushId="bokeh-scatter" />);
    expect(brushDom.querySelector("svg")?.getAttribute("data-brush-family")).toBe("fx");

    const { container: blendDom } = render(<BlendModeOverlapIcon category="component" />);
    expect(blendDom.innerHTML).not.toContain("#");
    expect(blendDom.innerHTML).toContain("--spectrum-pigment-");
  });

  it("크리에이터 아이콘·크롬 CSS 5종 모두 Zero-Violet · 원시색 0건 · transition-all 0건 · 3중 접근성 계약을 충족한다", () => {
    const cssFiles = [
      "./StudioToolArtwork.css",
      "../canvas-chrome/studio-vibrant-chrome.css",
      "../studio-cuttoon-editor/studio-cinematic-canvas.css",
      "../studio-cuttoon-editor/StudioDrawingJewelChrome.css",
      "../scene-3d/viewport-ui/studio-3d-tool-icons.css",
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

    const canvasChromeCss = readRelative("../studio-cuttoon-editor/studio-cinematic-canvas.css");
    expect(canvasChromeCss).not.toContain("/brand/toonstudio-premium-icons/");
  });
});
