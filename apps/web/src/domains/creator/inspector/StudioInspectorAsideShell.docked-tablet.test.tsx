// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioInspectorTabA11y } from "./inspector-tab-a11y";
import { createEmptyStudioCommentsDocument } from "../review/comments";
import { StudioInspectorAsideShell } from "../StudioInspectorAsideShell";
import { DEFAULT_STUDIO_INSPECTOR_LAYOUT } from "../studio-inspector-layout";
import { saveStudioDetachablePanelState } from "../workspace/detachable-panels";

import type { StudioMobileSheet } from "../StudioMobileEditingDock";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";
import type { ReactNode } from "react";

// 작업 패널의 틀(시트인지, 옆에 붙었는지, 떠 있는지)만 본다. 틀 안의 도구 묶음은 각자의 시험이 맡는다.
vi.mock("../StudioCommandSearchHost", () => ({
  StudioCommandSearchHost: ({ trailing }: { trailing: ReactNode }) => <div>{trailing}</div>,
}));
vi.mock("./StudioInspectorNavigator", () => ({
  StudioInspectorNavigator: ({ mobileSheetHandle }: { mobileSheetHandle?: ReactNode }) => <nav>{mobileSheetHandle}</nav>,
}));
vi.mock("../hardware/StudioMobileSheetHandle", () => ({
  StudioMobileSheetHandle: () => <span data-testid="sheet-handle" />,
}));
vi.mock("../StudioInspectorCanvasControls", () => ({ StudioInspectorCanvasControls: () => null }));
vi.mock("../StudioInspectorUtilityPanels", () => ({
  StudioInspectorDisabledReasons: () => null,
  StudioInspectorPageGradeSurface: () => null,
  StudioInspectorPublishPanel: () => null,
}));
vi.mock("../studio-cuttoon-editor/StudioInspectorSceneEditActions", () => ({ StudioInspectorSceneEditActions: () => null }));
vi.mock("../color/StudioPinnedColorPanelSlot", () => ({ StudioPinnedColorPanelSlot: () => null }));
vi.mock("../workspace/StudioReferenceCanvasCard", () => ({ StudioReferenceCanvasCard: () => null }));
vi.mock("../workspace/StudioEditTargetSummary", () => ({ StudioEditTargetSummary: () => null }));
vi.mock("../canvas/StudioMinimapViewportBox", () => ({ StudioMinimapViewportBox: () => null }));

function setScreenWidth(width: number): void {
  vi.stubGlobal("matchMedia", (query: string) => {
    const [, bound, limit] = /\((min|max)-width:\s*(\d+)px\)/u.exec(query) ?? [];
    const matches = bound === "max" ? width <= Number(limit) : bound === "min" && width >= Number(limit);
    return { matches, media: query, addEventListener: () => {}, removeEventListener: () => {} };
  });
}

function renderShell({ asSheet, mobileSheet = null }: { asSheet: boolean; mobileSheet?: StudioMobileSheet }) {
  const allow = { disabled: false };
  const model: Partial<StudioInspectorAsideModel> = {
    isMobile: asSheet, mobileSheet, setMobileSheet: () => {}, mobileInspectorSnap: "medium", safeMobileKeyboardInset: 0,
    visibleRightPanelOpen: true, setRightPanelOpen: () => {}, rightResize: { width: 320 } as StudioInspectorAsideModel["rightResize"],
    inspectorLayout: { ...DEFAULT_STUDIO_INSPECTOR_LAYOUT, primary: "properties" },
    inspectorInteractionPolicy: { global: allow, page: allow, selection: allow, reasons: [] },
    propsSheetRef: { current: null }, elements: [], groups: [], marqueeIds: [], canvasH: 1000, studioComments: createEmptyStudioCommentsDocument(),
    withCanvasControlsGuard: () => () => {},
  };
  render(
    <StudioInspectorAsideShell model={model as StudioInspectorAsideModel} tabA11y={createStudioInspectorTabA11y("test")}>
      <p>도구 내용</p>
    </StudioInspectorAsideShell>,
  );
  return document.querySelector<HTMLElement>("#studio-inspector");
}

const floating = () => document.querySelector('[data-studio-detachable-surface="inspector"]');

afterEach(() => { cleanup(); window.sessionStorage.clear(); vi.unstubAllGlobals(); });

describe("작업 패널의 틀", () => {
  it("태블릿에서 옆에 붙으면 화면을 잠그지 않는 영역이고, 시트 손잡이가 없다", () => {
    setScreenWidth(768);
    const panel = renderShell({ asSheet: false });
    expect(panel?.getAttribute("role")).toBe("region");
    expect(panel?.getAttribute("aria-modal")).toBeNull();
    expect(panel?.hasAttribute("inert")).toBe(false);
    expect(screen.getByText("도구 내용")).toBeTruthy();
    expect(screen.queryByTestId("sheet-handle")).toBeNull();
  });

  it("휴대전화에서는 손잡이가 있는 시트로 뜬다", () => {
    setScreenWidth(375);
    const panel = renderShell({ asSheet: true, mobileSheet: "props" });
    expect(panel?.getAttribute("role")).toBe("dialog");
    expect(panel?.getAttribute("aria-modal")).toBe("true");
    expect(screen.getByTestId("sheet-handle")).toBeTruthy();
  });

  it("넓은 화면에서 떼어 낸 패널은 좁아지면 붙고, 다시 넓어지면 떠 있다", () => {
    saveStudioDetachablePanelState("inspector", true);
    setScreenWidth(834);
    expect(renderShell({ asSheet: false })?.getAttribute("data-studio-panel-detached")).toBeNull();
    expect(floating()).toBeNull();
    cleanup();

    setScreenWidth(1194);
    renderShell({ asSheet: false });
    expect(floating()).not.toBeNull();
  });
});
