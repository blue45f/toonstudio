// @vitest-environment jsdom

/** 영어 화면에서 획이나 도형을 고르면 열리는 패널(점 고치기·선 스타일·무늬·획 변환)의 여러 상태에 한국어가 남지 않는지 지킨다. */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { nativeBrushMessage } from "../brush/native-brush-document-copy";
import StudioNativeBrushDocumentInspector from "../brush/StudioNativeBrushDocumentInspector";
import { DEFAULT_SHAPE_PARAMS, DEFAULT_STROKE_STYLE, STROKE_DASH_PRESETS } from "../brush/studio-stroke-shapes";
import { StudioStrokeShapePanel } from "../drawing/StudioStrokeShapePanel";
import { StudioHokusaiNaturalMediaInspectorSection } from "../StudioHokusaiNaturalMediaInspectorSection";
import { StudioPatternFillPanel } from "../StudioPatternFillPanel";
import { NODE_EDIT_TOOLS } from "../workspace/node-edit";
import { DEFAULT_PATTERN_SPEC, searchStudioPatterns, STUDIO_PATTERNS } from "../workspace/pattern-fill";
import { patternCopy } from "../workspace/pattern-names";
import { DEFAULT_STUDIO_SKETCH_STYLE } from "../workspace/rough-shape";
import { StudioHokusaiNaturalMediaInspectorMount } from "../workspace/StudioHokusaiNaturalMediaInspectorMount";
import { StudioNodeEditPanel } from "../workspace/StudioNodeEditPanel";

import type { ComponentProps } from "react";
import type { El } from "../studio-element-model";
import type { StudioPatternSpec } from "../workspace/pattern-fill";

vi.mock("../studio-page-lazy-ui", async () => ({
  StudioHokusaiNaturalMediaInspectorSection: (await import("../StudioHokusaiNaturalMediaInspectorSection")).StudioHokusaiNaturalMediaInspectorSection,
}));
vi.mock("../render/studio-hokusai-natural-media-product", () => ({
  probeStudioHokusaiNaturalMediaProduct: async () => ({ available: true, message: "The converter is ready." }),
  generateStudioHokusaiNaturalMediaProduct: async () => { throw new Error("Hokusai Worker가 중단됐어요."); },
}));

const STROKE = {
  id: "stroke", type: "draw", kind: "freehand", points: [10, 10, 40, 30, 80, 60], stroke: "#111111", strokeWidth: 4, brush: "pen",
} as unknown as El;
const nothingLeft = (container: Element, note?: string) => expect(hangulOnScreen(container), note).toEqual([]);

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("영어 화면의 점 고치기", () => {
  const props: ComponentProps<typeof StudioNodeEditPanel> = {
    active: true, tool: "move", handleCount: 5, widthModeSupported: true, smoothStrength: 0.5, onToggle: vi.fn(), onToolChange: vi.fn(), onSmoothStrengthChange: vi.fn(),
    onRefine: vi.fn(), onCancelRefinement: vi.fn(), onRequestSelectStroke: vi.fn(),
  };

  it("켜고 끈 화면, 도구마다의 설명, 경로 정리의 까닭에 한글이 남지 않는다", () => {
    const states: Partial<typeof props>[] = [
      { active: false }, ...NODE_EDIT_TOOLS.map(({ id }) => ({ tool: id })), { widthModeSupported: false }, { handleCount: 1 },
      { refinementBusy: true }, { refinementUnavailableReason: "Pick a pen stroke." },
    ];
    for (const state of states) {
      const { container, unmount } = render(<StudioNodeEditPanel {...props} {...state} />);
      nothingLeft(container, JSON.stringify(state));
      unmount();
    }
  });
});

describe("영어 화면의 선 스타일", () => {
  it.each(["line", "arrow", "rect", "ellipse", "star", "triangle", "polygon"] as const)("%s의 모든 선택지에 한글이 남지 않는다", (kind) => {
    for (const { id: dash } of STROKE_DASH_PRESETS) {
      const { container, unmount } = render(
        <StudioStrokeShapePanel
          kind={kind} strokeStyle={{ ...DEFAULT_STROKE_STYLE, dash }} shapeParams={DEFAULT_SHAPE_PARAMS} sketch={{ ...DEFAULT_STUDIO_SKETCH_STYLE, enabled: true }}
          onPatchStrokeStyle={vi.fn()} onPatchShapeParams={vi.fn()} onPatchSketch={vi.fn()}
        />,
      );
      nothingLeft(container, dash);
      unmount();
    }
  });
});

describe("영어 화면의 무늬 채우기", () => {
  const tile = { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(200) };
  function Panel({ tileReady = true }: { tileReady?: boolean }) {
    const [value, setValue] = useState<StudioPatternSpec | null>(null);
    const [rasterizeTile] = useState(() => async () => tileReady ? tile : null);
    return <StudioPatternFillPanel value={value} onChange={setValue} rasterizeTile={rasterizeTile} />;
  }

  it("무늬를 고르고 이음새를 보고 찾아도 한글이 남지 않는다", async () => {
    const { container } = render(<Panel />);
    nothingLeft(container);
    fireEvent.click(screen.getByRole("button", { name: "Bricks" }));
    await waitFor(() => expect(container.textContent).toMatch(/Seam score .+\. Turn on the preview/u));
    nothingLeft(container);
    fireEvent.click(screen.getByRole("button", { name: "Preview seams" }));
    await waitFor(() => expect(container.textContent).toMatch(/Seam score .+ → .+ · Preview only/u));
    fireEvent.click(screen.getByRole("checkbox", { name: "Clear background" }));
    nothingLeft(container);
    for (const query of ["bricks", "zzzz"]) {
      fireEvent.change(screen.getByRole("searchbox", { name: "Search patterns" }), { target: { value: query } });
      nothingLeft(container, query);
    }
    cleanup();
    const failing = render(<Panel tileReady={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Dots" }));
    await waitFor(() => expect(failing.container.textContent).toContain("Scale"));
    nothingLeft(failing.container);
  });

  it("화면에 보이는 영어 이름과 검색창의 보기 낱말로 찾는다", () => {
    const missed = STUDIO_PATTERNS.filter((pattern) => !searchStudioPatterns(patternCopy((_ko, en) => en, pattern).label).includes(pattern)).map(({ id }) => id);
    expect(missed).toEqual([]);
    for (const example of ["하프톤", "속도", "물결", "번개", "벽돌", "스파클", "halftone", "speed", "waves", "lightning", "bricks", "twinkles", "sparkles"]) expect(searchStudioPatterns(example).length, example).toBeGreaterThan(0);
    expect(DEFAULT_PATTERN_SPEC.patternId).toBe("dots");
  });
});

describe("영어 화면의 획 변환", () => {
  const size = { documentWidth: 800, documentHeight: 1200, pageId: "page", masterEditMode: false };

  it("자연매체 변환은 고른 획, 획 없음, 잠금, 엔진 오류를 모두 영어로 적는다", async () => {
    for (const selected of [STROKE, { ...STROKE, brush: undefined } as El, null]) {
      const { container, unmount } = render(
        <StudioHokusaiNaturalMediaInspectorSection selected={selected} currentColor="#111111" {...size} disabled={false} disabledReason={null} onRequestSelectStroke={vi.fn()} onReplace={() => true} />,
      );
      nothingLeft(container);
      const details = container.querySelector("details")!;
      details.open = true;
      fireEvent(details, new Event("toggle"));
      await waitFor(() => expect(container.textContent).toContain("Ready"));
      nothingLeft(container);
      for (const radio of screen.getAllByRole("radio").slice(0, 5)) {
        fireEvent.click(radio);
        nothingLeft(container);
      }
      if (selected) {
        fireEvent.click(screen.getByRole("button", { name: "Convert the stroke" }));
        await waitFor(() => expect(container.textContent).toContain("The converter ran into a problem."));
        nothingLeft(container);
      }
      unmount();
    }
    for (const lock of ["collaboration", "surfaceReview", "selectedContent"]) {
      const locks = { collaboration: false, surfaceReview: false, selectedContent: false, [lock]: true };
      const { container, unmount } = render(<StudioHokusaiNaturalMediaInspectorMount visible selected={STROKE} currentColor="#111111" {...size} locks={locks} onReplace={() => true} />);
      const details = container.querySelector("details")!;
      details.open = true;
      fireEvent(details, new Event("toggle"));
      await waitFor(() => expect(container.textContent).toMatch(/then convert the stroke\./u));
      nothingLeft(container, lock);
      unmount();
    }
  });

  it("다른 엔진으로 다시 그리기는 선택지, 주의, 변환할 수 없는 까닭을 모두 영어로 적는다", () => {
    const sources: readonly (El | null)[] = [STROKE, null, { ...STROKE, fill: "#ffffff" } as El, { ...STROKE, strokeWidth: 400 } as El, { ...STROKE, points: [-5, 0, 9, 9] } as El];
    for (const selected of sources) {
      const { container, unmount } = render(<StudioNativeBrushDocumentInspector selected={selected} {...size} disabled={selected === null} onPrepare={() => null} />);
      nothingLeft(container);
      fireEvent.change(screen.getByRole("combobox", { name: "Material" }), { target: { value: "mypaint-library" } });
      nothingLeft(container);
      const preview = screen.getByRole<HTMLButtonElement>("button", { name: "Preview the result" });
      if (!preview.disabled) fireEvent.click(preview);
      fireEvent.change(screen.getByRole("combobox", { name: "Engine" }), { target: { value: "vello" } });
      nothingLeft(container);
      unmount();
    }
    expect(nativeBrushMessage("알 수 없는 엔진 오류", false)).toMatch(/^This stroke can't be converted/u);
    expect(nativeBrushMessage("알 수 없는 엔진 오류", true)).toBe("알 수 없는 엔진 오류");
  });
});
