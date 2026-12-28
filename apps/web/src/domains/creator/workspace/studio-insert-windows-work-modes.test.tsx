// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioToolBeltCreateModeGroups } from "../StudioToolBeltCreateModeGroups";

import type { StudioWorkMode } from "../project/work-mode";
import type { StudioToolBeltContentProps, StudioToolBeltHintMap } from "../StudioToolBeltContent";
import type { StudioMenu } from "./editor-tool-model";

type Children = { children?: ReactNode };
vi.mock("./StudioFloatingToolPopover", () => ({
  StudioFloatingToolPopover: ({ children, open, id }: Children & { open: boolean; id: string }) =>
    open ? <div data-testid={id}>{children}</div> : null,
}));
vi.mock("./chrome-ui", () => ({
  StudioToolbarCluster: ({ children }: Children) => <div>{children}</div>,
  StudioToolbarDivider: () => null,
  studioChromeIconClass: () => "",
  STUDIO_ICON_SIZE: { toolCompact: 16, subtab: 12 },
  STUDIO_ICON_STROKE: 1.5,
}));
vi.mock("../studio-page-lazy-ui", () => ({
  preloadStudioAssetMenuPanel: vi.fn(), preloadStudioPaletteLibraryPanel: vi.fn(), preloadStudioReferencePanel: vi.fn(),
}));
vi.mock("../studio-panel-ui", () => ({ studioToolButtonClass: () => "" }));
vi.mock("./tool-belt-lazy-ui", () => ({
  LazyStudioAiToolPopoverBody: () => null, LazyStudioAssetToolPopoverBody: () => null,
  LazyStudioSceneToolPopoverBody: () => null, LazyStudioStyleToolPopoverBody: () => null,
  LazyStudioBubbleToolPopoverBody: () => <p>말풍선 목록</p>, LazyStudioCutToolPopoverBody: () => <p>컷 도구</p>,
  preloadStudioAiToolPopoverBody: vi.fn(), preloadStudioAssetToolPopoverBody: vi.fn(), preloadStudioSceneToolPopoverBody: vi.fn(),
  preloadStudioStyleToolPopoverBody: vi.fn(), preloadStudioBubbleToolPopoverBody: vi.fn(), preloadStudioCutToolPopoverBody: vi.fn(),
}));
vi.mock("./StudioLazyColorPopover", () => ({ LazyStudioColorPopover: () => null }));
vi.mock("../StudioLazySurfaceFallback", () => ({ StudioPanelLoading: () => null }));
vi.mock("../inspector/StudioToolHint", () => ({ StudioToolHintTarget: ({ children }: Children) => <>{children}</> }));

afterEach(cleanup);

function show(workMode: StudioWorkMode, menu: StudioMenu | null) {
  const setMenu = vi.fn();
  const toolBelt = {
    uiDensityMode: "simple", workMode, menu, setMenu, activeSurfaceReviewLocked: false, collaborationDocumentLocked: false,
    collaborationLockMessage: () => "", activeToolbarGroup: null, advancedFillActive: false, advancedFillUnsupportedReason: null,
    drawMode: "pen", frameAnimTargetId: null, menuRef: createRef<HTMLDivElement>(), referencePanelOpen: false, selected: null, tool: "select",
    color: "#16100c", recentColors: [], setColor: vi.fn(),
    stableHandlers: { addFrame: vi.fn(), addDiagonalSplit: vi.fn(), addText: vi.fn(), activatePrimaryCanvasTool: vi.fn(), toggleSelectedFrameDiagonal: vi.fn() },
  } as unknown as StudioToolBeltContentProps;
  render(<StudioToolBeltCreateModeGroups hints={{} as StudioToolBeltHintMap} studioCanvasImageAccept="image/*" toolBelt={toolBelt} />);
  return { setMenu };
}

const WORK_MODES: readonly StudioWorkMode[] = ["all", "storyboard", "draw", "color", "lettering", "post", "finish"];

/** 말풍선·컷 창은 도구 줄·메뉴·검색에서도 연다. 이 벨트가 창까지 함께 접으면 그 단추들이 아무 일도 하지 않는다. */
describe("작업 모드가 삽입 도구를 접어도 말풍선·컷 창은 열린다", () => {
  it.each(WORK_MODES)("작업 모드 %s", (workMode) => {
    show(workMode, "bubble");
    expect(screen.getByTestId("bubble-menu").textContent).toBe("말풍선 목록");
    cleanup();
    show(workMode, "cut");
    expect(screen.getByTestId("cut-menu").textContent).toBe("컷 도구");
  });

  it("도구 묶음은 전처럼 모드에 따라 접힌다", () => {
    show("draw", null);
    expect(screen.queryByRole("button", { name: "텍스트" })).toBeNull();
    cleanup();
    show("all", null);
    expect(screen.getByRole("button", { name: "텍스트" })).toBeTruthy();
  });

  it("컷 묶음에서도 컷 창을 연다", () => {
    const { setMenu } = show("storyboard", null);
    fireEvent.click(screen.getByRole("button", { name: "컷 나누기·템플릿" }));
    expect(setMenu).toHaveBeenCalledExactlyOnceWith("cut");
  });
});
