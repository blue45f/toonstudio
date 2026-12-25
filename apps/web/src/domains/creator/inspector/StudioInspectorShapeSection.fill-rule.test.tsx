// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioInspectorShapeSection } from "../StudioInspectorShapeSection";

import type { DrawEl, El } from "../studio-element-model";
import type { ComponentProps, PropsWithChildren } from "react";

vi.mock("../StudioInspectorSection", () => ({ StudioInspectorSection: ({ children }: PropsWithChildren) => <div>{children}</div> }));
vi.mock("../StudioInspectorSelectionStrokeControls", () => ({ StudioInspectorSelectionStrokeControls: () => null }));
vi.mock("./StudioInspectorFreehandPathControls", () => ({ StudioInspectorFreehandPathControls: () => null }));

const STROKE: DrawEl = {
  id: "cross", type: "draw", kind: "freehand", mode: "pen",
  points: [0, 0, 20, 20, 0, 20, 20, 0], stroke: "#222222", strokeWidth: 2,
};

function show(selected: DrawEl) {
  const patchEl = vi.fn<(id: string, patch: Partial<El>) => void>();
  const props: ComponentProps<typeof StudioInspectorShapeSection> = {
    selected, patchEl, color: "#111111", canvasW: 720, canvasH: 1_080, currentPageId: "page-1",
    nodeEditTool: null, nodeEditHandles: [], nodeSmoothStrength: 0.5, setNodeEditTool: vi.fn(), setNodeSmoothStrength: vi.fn(),
    masterEditMode: false, collaborationDocumentLocked: false, activeSurfaceReviewLocked: false, selectedContentMutationLocked: false,
    paperVectorRefinementBusy: false, paperVectorRefinementUnavailableReason: null,
    applyPaperVectorRefinement: vi.fn(), cancelPaperVectorRefinement: vi.fn(), replaceDrawWithHokusaiNaturalMedia: vi.fn(),
    setTool: vi.fn(), disarmAllPixelTools: vi.fn(), announceDrawingShortcut: vi.fn(),
    recentColors: [], documentColors: [], ensureRecentColorsLoaded: vi.fn(), rememberColor: vi.fn(), previewColorPatch: vi.fn(),
  };
  render(<StudioInspectorShapeSection {...props} />);
  return { patchEl, box: screen.queryByTestId<HTMLInputElement>("shape-fill-evenodd") };
}

afterEach(cleanup);

describe("획 속성의 «겹친 면 비우기»", () => {
  it("안을 채운 자유선에서 켜고 끈다", () => {
    const on = show({ ...STROKE, fill: "#3366cc" });
    fireEvent.click(on.box!);
    expect(on.patchEl).toHaveBeenLastCalledWith("cross", { fillRule: "evenodd" });
    cleanup();
    const off = show({ ...STROKE, fill: "#3366cc", fillRule: "evenodd" });
    expect(off.box).toHaveProperty("checked", true);
    fireEvent.click(off.box!);
    expect(off.patchEl).toHaveBeenLastCalledWith("cross", { fillRule: undefined });
  });

  it.each([
    ["안을 채우지 않은 선", STROKE],
    ["지우개로 지운 자국", { ...STROKE, mode: "eraser", fill: "#3366cc" }],
  ] satisfies [string, DrawEl][])("%s에는 비울 면이 없어 보이지 않는다", (_name, selected) => {
    expect(show(selected).box).toBeNull();
  });
});
