import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { STUDIO_BG3D_COMPOSITION_GUIDE_MODES } from "./studio-bg3d-composition-guide";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { StudioBg3dCaptureFrameOverlay, StudioBg3dCompositionOverlay } from "./StudioBg3dCompositionOverlay";

describe("출력 범위 표시", () => {
  it("가로 작업 화면에서 세로로 잘릴 때만 가림막과 비율 이름을 함께 그린다", () => {
    const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: 1200, viewportHeight: 800, aspectRatio: 9 / 16 });
    if (!frame) throw new Error("촬영 범위 없음");
    const crop = renderToStaticMarkup(<StudioBg3dCaptureFrameOverlay frame={frame} label="세로" />);
    expect(crop).toContain("left:375px");
    expect(crop).toContain("width:450px");
    expect(crop).toContain("box-shadow");
    expect(crop).toContain(">세로<");
    const fixed = renderToStaticMarkup(<StudioBg3dCaptureFrameOverlay frame={frame} />);
    expect(fixed).toContain("box-shadow");
    expect(fixed).not.toContain("<span");
  });

  it("화면과 출력이 일치하면 가장자리만 표시한다", () => {
    const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: 450, viewportHeight: 800, aspectRatio: 9 / 16 });
    if (!frame) throw new Error("촬영 범위 없음");
    const html = renderToStaticMarkup(<StudioBg3dCaptureFrameOverlay frame={frame} label="세로" />);
    expect(html).toContain("width:450px");
    expect(html).not.toContain("box-shadow");
    expect(html).not.toContain("<span");
  });
});

describe("StudioBg3dCompositionOverlay", () => {
  it("renders null when mode is none", () => {
    const html = renderToStaticMarkup(<StudioBg3dCompositionOverlay mode="none" />);
    expect(html).toBe("");
  });

  it("renders 3x3 grid when mode is ruleOfThirds", () => {
    const html = renderToStaticMarkup(<StudioBg3dCompositionOverlay mode="ruleOfThirds" />);
    expect(html).toContain('data-testid="bg3d-composition-overlay"');
    expect(html).toContain('data-guide-mode="ruleOfThirds"');
    expect(html).toContain('circle');
  });

  it("renders vertical webtoon mobile cut box when mode is verticalWebtoon", () => {
    const html = renderToStaticMarkup(<StudioBg3dCompositionOverlay mode="verticalWebtoon" viewportSize={{ width: 800, height: 800 }} />);
    expect(html).toContain('data-testid="bg3d-composition-overlay"');
    expect(html).toContain('data-guide-mode="verticalWebtoon"');
    expect(html).toContain('rect');
  });

  it.each([
    { width: 1440, height: 800 }, { width: 390, height: 844 }, { width: 800, height: 800 },
  ])("keeps the mobile guide at physical 9:16 in a %o viewport", (viewportSize) => {
    const html = renderToStaticMarkup(<StudioBg3dCompositionOverlay mode="verticalWebtoon" viewportSize={viewportSize} />);
    const rect = html.match(/<rect data-testid="bg3d-vertical-webtoon-frame"[^>]+>/)?.[0];
    expect(rect).toBeDefined();
    const attribute = (name: string) => Number(rect!.match(new RegExp(` ${name}="([^"]+)"`))?.[1]);
    const width = attribute("width") * viewportSize.width / 1_000;
    const height = attribute("height") * viewportSize.height / 1_000;
    expect(width / height).toBeCloseTo(9 / 16);
    expect(attribute("x") * 2 + attribute("width")).toBeCloseTo(1_000);
    expect(attribute("y") * 2 + attribute("height")).toBeCloseTo(1_000);
    expect(width).toBeLessThanOrEqual(viewportSize.width);
    expect(height).toBeLessThanOrEqual(viewportSize.height);
  });

  it.each([
    { width: 375, height: 812, ratio: 16 / 9 },
    { width: 1440, height: 900, ratio: 9 / 16 },
    { width: 812, height: 375, ratio: 4 / 5 },
    { width: 375, height: 812, ratio: null },
  ])("실제 출력 사각형에 모든 안내선을 맞추고 세로 안내선을 다시 자르지 않는다 (%o)", ({ width, height, ratio }) => {
    const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: width, viewportHeight: height, aspectRatio: ratio });
    if (!frame) throw new Error("촬영 영역을 계산하지 못했어요.");
    for (const { id } of STUDIO_BG3D_COMPOSITION_GUIDE_MODES) {
      if (id === "none") continue;
      const html = renderToStaticMarkup(
        <StudioBg3dCompositionOverlay mode={id} viewportSize={{ width, height }} captureFrame={frame} />,
      );
      const style = html.match(/style="([^"]+)"/u)?.[1] ?? "";
      const value = (key: string) => Number.parseFloat(style.match(new RegExp(`(?:^|;)${key}:([^;]+)`, "u"))?.[1] ?? "");
      expect(value("left")).toBeCloseTo(frame.x);
      expect(value("top")).toBeCloseTo(frame.y);
      expect(value("width")).toBeCloseTo(frame.width);
      expect(value("height")).toBeCloseTo(frame.height);
      if (id === "verticalWebtoon") {
        expect(html).toContain('x="0" y="0" width="1000" height="1000"');
      }
    }
  });

  it("촬영 영역 계산에 실패하면 다른 비율의 안내선을 보여 주지 않는다", () => {
    const html = renderToStaticMarkup(
      <StudioBg3dCompositionOverlay mode="ruleOfThirds" viewportSize={{ width: 375, height: 812 }} captureFrame={null} />,
    );
    expect(html).toBe("");
  });

  it("waits for measured viewport dimensions before showing an aspect guide", () => {
    expect(renderToStaticMarkup(<StudioBg3dCompositionOverlay mode="verticalWebtoon" />)).toBe("");
  });

  it("renders golden spiral when mode is goldenSpiral", () => {
    const html = renderToStaticMarkup(<StudioBg3dCompositionOverlay mode="goldenSpiral" />);
    expect(html).toContain('data-testid="bg3d-composition-overlay"');
    expect(html).toContain('data-guide-mode="goldenSpiral"');
    expect(html).toContain('path');
  });

  it("renders crosshair when mode is crosshair", () => {
    const html = renderToStaticMarkup(<StudioBg3dCompositionOverlay mode="crosshair" />);
    expect(html).toContain('data-testid="bg3d-composition-overlay"');
    expect(html).toContain('data-guide-mode="crosshair"');
    expect(html).toContain('line');
  });

  it("contains all 5 predefined composition guide modes", () => {
    expect(STUDIO_BG3D_COMPOSITION_GUIDE_MODES).toHaveLength(5);
    expect(STUDIO_BG3D_COMPOSITION_GUIDE_MODES.map((m) => m.id)).toEqual([
      "none",
      "ruleOfThirds",
      "verticalWebtoon",
      "goldenSpiral",
      "crosshair",
    ]);
  });
});
