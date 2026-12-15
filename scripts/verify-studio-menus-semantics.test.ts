// @vitest-environment jsdom

import { cleanup, isInaccessible, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import canvasKo from "../apps/web/public/i18n/studio/canvas/ko.json";
import mainMenuKo from "../apps/web/public/i18n/studio/mainMenu/ko.json";
import { resetStudioInspectorSectionStateCache } from "../apps/web/src/domains/creator/inspector/inspector-section-state";
import { StudioDrawingClarityCoreTools } from "../apps/web/src/domains/creator/studio-cuttoon-editor/StudioDrawingClarityCoreTools";
import {
  StudioInspectorCanvasControls,
  type StudioInspectorCanvasControlsProps,
} from "../apps/web/src/domains/creator/StudioInspectorCanvasControls";
import { buildStudio3dMenuItems } from "../apps/web/src/domains/creator/workspace/main-menu-items-story";

import { canvasHeightSnapshotMatches, parseStudioLogicalCanvasSize } from "./lib/studio-verify-canvas-dimensions";
import {
  CATALOGUE_GROUPS,
  CLARITY_RAIL_TOOL_IDS,
  menuVerifierSurfaceSpecifications,
  resolveMenuVerifierCandidateUrl,
  THREE_D_MENU_ENTRIES,
} from "./verify-studio-menus.mts";

const translations = vi.hoisted(() => ({ dictionary: {} as Record<string, string> }));

vi.mock("@/shared/lib/i18n", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  // 상태 문구 사전 모듈이 import 시점에 등록 함수를, 렌더 중에는 번역 해석 함수를 쓴다 — 번역기만 바꾸고 나머지는 실제 모듈을 쓴다.
  useT: () => (key: string) => translations.dictionary[key] ?? key,
}));

vi.mock("../apps/web/src/domains/creator/StudioMagicResizePanel", () => ({
  StudioMagicResizePanel: () => null,
}));

beforeEach(() => {
  translations.dictionary = {};
  localStorage.clear();
  resetStudioInspectorSectionStateCache();
});

afterEach(cleanup);

function canvasProps(canvasHeight: number): StudioInspectorCanvasControlsProps {
  return {
    background: "#ffffff",
    backgroundGradient: null,
    canvasHeight,
    controlsDisabled: false,
    controlsDisabledReason: null,
    gridSize: 40,
    hidden: false,
    magicResizeStrategy: "reposition",
    masterEditMode: false,
    panelGutter: 24,
    paperGrainKind: "cold-press",
    paperGrainVisible: true,
    showGrid: false,
    showAlignmentGuides: false,
    showWebtoonGuides: false,
    snapEnabled: false,
    templateGutterUnavailableReason: null,
    userGuides: [],
    webtoonGuides: null,
    webtoonTheme: "classic",
    onAddUserGuide: vi.fn(),
    onApplyBackgroundPreset: vi.fn(),
    onApplyMagicResizePreset: vi.fn(),
    onBackgroundChange: vi.fn(),
    onCanvasHeightDelta: vi.fn(),
    onClearUserGuides: vi.fn(),
    onDeleteUserGuide: vi.fn(),
    onGradientChange: vi.fn(),
    onGridSizeChange: vi.fn(),
    onMagicResizeStrategyChange: vi.fn(),
    onMoveUserGuide: vi.fn(),
    onOpenBackgroundEditor: vi.fn(),
    onPaperGrainKindChange: vi.fn(),
    onPaperGrainVisibleChange: vi.fn(),
    onApplyPaperTintBackground: vi.fn(),
    onPanelGutterChange: vi.fn(),
    onShowGridChange: vi.fn(),
    onShowWebtoonGuidesChange: vi.fn(),
    onShowAlignmentGuidesChange: vi.fn(),
    onSnapEnabledChange: vi.fn(),
    onWarmWebtoonGuides: vi.fn(),
    onWebtoonThemeChange: vi.fn(),
  };
}

describe("실제 셸에 따른 메뉴 검증의 명령 범위", () => {
  it("현재 core 레일의 여덟 명령과 색상·레이어 두 진입을 정확히 구분한다", () => {
    render(createElement(StudioDrawingClarityCoreTools, {
      session: {
        activeSurfaceReviewLocked: false, pageEditLocked: false, canvasInteractionBlocked: false,
        scopedCanvasDrawingAvailable: true, tool: "draw", drawMode: "pen", color: "#7c5cfc", colorWheelOpen: false,
        activatePrimaryCanvasTool: vi.fn(), setColorWheelOpen: vi.fn(), menuEditUndoDisabled: false, menuEditRedoDisabled: false,
        studioMenubarContentHandlers: { undo: vi.fn(), redo: vi.fn() },
      },
      onOpenLayers: vi.fn(),
      v4Actions: { onSelectTool: vi.fn(), onOpenFill: vi.fn(), onOpenCutSplit: vi.fn(), onOpenBubble: vi.fn(),
        onToggleBg3d: vi.fn(), onPlacePinComment: vi.fn(), onOpenAllTools: vi.fn() },
    }));
    const railIds = [...document.querySelectorAll("[data-studio-rail-tool-id]")]
      .map(tool => tool.getAttribute("data-studio-rail-tool-id"));
    expect(railIds).toEqual([
      "select", "pen", "eraser", "color", "layers", "fill", "cut-split", "bubble", "bg3d", "pin-comment",
    ]);
    expect(railIds.filter(id => id !== "color" && id !== "layers")).toEqual(CLARITY_RAIL_TOOL_IDS);
    expect(screen.getByRole("toolbar", { name: "그리기 도구" }).getAttribute("aria-orientation")).toBe("vertical");
    const color = screen.getByRole("button", { name: "색상" });
    const layers = screen.getByRole("button", { name: "레이어" });
    expect(color.getAttribute("data-studio-rail-tool-id")).toBe("color");
    expect(layers.getAttribute("data-studio-rail-tool-id")).toBe("layers");
    expect(color.getAttribute("aria-expanded")).toBe("false");
    expect(layers.getAttribute("aria-expanded")).toBe("false");
  });

  it("프로젝트의 18개 그룹에서도 기존 합성 메뉴의 모든 원본 그룹과 행을 그대로 검사한다", () => {
    const project = menuVerifierSurfaceSpecifications(true);
    const workflow = menuVerifierSurfaceSpecifications(false);
    expect(project).toHaveLength(1);
    expect(project[0]!.menus.map(menu => menu.id)).toEqual([
      "file", "edit", "view", "canvas", "layer", "select", "transform", "brush", "filter",
      "vector", "text", "comic", "animation", "3d", "collaboration", "window", "ai", "help",
    ]);
    expect(workflow.map(surface => surface.menus.length)).toEqual([9, 1]);
    const inventory = (surfaces: ReturnType<typeof menuVerifierSurfaceSpecifications>) => surfaces
      .flatMap(surface => surface.menus.flatMap(menu => menu.sections))
      .map(group => ({ id: group.id, items: [...group.items] })).sort((a, b) => a.id.localeCompare(b.id));
    expect(inventory(project)).toEqual(inventory(workflow));
    expect(inventory(project)).toEqual(CATALOGUE_GROUPS
      .map(group => ({ id: group.id, items: [...group.items] })).sort((a, b) => a.id.localeCompare(b.id)));
    expect(project[0]!.menus.find(menu => menu.id === "3d")!.sections[0]!.items).toEqual(THREE_D_MENU_ENTRIES.map(entry => entry.label));
  });
});

describe("메뉴 브라우저 검증의 3D 명령 의미", () => {
  it("현재 한국어 이름과 세 명령의 식별자 및 실행 대상을 각각 보존한다", () => {
    const expectedEntries = [
      { id: "mannequin3d", commandId: "insert.mannequin-3d", label: "기본 데생 인형" },
      { id: "character", commandId: "insert.character-3d", label: "3D 캐릭터 작업실" },
      { id: "bg3d", commandId: "insert.background-3d", label: "장면 도우미" },
    ];
    expect(THREE_D_MENU_ENTRIES).toEqual(expectedEntries);

    const callbacks = {
      openMannequinPoser: vi.fn(),
      openBackground3d: vi.fn(),
      openCharacterShaper: vi.fn(),
      openDccWorkbench: vi.fn(),
    };
    const items = buildStudio3dMenuItems({ ui: callbacks });
    expect(items.some(item => item.id === "char")).toBe(false);
    const callbackForId = {
      mannequin3d: "openMannequinPoser",
      character: "openCharacterShaper",
      bg3d: "openBackground3d",
    } as const;
    const dictionary: Readonly<Record<string, string>> = mainMenuKo;

    for (const expected of THREE_D_MENU_ENTRIES) {
      const item = items.find((candidate) => candidate.id === expected.id);
      expect(item).toBeDefined();
      if (!item) throw new Error(`3D 메뉴 명령 누락: ${expected.id}`);
      expect(item.commandId).toBe(expected.commandId);
      expect(item.label).toBe(expected.label);
      const path = item.legacyPath ?? `3d/${item.id}`;
      expect(dictionary[`studio.mainMenu.item.${path.replace("/", ".")}`]).toBe(expected.label);
      expect(item.disabled).not.toBe(true);

      for (const callback of Object.values(callbacks)) callback.mockClear();
      item.onSelect();
      for (const [name, callback] of Object.entries(callbacks)) {
        expect(callback).toHaveBeenCalledTimes(name === callbackForId[expected.id] ? 1 : 0);
      }
    }
  });
});

describe("캔버스 높이의 화면 숫자와 접근성 이름", () => {
  it.each([
    ["번역 namespace가 없을 때", {}],
    ["현재 한국어 canvas namespace를 읽었을 때", canvasKo],
  ] as const)("%s 모든 높이 변경을 같은 값으로 알린다", (_name, dictionary) => {
    translations.dictionary = dictionary;
    const view = render(createElement(StudioInspectorCanvasControls, canvasProps(8_348)));

    // prop 전달/표시 계약만 검증한다. 실제 문서의 단일 undo는 브라우저 시나리오가 담당한다.
    for (const height of [8_348, 8_000, 8_348]) {
      view.rerender(createElement(StudioInspectorCanvasControls, canvasProps(height)));
      const heightValue = screen.getByText(String(height), { exact: true, selector: "span" });
      expect(isInaccessible(heightValue)).toBe(false);
      expect(heightValue.getAttribute("aria-label")).toBe(`높이 ${height}px`);
      expect(screen.getByLabelText(`높이 ${height}px`, { exact: true })).toBe(heightValue);
    }
    expect(screen.queryByLabelText("높이 240px", { exact: true })).toBeNull();
  });

  it("접근성 이름과 숫자를 모두 확인하여 오래된 표시나 다른 텍스트를 통과시키지 않는다", () => {
    expect(canvasHeightSnapshotMatches({ text: "8348", label: "높이 8348px" }, 8_348)).toBe(true);
    expect(canvasHeightSnapshotMatches({ text: "8000", label: "높이 8348px" }, 8_348)).toBe(false);
    expect(canvasHeightSnapshotMatches({ text: "8348", label: "높이 240px" }, 8_348)).toBe(false);
    expect(canvasHeightSnapshotMatches({ text: "8348", label: null }, 8_348)).toBe(false);
    expect(canvasHeightSnapshotMatches({ text: "네이버 8348", label: "높이 8348px" }, 8_348)).toBe(false);
    expect(canvasHeightSnapshotMatches({ text: "8348px", label: "높이 8348px" }, 8_348)).toBe(false);
  });

  it("캔버스 원본 치수는 두 축 모두 양의 정수여야 한다", () => {
    expect(parseStudioLogicalCanvasSize("690", "8000")).toEqual({ width: 690, height: 8000 });
    expect(parseStudioLogicalCanvasSize("720", "8000")).toEqual({ width: 720, height: 8000 });
    expect(parseStudioLogicalCanvasSize("720", null)).toBeNull();
    expect(parseStudioLogicalCanvasSize("720.5", "8000")).toBeNull();
    expect(parseStudioLogicalCanvasSize("720", "0")).toBeNull();
  });
});

describe("메뉴 검증의 로컬 후보 주소 경계", () => {
  it.each(["127.0.0.1", "localhost", "[::1]"])("%s의 로컬 캔버스 주소만 받는다", (host) => {
    const candidate = `http://${host}:5417/studio/canvas`;
    expect(resolveMenuVerifierCandidateUrl(candidate)).toBe(candidate);
  });

  it.each([
    "https://toonstudio.example/studio/canvas",
    "http://192.168.1.1:5417/studio/canvas",
    "https://localhost:5417/studio/canvas",
    "http://user:password@127.0.0.1:5417/studio/canvas",
    "http://127.0.0.1:5417/studio/canvas?work=existing",
    "http://127.0.0.1:5417/studio/canvas#existing",
    "http://127.0.0.1:5417/studio/space",
    "http://127.0.0.1:5417/studio/canvas/",
    "/studio/canvas",
  ])("허용 범위 밖 주소 %s를 거부한다", (candidate) => {
    expect(() => resolveMenuVerifierCandidateUrl(candidate)).toThrow();
  });
});
