// @vitest-environment jsdom
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioActionFxLabPanel } from "../action-fx-procedural-lab/StudioActionFxLabPanel";
import {
  STUDIO_ANIMATIC_DEFAULT_FPS,
  STUDIO_ANIMATIC_KIND,
  STUDIO_ANIMATIC_VERSION,
  validateStudioAnimaticDocument,
} from "../studio-animatic-timeline";
import {
  CINEMATIC_MONTAGE_PRESETS,
  CINEMATIC_MONTAGE_PRESET_IDS,
  COMIC_EMOTION_SYMBOLS,
  HALFTONE_SCREENTONE_PRESETS,
  MAX_MOBILE_GUTTER_PX,
  MIN_MOBILE_GUTTER_PX,
  MOBILE_VIEWPORT_WIDTH_PX,
  PANEL_BREAKOUT_PRESETS,
  StudioDirectingKitSection,
  applyCinematicMontagePageMeta,
  buildAnimaticSegmentsFromMontage,
  buildCinematicMontagePlan,
  buildHalftoneScreentoneSvgSpec,
  computePanelBreakoutRule,
  renderCinematicMontageSvg,
  renderComicSymbolSvg,
  resolveComicSymbolAnchor,
} from "./index";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("프로 웹툰 연출 킷 — 시네마틱 3컷 몽타주", () => {
  it("5대 세로스크롤 연출 시퀀스를 390px 모바일 여백(80~420px)과 Z자 시선 유도선으로 생성한다", () => {
    expect(CINEMATIC_MONTAGE_PRESETS).toHaveLength(5);

    for (const presetId of CINEMATIC_MONTAGE_PRESET_IDS) {
      const plan = buildCinematicMontagePlan({ presetId, gutterScale: 1.0 });
      expect(plan.mobileViewportWidth).toBe(MOBILE_VIEWPORT_WIDTH_PX);
      expect(plan.cuts.length).toBeGreaterThanOrEqual(2);
      expect(plan.sightlineCubicPathD).toContain("M ");

      for (const cut of plan.cuts) {
        expect(cut.gutterAfterPx).toBeGreaterThanOrEqual(MIN_MOBILE_GUTTER_PX);
        expect(cut.gutterAfterPx).toBeLessThanOrEqual(MAX_MOBILE_GUTTER_PX);
      }

      const svg = renderCinematicMontageSvg(plan);
      expect(svg).toContain("<svg");
      expect(svg).toContain('data-role="z-sightline-curve"');
      expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(svg).not.toMatch(/\brgba?\s*\(/iu);
    }

    const extremeScaled = buildCinematicMontagePlan({
      presetId: "action-charge-trio",
      gutterScale: 10,
      reverseZFlow: true,
    });
    for (const cut of extremeScaled.cuts) {
      expect(cut.gutterAfterPx).toBeLessThanOrEqual(MAX_MOBILE_GUTTER_PX);
    }
  });

  it("생성된 세그먼트는 애니매틱 문서 계약 검증을 통과하고 페이지 메타를 불변 합성한다", () => {
    const plan = buildCinematicMontagePlan({ presetId: "shock-flashback-trio" });
    const segments = buildAnimaticSegmentsFromMontage(plan, {
      basePageId: "page-1",
      existingSegmentIds: ["existing-1"],
    });
    expect(segments).toHaveLength(3);

    const doc = {
      kind: STUDIO_ANIMATIC_KIND,
      version: STUDIO_ANIMATIC_VERSION,
      workScope: "directing-kit-test",
      fps: STUDIO_ANIMATIC_DEFAULT_FPS,
      previewMode: "vertical-scroll" as const,
      loop: false,
      segments,
    };
    const validation = validateStudioAnimaticDocument(doc);
    expect(validation.ok).toBe(true);

    const pages: { id: string; customTag: string; name?: string; note?: string }[] = [
      { id: "p1", customTag: "keep-1" },
      { id: "p2", customTag: "keep-2" },
      { id: "p3", customTag: "keep-3" },
    ];
    const updated = applyCinematicMontagePageMeta(pages, plan);
    expect(updated[0]?.customTag).toBe("keep-1");
    expect(updated[0]?.name).toContain("충격 회상 3컷");
    expect(updated[2]?.note).toContain("세로 여백");
    expect(pages[0]?.name).toBeUndefined();
  });
});

describe("프로 웹툰 연출 킷 — 컷 돌출 · 감정 기호 12종 · 흑백 망점", () => {
  it("5종 컷 밖 돌출 모드의 합집합 breakoutBounds와 SVG clipPath를 생성한다", () => {
    expect(PANEL_BREAKOUT_PRESETS).toHaveLength(5);
    const plan = computePanelBreakoutRule({
      frame: { x: 100, y: 150, width: 560, height: 640 },
      mode: "diagonal-slash",
      protrusionPx: 60,
      clipId: "test-cut",
    });

    expect(plan.hasBreakout).toBe(true);
    expect(plan.breakoutBounds.width).toBeGreaterThan(plan.frameClipRect.width);
    expect(plan.breakoutBounds.height).toBeGreaterThan(plan.frameClipRect.height);
    expect(plan.protrusionEdges.top).toBeGreaterThan(0);
    expect(plan.protrusionEdges.bottom).toBeGreaterThan(0);
    expect(plan.layerRules).toHaveLength(5);
    expect(plan.svgClipDefinition).toContain('<clipPath id="test-cut-breakout">');
  });

  it("코미포식 만화 감정 기호 12종 SVG와 얼굴 마스크 기준 앵커를 정확히 계산한다", () => {
    expect(COMIC_EMOTION_SYMBOLS).toHaveLength(12);
    for (const sym of COMIC_EMOTION_SYMBOLS) {
      const svg = renderComicSymbolSvg(sym.id, 72);
      expect(svg).toContain('viewBox="0 0 64 64"');
      expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      const anchor = resolveComicSymbolAnchor(sym.id, { cx: 400, cy: 450, radius: 138 });
      expect(anchor.sizePx).toBe(68);
      expect(Number.isFinite(anchor.x)).toBe(true);
      expect(Number.isFinite(anchor.y)).toBe(true);
    }
  });

  it("컬러→흑백 출판 망점 프리셋은 300DPI 피치와 흑백 루미넌스 행렬을 계산한다", () => {
    expect(HALFTONE_SCREENTONE_PRESETS).toHaveLength(5);
    const offSpec = buildHalftoneScreentoneSvgSpec("color-original");
    expect(offSpec.preset.enabled).toBe(false);

    const monoSpec = buildHalftoneScreentoneSvgSpec("print-60lpi-dot", {
      lpi: 60,
      densityPercent: 40,
    });
    expect(monoSpec.preset.enabled).toBe(true);
    expect(monoSpec.dotPitchPxAt300Dpi).toBeCloseTo(5, 1);
    expect(monoSpec.dotRadiusPxAt300Dpi).toBeGreaterThan(0);
    expect(monoSpec.svgDefsMarkup).toContain("<feColorMatrix");
    expect(monoSpec.svgDefsMarkup).toContain("<pattern");
  });
});

describe("연출 킷 UI 및 StudioActionFxLabPanel 실제 연결", () => {
  it("StudioDirectingKitSection에서 몽타주·돌출·감정 기호·망점 탭을 조작하고 콜백을 전달한다", () => {
    const onApplyMontage = vi.fn();
    const onSymbol = vi.fn();
    const onHalftone = vi.fn();
    const onBreakout = vi.fn();

    render(
      <StudioDirectingKitSection
        defaultExpanded
        onApplyMontageToAnimatic={onApplyMontage}
        onSelectSymbol={onSymbol}
        onSelectHalftone={onHalftone}
        onBreakoutChange={onBreakout}
      />,
    );

    fireEvent.click(screen.getByTestId("montage-preset-cliffhanger-ending-cut"));
    fireEvent.change(screen.getByTestId("montage-gutter-scale-slider"), { target: { value: "1.4" } });
    fireEvent.click(screen.getByTestId("montage-reverse-z-btn"));
    expect(screen.getByTestId("montage-z-sightline-svg")).toBeTruthy();

    fireEvent.click(screen.getByTestId("montage-apply-animatic-btn"));
    expect(onApplyMontage).toHaveBeenCalledTimes(1);
    expect(onApplyMontage.mock.calls[0]?.[0]).toHaveLength(3);

    fireEvent.click(screen.getByTestId("directing-kit-tab-breakout"));
    fireEvent.click(screen.getByTestId("breakout-mode-top-pop"));
    expect(onBreakout).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "top-pop" }));

    fireEvent.click(screen.getByTestId("directing-kit-tab-symbols"));
    fireEvent.click(screen.getByTestId("comic-symbol-anger-vein"));
    expect(onSymbol).toHaveBeenLastCalledWith("anger-vein");

    fireEvent.click(screen.getByTestId("directing-kit-tab-halftone"));
    fireEvent.click(screen.getByTestId("halftone-preset-print-60lpi-dot"));
    expect(onHalftone).toHaveBeenCalled();
  });

  it("StudioActionFxLabPanel 실시간 SVG 프리뷰에 감정 기호·컷 돌출·흑백 망점을 반영한다", () => {
    render(<StudioActionFxLabPanel />);

    const disclosure = screen.getByTestId("directing-kit-disclosure");
    (disclosure as HTMLDetailsElement).open = true;

    fireEvent.click(screen.getByTestId("directing-kit-tab-breakout"));
    fireEvent.click(screen.getByTestId("breakout-mode-side-bleed"));
    expect(screen.getByTestId("fx-panel-breakout-overlay")).toBeTruthy();

    fireEvent.click(screen.getByTestId("directing-kit-tab-symbols"));
    fireEvent.click(screen.getByTestId("comic-symbol-sweat-drop"));
    expect(screen.getByTestId("fx-comic-symbol-overlay").getAttribute("data-symbol-id")).toBe("sweat-drop");

    fireEvent.click(screen.getByTestId("directing-kit-tab-halftone"));
    fireEvent.click(screen.getByTestId("halftone-preset-flashback-55lpi-line"));
    expect(screen.getByTestId("fx-halftone-overlay")).toBeTruthy();

    fireEvent.click(screen.getByTestId("directing-kit-tab-montage"));
    fireEvent.click(screen.getByTestId("montage-apply-fx-1"));
    expect(screen.getByTestId("action-fx-preview-svg").getAttribute("data-preset")).toBe("parallel-speed-lines");
  });

  it("directing-kit 폴더 내 모든 모듈은 800줄 이하 · Storage/원시색/금지패턴 0건을 준수한다", () => {
    const dir = path.resolve(import.meta.dirname);
    const files = readdirSync(dir).filter((f) => /\.(?:ts|tsx)$/u.test(f));
    for (const file of files) {
      const src = readFileSync(path.join(dir, file), "utf8");
      expect(src.split(/\r?\n/).length, file).toBeLessThanOrEqual(800);
      if (!file.endsWith(".test.tsx")) {
        expect(src, file).not.toMatch(/\blocalStorage\b/u);
        expect(src, file).not.toMatch(/\bsessionStorage\b/u);
        expect(src, file).not.toMatch(/\bindexedDB\b/u);
        expect(src, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
        expect(src, file).not.toMatch(/\brgba?\s*\(/iu);
        expect(src, file).not.toMatch(/\bhsla?\s*\(/iu);
        expect(src, file).not.toContain("transition-all");
        expect(src, file).not.toContain("Sparkles");
      }
    }
  });
});
