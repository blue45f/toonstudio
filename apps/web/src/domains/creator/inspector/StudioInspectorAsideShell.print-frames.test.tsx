// @vitest-environment jsdom
/** 설정 패널에서 재단 안내선을 끄고 켜기: 재단 안내선을 지닌 페이지의 스위치가 캔버스의 보이기까지 이어진다. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readStudioPrintFramesVisible, setStudioPrintFramesVisible } from "../canvas/studio-print-frame-visibility";
import { createEmptyStudioCommentsDocument } from "../review/comments";
import { StudioInspectorAsideShell } from "../StudioInspectorAsideShell";
import { DEFAULT_STUDIO_INSPECTOR_LAYOUT } from "../studio-inspector-layout";
import { createStudioInspectorTabA11y } from "./inspector-tab-a11y";

import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

// 캔버스 설정만 본다. 패널의 나머지는 각자의 시험이 맡는다.
vi.mock("../StudioCommandSearchHost", () => ({ StudioCommandSearchHost: () => null }));
vi.mock("./StudioInspectorNavigator", () => ({ StudioInspectorNavigator: () => null }));
vi.mock("../StudioInspectorUtilityPanels", () => ({
  StudioInspectorDisabledReasons: () => null, StudioInspectorPageGradeSurface: () => null, StudioInspectorPublishPanel: () => null,
}));
vi.mock("../studio-cuttoon-editor/StudioInspectorSceneEditActions", () => ({ StudioInspectorSceneEditActions: () => null }));
vi.mock("../color/StudioPinnedColorPanelSlot", () => ({ StudioPinnedColorPanelSlot: () => null }));
vi.mock("../workspace/StudioReferenceCanvasCard", () => ({ StudioReferenceCanvasCard: () => null }));
vi.mock("../canvas/StudioMinimapViewportBox", () => ({ StudioMinimapViewportBox: () => null }));

const allow = { disabled: false };
function shell(hasPrintFrames: boolean) {
  const model: Partial<StudioInspectorAsideModel> = {
    isMobile: false, mobileSheet: null, setMobileSheet: () => {}, visibleRightPanelOpen: true, setRightPanelOpen: () => {},
    rightResize: { width: 320 } as StudioInspectorAsideModel["rightResize"], propsSheetRef: { current: null },
    inspectorLayout: { ...DEFAULT_STUDIO_INSPECTOR_LAYOUT, primary: "document", document: "canvas" },
    inspectorInteractionPolicy: { global: allow, page: allow, selection: allow, reasons: [] },
    elements: [], groups: [], marqueeIds: [], userGuides: [], bg: "#ffffff", bgGrad: null, canvasH: 1_020, canvasControlsDisabled: false, hasPrintFrames,
    studioComments: createEmptyStudioCommentsDocument(),
    withCanvasControlsGuard: () => () => {},
  };
  return <StudioInspectorAsideShell model={model as StudioInspectorAsideModel} tabA11y={createStudioInspectorTabA11y("test")}>{null}</StudioInspectorAsideShell>;
}

afterEach(() => { cleanup(); setStudioPrintFramesVisible(true); });

describe("설정 패널의 재단선 보기", () => {
  it("재단 안내선을 지닌 페이지에서만 보이고, 끄면 캔버스의 재단 안내선이 숨는다", () => {
    const { rerender } = render(shell(false));
    expect(screen.queryByRole("checkbox", { name: "재단선 보기" })).toBeNull();
    rerender(shell(true));
    fireEvent.click(screen.getByRole("checkbox", { name: "재단선 보기", checked: true }));
    expect(readStudioPrintFramesVisible()).toBe(false);
  });
});
