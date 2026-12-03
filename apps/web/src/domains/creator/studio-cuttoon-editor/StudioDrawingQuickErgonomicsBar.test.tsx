// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  DrawingClarityContext,
  type DrawingClarityState,
} from "./StudioDrawingClarityContext";
import {
  StudioDrawingQuickErgonomicsBar,
  type StudioDrawingErgonomicsSession,
  type StudioDrawingErgonomicsSymmetryType,
} from "./StudioDrawingQuickErgonomicsBar";
import { mapPressurePresetToFoleyCurve } from "./studio-drawing-ergonomics-presets";
import {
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
      flipCanvasHorizontal: vi.fn(),
      openBrushStudio: vi.fn(),
    },
    studioToolBeltContentHandlers: {
      setActualPixelView: vi.fn(),
    },
    ...overrides,
  };
}

describe("StudioDrawingQuickErgonomicsBar", () => {
  it("웹툰 제작 5단계 바로가기(① 콘티·컷 ~ ⑤ 마감·출고)가 각각의 세션·패널 핸들러를 호출한다", () => {
    const clarity = createClarityMock({ panel: "pages" });
    const session = createErgonomicsSession();

    render(
      <DrawingClarityContext.Provider value={clarity}>
        <StudioDrawingQuickErgonomicsBar session={session} />
      </DrawingClarityContext.Provider>,
    );

    const storyboardBtn = screen.getByRole("button", { name: "① 콘티·컷" });
    expect(storyboardBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(storyboardBtn);
    expect(clarity.open).toHaveBeenCalledWith("pages", storyboardBtn);

    const stage3dBtn = screen.getByRole("button", { name: "④ 3D 배경" });
    fireEvent.click(stage3dBtn);
    expect(session.studioLeftToolRailHandlers.toggleBg3dEditor).toHaveBeenCalledTimes(1);

    const inkBtn = screen.getByRole("button", { name: "② 선화·펜터치" });
    expect(inkBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(inkBtn);
    expect(session.activatePrimaryCanvasTool).toHaveBeenCalledWith("draw", "pen");

    const brushesBtn = screen.getByRole("button", { name: "③ 채색·톤" });
    fireEvent.click(brushesBtn);
    expect(clarity.open).toHaveBeenCalledWith("brush", brushesBtn);

    const publishBtn = screen.getByRole("button", { name: "⑤ 마감·출고" });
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

    const offBtn = screen.getByRole("button", { name: "보정 꺼짐" });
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

    expect(screen.getByRole("button", { name: "보정 꺼짐" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("크기 고정, 좌우 반전, 대칭 순환, 브러시 랩(아이콘 포함), 모바일 폭 가이드(690·720px), 100% 배율 복귀가 정확히 동작한다", () => {
    const toggleSizeLock = vi.fn();
    const flipCanvasHorizontal = vi.fn();
    const openBrushStudio = vi.fn();
    const setActualPixelView = vi.fn();

    function ControlsHarness() {
      const [flipH, setFlipH] = useState(false);
      const [symmetry, setSymmetry] = useState<StudioDrawingErgonomicsSymmetryType>("none");
      const [guides, setGuides] = useState(false);
      const session = createErgonomicsSession({
        canvasFlipH: flipH,
        symmetryType: symmetry,
        changeStudioSymmetryType: (next) => setSymmetry(next),
        showWebtoonGuides: guides,
        setShowWebtoonGuides: setGuides,
        effScale: 1.5,
        proDrawPrefs: { sizeLocked: true },
        studioOptionsBarsHandlers: {
          toggleSizeLock,
          flipCanvasHorizontal: () => {
            flipCanvasHorizontal();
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

    // 크기 고정
    const sizeLockBtn = screen.getByRole("button", { name: "크기 고정" });
    expect(sizeLockBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(sizeLockBtn);
    expect(toggleSizeLock).toHaveBeenCalledTimes(1);

    // 좌우 반전
    const flipBtn = screen.getByRole("button", { name: "좌우 반전" });
    expect(flipBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(flipBtn);
    expect(flipCanvasHorizontal).toHaveBeenCalledTimes(1);
    expect(flipBtn.getAttribute("aria-pressed")).toBe("true");

    // 대칭 순환: none -> vertical -> horizontal -> radial -> kaleidoscope -> silk -> none
    const symmetryBtn = screen.getByRole("button", { name: "대칭" });
    expect(symmetryBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(symmetryBtn);
    expect(symmetryBtn.getAttribute("aria-pressed")).toBe("true");
    // 나머지 5단계를 더 클릭하면 다시 none으로 복귀
    for (let i = 0; i < 5; i += 1) {
      fireEvent.click(symmetryBtn);
    }
    expect(symmetryBtn.getAttribute("aria-pressed")).toBe("false");

    // 브러시 랩 (펜·잉크 아이콘 18x18 aria-hidden 포함)
    const brushLabBtn = screen.getByRole("button", { name: "브러시 랩" });
    const brushIcon = brushLabBtn.querySelector("img");
    expect(brushIcon?.getAttribute("src")).toBe(
      "/brand/luminous-atelier-20261114/icon-studio-pen-ink.webp",
    );
    expect(brushIcon?.getAttribute("width")).toBe("18");
    expect(brushIcon?.getAttribute("height")).toBe("18");
    expect(brushIcon?.getAttribute("aria-hidden")).toBe("true");
    fireEvent.click(brushLabBtn);
    expect(openBrushStudio).toHaveBeenCalledWith(brushLabBtn);

    // 모바일 폭 가이드 (690·720px title 안내)
    const guideBtn = screen.getByRole("button", { name: "모바일 폭 가이드" });
    expect(guideBtn.getAttribute("title")).toContain("690·720px");
    expect(guideBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(guideBtn);
    expect(guideBtn.getAttribute("aria-pressed")).toBe("true");

    // 100% 실제 픽셀 배율 복귀
    const zoomBtn = screen.getByRole("button", { name: /캔버스 배율 150%/ });
    expect(zoomBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(zoomBtn);
    expect(setActualPixelView).toHaveBeenCalledTimes(1);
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

    expect(screen.getByRole("button", { name: "Flip view" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Symmetry" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Brush Lab" })).toBeTruthy();

    const zoomBtn = screen.getByRole("button", { name: /Canvas zoom 200%/ });
    fireEvent.click(zoomBtn);
    expect(setZoom).toHaveBeenCalledWith(1);
  });

  it("방사형 퀵 휠은 Q로만 열리고, 빠른 액세스 단축키 Shift+Q나 이미 처리된 Q에는 열리지 않는다", () => {
    render(<StudioDrawingQuickErgonomicsBar session={createErgonomicsSession()} />);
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

  it("간단한 그리기 모드에서도 그리기 옵션 계약(draw-options·활성 브러시 알약·주 색 선택)을 노출해 첫 획 준비와 카탈로그 전환을 지원한다", () => {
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
    const firstStage = screen.getByRole("button", { name: "① 콘티·컷" });
    expect(readout.compareDocumentPosition(firstStage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(brushPill);
    expect(activatePrimaryCanvasTool).toHaveBeenCalledWith("draw", "pen");
    expect(toggleCatalog).toHaveBeenCalledWith("desktop-dock", brushPill);

    const increase = screen.getByRole("button", { name: "브러시 크기 키우기" });
    expect(increase.getAttribute("aria-keyshortcuts")).toBe("Alt+J");
    expect(increase.title).toBe("브러시 크기 키우기 · Alt+J");
    expect(screen.getByRole("button", { name: "브러시 크기 줄이기" }).hasAttribute("aria-keyshortcuts")).toBe(false);
    const colorPicker = screen.getByLabelText("주 색 선택") as HTMLInputElement;
    expect(colorPicker.value).toBe("#1e293b");
    fireEvent.change(colorPicker, { target: { value: "#e11d48" } });
    expect(setColor).toHaveBeenCalledWith("#e11d48");

    rerender(
      <StudioDrawingQuickErgonomicsBar
        session={{ ...session, tool: "draw", drawMode: "eraser" }}
      />,
    );
    expect(toolbar.getAttribute("data-studio-active-draw-mode")).toBe("eraser");
  });

  it("필압 베지어 곡선 프리셋 버튼이 표준 -> 부드러움 -> 단단한 G펜 -> 강약 강조 -> 표준 순으로 순환하고 제어점을 전달한다", () => {
    const onChangePressureCurvePreset = vi.fn();
    const session = createErgonomicsSession({
      onChangePressureCurvePreset,
    });

    render(<StudioDrawingQuickErgonomicsBar session={session} />);

    const linearBtn = screen.getByRole("button", { name: "필압 표준" });
    expect(document.querySelectorAll("[data-studio-pressure-curve]")).toHaveLength(1);
    expect(linearBtn.getAttribute("aria-pressed")).toBe("false");
    expect(linearBtn.getAttribute("data-studio-pressure-preset")).toBe("linear");
    expect(linearBtn.getAttribute("data-studio-pressure-curve")).toBe("standard");
    expect(getStudioPressureCurvePreset()).toBe("standard");
    fireEvent.click(linearBtn);

    const softBtn = screen.getByRole("button", { name: "필압 부드러움" });
    expect(softBtn.getAttribute("aria-pressed")).toBe("true");
    expect(softBtn.getAttribute("data-studio-pressure-preset")).toBe("soft-ink");
    expect(softBtn.getAttribute("data-studio-pressure-curve")).toBe("soft");
    expect(getStudioPressureCurvePreset()).toBe("soft");
    expect(onChangePressureCurvePreset).toHaveBeenLastCalledWith("soft-ink", {
      x1: 0.15,
      y1: 0.45,
      x2: 0.55,
      y2: 0.9,
    });
    fireEvent.click(softBtn);

    const firmBtn = screen.getByRole("button", { name: "필압 단단한 G펜" });
    expect(firmBtn.getAttribute("data-studio-pressure-preset")).toBe("firm-gpen");
    expect(firmBtn.getAttribute("data-studio-pressure-curve")).toBe("firm");
    expect(getStudioPressureCurvePreset()).toBe("firm");
    fireEvent.click(firmBtn);

    const expressiveBtn = screen.getByRole("button", { name: "필압 강약 강조" });
    expect(expressiveBtn.getAttribute("data-studio-pressure-preset")).toBe("expressive-brush");
    expect(expressiveBtn.getAttribute("data-studio-pressure-curve")).toBe("firm");
    expect(getStudioPressureCurvePreset()).toBe("firm");
    fireEvent.click(expressiveBtn);

    expect(screen.getByRole("button", { name: "필압 표준" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(getStudioPressureCurvePreset()).toBe("standard");
    expect(mapPressurePresetToFoleyCurve("linear")).toBe("standard");
    expect(mapPressurePresetToFoleyCurve("soft")).toBe("soft");
    expect(mapPressurePresetToFoleyCurve("hard")).toBe("firm");
    expect(mapPressurePresetToFoleyCurve("s-curve")).toBe("firm");

    const quickShapeBtn = screen.getByRole("button", { name: "도형 스냅" });
    expect(quickShapeBtn.getAttribute("aria-pressed")).toBe("true");
    expect(quickShapeBtn.getAttribute("data-studio-quickmenu-slot-count")).toBe("6");
    fireEvent.click(quickShapeBtn);
    expect(quickShapeBtn.getAttribute("aria-pressed")).toBe("false");
  });

  it("비활성화된 두께·배율·편집 잠금 컨트롤이 모두 명시적 사유(title·aria-describedby)를 제공한다", () => {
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
      expect(button.getAttribute("title")).toBeTruthy();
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
    const engineButton = toolbar.querySelector<HTMLButtonElement>('[data-studio-supergap-hub-trigger="true"]');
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
  });
});
