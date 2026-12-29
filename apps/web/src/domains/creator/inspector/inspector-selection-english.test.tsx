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
import { StudioInspectorMultiSelectionSection } from "../StudioInspectorMultiSelectionSection";
import { StudioInspectorSection } from "../StudioInspectorSection";
import { StudioInspectorSelectionActions } from "../StudioInspectorOrderAlignSection";
import { StudioInspectorSelectionSection } from "../StudioInspectorSelectionSection";
import { StudioInspectorDisabledReasons } from "../StudioInspectorUtilityPanels";

import { StudioEditTargetSummary } from "../workspace/StudioEditTargetSummary";

import { resolveStudioInspectorInteractionPolicy } from "./inspector-interaction-policy";
import { resetStudioInspectorSectionStateCache } from "./inspector-section-state";
import { createStudioInspectorTabA11y } from "./inspector-tab-a11y";

import type { ComponentProps, ReactNode } from "react";
import type { El } from "../studio-element-model";
import type { StudioInspectorPanelId } from "../studio-inspector-density";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

// 이미지 도구는 제 화면이 따로 있고, 구간 서식·글자 옮기기·말풍선의 모양 고치기는 제 시험이 따로 있다.
vi.mock("../lettering/StudioTextRangeFormatControls", () => ({ StudioTextRangeFormatControls: () => null }));
vi.mock("../lettering/StudioGlyphOffsetControls", () => ({ StudioGlyphOffsetControls: () => null }));
vi.mock("../StudioInspectorImageToolsSection", () => ({ StudioInspectorSelectedImageTools: () => null }));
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
  StudioHokusaiNaturalMediaInspectorSection: (await import("../StudioHokusaiNaturalMediaInspectorSection")).StudioHokusaiNaturalMediaInspectorSection,
  StudioPanelSplitPanel: (await import("../canvas/StudioPanelSplitTool")).StudioPanelSplitPanel,
  StudioPatternFillPanel: (await import("../StudioPatternFillPanel")).StudioPatternFillPanel,
  StudioStrokeShapePanel: (await import("../drawing/StudioStrokeShapePanel")).StudioStrokeShapePanel,
  StudioTextEffectPanel: (await import("../lettering/StudioTextEffectPanel")).StudioTextEffectPanel,
  StudioTextPathPanel: (await import("../lettering/StudioTextPathPanel")).StudioTextPathPanel,
}));

const { asideModel } = vi.hoisted(() => ({ asideModel: { current: null as unknown } }));
vi.mock("../useStudioInspectorAsideModel", () => ({ useStudioInspectorAsideModel: () => asideModel.current }));
vi.mock("../StudioInspectorAsideShell", () => ({ StudioInspectorAsideShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("../StudioInspectorContextRouteSync", () => ({ StudioInspectorContextRouteSync: () => null }));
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
  stroke: { id: "stroke", type: "draw", kind: "freehand", points: [0, 0, 40, 30, 80, 60], stroke: "#111111", strokeWidth: 4, brush: "pen" },
  rectangle: { id: "rectangle", type: "draw", kind: "rect", points: [0, 0, 80, 60], stroke: "#111111", strokeWidth: 3, fill: "#ffeecc" },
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
    groups: [{ id: "group", name: "Line art" }], inspectorContentMode: "selection", nodeEditTool: null, nodeEditHandles: [], nodeSmoothStrength: 0.5,
    paperVectorRefinementBusy: false, paperVectorRefinementUnavailableReason: null, prepareNativeBrushDocumentConversion: () => null,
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
      selectLayersFromNavigator: vi.fn(), strokeLeftovers: () => ["comment", "views"],
    };
    const { container } = render(<StudioInspectorAsideBody {...({} as ComponentProps<typeof StudioInspectorAsideBody>)} />);
    expect(screen.getByRole("group", { name: "Quick open panel production" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "5-step panel drawing & 3D reshoot" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Script, assets & style" })).toBeTruthy();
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

  it("맨 위 한 줄은 무엇을 고치는지와 잠기거나 숨은 까닭을 영어로 적는다", () => {
    const shown: string[] = [];
    const summary = (selected: El | null, overrides: Partial<StudioInspectorAsideModel> = {}) => {
      const { container } = render(<StudioEditTargetSummary model={{ ...modelFor(selected ?? FRAME), selected, localHiddenElementIds: new Set<string>(), ...overrides } as StudioInspectorAsideModel} />);
      expect(hangulOnScreen(container), JSON.stringify(selected)).toEqual([]);
      shown.push(container.textContent ?? "");
      cleanup();
    };
    for (const element of Object.values(ELEMENTS)) {
      summary(element);
      summary({ ...element, locked: true } as El);
      summary({ ...element, hidden: true } as El);
    }
    summary(null);
    summary(null, { inspectorDrawing: true });
    summary(ELEMENTS.image!, { layerMaskPaintActive: true });
    expect(shown).toContain("Selected: DrawingVectorCheck layers");
    expect(shown.at(-3)).toBe("Select something to editNothing selectedCheck layers");
  });

  it("획과 도형을 여러 개 고르면 공통 선 스타일과 이름 바꾸기에도 한글이 남지 않는다", () => {
    const stroke = ELEMENTS.stroke!;
    const two = (first: object, second: object) => [{ ...stroke, id: "one", ...first }, { ...stroke, id: "two", ...second }] as El[];
    const cases: Readonly<Record<string, readonly El[]>> = {
      "같은 선": two({}, {}), "다른 선": two({ stroke: "#ff0000", strokeWidth: 9, opacity: 0.4 }, {}), "선 없는 도형": two({ kind: "rect", stroke: "transparent" }, { kind: "rect", stroke: "transparent" }),
      "하나가 잠긴 선": two({ locked: true }, {}), "모두 잠긴 선": two({ locked: true }, { locked: true }), "그림과 글자": [ELEMENTS.image!, ELEMENTS.text!],
      "레이어 하나": two({ groupId: "group", opacity: 0.5 }, { groupId: "group" }),
    };
    for (const [name, elements] of Object.entries(cases)) {
      const announce = vi.fn();
      const { container } = render(<StudioInspectorMultiSelectionSection model={modelFor(elements[0]!, {
        elements: [...elements], marqueeIds: elements.map(({ id }) => id), alignSelected: vi.fn(), announceDrawingShortcut: announce, commit: vi.fn(() => true), commitCoalesced: vi.fn(),
        ensureRecentColorsLoaded: vi.fn(), finishPatchElCoalescing: vi.fn(), disarmAllPixelTools: vi.fn(), rememberColor: vi.fn(),
      })} />);
      openEverySection(container);
      expect(hangulOnScreen(container), name).toEqual([]);
      if (name === "같은 선") {
        expect(screen.getByRole("region", { name: "Actions for 2 selected items" })).toBeTruthy();
        expect(screen.getByText("Line art 01")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Rename 2" }));
        expect(announce).toHaveBeenCalledWith("Layers renamed: 2");
        expect(hangulOnScreen(container)).toEqual([]);
        for (const [label, value] of [["Name format", "Same"], ["Name format", " "], ["Step", "0"]] as const) {
          fireEvent.change(screen.getByLabelText(label), { target: { value } });
          expect(hangulOnScreen(container), `${label}=${value}`).toEqual([]);
        }
        fireEvent.click(screen.getByRole("button", { name: "Find · replace" }));
        expect(hangulOnScreen(container)).toEqual([]);
        for (const value of ["zzz", "Line art"]) {
          fireEvent.change(screen.getByLabelText("Find"), { target: { value } });
          expect(hangulOnScreen(container), value).toEqual([]);
        }
      }
      cleanup();
    }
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
