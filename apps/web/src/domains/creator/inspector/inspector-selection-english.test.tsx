// @vitest-environment jsdom

/** 영어 화면의 «선택 항목» 탭에 한국어가 남지 않는지 지킨다. */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { studioSearchEnglish } from "../planning/studio-command-search-copy";
import { studioDiscoverableSearchIndex } from "../planning/studio-command-search-unavailability";
import { resolveStudioFigmaSelectionLayoutMetrics } from "../selection/selection-transform-advanced";
import { resolveExtendedBlendUnavailableReason } from "../studio-blend-preview";
import { inspectorGroupsByTier, STUDIO_INSPECTOR_DENSITY } from "../studio-inspector-density";
import { StudioFigmaDesignPanel } from "../StudioAutolayoutDesignPanel";
import { StudioInspectorAsideBody } from "../StudioInspectorAsideBody";
import { StudioInspectorSection } from "../StudioInspectorSection";
import { StudioInspectorSelectionActions } from "../StudioInspectorOrderAlignSection";
import { StudioInspectorSelectionSection } from "../StudioInspectorSelectionSection";
import { StudioInspectorDisabledReasons } from "../StudioInspectorUtilityPanels";

import { resolveStudioInspectorInteractionPolicy } from "./inspector-interaction-policy";
import { resetStudioInspectorSectionStateCache } from "./inspector-section-state";
import { createStudioInspectorTabA11y } from "./inspector-tab-a11y";

import type { ComponentProps, ReactNode } from "react";
import type { El } from "../studio-element-model";
import type { StudioInspectorPanelId } from "../studio-inspector-density";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

// 이미지 도구·도형 채우기는 제 화면이 따로 있고, 구간 서식·글자 옮기기·말풍선의 모양 고치기는 제 시험이 따로 있다.
vi.mock("../lettering/StudioTextRangeFormatControls", () => ({ StudioTextRangeFormatControls: () => null }));
vi.mock("../lettering/StudioGlyphOffsetControls", () => ({ StudioGlyphOffsetControls: () => null }));
vi.mock("../StudioInspectorImageToolsSection", () => ({ StudioInspectorSelectedImageTools: () => null }));
vi.mock("../StudioInspectorShapeSection", () => ({
  StudioInspectorShapeSection: () => null, StudioInspectorTextFillSection: () => null,
}));
vi.mock("./StudioInspectorBubbleShapeControls", () => ({ StudioInspectorBubbleShapeControls: () => null }));
// 만화 효과 서랍은 늦게 불러온다. 그 서랍의 시험이 따로 본다.
vi.mock("../comic/StudioComicEffectDrawer", () => ({ StudioComicEffectV2Drawer: () => null }));
vi.mock("../studio-page-lazy-ui", async () => ({
  StudioBubbleAnchorPanel: (await import("../lettering/StudioBubbleAnchorPanel")).StudioBubbleAnchorPanel,
  StudioBubbleAutoShrinkPanel: (await import("../lettering/StudioBubbleAutoShrinkPanel")).StudioBubbleAutoShrinkPanel,
  StudioBubbleStylePresetPanel: (await import("../lettering/StudioBubbleStylePresetPanel")).StudioBubbleStylePresetPanel,
  StudioBubbleTailControls: (await import("../lettering/StudioBubbleTailControls")).StudioBubbleTailControls,
  StudioContinuityMetadataEditor: () => null,
  StudioCustomFontsPanel: () => null,
  StudioExtendedBlendPanel: (await import("../workspace/StudioExtendedBlendPanel")).StudioExtendedBlendPanel,
  StudioGradientEnginePanel: (await import("../StudioGradientEnginePanel")).StudioGradientEnginePanel,
  StudioPanelSplitPanel: (await import("../canvas/StudioPanelSplitTool")).StudioPanelSplitPanel,
  StudioTextEffectPanel: (await import("../lettering/StudioTextEffectPanel")).StudioTextEffectPanel,
  StudioTextPathPanel: (await import("../lettering/StudioTextPathPanel")).StudioTextPathPanel,
}));

const { asideModel } = vi.hoisted(() => ({ asideModel: { current: null as unknown } }));
vi.mock("../useStudioInspectorAsideModel", () => ({ useStudioInspectorAsideModel: () => asideModel.current }));
vi.mock("../StudioInspectorAsideShell", () => ({ StudioInspectorAsideShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("../StudioInspectorContextRouteSync", () => ({ StudioInspectorContextRouteSync: () => null }));
vi.mock("../StudioInspectorMultiSelectionSection", () => ({ StudioInspectorMultiSelectionSection: () => null }));
vi.mock("../StudioInspectorDrawingSection", () => ({ StudioInspectorDrawingSection: () => null }));
vi.mock("../StudioInspectorEmptyCoachSection", () => ({ StudioInspectorEmptyCoachSection: () => null }));
vi.mock("../StudioInspectorUnselectedImageTools", () => ({ StudioInspectorUnselectedImageTools: () => null }));
vi.mock("../ai/drawing-layer/StudioAiDrawingLayerLauncher", () => ({ StudioAiDrawingLayerLauncher: () => null }));

const FRAME = { id: "cut", type: "frame", x: 0, y: 0, width: 600, height: 600 } as El;
const ELEMENTS = {
  text: { id: "text", type: "text", text: "Hello", x: 40, y: 40, width: 200, fontSize: 24, fill: "#111111", rotation: 0 },
  bubble: {
    id: "bubble", type: "bubble", variant: "speech", text: "Hello", x: 40, y: 40, width: 200, height: 120,
    fill: "#ffffff", textFill: "#111111", rotation: 0,
  },
  image: { id: "image", type: "image", src: "data:image/png;base64,AA==", x: 40, y: 40, width: 200, height: 120, rotation: 0 },
  sticker: { id: "sticker", type: "sticker", text: "!", x: 40, y: 40, fontSize: 40, rotation: 0 },
  frame: FRAME,
  focusLines: {
    id: "lines", type: "focusLines", x: 0, y: 0, width: 600, height: 600, lineCount: 40, innerRadius: 80, outerRadius: 300,
    stroke: "#000000", strokeWidth: 2, noise: 0, rotation: 0, centerXRatio: 0.5, centerYRatio: 0.5,
  },
} as unknown as Readonly<Record<string, El>>;

const POLICY_INPUT = {
  saving: false, collaborationDocumentLocked: false, activeSurfaceReviewLocked: false,
  selectedContentMutationLocked: false, masterEditMode: false,
};

function modelFor(selected: El, overrides: Partial<StudioInspectorAsideModel> = {}): StudioInspectorAsideModel {
  return {
    bubbleShapeHandles: [], canvasH: 1200, canvasW: 720, color: "#111111", currentPageId: "page", elementById: new Map(), elements: [FRAME, selected],
    extendedBlendMode: "marker", extendedBlendOpacity: 1, extendedBlendUnavailableReason: resolveExtendedBlendUnavailableReason(selected, [FRAME, selected]),
    groups: [{ id: "group", name: "Line art" }], inspectorContentMode: "selection",
    inspectorInteractionPolicy: resolveStudioInspectorInteractionPolicy(POLICY_INPUT), inspectorTransientOwners: [],
    patchEl: vi.fn(), recentColors: ["#ff0000"], selected, setStudioBlendPreview: vi.fn(), t: (key: string) => key,
    ...overrides,
  } as unknown as StudioInspectorAsideModel;
}

function openEverySection(root: HTMLElement): void {
  for (const header of root.querySelectorAll<HTMLButtonElement>('[data-inspector-section] > button[aria-expanded="false"]')) {
    fireEvent.click(header);
  }
}

beforeEach(() => {
  globalThis.localStorage?.clear();
  resetStudioInspectorSectionStateCache();
  showStudioIn("en");
});
afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("영어 화면의 속성 패널", () => {
  it.each(Object.keys(ELEMENTS))("%s를 고른 화면에 한글이 남지 않는다", (type) => {
    const { container } = render(
      <StudioInspectorSelectionSection model={modelFor(ELEMENTS[type]!)} tabA11y={createStudioInspectorTabA11y("english")} />,
    );
    expect(hangulOnScreen(container)).toEqual([]);
    openEverySection(container);
    expect(hangulOnScreen(container)).toEqual([]);
    expect(container.innerHTML).not.toContain("legacyUi.");
  });

  it.each(Object.keys(ELEMENTS))("%s를 고르면 맨 위의 글 고치기와 같은 항목 선택에도 한글이 남지 않는다", (type) => {
    const announce = vi.fn();
    const twin = { ...ELEMENTS[type]!, id: "twin" } as El;
    asideModel.current = {
      ...modelFor(ELEMENTS[type]!), elements: [ELEMENTS[type]!, twin], marqueeIds: [], localHiddenElementIds: new Set<string>(),
      inspectorLayout: { primary: "properties" }, rightResize: { width: 320 }, announceDrawingShortcut: announce,
      selectLayersFromNavigator: vi.fn(),
    };
    const { container } = render(<StudioInspectorAsideBody {...({} as ComponentProps<typeof StudioInspectorAsideBody>)} />);
    const criteria = screen.getByRole<HTMLSelectElement>("combobox", { name: "Match by" });
    for (const { value } of [...criteria.options]) {
      fireEvent.change(criteria, { target: { value } });
      expect(hangulOnScreen(container)).toEqual([]);
    }
    fireEvent.click(screen.getByRole("button", { name: /^Select all 2: /u }));
    expect(announce).toHaveBeenCalledWith(expect.stringMatching(/^[^가-힣]+: 2 selected$/u));
    if (type === "bubble") expect(screen.getByRole("button", { name: "Edit dialogue" })).toBeTruthy();
    if (type === "text") expect(screen.getByRole("button", { name: "Edit text" })).toBeTruthy();
  });

  it("합성 모드 목록의 이름과 설명은 업계 이름으로 보인다", () => {
    const { container } = render(
      <StudioInspectorSelectionSection model={modelFor(ELEMENTS.image!)} tabA11y={createStudioInspectorTabA11y("english")} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Blend mode" }));
    expect(screen.getByRole("option", { name: "Multiply" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Add (Glow)" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Linear Dodge" })).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("여러 개를 골랐을 때의 정렬·간격 단추에도 한글이 남지 않는다", () => {
    const actions = { reorder: vi.fn(), alignSelected: vi.fn(), duplicateSelected: vi.fn(), removeSelected: vi.fn() };
    const { container } = render(<StudioInspectorSelectionActions selectionCount={2} {...actions} />);
    openEverySection(container);
    expect(screen.getByRole("button", { name: "Align left" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Distribute horizontally" }).getAttribute("title")).toMatch(/3 or more/u);
    expect(hangulOnScreen(container)).toEqual([]);
  });
});

describe("영어 화면의 위치와 크기 칸", () => {
  const image = ELEMENTS.image!;
  const drawn = (id: string, extra: object = {}) =>
    ({ id, type: "draw", points: [0, 0, 40, 60], stroke: "#111111", strokeWidth: 3, x: 0, y: 0, ...extra }) as unknown as El;
  const selections: Readonly<Record<string, readonly El[]>> = {
    "이미지 하나": [image],
    "글자 하나": [ELEMENTS.text!],
    "컷 하나": [FRAME],
    "선화 하나": [drawn("line", { kind: "freehand" })],
    "도형 하나": [drawn("box", { kind: "rect" })],
    "대칭 획 하나": [drawn("mirror", { kind: "freehand", symmetry: { type: "vertical", centerX: 100, centerY: 100 } })],
    "스티커 하나": [ELEMENTS.sticker!],
    "여러 개": [image, drawn("line", { kind: "freehand" })],
    "함께 돌릴 수 없는 여러 개": [image, FRAME],
    "불투명도가 다른 여러 개": [image, { ...image, id: "faded", opacity: 0.4 } as El],
  };

  it.each(Object.keys(selections))("%s를 고르면 한글이 남지 않는다", (name) => {
    const metrics = resolveStudioFigmaSelectionLayoutMetrics(selections[name]!);
    for (const extra of [{}, { layerName: "Line art" }, { disabled: true }]) {
      const { container } = render(
        <StudioFigmaDesignPanel
          metrics={metrics} pageWidth={720} onChange={vi.fn()} defaultGeometryOpen
          onFlipHorizontal={vi.fn()} onFlipVertical={vi.fn()} onRotateQuarter={vi.fn()} onShear={vi.fn()} onZoomToSelection={vi.fn()}
          {...extra}
        />,
      );
      expect(hangulOnScreen(container)).toEqual([]);
      cleanup();
    }
  });

  it("한국어 화면의 문구는 그대로다", () => {
    showStudioIn("ko");
    render(<StudioFigmaDesignPanel metrics={resolveStudioFigmaSelectionLayoutMetrics([image, FRAME])} pageWidth={720} onChange={vi.fn()} defaultGeometryOpen />);
    expect(screen.getByText("2개 선택 · 공통 속성")).toBeTruthy();
    expect(screen.getByText(/^수식 입력: 숫자 · \+=10 · \*=2 · 150% · Shift\/Alt \+ ↑↓\. 크기 기준점은/u)).toBeTruthy();
    expect(screen.getByText("2개 · X 0 · Y 0")).toBeTruthy();
  });

  it("잠긴 까닭도 화면 언어로 알려 준다", () => {
    for (const locked of Object.keys(POLICY_INPUT)) {
      const policy = resolveStudioInspectorInteractionPolicy(
        { ...POLICY_INPUT, [locked]: true }, (ko, en) => translateBilingualPair("test", ko, en),
      );
      expect(policy.reasons).toHaveLength(1);
      const { container } = render(
        <>
          <StudioInspectorDisabledReasons reasons={policy.reasons} />
          <StudioInspectorSelectionSection
            model={modelFor(image, { inspectorInteractionPolicy: policy, inspectorTransientOwners: ["fill"], paperVectorRefinementBusy: true })}
            tabA11y={createStudioInspectorTabA11y("english")}
          />
        </>,
      );
      expect(hangulOnScreen(container), locked).toEqual([]);
      cleanup();
    }
  });
});

describe("접는 구역의 제목", () => {
  const sections = (Object.keys(STUDIO_INSPECTOR_DENSITY) as StudioInspectorPanelId[])
    .flatMap((panel) => inspectorGroupsByTier(panel, "advanced")).map(({ id }) => id);

  it.each(sections)("%s의 영어 제목은 검색이 부르는 이름과 같다", (section) => {
    const { container } = render(<StudioInspectorSection sectionId={section} activeCount={2}><span /></StudioInspectorSection>);
    expect(hangulOnScreen(container)).toEqual([]);
    const heading = container.querySelector("button .truncate")?.textContent ?? "";
    const names = studioDiscoverableSearchIndex().entries
      .filter(({ target }) => target.type === "inspector" && target.focusTarget === section)
      .flatMap(({ labelEn, location }) => [labelEn, studioSearchEnglish(location).split(" › ").at(-1)]);
    expect(names, section).toContain(heading);
  });
});
