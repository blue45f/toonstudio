// @vitest-environment jsdom

/** 영어 화면의 «픽셀 선택» 패널에 한국어가 남지 않는지 지킨다. */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { SELECTION_OPERATION_MODES, SELECTION_TOOLS, emptyPixelSelection } from "../studio-selection-tools";
import { StudioSelectionToolsPanel } from "../StudioSelectionToolsPanel";

import { StudioRegionToolsPanel } from "./StudioRegionToolsPanel";

import type { ComponentProps, ReactNode } from "react";

// 도움말 풍선은 잠깐 머물러야 뜬다. 그 안의 글도 함께 보도록 늘 펼쳐 둔다.
vi.mock("../inspector/StudioToolHint", () => ({
  StudioToolHintTarget: ({ hint, unavailableReason, children }: {
    hint: { title: string; description: string; tip?: string }; unavailableReason?: string; children: ReactNode;
  }) => <div>{children}<p>{[hint.title, hint.description, hint.tip, unavailableReason].join(" ")}</p></div>,
}));

const SELECTION = {
  ...emptyPixelSelection(),
  subpaths: [{ mode: "add" as const, points: [{ x: 0.1, y: 0.1 }, { x: 0.8, y: 0.1 }, { x: 0.5, y: 0.8 }] }],
};
type PanelProps = ComponentProps<typeof StudioSelectionToolsPanel>;
const ACTIONS = Object.fromEntries([
  "onPickTool", "onCombineModeChange", "onBrushRadiusChange", "onFeatherChange", "onToggleInvert", "onToggleMagnetic", "onUndoSelection", "onRedoSelection",
  "onUndoSubpath", "onClearSelection", "onSelectAll", "onExpand", "onContract", "onRotate", "onFlip", "onTranslate", "onScale", "onContentTransform",
  "onApplyAdjust", "onContentAwareFill", "onCopyToNewLayer", "onCutToNewLayer", "onSeparateObject", "onKeepBackgroundOnly", "onColorRangeApply",
  "onToggleQuickSelect",
].map((name) => [name, vi.fn()])) as unknown as PanelProps;

const show = (props: Partial<PanelProps>) => render(
  <StudioSelectionToolsPanel {...ACTIONS} selection={SELECTION} activeTool={null} combineMode="add" canUndoSelection canRedoSelection={false} {...props} />,
).container;

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("영어 화면의 픽셀 선택 패널", () => {
  it.each([
    ["아무것도 고르지 않음", { selection: null, canUndoSelection: false }],
    ["영역을 고름", { selection: { ...SELECTION, invert: true, featherPx: 4 } }],
    ["전체를 고름", { selection: { ...emptyPixelSelection(), invert: true } }],
    ["작업하는 중", { busy: true, activeTool: "rect" }],
    ["도구 없이 작업하는 중", { busy: true, selection: null }],
    ["다각형 올가미의 꼭짓점을 찍는 중", { selection: null, activeTool: "poly-lasso", polyLassoPointCount: 3, magneticLasso: true }],
    ["빠른 선택을 켬", { quickSelectActive: true }],
    ["색을 뽑는 중", { colorRangePickArmed: true, colorRangePreviewEnabled: true, colorRangeSamples: [{ r: 1, g: 2, b: 3 }] }],
    ["뽑은 색이 있음", { colorRangeSamples: [{ r: 1, g: 2, b: 3 }] }],
    ["색을 뽑으며 계산하는 중", { busy: true, colorRangePickArmed: true, colorRangeSamples: [{ r: 1, g: 2, b: 3 }] }],
  ] satisfies [string, Partial<PanelProps>][])("%s 상태에 한글이 남지 않는다", (_name, props) => {
    expect(hangulOnScreen(show(props))).toEqual([]);
    expect(screen.getByRole("region", { name: "Pixel selection" })).toBeTruthy();
  });

  it.each(SELECTION_TOOLS.map(({ id }) => id))("%s 도구를 켠 안내에 한글이 남지 않는다", (activeTool) => {
    expect(hangulOnScreen(show({ selection: null, activeTool }))).toEqual([]);
  });

  it.each(SELECTION_OPERATION_MODES.map(({ id }) => id))("%s 방식으로 고를 때 한글이 남지 않는다", (combineMode) => {
    expect(hangulOnScreen(show({ combineMode, colorRangeSamples: [{ r: 1, g: 2, b: 3 }] }))).toEqual([]);
  });

  it("영역 도구가 가진 모든 작업에 한글이 남지 않는다", () => {
    const mask = { width: 2, height: 2, alpha: new Uint8Array([255, 255, 0, 0]), selectedPixels: 2, coverage: 0.5 };
    const actions = {
      onCopyToNewLayer: vi.fn(), onCutToNewLayer: vi.fn(), onSeparateObject: vi.fn(), onKeepBackgroundOnly: vi.fn(), onRemoveBackground: vi.fn(),
      onArmLiquify: vi.fn(), onApproveDoodleStyle: vi.fn(),
    };
    const { container, rerender } = render(<StudioRegionToolsPanel hasSelection={false} {...actions} />);
    expect(hangulOnScreen(container)).toEqual([]);
    for (const doodleUnitCredit of [null, 2]) {
      rerender(<StudioRegionToolsPanel hasSelection mask={mask} doodleUnitCredit={doodleUnitCredit} {...actions} />);
      expect(hangulOnScreen(container)).toEqual([]);
    }
    screen.getByRole("button", { name: "Review and approve" }).click();
    expect(hangulOnScreen(container)).toEqual([]);
  });
});
