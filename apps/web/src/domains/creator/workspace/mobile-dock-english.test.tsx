// @vitest-environment jsdom

/** 휴대폰 아래 막대와 거기서 여는 칸(고른 요소의 빠른 작업, 그리기 설정, 색각 검수 등)에 영어 화면에서 한국어가 남지 않는지 지킨다. */

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { DEFAULT_STUDIO_LIVING_INK_MATERIAL_CONTROLS } from "../brush/living-ink-gpu-protocol";
import { StudioMobileSheetHandle } from "../hardware/StudioMobileSheetHandle";
import { StudioMobileEditingDock, type StudioMobileEditingDockProps } from "../StudioMobileEditingDock";

import type { ReactNode } from "react";

vi.mock("../inspector/inspector-aside-loader", () => ({ preloadStudioInspectorDrawingSurface: vi.fn() }));
vi.mock("./tool-belt-lazy-ui", () => ({ preloadStudioAssetToolPopoverBody: vi.fn() }));
vi.mock("../filter/filter-dialog-intent", () => ({ useStudioFilterDialogIntent: () => vi.fn() }));
// 도움말은 올려놓아야 보이므로, 그 글자도 함께 훑도록 제목으로 펼쳐 둔다.
vi.mock("../inspector/StudioToolHint", () => ({
  StudioToolHintTarget: ({ hint, unavailableReason, children }: { hint: { title: string; description?: string; tip?: string }; unavailableReason?: string; children: ReactNode }) =>
    <span title={[hint.title, hint.description, hint.tip, unavailableReason].filter(Boolean).join(" ")}>{children}</span>,
}));

const VERBS = `setBrushDynamics setBrushOpacity setColor setColorBlindPreview setDrawShape setEraseToIntersection setMarqueeIds setMenu setMobileSheet setPostCorrection
  setPreserveCorners setPressureCurve setQuickStartOpen setSavedBrushes setSelectedId setShapeFill setStabilizer setStabilizerMode setStampTuning setStrokeWidth
  setTiltEnabled setTipAngle setTipRoundness setTool setUseVelocityPressure setVelocitySensitivity setZoom`.split(/\s+/u);
const HANDLERS = `activateCanvasTool applyBuiltInBrushPreset onBrushEngineProgramsChange applyBrushDefaultRestoreTransaction applyDynamicsPreset applySavedBrush dismissBrushManager
  dismissMobileHint duplicateSelected editSelectionText fitCanvasToWidth openBrushManager openSelectionTransform openInspectorRoute openStudioFilter queueBrushDelete redo removeSelected
  reorder restoreBrushDefaults toggleAdvancedFill toggleSelectionLock toggleStudioCommentPinPlacement undo handleDownload`.split(/\s+/u);
const functions = (names: readonly string[]) => Object.fromEntries(names.map((name) => [name, vi.fn()]));
const PICTURE = { id: "picture", type: "image", src: "a.png", x: 0, y: 0, width: 10, height: 10, rotation: 0 };
const BRUSH = { sourceName: "물 번짐 붓", modifiedCount: 0, loading: false, available: true, undoAvailable: false };
const INK = {
  ...functions(["onPhysicalModeEnabledChange", "onModeChange", "onScopeChange", "onFix", "onClear", "onMaterialChange"]),
  supported: false, physicalModeEnabled: false, state: "ready", mode: "ink", scope: "all", selectionAvailable: false, busy: false, fixAvailable: false,
  material: DEFAULT_STUDIO_LIVING_INK_MATERIAL_CONTROLS, materialLocked: false,
};

const dock = (over: Record<string, unknown> = {}) => render(<StudioMobileEditingDock {...{
  ...functions(VERBS),
  activeCatalogBrushId: "inkwash-water-brush", activeCatalogBrushName: "물 번짐 붓", brush: "inkwash-water-brush", activeSavedBrushId: null, activeSurfaceReviewLocked: false,
  advancedFillActive: false, advancedFillUnsupportedReason: null, brushCatalogHandlers: functions(["close", "selectBrushId", "toggle", "toggleFavorite"]), brushCatalogItems: [], brushCatalogOpen: false,
  brushDefaultRestore: BRUSH, brushDynamics: {}, brushManagerSheetRef: { current: null }, brushOpacity: 1, collaborationDocumentLocked: false, commentPinArmed: false, color: "#111111",
  colorBlindPreview: "none", colorVisionSheetRef: { current: null }, currentBrushSnapshot: {}, drawMode: "pen", drawShape: "rect", drawSheetRef: { current: null }, eraseToIntersection: false,
  filterMutationLocked: false, filterPreparationBusy: false, filterTargetLabel: "Page 1", filterUnavailableReason: null, undoDisabled: true, redoDisabled: false, isMobile: true, livingInk: INK,
  marqueeIds: [], mobileBrushDockButtonRef: { current: null }, mobileKeyboardInset: 0, mobileQuickActionsButton: null, mobileSheet: null, postCorrection: 0, preserveCorners: true, pressureCurve: 1,
  proDrawPrefs: {}, quickActionsOpen: false, savedBrushes: [], selected: null, selectionLocked: false, selectionTextEditLabel: null, shapeFill: false, showMobileHint: false, stabilizer: 0,
  stabilizerMode: "standard", stampTuning: null, strokeWidth: 4, tiltEnabled: false, tipAngle: 0, tipRoundness: 1, tool: "draw", touchPreferences: { twoFinger: "pan-zoom", threeFinger: "undo" },
  useVelocityPressure: false, velocitySensitivity: 1, workspaceState: { mobileControlSide: "right" }, zoom: 1, stableHandlers: functions(HANDLERS),
  ui: { StudioBrushLibraryPanel: () => null, StudioBrushStudio: () => null, StudioMobileSheetHandle, StudioShapePickerGrid: () => null, StudioUnifiedBrushPicker: () => null, loadStudioBrushStudio: async () => undefined },
  ...over,
} as unknown as StudioMobileEditingDockProps} />);

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("영어 화면의 휴대폰 아래 막대", () => {
  it.each<[string, Record<string, unknown>]>([
    ["펜을 들었을 때", {}],
    ["지우개를 들었을 때", { drawMode: "eraser", undoDisabled: false, redoDisabled: true }],
    ["픽셀 펜을 들었을 때", { drawMode: "pixel", mobileSheet: "pages" }],
    ["도형을 그릴 때", { drawMode: "shape", collaborationDocumentLocked: true }],
    ["채우기를 쓸 수 없을 때", { tool: "select", advancedFillUnsupportedReason: "잠긴 레이어는 채울 수 없어요." }],
    ["댓글 핀을 놓을 때", { commentPinArmed: true, activeSurfaceReviewLocked: true, mobileSheet: "props" }],
  ])("%s 막대와 도구 목록에 한글이 남지 않는다", (_name, over) => {
    const { container } = dock(over);
    fireEvent.click(screen.getByRole("button", { name: "Tools" }));
    expect(screen.getByLabelText("Current tool").textContent).toBe("Water wash brush");
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it.each<[string, Record<string, unknown>, string, "toolbar" | "more"]>([
    ["그림", { selected: PICTURE, advancedFillUnsupportedReason: "잠긴 레이어는 채울 수 없어요." }, "Fill", "more"],
    ["잠긴 그림", { selected: PICTURE, selectionLocked: true }, "Unlock", "more"],
    ["말풍선", { selected: { ...PICTURE, type: "bubble", variant: "speech", text: "Hi" }, selectionTextEditLabel: "대사 편집" }, "Edit dialogue", "toolbar"],
    ["글자", { selected: { ...PICTURE, type: "text", text: "Hi" }, selectionTextEditLabel: "글자 편집" }, "Edit text", "toolbar"],
    ["여러 요소", { marqueeIds: ["a", "b"] }, "Delete 2", "more"],
  ])("고른 것이 %s일 때 빠른 작업이 모두 영어다", (_name, over, button, location) => {
    const { container } = dock({ tool: "select", ...over });
    const toolbar = within(screen.getByRole("toolbar", { name: "Quick actions for the selection" }));
    const more = toolbar.getByRole("button", { name: "More", expanded: false });
    if (location === "more") {
      expect(toolbar.queryByRole("button", { name: button })).toBeNull();
      expect(hangulOnScreen(container)).toEqual([]);
      fireEvent.click(more);
      expect(more.getAttribute("aria-expanded")).toBe("true");
    }
    const action = toolbar.getByRole("button", { name: button });
    if (button === "Edit dialogue" || button === "Edit text") {
      expect(action.textContent).toBe("Edit");
      expect(action.querySelector("[data-icon-art]")?.getAttribute("data-icon-art")).toBe(button === "Edit dialogue" ? "bubble" : "text");
    }
    expect(toolbar.getByRole("button", { name: "Done selecting" }).textContent).toBe("Done");
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it.each<[string, Record<string, unknown>, RegExp]>([
    ["붓", { livingInk: { ...INK, supported: true } }, /Water wash brush is at its defaults|Water wash brush defaults/u],
    ["바꾼 붓", { brushDefaultRestore: { ...BRUSH, modifiedCount: 3 } }, /Restore defaults/u],
    ["방금 되돌린 붓", { brushDefaultRestore: { ...BRUSH, undoAvailable: true } }, /Undo restore/u],
    ["기본값을 모르는 붓", { brushDefaultRestore: { ...BRUSH, available: false } }, /No default/u],
    ["지우개", { drawMode: "eraser" }, /Erase up to intersection/u],
    ["켜 둔 교점 지우개", { drawMode: "eraser", eraseToIntersection: true }, /On\. Tap a freehand line/u],
    ["픽셀 펜", { drawMode: "pixel" }, /Pixel pen · [0-9]+px/u],
    ["도형", { drawMode: "shape" }, /Fill the shape|Shape/u],
  ])("%s의 설정 칸에 한글이 남지 않는다", (_name, over, words) => {
    const { container } = dock({ mobileSheet: "draw", ...over });
    expect(screen.getByRole("dialog").textContent).toMatch(words);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("처음 안내, 내 브러시, 색각 검수에도 한글이 남지 않는다", () => {
    const { container } = dock({ showMobileHint: true });
    expect(container.textContent).toContain("In the bar below, pick the pen, pixel pen, eraser, or shape tool, then tap Brush to change its size and color. Use two fingers");
    expect(hangulOnScreen(container)).toEqual([]);
    for (const [sheet, name] of [["brushes", "My brushes"], ["color-vision", "Color vision check"]] as const) {
      cleanup();
      const opened = dock({ mobileSheet: sheet });
      expect(screen.getByRole("dialog", { name })).toBeTruthy();
      expect(hangulOnScreen(opened.container)).toEqual([]);
    }
  });

  it("작가가 붙인 이름은 바꾸지 않고, 한국어로 돌아오면 한국어로 보인다", () => {
    dock({ mobileSheet: "draw", brushDefaultRestore: { ...BRUSH, sourceName: "내 붓" }, activeCatalogBrushName: "내 붓" });
    expect(screen.getByText("내 붓 defaults")).toBeTruthy();
    showStudioIn("ko");
    expect(screen.getByText("내 붓 기본값")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "브러시 설정" })).toBeTruthy();
  });
});
