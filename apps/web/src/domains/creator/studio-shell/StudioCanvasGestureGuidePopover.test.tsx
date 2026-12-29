// @vitest-environment jsdom
import { StrictMode, useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { DEFAULT_STUDIO_LIVING_INK_MATERIAL_CONTROLS } from "../brush/living-ink-gpu-protocol";
import { StudioMobileSheetHandle } from "../hardware/StudioMobileSheetHandle";
import { StudioMobileEditingDock, type StudioMobileEditingDockProps } from "../StudioMobileEditingDock";
import { StudioCanvasGestureGuidePopover } from "./StudioCanvasGestureGuidePopover";

vi.mock("../inspector/inspector-aside-loader", () => ({ preloadStudioInspectorDrawingSurface: vi.fn() }));
vi.mock("../workspace/tool-belt-lazy-ui", () => ({ preloadStudioAssetToolPopoverBody: vi.fn() }));
vi.mock("../filter/filter-dialog-intent", () => ({ useStudioFilterDialogIntent: () => vi.fn() }));

const originalVibrateDescriptor = Object.getOwnPropertyDescriptor(navigator, "vibrate");
const originalMatchMedia = window.matchMedia;

function mockReducedMotion(matches: boolean): void {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)" ? matches : false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

function setNavigatorVibrate(value: unknown): void {
  Object.defineProperty(navigator, "vibrate", {
    configurable: true,
    writable: true,
    value,
  });
}

function makeDockProps(over: Record<string, unknown> = {}): StudioMobileEditingDockProps {
  const verbs = `setBrushDynamics setBrushOpacity setColor setColorBlindPreview setDrawShape setEraseToIntersection setMarqueeIds setMenu setMobileSheet setPostCorrection
    setPreserveCorners setPressureCurve setQuickStartOpen setSavedBrushes setSelectedId setShapeFill setStabilizer setStabilizerMode setStampTuning setStrokeWidth
    setTiltEnabled setTipAngle setTipRoundness setTool setUseVelocityPressure setVelocitySensitivity setZoom`.split(/\s+/u);
  const handlers = `activateCanvasTool applyBuiltInBrushPreset onBrushEngineProgramsChange applyBrushDefaultRestoreTransaction applyDynamicsPreset applySavedBrush dismissBrushManager
    dismissMobileHint duplicateSelected editSelectionText fitCanvasToWidth openBrushManager openSelectionTransform openInspectorRoute openStudioFilter queueBrushDelete redo removeSelected
    reorder restoreBrushDefaults toggleAdvancedFill toggleSelectionLock toggleStudioCommentPinPlacement undo handleDownload`.split(/\s+/u);
  const fnMap = (names: readonly string[]) => Object.fromEntries(names.map((n) => [n, vi.fn()]));
  return {
    ...fnMap(verbs),
    activeCatalogBrushId: "gpen", activeCatalogBrushName: "G펜", brush: "gpen", activeSavedBrushId: null, activeSurfaceReviewLocked: false,
    advancedFillActive: false, advancedFillUnsupportedReason: null, brushCatalogHandlers: fnMap(["close", "selectBrushId", "toggle", "toggleFavorite"]),
    brushCatalogItems: [], brushCatalogOpen: false,
    brushDefaultRestore: { sourceName: "G펜", modifiedCount: 0, loading: false, available: true, undoAvailable: false },
    brushDynamics: {}, brushManagerSheetRef: { current: null }, brushOpacity: 1, collaborationDocumentLocked: false, commentPinArmed: false,
    color: "#111111", colorBlindPreview: "none", colorVisionSheetRef: { current: null }, currentBrushSnapshot: {}, drawMode: "pen", drawShape: "rect",
    drawSheetRef: { current: null }, eraseToIntersection: false, filterMutationLocked: false, filterPreparationBusy: false, filterTargetLabel: "페이지 1",
    filterUnavailableReason: null, undoDisabled: true, redoDisabled: false, isMobile: true,
    livingInk: {
      ...fnMap(["onPhysicalModeEnabledChange", "onModeChange", "onScopeChange", "onFix", "onClear", "onMaterialChange"]),
      supported: false, physicalModeEnabled: false, state: "ready", mode: "ink", scope: "all", selectionAvailable: false, busy: false, fixAvailable: false,
      material: DEFAULT_STUDIO_LIVING_INK_MATERIAL_CONTROLS, materialLocked: false,
    },
    marqueeIds: [], mobileBrushDockButtonRef: { current: null }, mobileKeyboardInset: 0, mobileQuickActionsButton: null, mobileSheet: null,
    postCorrection: 0, preserveCorners: true, pressureCurve: 1, proDrawPrefs: {}, quickActionsOpen: false, savedBrushes: [], selected: null,
    selectionLocked: false, selectionTextEditLabel: null, shapeFill: false, showMobileHint: false, stabilizer: 0, stabilizerMode: "standard",
    stampTuning: null, strokeWidth: 4, tiltEnabled: false, tipAngle: 0, tipRoundness: 1, tool: "draw",
    touchPreferences: { twoFinger: "pan-zoom", threeFinger: "redo" },
    useVelocityPressure: false, velocitySensitivity: 1, workspaceState: { mobileControlSide: "right" }, zoom: 1,
    stableHandlers: fnMap(handlers),
    ui: {
      StudioBrushLibraryPanel: () => null, StudioBrushStudio: () => null, StudioMobileSheetHandle,
      StudioShapePickerGrid: () => null, StudioUnifiedBrushPicker: () => null, loadStudioBrushStudio: async () => undefined,
    },
    ...over,
  } as unknown as StudioMobileEditingDockProps;
}

beforeEach(() => {
  useI18n.getState().setLang("ko");
});

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
  window.matchMedia = originalMatchMedia;
  if (originalVibrateDescriptor) {
    Object.defineProperty(navigator, "vibrate", originalVibrateDescriptor);
  } else {
    Reflect.deleteProperty(navigator, "vibrate");
  }
  vi.restoreAllMocks();
});

describe("StudioCanvasGestureGuidePopover", () => {
  it("1탭으로 4대 제스처 1장 가이드를 열고 min-h-11·keep-all·비글래스 규칙을 지킨다", () => {
    const onOpen = vi.fn();
    render(<StudioCanvasGestureGuidePopover onOpen={onOpen} />);

    const trigger = screen.getByRole("button", { name: "터치 제스처 안내" });
    expect(trigger.className).toContain("min-h-11");
    expect(trigger.className).toContain("min-w-11");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("dialog", { name: "터치 제스처 안내" })).toBeNull();

    fireEvent.click(trigger);
    expect(onOpen).toHaveBeenCalledOnce();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    const dialog = screen.getByRole("dialog", { name: "터치 제스처 안내" });
    expect(dialog.getAttribute("aria-modal")).toBe("false");
    expect(dialog.className).toContain("[word-break:keep-all]");
    expect(dialog.className).not.toContain("backdrop-blur");

    const items = within(dialog).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "두 손가락 탭: 실행취소",
      "세 손가락 탭: 재실행",
      "핀치: 확대·회전",
      "길게 누르기 (선택 도구): 최근 색상 휠 (기록 있을 때)",
    ]);
    for (const item of items) {
      expect(item.className).toContain("min-h-11");
      expect(item.className).toContain("[word-break:keep-all]");
    }
  });

  it("ESC 키와 바깥 클릭으로 닫히며 캔버스 바깥 탭은 스트로크 전파를 막는다", () => {
    render(
      <div>
        <div data-studio-canvas-viewport="true">canvas</div>
        <button type="button">outside</button>
        <StudioCanvasGestureGuidePopover />
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "터치 제스처 안내" });
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "터치 제스처 안내" })).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "터치 제스처 안내" })).toBeNull();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    const canvas = screen.getByText("canvas");
    const canvasPointerDown = new MouseEvent("pointerdown", { bubbles: true, cancelable: true });
    fireEvent(canvas, canvasPointerDown);
    expect(canvasPointerDown.defaultPrevented).toBe(true);
    expect(screen.queryByRole("dialog", { name: "터치 제스처 안내" })).toBeNull();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "outside" }));
    expect(screen.queryByRole("dialog", { name: "터치 제스처 안내" })).toBeNull();
  });

  it("영어 화면에서는 한글이 남지 않는다", () => {
    useI18n.getState().setLang("en");
    const { container } = render(
      <StudioCanvasGestureGuidePopover
        touchPreferences={{ twoFinger: "pan-zoom", twoFingerTap: "none", threeFinger: "toggle-ui" }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Touch gesture guide" }));
    const dialog = screen.getByRole("dialog", { name: "Touch gesture guide" });
    expect(within(dialog).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Three-finger tap: Canvas only",
      "Pinch: Zoom & rotate",
      "Long press (Select tool): Recent color wheel (if saved)",
    ]);
    expect(container.textContent).not.toMatch(/[가-힣]/u);
  });

  it("현재 터치 설정에 맞춰 두·세 손가락 탭과 핀치 안내를 동적으로 갱신한다", () => {
    const view = render(
      <StudioCanvasGestureGuidePopover
        touchPreferences={{ twoFinger: "pan-zoom", twoFingerTap: "undo", threeFinger: "undo" }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "터치 제스처 안내" }));
    expect(within(screen.getByRole("dialog", { name: "터치 제스처 안내" })).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "두 손가락 탭: 실행취소",
      "세 손가락 탭: 실행취소",
      "핀치: 확대·회전",
      "길게 누르기 (선택 도구): 최근 색상 휠 (기록 있을 때)",
    ]);

    view.rerender(
      <StudioCanvasGestureGuidePopover
        touchPreferences={{ twoFinger: "pan-zoom", twoFingerTap: "none", threeFinger: "toggle-ui" }}
      />,
    );
    expect(within(screen.getByRole("dialog", { name: "터치 제스처 안내" })).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "세 손가락 탭: 캔버스만 보기",
      "핀치: 확대·회전",
      "길게 누르기 (선택 도구): 최근 색상 휠 (기록 있을 때)",
    ]);

    view.rerender(
      <StudioCanvasGestureGuidePopover
        touchPreferences={{ twoFinger: "none", twoFingerTap: "none", threeFinger: "none" }}
      />,
    );
    expect(within(screen.getByRole("dialog", { name: "터치 제스처 안내" })).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "길게 누르기 (선택 도구): 최근 색상 휠 (기록 있을 때)",
    ]);

    view.rerender(
      <StudioCanvasGestureGuidePopover
        touchPreferences={{ twoFinger: "undo-redo", threeFinger: "none" }}
      />,
    );
    expect(within(screen.getByRole("dialog", { name: "터치 제스처 안내" })).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "두 손가락 탭: 실행취소",
      "길게 누르기 (선택 도구): 최근 색상 휠 (기록 있을 때)",
    ]);
  });

  it("StudioMobileEditingDock에서 현재 터치 설정을 제스처 안내 팝오버로 전달한다", async () => {
    render(
      <StudioMobileEditingDock
        {...makeDockProps({
          touchPreferences: { twoFinger: "pan-zoom", twoFingerTap: "none", threeFinger: "undo" },
        })}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "터치 제스처 안내" }));
    expect(within(screen.getByRole("dialog", { name: "터치 제스처 안내" })).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "세 손가락 탭: 실행취소",
      "핀치: 확대·회전",
      "길게 누르기 (선택 도구): 최근 색상 휠 (기록 있을 때)",
    ]);
  });

  it("StudioMobileEditingDock에서 1탭으로 열리고 도구 전환·스냅 시 8ms 촉각 피드백을 보낸다", async () => {
    mockReducedMotion(false);
    const vibrate = vi.fn().mockReturnValue(true);
    setNavigatorVibrate(vibrate);

    const props = makeDockProps();
    render(<StudioMobileEditingDock {...props} />);

    // 1탭으로 제스처 안내 열기
    const gestureTrigger = await screen.findByRole("button", { name: "터치 제스처 안내" });
    fireEvent.click(gestureTrigger);
    expect(screen.getByRole("dialog", { name: "터치 제스처 안내" })).toBeTruthy();
    expect(vibrate).toHaveBeenCalledWith(8);

    // 도구 전환(지우개) 시 촉각 피드백
    vibrate.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "지우개" }));
    expect(vibrate).toHaveBeenCalledWith(8);
    expect(props.stableHandlers.activateCanvasTool).toHaveBeenCalledWith("draw", "eraser");

    // 작업 메뉴 열기 -> 화면 폭 맞춤(스냅) 시 촉각 피드백
    vibrate.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "작업 메뉴" }));
    expect(vibrate).toHaveBeenCalledWith(8);
    expect(screen.queryByRole("button", { name: "터치 제스처 안내" })).toBeNull();

    vibrate.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "화면 폭에 맞춤" }));
    expect(vibrate).toHaveBeenCalledWith(8);
    expect(props.stableHandlers.fitCanvasToWidth).toHaveBeenCalledOnce();
  });

  it("StrictMode에서 1탭 열기 시 onOpen이 1회만 실행되고 부모 상태 갱신 경고가 없으며 브러시 카탈로그 열림 시 숨는다", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const onOpenSpy = vi.fn();

    function StrictParent() {
      const [parentOpenCount, setParentOpenCount] = useState(0);
      return (
        <div>
          <span data-testid="parent-open-count">{parentOpenCount}</span>
          <StudioCanvasGestureGuidePopover
            onOpen={() => {
              onOpenSpy();
              setParentOpenCount((count) => count + 1);
            }}
          />
        </div>
      );
    }

    const strictView = render(
      <StrictMode>
        <StrictParent />
      </StrictMode>,
    );

    fireEvent.click(screen.getByRole("button", { name: "터치 제스처 안내" }));
    expect(screen.getByRole("dialog", { name: "터치 제스처 안내" })).toBeTruthy();
    expect(onOpenSpy).toHaveBeenCalledOnce();
    expect(screen.getByTestId("parent-open-count").textContent).toBe("1");
    expect(errorSpy).not.toHaveBeenCalled();

    strictView.unmount();
    render(<StudioMobileEditingDock {...makeDockProps({ brushCatalogOpen: true })} />);
    expect(screen.queryByRole("button", { name: "터치 제스처 안내" })).toBeNull();
  });
});
