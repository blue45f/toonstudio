// @vitest-environment jsdom

import { Compass } from "lucide-react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { isStudioTransparentColorActive } from "../brush/studio-transparent-color-store";

import {
  DrawingClarityContext,
  type DrawingClarityState,
} from "./StudioDrawingClarityContext";
import {
  StudioDrawingQuickErgonomicsBar,
  type StudioDrawingErgonomicsSession,
  type StudioDrawingErgonomicsSymmetryType,
} from "./StudioDrawingQuickErgonomicsBar";
import { StudioDrawingInputHudStrip, StudioDrawingWorkflowStagePills } from "./StudioDrawingInputHudStrip";

import {
  getStudioPressureCurveGamma,
  getStudioPressureCurvePreset,
  setStudioPressureCurvePreset,
} from "./studio-live-stroke-foley-bridge";

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  setStudioPressureCurvePreset("standard");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setStudioPressureCurvePreset("standard");
  useI18n.setState({ lang: "ko" });
});

function createClarityMock(
  overrides: Partial<DrawingClarityState> = {},
): DrawingClarityState {
  return {
    active: true,
    available: true,
    panel: null,
    open: vi.fn(),
    reveal: vi.fn(),
    close: vi.fn(),
    chooseSimple: vi.fn(),
    showSavedLayout: vi.fn(),
    ...overrides,
  };
}

function createErgonomicsSession(
  overrides: Partial<StudioDrawingErgonomicsSession> = {},
): StudioDrawingErgonomicsSession {
  return {
    activeSurfaceReviewLocked: false,
    pageEditLocked: false,
    canvasInteractionBlocked: false,
    scopedCanvasDrawingAvailable: false,
    tool: "draw",
    drawMode: "pen",
    activatePrimaryCanvasTool: vi.fn(),
    strokeWidth: 8,
    setStrokeWidth: vi.fn(),
    stabilizer: 0,
    setStabilizer: vi.fn(),
    showWebtoonGuides: false,
    setShowWebtoonGuides: vi.fn(),
    effScale: 1.5,
    setZoom: vi.fn(),
    zoomLocked: false,
    viewTransformSuppressed: false,
    bg3dOpen: false,
    studioLeftToolRailHandlers: { toggleBg3dEditor: vi.fn() },
    exportMenuOpen: false,
    setExportMenuOpen: vi.fn(),
    canvasFlipH: false,
    symmetryType: "none",
    changeStudioSymmetryType: vi.fn(),
    proDrawPrefs: { sizeLocked: false },
    studioOptionsBarsHandlers: {
      toggleSizeLock: vi.fn(),
      toggleCanvasFlip: vi.fn(),
      openBrushStudio: vi.fn(),
    },
    studioToolBeltContentHandlers: {
      setActualPixelView: vi.fn(),
    },
    ...overrides,
  };
}

describe("StudioDrawingQuickErgonomicsBar", () => {
  it("웹툰 제작 5단계 바로가기(콘티·컷 ~ 마감·출고)가 각각의 세션·패널 핸들러를 호출하고 행 2 퀵 바에는 중복 배치하지 않는다", () => {
    const clarity = createClarityMock({ panel: "pages" });
    const session = createErgonomicsSession();

    const { unmount } = render(
      <DrawingClarityContext.Provider value={clarity}>
        <StudioDrawingQuickErgonomicsBar session={session} />
      </DrawingClarityContext.Provider>,
    );
    expect(document.querySelector(".studio-drawing-stage-pills")).toBeNull();
    unmount();

    render(
      <StudioDrawingWorkflowStagePills
        activePanel={clarity.panel}
        onOpenPanel={clarity.open}
        blocked={false}
        blockedReasonId="blocked-reason"
        drawingLineActive
        onActivatePen={() => session.activatePrimaryCanvasTool("draw", "pen")}
        bg3dOpen={false}
        onToggleBg3d={() => session.studioLeftToolRailHandlers.toggleBg3dEditor()}
        exportMenuOpen={false}
        onOpenExportMenu={() => session.setExportMenuOpen(true)}
      />,
    );

    const storyboardBtn = screen.getByRole("button", { name: "콘티·컷" });
    expect(storyboardBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(storyboardBtn);
    expect(clarity.open).toHaveBeenCalledWith("pages", storyboardBtn);

    const stage3dBtn = screen.getByRole("button", { name: "3D 배경" });
    fireEvent.click(stage3dBtn);
    expect(session.studioLeftToolRailHandlers.toggleBg3dEditor).toHaveBeenCalledTimes(1);

    const inkBtn = screen.getByRole("button", { name: "선화·펜터치" });
    expect(inkBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(inkBtn);
    expect(session.activatePrimaryCanvasTool).toHaveBeenCalledWith("draw", "pen");

    const brushesBtn = screen.getByRole("button", { name: "채색·톤" });
    fireEvent.click(brushesBtn);
    expect(clarity.open).toHaveBeenCalledWith("brush", brushesBtn);

    const publishBtn = screen.getByRole("button", { name: "마감·출고" });
    fireEvent.click(publishBtn);
    expect(session.setExportMenuOpen).toHaveBeenCalledWith(true);
  });
  it("브러시 두께 - / px / + 스테퍼가 단계적 증감을 수행하고 두께 표시 클릭 시 브러시 패널을 연다", () => {
    const clarity = createClarityMock();

    function StepperHarness() {
      const [width, setWidth] = useState(8);
      const session = createErgonomicsSession({
        strokeWidth: width,
        setStrokeWidth: setWidth,
      });
      return (
        <DrawingClarityContext.Provider value={clarity}>
          <StudioDrawingQuickErgonomicsBar session={session} />
        </DrawingClarityContext.Provider>
      );
    }

    render(<StepperHarness />);

    expect(screen.getByText("두께 8px")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "브러시 크기 키우기" }));
    expect(screen.getByText("두께 10px")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "브러시 크기 키우기" }));
    expect(screen.getByText("두께 13px")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "브러시 크기 줄이기" }));
    expect(screen.getByText("두께 10px")).toBeTruthy();

    const readoutBtn = screen.getByRole("button", { name: /현재 브러시 두께 10px/ });
    fireEvent.click(readoutBtn);
    expect(clarity.open).toHaveBeenCalledWith("brush", readoutBtn);
  });
  it("픽셀 펜에서 스테퍼와 휠은 64px를 넘지 않고 실제 굵기를 알린다", () => {
    function PixelStepperHarness() {
      const [width, setWidth] = useState(63);
      return <StudioDrawingQuickErgonomicsBar session={createErgonomicsSession({ drawMode: "pixel", strokeWidth: width, setStrokeWidth: setWidth })} />;
    }
    render(<PixelStepperHarness />);
    const stepper = screen.getByRole("group", { name: "브러시 두께 빠른 조절" });
    fireEvent.wheel(stepper, { deltaY: -120, shiftKey: true });
    const increase = screen.getByRole<HTMLButtonElement>("button", { name: "브러시 크기 키우기" });
    expect(increase.disabled).toBe(true);
    expect(screen.getByRole("button", { name: /현재 도구 픽셀 펜, 64px/ })).toBeTruthy();
    expect(document.getElementById(increase.getAttribute("aria-describedby") ?? "")?.textContent).toContain("64px");
    fireEvent.wheel(stepper, { deltaY: -120, shiftKey: true });
    expect(screen.getByRole("button", { name: /현재 브러시 두께 64px/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "브러시 크기 줄이기" }));
    expect(screen.getByRole("button", { name: /현재 브러시 두께 58px/ })).toBeTruthy();
  });
  it("손떨림 보정 1클릭 버튼이 0 -> 1 -> 2 -> 3 -> 0 단계로 순환한다", () => {
    function StabilizerHarness() {
      const [stabilizer, setStabilizer] = useState(0);
      const session = createErgonomicsSession({
        stabilizer,
        setStabilizer,
      });
      return <StudioDrawingQuickErgonomicsBar session={session} />;
    }

    render(<StabilizerHarness />);

    const offBtn = screen.getByRole("button", { name: "보정 끔" });
    expect(offBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(offBtn);

    const lowBtn = screen.getByRole("button", { name: "보정 약함" });
    expect(lowBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(lowBtn);

    const stdBtn = screen.getByRole("button", { name: "보정 표준" });
    expect(stdBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(stdBtn);

    const highBtn = screen.getByRole("button", { name: "보정 강함" });
    expect(highBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(highBtn);

    expect(screen.getByRole("button", { name: "보정 끔" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("크기 고정, 좌우 반전, 대칭 순환, 브러시 랩(아이콘 포함), 모바일 폭 가이드(690·720px), 100% 배율 복귀가 정확히 동작한다", () => {
    const toggleSizeLock = vi.fn();
    const toggleCanvasFlip = vi.fn();
    const openBrushStudio = vi.fn();
    const setActualPixelView = vi.fn();
    const changeSymmetry = vi.fn();

    function ControlsHarness() {
      const [flipH, setFlipH] = useState(false);
      const [symmetry, setSymmetry] = useState<StudioDrawingErgonomicsSymmetryType>("none");
      const [guides, setGuides] = useState(false);
      const session = createErgonomicsSession({
        canvasFlipH: flipH,
        symmetryType: symmetry,
        changeStudioSymmetryType: (next) => {
          changeSymmetry(next);
          setSymmetry(next);
        },
        showWebtoonGuides: guides,
        setShowWebtoonGuides: setGuides,
        effScale: 1.5,
        proDrawPrefs: { sizeLocked: true },
        studioOptionsBarsHandlers: {
          toggleSizeLock,
          toggleCanvasFlip: () => {
            toggleCanvasFlip();
            setFlipH((prev) => !prev);
          },
          openBrushStudio,
        },
        studioToolBeltContentHandlers: {
          setActualPixelView,
        },
      });
      return <StudioDrawingQuickErgonomicsBar session={session} />;
    }

    render(<ControlsHarness />);

    // 100% 실제 픽셀 배율 복귀는 행 2에 바로 노출
    const zoomBtn = screen.getByRole("button", { name: /캔버스 배율 150%/ });
    expect(zoomBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(zoomBtn);
    expect(setActualPixelView).toHaveBeenCalledTimes(1);

    // 저빈도 보조 도구는 전체 밀도에서도 기본 접힘(`옵션 · N개 켜짐`) 팝오버 안에 정리된다
    fireEvent.click(screen.getByRole("button", { name: /^옵션 · / }));

    // 크기 고정
    const sizeLockBtn = screen.getByRole("button", { name: "크기 고정" });
    expect(sizeLockBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(sizeLockBtn);
    expect(toggleSizeLock).toHaveBeenCalledTimes(1);

    // 좌우 반전
    const flipBtn = screen.getByRole("button", { name: "좌우 반전" });
    expect(flipBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(flipBtn);
    expect(toggleCanvasFlip).toHaveBeenCalledTimes(1);
    expect(flipBtn.getAttribute("aria-pressed")).toBe("true");

    // 간격 복제 모드까지 켠 뒤 한 번 더 눌러야 대칭이 꺼진다.
    const symmetryBtn = screen.getByRole("button", { name: "대칭" });
    expect(symmetryBtn.getAttribute("aria-pressed")).toBe("false");
    for (const mode of ["vertical", "horizontal", "radial", "kaleidoscope", "silk", "interval"] as const) {
      fireEvent.click(symmetryBtn);
      expect(changeSymmetry).toHaveBeenLastCalledWith(mode);
      expect(symmetryBtn.getAttribute("aria-pressed")).toBe("true");
    }
    fireEvent.click(symmetryBtn);
    expect(changeSymmetry).toHaveBeenLastCalledWith("none");
    expect(symmetryBtn.getAttribute("aria-pressed")).toBe("false");

    // 브러시 랩: 작은 조작이라 그림(webp) 대신 선 아이콘(aria-hidden svg)만 쓴다.
    const brushLabBtn = screen.getByRole("button", { name: "브러시 랩" });
    expect(brushLabBtn.querySelector("img")).toBeNull();
    expect(brushLabBtn.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(brushLabBtn.hasAttribute("title")).toBe(false);
    fireEvent.click(brushLabBtn);
    expect(openBrushStudio).toHaveBeenCalledWith(brushLabBtn);

    // 모바일 폭 가이드 (690·720px 안내는 툴팁 설명 한 줄, title 속성 없음)
    const guideBtn = screen.getByRole("button", { name: "모바일 폭 가이드" });
    expect(guideBtn.getAttribute("data-tooltip-description")).toContain("690·720px");
    expect(guideBtn.hasAttribute("title")).toBe(false);
    expect(guideBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(guideBtn);
    expect(guideBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("setActualPixelView 핸들러가 없는 최소 세션에서도 setZoom(1)로 100% 배율 복귀하며 영문 로케일을 지원한다", () => {
    useI18n.setState({ lang: "en" });
    const setZoom = vi.fn();
    const session = createErgonomicsSession({
      effScale: 2,
      setZoom,
      studioToolBeltContentHandlers: undefined,
    });

    render(<StudioDrawingQuickErgonomicsBar session={session} />);

    const zoomBtn = screen.getByRole("button", { name: /Canvas zoom 200%/ });
    fireEvent.click(zoomBtn);
    expect(setZoom).toHaveBeenCalledWith(1);

    fireEvent.click(screen.getByRole("button", { name: /^Options · / }));
    expect(screen.getByRole("button", { name: "Flip view" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Symmetry" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Brush Lab" })).toBeTruthy();
  });

  it("방사형 퀵 휠은 Q로만 열리고, 빠른 액세스 단축키 Shift+Q나 이미 처리된 Q에는 열리지 않는다", () => {
    render(<StudioDrawingQuickErgonomicsBar session={createErgonomicsSession()} />);
    fireEvent.click(screen.getByRole("button", { name: /^옵션 · / }));
    const wheelTrigger = screen.getByRole("button", { name: "퀵 휠" });
    expect(wheelTrigger.getAttribute("aria-keyshortcuts")).toBe("Q");
    expect(wheelTrigger.getAttribute("aria-pressed")).toBe("false");

    // Shift+Q는 빠른 액세스 팔레트 몫이다. 휠까지 열리면 휠 배경이 화면을 덮어 빠른 액세스를 누를 수 없다.
    const shiftQ = new KeyboardEvent("keydown", { key: "Q", code: "KeyQ", shiftKey: true, bubbles: true, cancelable: true });
    window.dispatchEvent(shiftQ);
    expect(shiftQ.defaultPrevented).toBe(false);
    expect(wheelTrigger.getAttribute("aria-pressed")).toBe("false");

    // 앞선 처리기(퀵 마스크 등)가 이미 쓴 Q도 넘긴다. body에서 먼저 처리하고 window까지 올라오게 한다.
    const claim = (event: Event) => event.preventDefault();
    document.body.addEventListener("keydown", claim);
    const claimedQ = new KeyboardEvent("keydown", { key: "q", code: "KeyQ", bubbles: true, cancelable: true });
    document.body.dispatchEvent(claimedQ);
    document.body.removeEventListener("keydown", claim);
    expect(claimedQ.defaultPrevented).toBe(true);
    expect(wheelTrigger.getAttribute("aria-pressed")).toBe("false");

    fireEvent.keyDown(window, { key: "q", code: "KeyQ" });
    expect(wheelTrigger.getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(window, { key: "q", code: "KeyQ" });
    expect(wheelTrigger.getAttribute("aria-pressed")).toBe("false");
  });

  it("간단한 그리기에서 붓과 주 색을 확인하고, 기기 색상 선택기로 색을 바꾼다", () => {
    const toggleCatalog = vi.fn();
    const setColor = vi.fn();
    const activatePrimaryCanvasTool = vi.fn();
    const session = createErgonomicsSession({
      tool: "select" as StudioDrawingErgonomicsSession["tool"],
      drawMode: "pen",
      activeCatalogBrush: { id: "gpen", name: "G펜" },
      brushOpacity: 0.85,
      color: "#1e293b",
      appSettings: { shortcuts: { "brush-smaller": "", "brush-larger": "Alt+J" } },
      setColor,
      activatePrimaryCanvasTool,
      studioBrushCatalogHandlers: { toggle: toggleCatalog },
    });

    const { rerender } = render(<StudioDrawingQuickErgonomicsBar session={session} />);
    const toolbar = screen.getByRole("toolbar", { name: /그리기 옵션/ });
    expect(toolbar.getAttribute("data-studio-draw-options")).toBe("true");
    expect(toolbar.getAttribute("data-studio-active-draw-mode")).toBe("inactive");

    const brushPill = screen.getByRole("button", { name: /현재 도구 G펜, 8px, 불투명도 85%, 브러시 선택 열기/ });
    expect(brushPill.getAttribute("data-studio-brush-active-pill")).toBe("true");
    expect(toolbar.querySelector("button")).toBe(brushPill);
    const readout = screen.getByRole("button", { name: "현재 브러시 두께 8px" });
    expect(readout.textContent).toBe("두께 8px");
    expect(screen.queryByRole("button", { name: "콘티·컷" })).toBeNull();
    fireEvent.click(brushPill);
    expect(activatePrimaryCanvasTool).toHaveBeenCalledWith("draw", "pen");
    expect(toggleCatalog).toHaveBeenCalledWith("desktop-dock", brushPill);

    const increase = screen.getByRole("button", { name: "브러시 크기 키우기" });
    expect(increase.getAttribute("aria-keyshortcuts")).toBe("Alt+J");
    // 툴팁은 이름 + 키캡(title 속성 없이). 낭독은 aria-keyshortcuts가 맡는다.
    expect(increase.getAttribute("data-tooltip")).toBe("브러시 크기 키우기");
    expect(increase.getAttribute("data-tooltip-shortcut")).toBe("Alt+J");
    expect(increase.hasAttribute("title")).toBe(false);
    expect(screen.getByRole("button", { name: "브러시 크기 줄이기" }).hasAttribute("aria-keyshortcuts")).toBe(false);
    const colorPicker = screen.getByLabelText<HTMLInputElement>("주 색 선택");
    expect(colorPicker.type).toBe("color");
    expect(colorPicker.tabIndex).toBe(0);
    expect(colorPicker.dataset.tooltip).toBe("주 색 #1E293B");
    expect(colorPicker.value).toBe("#1e293b");
    fireEvent.change(colorPicker, { target: { value: "#e11d48" } });
    expect(setColor).toHaveBeenCalledExactlyOnceWith("#e11d48");

    rerender(<StudioDrawingQuickErgonomicsBar session={{ ...session, tool: "draw", drawMode: "eraser" }} />);
    expect(toolbar.getAttribute("data-studio-active-draw-mode")).toBe("eraser");
  });
  it("펜이면 색 칸 바로 옆에서 투명색으로 칠하기를 켜고 끄며, 켜져 있는 동안 색 칸을 바둑판으로 보인다", () => {
    const session = createErgonomicsSession({
      color: "#1e293b", setColor: vi.fn(), appSettings: { shortcuts: { "toggle-transparent-color": "Alt+K" } },
    });
    const view = render(<StudioDrawingQuickErgonomicsBar session={session} />);
    const button = screen.getByRole("button", { name: "투명색으로 칠하기" });
    const chip = document.querySelector<HTMLElement>('[data-studio-color-swatch-ring="true"]');
    const checkered = () => chip?.querySelector("[data-studio-transparent-color-chip]") ?? null;
    expect(chip?.nextElementSibling).toBe(button);
    expect([button.getAttribute("aria-pressed"), checkered()]).toEqual(["false", null]);
    expect(button.getAttribute("aria-keyshortcuts")).toBe("Alt+K");
    expect(button.getAttribute("data-tooltip-shortcut")).toBe("Alt+K");

    fireEvent.click(button);
    expect(isStudioTransparentColorActive()).toBe(true);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(checkered()).not.toBeNull();
    fireEvent.click(button);
    expect(isStudioTransparentColorActive()).toBe(false);
    expect(checkered()).toBeNull();

    view.rerender(<StudioDrawingQuickErgonomicsBar session={{ ...session, pageEditLocked: true }} />);
    const locked = screen.getByRole<HTMLButtonElement>("button", { name: "투명색으로 칠하기" });
    expect(locked.disabled).toBe(true);
    expect(document.getElementById(locked.getAttribute("aria-describedby") ?? "")?.textContent)
      .toBe(locked.getAttribute("data-studio-disabled-reason"));
    for (const drawMode of ["eraser", "shape", "pixel"] as const) {
      view.rerender(<StudioDrawingQuickErgonomicsBar session={{ ...session, drawMode, strokeWidth: 64 }} />);
      if (drawMode === "pixel") {
        expect(screen.getByRole("button", { name: /현재 도구 픽셀 펜, 64px/ })).toBeTruthy();
        expect(screen.getByRole<HTMLButtonElement>("button", { name: "브러시 크기 키우기" }).disabled).toBe(true);
      }
      expect(screen.queryByRole("button", { name: "투명색으로 칠하기" })).toBeNull();
    }
    view.rerender(<StudioDrawingQuickErgonomicsBar session={{ ...session, tool: "select" }} />);
    expect(screen.queryByRole("button", { name: "투명색으로 칠하기" })).toBeNull();
  });
  it("필압 단추는 획에 실제로 쓰이는 값을 보여 주고, 고를 때마다 다른 값이 된다", () => {
    const session = createErgonomicsSession();
    const { unmount } = render(<StudioDrawingQuickErgonomicsBar session={session} />);
    expect(document.querySelectorAll("[data-studio-pressure-curve]")).toHaveLength(1);

    const steps = [["필압 표준", "standard"], ["필압 부드러움", "soft"], ["필압 단단함", "firm"]] as const;
    const gammas = steps.map(([name, preset]) => {
      const button = screen.getByRole("button", { name });
      expect(button.getAttribute("data-studio-pressure-curve")).toBe(preset);
      expect(button.getAttribute("aria-pressed")).toBe(String(preset !== "standard"));
      expect(getStudioPressureCurvePreset()).toBe(preset);
      const gamma = getStudioPressureCurveGamma();
      fireEvent.click(button);
      return gamma;
    });
    expect(new Set(gammas).size).toBe(steps.length);
    expect(screen.getByRole("button", { name: "필압 표준" })).toBeTruthy();

    // 다른 화면에 갔다가 돌아오면 막대가 새로 만들어진다. 그때도 실제로 쓰이는 값을 보여 준다.
    fireEvent.click(screen.getByRole("button", { name: "필압 표준" }));
    fireEvent.click(screen.getByRole("button", { name: "필압 부드러움" }));
    unmount();
    render(<StudioDrawingQuickErgonomicsBar session={session} />);
    expect(getStudioPressureCurvePreset()).toBe("firm");
    expect(screen.getByRole("button", { name: "필압 단단함" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("도형 스냅은 지역 값이 아니라 세션의 실제 상태(quickShapeActive)를 보이고 실제 처리기(toggleQuickShape)를 부른다", () => {
    const toggleQuickShape = vi.fn();
    const handlers = { toggleSizeLock: vi.fn(), toggleQuickShape, toggleCanvasFlip: vi.fn(), openBrushStudio: vi.fn() };
    const { rerender } = render(<StudioDrawingQuickErgonomicsBar session={createErgonomicsSession({ quickShapeActive: false, studioOptionsBarsHandlers: handlers })} />);
    fireEvent.click(screen.getByRole("button", { name: /^옵션 · / }));
    const quickShapeBtn = screen.getByRole("button", { name: "도형 스냅" });
    expect(quickShapeBtn.getAttribute("aria-pressed")).toBe("false");
    expect(quickShapeBtn.getAttribute("data-studio-quickmenu-slot-count")).toBe("6");
    fireEvent.click(quickShapeBtn);
    expect(toggleQuickShape).toHaveBeenCalledTimes(1);
    // 처리기만 부르고 표시는 세션 값이 바뀔 때만 바뀐다(가짜 토글 금지).
    expect(quickShapeBtn.getAttribute("aria-pressed")).toBe("false");
    rerender(<StudioDrawingQuickErgonomicsBar session={createErgonomicsSession({ quickShapeActive: true, studioOptionsBarsHandlers: handlers })} />);
    expect(screen.getByRole("button", { name: "도형 스냅" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("비활성화된 두께·배율·편집 잠금 컨트롤이 모두 명시적 사유(툴팁·aria-describedby)를 제공한다", () => {
    const session = createErgonomicsSession({
      activeSurfaceReviewLocked: true,
      strokeWidth: 1,
      zoomLocked: true,
    });
    render(<StudioDrawingQuickErgonomicsBar session={session} />);
    const shrink = screen.getByRole("button", { name: "브러시 크기 줄이기" });
    const zoom = screen.getByRole("button", { name: /캔버스 배율/ });
    for (const button of [shrink, zoom]) {
      expect(button.matches(":disabled")).toBe(true);
      expect(button.getAttribute("data-studio-disabled-reason")).toBeTruthy();
      // 이유는 툴팁(data-studio-disabled-reason이 설명 자리)과 aria-describedby로 닿는다. title 속성은 쓰지 않는다.
      expect(button.getAttribute("data-tooltip")).toBeTruthy();
      expect(button.hasAttribute("title")).toBe(false);
      const descId = button.getAttribute("aria-describedby");
      expect(descId).toBeTruthy();
      expect(document.getElementById(descId!)?.textContent?.trim()).toBeTruthy();
    }
  });

  it("퀵 바 전역 줄바꿈 억제(data-own-control-size·단일 행 브러시명)와 우상단 HUD 비겹침 CSS 계약을 유지한다", () => {
    const session = createErgonomicsSession({
      activeCatalogBrush: { id: "smooth-pen", name: "매끈한 펜" },
      stabilizer: 3,
      effScale: 1.93,
    });
    render(<StudioDrawingQuickErgonomicsBar session={session} />);

    const toolbar = screen.getByRole("toolbar", { name: /그리기 옵션/ });
    expect(toolbar.getAttribute("data-own-control-size")).toBe("true");

    const brushPill = toolbar.querySelector<HTMLButtonElement>('[data-studio-brush-active-pill="true"]');
    expect(brushPill).toBeTruthy();
    const brushName = brushPill?.querySelector<HTMLSpanElement>(".studio-drawing-brush-name");
    expect(brushName?.textContent).toBe("매끈한 펜");

    const clarityCss = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/creator/studio-cuttoon-editor/StudioDrawingClarity.css"),
      "utf8",
    );
    expect(clarityCss).toContain("#studio-app-shell .studio-drawing-clarity-context-row :is(");
    expect(clarityCss).toContain("flex-shrink:0;white-space:nowrap;overflow-wrap:normal");
    expect(clarityCss).toContain("min-width:max-content;white-space:nowrap;overflow-wrap:normal");
    expect(clarityCss).toContain(".studio-drawing-brush-name{");
    expect(clarityCss).toContain("overflow:hidden;text-overflow:ellipsis;white-space:nowrap");
    expect(clarityCss).toContain(
      "#studio-app-shell[data-studio-drawing-clarity=true]:not([data-studio-drawing-clarity-mobile=true]) [data-studio-floating-controls]{",
    );
    expect(clarityCss).toContain("top:3.75rem;");
    expect(clarityCss).toContain("[data-studio-draft-save-placement=floating]{");
  });

  it("엔진 상태 단축키 배지(E 엔진 상태 열림)는 상단 옵션 바 DOM 밖(document.body)으로 포털돼 툴바를 가리지 않는다", async () => {
    const session = createErgonomicsSession();
    render(<StudioDrawingQuickErgonomicsBar session={session} />);

    const toolbar = screen.getByRole("toolbar", { name: /그리기 옵션/ });
    fireEvent.click(screen.getByRole("button", { name: /^옵션 · / }));
    const popover = screen.getByRole("group", { name: "그리기 옵션" });
    const engineButton = popover.querySelector<HTMLButtonElement>('[data-studio-supergap-hub-trigger="true"]');
    expect(engineButton).toBeTruthy();

    fireEvent.click(engineButton!);

    const shortcutHud = await waitFor(() => {
      const node = document.querySelector('[data-studio-shortcut-hud="true"]');
      expect(node).toBeTruthy();
      return node!;
    });
    expect(shortcutHud.textContent).toContain("엔진 상태");
    const fixedHud = shortcutHud.closest('[data-studio-visual-shortcut-hud-layer="true"]');
    expect(fixedHud).toBeTruthy();
    expect(toolbar.contains(fixedHud)).toBe(false);
    expect(document.body.contains(fixedHud)).toBe(true);
  });

  it("지우개 모드에서 이전 펜 이름(매끈한 펜)이 남아 있어도 상단 옵션 바는 지우개 이름(일반 지우개)을 표시한다", () => {
    const session = createErgonomicsSession({
      tool: "draw",
      drawMode: "eraser",
      brush: "pen",
      activeCatalogBrush: { id: "pen", name: "매끈한 펜" },
      strokeWidth: 20,
      brushOpacity: 1,
    });
    render(<StudioDrawingQuickErgonomicsBar session={session} />);

    const pill = screen.getByRole("button", {
      name: "현재 도구 일반 지우개, 20px, 지우기 강도 100%, 지우개 선택 열기",
    });
    expect(pill.textContent).toContain("일반 지우개");
    expect(pill.textContent).not.toContain("매끈한 펜");
    expect(pill.querySelector("[data-studio-tool-art]")?.getAttribute("data-studio-tool-art")).toBe("eraser");
  });

  it("펜 모드의 브러시 알약 그림은 붓이 아니라 펜 글리프다", () => {
    const { container } = render(<StudioDrawingQuickErgonomicsBar session={createErgonomicsSession({ tool: "draw", drawMode: "pen" })} />);
    const art = container.querySelector(".studio-brush-picker-art");
    expect(art?.getAttribute("data-studio-tool-art")).toBe("pen");
  });

  it("전체(full) 밀도에서도 행 2에는 핵심 컨트롤만 노출하고 저빈도 보조 도구는 옵션 팝오버에 접어 두며 hidePreviewToggle을 존중한다", () => {
    const view = render(
      <StudioDrawingQuickErgonomicsBar
        session={createErgonomicsSession({ uiDensityMode: "full", setColor: vi.fn() })}
        hidePreviewToggle
      />,
    );
    expect(screen.getByRole("button", { name: /^현재 도구 / })).toBeTruthy();
    expect(screen.getByRole("button", { name: "보정 끔" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "필압 표준" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^옵션 · / }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "미리보기·조명" })).toBeNull();
    for (const folded of [/도형 스냅/, /크기 고정/, /좌우 반전/, /원근 스냅/, /브러시 랩/, /모바일 폭 가이드/, /퀵 휠/, /미니 독/, /8방향 다이얼/, /엔진 상태/]) {
      expect(screen.queryByRole("button", { name: folded }), String(folded)).toBeNull();
    }

    fireEvent.click(screen.getByRole("button", { name: /^옵션 · / }));
    const popover = screen.getByRole("group", { name: "그리기 옵션" });
    expect(within(popover).getByRole("button", { name: "도형 스냅" })).toBeTruthy();
    expect(within(popover).getByRole("button", { name: "퀵 휠" })).toBeTruthy();
    expect(within(popover).getByRole("button", { name: /8방향 다이얼/ })).toBeTruthy();
    expect(within(popover).getByRole("button", { name: "미니 독" })).toBeTruthy();
    view.unmount();

    render(
      <StudioDrawingInputHudStrip
        activeAuxCount={0}
        auxCollapsed
        onToggleAuxCollapsed={vi.fn()}
        zenFocus={false}
        zenShortcut="`"
        onToggleZenFocus={vi.fn()}
        handedness="right"
        onToggleHandedness={vi.fn()}
        tool="draw"
        blocked={false}
      />,
    );
    expect(screen.getByRole("button", { name: "미리보기·조명" })).toBeTruthy();
  });

  describe("간단히 밀도 — 옵션 줄은 손에 든 도구 것만", () => {
    it("펜: 브러시·색·`옵션 · N개 켜짐`·배율만 남기고 보조 토글·두께 스테퍼·5단계·보기 도우미는 줄에서 뺀다", () => {
      render(<StudioDrawingQuickErgonomicsBar session={createErgonomicsSession({ uiDensityMode: "simple", setColor: vi.fn(), color: "#111111", stabilizer: 2 })} />);
      const bar = document.querySelector<HTMLElement>("[data-studio-quick-ergonomics='true']")!;
      expect(bar.dataset.studioContextAux).toBe("popover");
      expect(bar.dataset.studioActiveDrawMode).toBe("pen");
      expect(screen.getByRole("button", { name: /^현재 도구 / })).toBeTruthy();
      expect(screen.getByLabelText("주 색 선택")).toBeTruthy();
      const options = screen.getByRole("button", { name: /^옵션 · \d+개 켜짐 · 보조 도구 펼치기/ });
      expect(options.textContent).toContain("옵션 ·");
      expect(screen.getByRole("button", { name: /^배율 150% · 캔버스 배율 150%/ })).toBeTruthy();
      for (const gone of [/브러시 크기 줄이기/, /손떨림 보정/, /도형 스냅/, /콘티·컷/, /퀵 휠/, /캔버스만 보기/, /미리보기·조명/, /오른손잡이/, /미니 독/]) {
        expect(screen.queryByRole("button", { name: gone }), String(gone)).toBeNull();
      }
    });

    it("`옵션`을 누르면 같은 토글이 팝오버로 뜨고 Esc로 닫으며 초점을 돌려준다", () => {
      const toggleQuickShape = vi.fn();
      const session = createErgonomicsSession({ uiDensityMode: "simple", quickShapeActive: true, studioOptionsBarsHandlers: { toggleSizeLock: vi.fn(), toggleQuickShape, toggleCanvasFlip: vi.fn(), openBrushStudio: vi.fn() } });
      render(<StudioDrawingQuickErgonomicsBar session={session} />);
      const options = screen.getByRole("button", { name: /^옵션 · / });
      expect(options.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(options);
      const popover = screen.getByRole("group", { name: "그리기 옵션" });
      expect(options.getAttribute("aria-expanded")).toBe("true");
      expect(options.getAttribute("aria-controls")).toBe(popover.id);
      fireEvent.click(screen.getByRole("button", { name: /도형 스냅/ }));
      expect(toggleQuickShape).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole("button", { name: /크기 고정/ }));
      expect(session.studioOptionsBarsHandlers?.toggleSizeLock).toHaveBeenCalledTimes(1);
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("group", { name: "그리기 옵션" })).toBeNull();
      expect(document.activeElement).toBe(options);
    });

    it("선택 도구: 그리기 옵션이 없으니 브러시·색·옵션을 보이지 않고 배율만 남긴다", () => {
      render(<StudioDrawingQuickErgonomicsBar session={createErgonomicsSession({ uiDensityMode: "simple", tool: "select", setColor: vi.fn() })} />);
      expect(document.querySelector("[data-studio-quick-ergonomics='true']")?.getAttribute("data-studio-active-draw-mode")).toBe("inactive");
      expect(screen.queryByRole("button", { name: /^현재 도구 / })).toBeNull();
      expect(screen.queryByLabelText("주 색 선택")).toBeNull();
      expect(screen.queryByRole("button", { name: /^옵션 · / })).toBeNull();
      expect(screen.getByRole("button", { name: /^배율 150%/ })).toBeTruthy();
    });

    it("채우기(선택 도구 위 채우기 모드): 색을 쓰니 색 칩만 보이고 브러시·옵션은 없다", () => {
      render(<StudioDrawingQuickErgonomicsBar session={createErgonomicsSession({ uiDensityMode: "simple", tool: "select", advancedFillArmed: true, setColor: vi.fn() })} />);
      expect(screen.getByLabelText("주 색 선택")).toBeTruthy();
      expect(screen.queryByRole("button", { name: /^현재 도구 / })).toBeNull();
      expect(screen.queryByRole("button", { name: /^옵션 · / })).toBeNull();
    });

    it("`배율 ⌄` 메뉴가 원고 전체 보기·100%·확대·축소를 부른다", () => {
      const zoomToFit = vi.fn();
      const session = createErgonomicsSession({ uiDensityMode: "simple", studioMenubarContentHandlers: { zoomToFit } });
      render(<StudioDrawingQuickErgonomicsBar session={session} />);
      const open = () => fireEvent.click(screen.getByRole("button", { name: /^배율 150%/ }));
      open();
      fireEvent.click(screen.getByRole("button", { name: /원고 전체 보기/ }));
      expect(zoomToFit).toHaveBeenCalledTimes(1);
      open();
      fireEvent.click(screen.getByRole("button", { name: /실제 크기 100%/ }));
      expect(session.studioToolBeltContentHandlers?.setActualPixelView).toHaveBeenCalledTimes(1);
      open();
      fireEvent.click(screen.getByRole("button", { name: "확대" }));
      open();
      fireEvent.click(screen.getByRole("button", { name: "축소" }));
      const updates = vi.mocked(session.setZoom).mock.calls.map(([action]) => (typeof action === "function" ? action(1) : action));
      expect(updates).toEqual([1.25, 0.8]);
    });

    it("줄에서 뺀 토글을 검색 실행용 처리기로 올려 보내고, 잠금 중에는 그대로 막는다", () => {
      const onOptionActions = vi.fn();
      const session = createErgonomicsSession({ uiDensityMode: "simple", stabilizer: 1 });
      const view = render(<StudioDrawingQuickErgonomicsBar session={session} onOptionActions={onOptionActions} />);
      const actions = onOptionActions.mock.calls.at(-1)?.[0];
      expect(actions.blocked).toBe(false);
      expect(actions.run("stabilizer")).toBe(true);
      expect(session.setStabilizer).toHaveBeenCalledTimes(1);
      expect(actions.run("size-lock")).toBe(true);
      expect(session.studioOptionsBarsHandlers?.toggleSizeLock).toHaveBeenCalledTimes(1);
      expect(actions.run("symmetry")).toBe(true);
      expect(session.changeStudioSymmetryType).toHaveBeenCalledTimes(1);
      view.rerender(<StudioDrawingQuickErgonomicsBar session={{ ...session, activeSurfaceReviewLocked: true }} onOptionActions={onOptionActions} />);
      expect(onOptionActions.mock.calls.at(-1)?.[0].blocked).toBe(true);
      view.unmount();
      expect(onOptionActions.mock.calls.at(-1)?.[0]).toBeNull();
    });

    it("`옵션` 팝오버는 손에 든 도구의 줄을 위에, 재질·광원은 '재질' 접힘 하나에 같은 두 칸 줄로 모은다", () => {
      const session = createErgonomicsSession({ uiDensityMode: "simple", symmetryType: "none" });
      const view = render(<StudioDrawingQuickErgonomicsBar session={session} />);
      fireEvent.click(screen.getByRole("button", { name: /^옵션 · / }));
      const popover = screen.getByRole("group", { name: "그리기 옵션" });
      const fold = popover.querySelector<HTMLDetailsElement>("details[data-studio-option-material]");
      expect(fold?.open).toBe(false);
      expect(fold?.querySelector("summary")?.textContent).toContain("재질");
      const order = () => [...popover.querySelectorAll("[data-studio-option-segments]")].map((row) => row.getAttribute("data-studio-option-segments"));
      expect(order()).toEqual(["stabilizer", "pressure", "symmetry", "foley", "nib-vfx", "tactile", "light-angle", "metallic-pigment"]);
      for (const id of ["tactile", "light-angle", "metallic-pigment"]) {
        expect(fold?.querySelector(`[data-studio-option-segments="${id}"]`), id).not.toBeNull();
      }
      // 모든 줄이 같은 이름 | 값 두 칸(머리 칸 + 라디오 줄)이고, 광원·박의 작은 그림은 접근 이름 밖에 둔다.
      for (const row of popover.querySelectorAll("[data-studio-option-segments]")) {
        expect(row.children[0]?.className).toBe("studio-drawing-option-segments-head");
        expect(row.children[1]?.getAttribute("role")).toBe("radiogroup");
      }
      expect(within(popover).getByRole("radiogroup", { name: "실물 광원" })).toBeTruthy();
      expect(popover.querySelector('[data-studio-option-segments="metallic-pigment"] .studio-drawing-option-segments-addon')?.getAttribute("aria-hidden")).toBe("true");
      expect(within(popover).getByRole("radio", { name: "만화경" })).toBeTruthy();
      view.unmount();
      // 지우개를 들면 지우개에 쓰는 줄이 위에 남고 필기음·펜촉 효과는 아래로 간다(기능은 그대로).
      render(<StudioDrawingQuickErgonomicsBar session={createErgonomicsSession({ uiDensityMode: "simple", symmetryType: "none", drawMode: "eraser" })} />);
      fireEvent.click(screen.getByRole("button", { name: /^옵션 · / }));
      const eraserPopover = screen.getByRole("group", { name: "그리기 옵션" });
      expect([...eraserPopover.querySelectorAll("[data-studio-option-segments]")].map((row) => row.getAttribute("data-studio-option-segments")))
        .toEqual(["stabilizer", "pressure", "symmetry", "tactile", "light-angle", "metallic-pigment", "foley", "nib-vfx"]);
    });

    it("`옵션` 팝오버의 값 고르기는 누를 때마다 도는 칩 대신 값이 모두 보이는 분절 단추이고 방향키로 고른다", () => {
      const session = createErgonomicsSession({ uiDensityMode: "simple", stabilizer: 1, symmetryType: "none" });
      render(<StudioDrawingQuickErgonomicsBar session={session} />);
      fireEvent.click(screen.getByRole("button", { name: /^옵션 · / }));
      const popover = screen.getByRole("group", { name: "그리기 옵션" });
      const stabilizer = within(popover).getByRole("radiogroup", { name: "손떨림 보정" });
      expect(within(stabilizer).getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["끔", "약함", "표준", "강함"]);
      const checked = within(stabilizer).getByRole("radio", { checked: true });
      expect(checked.textContent).toBe("약함");
      // 고른 칸 하나만 Tab 자리(로빙 tabindex). 오른쪽 방향키로 다음 값을 바로 고른다.
      expect(within(stabilizer).getAllByRole("radio").map((radio) => radio.tabIndex)).toEqual([-1, 0, -1, -1]);
      fireEvent.keyDown(checked, { key: "ArrowRight" });
      expect(session.setStabilizer).toHaveBeenLastCalledWith(2);
      fireEvent.keyDown(checked, { key: "Home" });
      expect(session.setStabilizer).toHaveBeenLastCalledWith(0);
      const symmetry = within(popover).getByRole("radiogroup", { name: "대칭" });
      expect(within(symmetry).getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["끔", "좌우", "상하", "방사", "만화경", "실크"]);
      fireEvent.click(within(symmetry).getByRole("radio", { name: "상하" }));
      expect(session.changeStudioSymmetryType).toHaveBeenLastCalledWith("horizontal");
      for (const name of ["필압", "필기음", "펜촉 효과", "실물 질감"]) {
        expect(within(popover).getByRole("radiogroup", { name }), name).toBeTruthy();
      }
      // 같은 값을 두 번 내보이지 않는다: 도는 칩(대칭·보정·필압·필기음)은 팝오버에 없고, 켬/끔 칩과 엔진 상태는 그대로다.
      expect(within(popover).queryByRole("button", { name: "대칭" })).toBeNull();
      expect(popover.querySelector("[data-studio-foley-preset], [data-studio-pressure-preset], .studio-drawing-stabilizer-slider")).toBeNull();
      expect(within(popover).getByRole("button", { name: "도형 스냅" })).toBeTruthy();
      expect(within(popover).getByRole("button", { name: "엔진 상태" })).toBeTruthy();
    });

    it("잠금 중에는 보정·필압 분절 단추가 비활성이고 이유를 가리킨다", () => {
      render(<StudioDrawingQuickErgonomicsBar session={createErgonomicsSession({ uiDensityMode: "simple", activeSurfaceReviewLocked: true })} />);
      fireEvent.click(screen.getByRole("button", { name: /^옵션 · / }));
      const stabilizer = screen.getByRole("radiogroup", { name: "손떨림 보정" });
      expect(within(stabilizer).getAllByRole("radio").every((radio) => (radio as HTMLButtonElement).disabled)).toBe(true);
      expect(document.getElementById(stabilizer.getAttribute("aria-describedby") ?? "")?.textContent).toContain("검수 잠금");
    });

    it("퀵 휠 새 슬롯(보정·도형 스냅·크기 고정·대칭·웹툰 폭 가이드)이 옵션 줄과 같은 처리기를 부른다", async () => {
      const setShowWebtoonGuides = vi.fn();
      const toggleQuickShape = vi.fn();
      const session = createErgonomicsSession({
        uiDensityMode: "simple",
        setShowWebtoonGuides,
        quickShapeActive: true,
        studioOptionsBarsHandlers: { toggleSizeLock: vi.fn(), toggleQuickShape, toggleCanvasFlip: vi.fn(), openBrushStudio: vi.fn() },
        quickMenuSlots: [
          { index: 0, actionId: "cycle-stabilizer", labelKo: "손떨림 보정 바꾸기" },
          { index: 1, actionId: "toggle-quickshape", labelKo: "도형 스냅" },
          { index: 2, actionId: "toggle-size-lock", labelKo: "크기 고정" },
          { index: 3, actionId: "cycle-symmetry", labelKo: "대칭 바꾸기" },
          { index: 4, actionId: "toggle-webtoon-guides", labelKo: "웹툰 폭 가이드" },
          { index: 5, actionId: "fit-canvas", labelKo: "화면 맞춤" },
        ],
      });
      render(<StudioDrawingQuickErgonomicsBar session={session} />);
      const pick = async (name: string) => {
        fireEvent.keyDown(window, { key: "q" });
        const slot = await screen.findByRole("menuitem", { name });
        // 옵션 줄에서 온 슬롯은 그림 스프라이트 없이 선 아이콘만 쓴다.
        expect(slot.querySelector("img")).toBeNull();
        fireEvent.click(slot);
      };
      await pick("1. 손떨림 보정 바꾸기");
      expect(session.setStabilizer).toHaveBeenCalledTimes(1);
      await pick("2. 도형 스냅");
      expect(toggleQuickShape).toHaveBeenCalledTimes(1);
      await pick("3. 크기 고정");
      expect(session.studioOptionsBarsHandlers?.toggleSizeLock).toHaveBeenCalledTimes(1);
      await pick("4. 대칭 바꾸기");
      expect(session.changeStudioSymmetryType).toHaveBeenLastCalledWith("vertical");
      await pick("5. 웹툰 폭 가이드");
      expect(setShowWebtoonGuides).toHaveBeenCalledTimes(1);
    });

    it("영어 화면에서는 휠 슬롯 이름도 영어다", async () => {
      useI18n.setState({ lang: "en" });
      render(<StudioDrawingQuickErgonomicsBar session={createErgonomicsSession({
        uiDensityMode: "simple",
        quickMenuSlots: [
          { index: 0, actionId: "cycle-symmetry", labelKo: "대칭 바꾸기" },
          { index: 1, actionId: "flip-canvas-h", labelKo: "좌우 반전" },
          { index: 2, actionId: "undo", labelKo: "실행 취소" },
          { index: 3, actionId: "redo", labelKo: "다시 실행" },
          { index: 4, actionId: "eyedropper", labelKo: "스포이드" },
          { index: 5, actionId: "fit-canvas", labelKo: "화면 맞춤" },
        ],
      })} />);
      fireEvent.keyDown(window, { key: "q" });
      expect(await screen.findByRole("menuitem", { name: "1. Change symmetry" })).toBeTruthy();
      expect(screen.getByRole("menuitem", { name: "2. Flip view" })).toBeTruthy();
    });

    it("퀵 휠 '화면 맞춤'은 100%가 아니라 원고 전체 보기로 간다", async () => {
      const zoomToFit = vi.fn(), setActualPixelView = vi.fn();
      render(<StudioDrawingQuickErgonomicsBar session={createErgonomicsSession({
        studioMenubarContentHandlers: { zoomToFit }, studioToolBeltContentHandlers: { setActualPixelView },
      })} />);
      fireEvent.keyDown(window, { key: "q" });
      fireEvent.click(await screen.findByRole("menuitem", { name: "6. 화면 맞춤" }));
      expect(zoomToFit).toHaveBeenCalledOnce();
      expect(setActualPixelView).not.toHaveBeenCalled();
    });

    it("퀵 휠에서 지금 못 하는 칸을 고르면 메뉴에 적힌 이유를 보여 준다", async () => {
      const onSelect = vi.fn();
      const unavailableReason = "클리핑할 레이어 하나를 먼저 선택하세요.";
      render(<StudioDrawingQuickErgonomicsBar session={createErgonomicsSession({
        studioMainMenuGroups: [{ id: "layer", label: "레이어", items: [
          { id: "clipping-mask", commandId: "layer.clipping-mask", label: "클리핑 마스크", icon: Compass, onSelect, disabled: true, unavailableReason },
        ] }],
      })} />);
      fireEvent.keyDown(window, { key: "q" });
      fireEvent.click(await screen.findByRole("menuitem", { name: "4. 클리핑 마스크" }));
      expect((await screen.findByText(unavailableReason)).closest('[role="status"]')?.textContent).toContain("클리핑 마스크");
      expect(onSelect).not.toHaveBeenCalled();
    });
  });
});
