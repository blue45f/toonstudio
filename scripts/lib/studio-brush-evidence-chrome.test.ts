import { describe, expect, it } from "vitest";

import {
  STUDIO_BRUSH_EVIDENCE_CHROME_CSS,
  STUDIO_BRUSH_EVIDENCE_CHROME_SELECTORS,
  hideStudioBrushEvidenceChrome,
} from "./studio-brush-evidence-chrome";

describe("브러시 증거 장식 숨김", () => {
  it("HUD·커서 캔버스·필기감 이펙트 겹을 모두 숨긴다", () => {
    expect(STUDIO_BRUSH_EVIDENCE_CHROME_SELECTORS).toEqual([
      '[data-studio-brush-hud="true"]',
      'canvas[data-studio-brush-cursor-canvas="true"]',
      '[data-studio-nib-vfx-overlay="true"]',
    ]);
    expect(STUDIO_BRUSH_EVIDENCE_CHROME_CSS.split("\n")).toEqual([
      '[data-studio-brush-hud="true"] { display: none !important; }',
      'canvas[data-studio-brush-cursor-canvas="true"] { display: none !important; }',
      '[data-studio-nib-vfx-overlay="true"] { display: none !important; }',
    ]);
  });

  it("페이지에 검증 전용 CSS를 한 번 붙인다", async () => {
    const contents: string[] = [];
    await hideStudioBrushEvidenceChrome({
      addStyleTag: async ({ content }) => {
        contents.push(content);
      },
    });
    expect(contents).toEqual([STUDIO_BRUSH_EVIDENCE_CHROME_CSS]);
  });
});
