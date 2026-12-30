// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_FORBIDDEN_DEFAULT_UI_TERMS } from "../workspace/product-ia";
import { createStudioSaveSyncSignalStore } from "../workspace/save-sync-signals";
import { setStudioObjectSelectShape } from "../selection/studio-object-select-shape";
import { STUDIO_MENU_GROUP_SPEC } from "../studio-main-menu-group-spec";
import { createCommandRingTransport } from "../wasm64/worker-pipeline/sab-command-ring";
import { KonvaInputAdapter } from "../wasm64/worker-pipeline/konva-input-adapter";
import { STUDIO_OFFSCREEN_STROKE_EVENT, WorkerEngineClient, dispatchStudioOffscreenStrokeSample } from "../wasm64/worker-pipeline/worker-engine-client";
import { StudioActionButton } from "./StudioActionButton";
import { StudioStageLens } from "./StudioStageLens";
import { StudioDrawingClarityProvider } from "./StudioDrawingClarity";
import { StudioDrawingClarityBar } from "./StudioDrawingClarityBar";
import { StudioOffscreenPaintRasterLayer } from "../render/StudioOffscreenPaintRasterLayer";
import { defaultStudioAppSettings, normalizeStudioAppSettings } from "../studio-app-settings";
import { createStudioWorkspaceDefaultState } from "../studio-workspaces";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";
import type { StudioLeftToolRailHandlers } from "../StudioLeftToolRail";
import { resolveCoreActionProjection, verifySevenMenuProjectionCoverage } from "./studio-core-action-spec";
import { DeferredChromeTransitionQueue, resolveStudioChromeBudget } from "./studio-chrome-layout";
import { deriveStudioSaveProof } from "./studio-save-proof";
import { collectStylusActualSamples, shouldRejectStylusTouchOrHover } from "./stylus-input-guard";
import { useStudioProgressiveDisclosure } from "./useStudioProgressiveDisclosure";

/** 왼쪽 도구 레일 처리기 묶음을 빠짐없이 가짜로 만든다. 시험에서 보는 것만 덮어쓴다. */
function createLeftToolRailHandlers(overrides: Partial<StudioLeftToolRailHandlers> = {}): StudioLeftToolRailHandlers {
  return {
    activatePrimaryCanvasTool: vi.fn(),
    fitCanvasToWidth: vi.fn(),
    openFrameAnimationForSelected: vi.fn(),
    openPixelSelectionTransform: vi.fn(),
    openSelectedLayerCrop: vi.fn(),
    toggleBg3dEditor: vi.fn(),
    addBubble: vi.fn(),
    addText: vi.fn(),
    announceDrawingShortcut: vi.fn(),
    clearPolyLassoDraft: vi.fn(),
    commitAppSettings: vi.fn(),
    disarmAllPixelTools: vi.fn(),
    onRequestPixelSelection: vi.fn(),
    onRequestSelectImage: vi.fn(),
    returnToSelectTool: vi.fn(),
    toggleHandTool: vi.fn(),
    onPickImage: vi.fn(async () => undefined),
    revealDrawToolProperties: vi.fn(),
    toggleAdvancedFill: vi.fn(),
    toggleDodgeBurnTool: vi.fn(),
    toggleWetMixTool: vi.fn(),
    toggleLiquifyTool: vi.fn(),
    togglePixelMarquee: vi.fn(),
    toggleSmudgeTool: vi.fn(),
    toggleStudioCommentPinPlacement: vi.fn(),
    ...overrides,
  };
}

/** 데스크톱 편집기 머리줄과 옵션 줄이 읽는 세션. 시험에서 보는 것만 덮어쓴다. */
function createClaritySession(overrides: Readonly<Record<string, unknown>> = {}): StudioCuttoonEditorViewSession {
  const state = createStudioWorkspaceDefaultState(null);
  return {
    currentWorkspaceOwnerScope: "guest",
    isMobile: false,
    mobileImmersive: false,
    canvasOnlyMode: false,
    workspaceState: state,
    workMode: "draw",
    uiDensityMode: "full",
    appSettings: defaultStudioAppSettings(),
    location: { pathname: "/studio/canvas", search: "", hash: "", state: null, key: "full-test" },
    studioDrawingClarityBaseline: { ownerScope: "guest", source: "default" as const, state },
    title: "통합 테스트",
    activePageIndex: 0,
    studioMenubarActivePageLabel: "1페이지",
    studioMainMenuGroups: [],
    saveSyncStore: createStudioSaveSyncSignalStore(),
    saving: false,
    exportMenuOpen: false,
    collaborationDocumentLocked: false,
    sharedDocument: null,
    collaborationLockMessage: () => "잠김",
    canUndo: false,
    canRedo: false,
    tool: "draw",
    drawMode: "eraser",
    workspaceControlSide: "left",
    menuEditUndoDisabled: false,
    mobileQuickActionsButton: <button type="button">빠른 메뉴</button>,
    studioMenubarContentHandlers: { handleSave: vi.fn().mockResolvedValue(undefined) },
    studioMobileEditingDockHandlers: { openInspectorRoute: vi.fn() },
    setMobileSheet: vi.fn(),
    setMenu: vi.fn(),
    setExportMenuOpen: vi.fn(),
    setTeamPanelOpen: vi.fn(),
    setCanvasOnlyMode: vi.fn(),
    setHistoryPanelOpen: vi.fn(),
    setTutorialHubOpen: vi.fn(),
    ...overrides,
  } as unknown as StudioCuttoonEditorViewSession;
}

const chromeCss = readFileSync(path.resolve(__dirname, "studio-chrome-layout.css"), "utf8");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Adaptive Chrome Layout & Canvas Area Budget (UX-02)", () => {
  it("guarantees >= 82% canvas ratio on desktop widths (1024..2560px) and >= 88% on mobile (320..390px)", () => {
    for (const width of [1024, 1280, 1366, 1440, 1920, 2560]) {
      const budget = resolveStudioChromeBudget({
        viewportWidth: width,
        viewportHeight: width <= 1280 ? 720 : 900,
        isMobile: false,
        leftPanelOpen: true,
        rightPanelOpen: true,
        densityMode: "full",
        contextRowRequested: true,
      });
      expect(budget.canvasAreaRatio, `desktop ${width}px`).toBeGreaterThanOrEqual(0.82);
      expect(budget.meetsBudget, `desktop ${width}px`).toBe(true);
    }

    for (const [width, height] of [[320, 568], [360, 740], [375, 812], [390, 844]] as const) {
      const budget = resolveStudioChromeBudget({
        viewportWidth: width,
        viewportHeight: height,
        isMobile: true,
        leftPanelOpen: false,
        rightPanelOpen: false,
        densityMode: "simple",
        contextRowRequested: false,
      });
      expect(budget.canvasAreaRatio, `mobile ${width}x${height}`).toBeGreaterThanOrEqual(0.88);
      expect(budget.meetsBudget, `mobile ${width}x${height}`).toBe(true);
    }

    const simpleDesktop = resolveStudioChromeBudget({
      viewportWidth: 1440,
      viewportHeight: 900,
      isMobile: false,
      leftPanelOpen: false,
      rightPanelOpen: true,
      densityMode: "simple",
      contextRowRequested: true,
    });
    expect(simpleDesktop.inspectorMode).toBe("drawer");
    expect(simpleDesktop.compactContextRow).toBe(false);
    expect(simpleDesktop.canvasAreaRatio).toBeGreaterThanOrEqual(0.82);
  });

  it("defers layout transitions while an active stroke is in progress and flushes afterStroke", () => {
    const queue = new DeferredChromeTransitionQueue();
    const fn = vi.fn();
    queue.setStrokeActive(true);
    expect(queue.schedule(fn)).toBe("deferred-after-stroke");
    expect(fn).not.toHaveBeenCalled();

    queue.setStrokeActive(false);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(queue.pendingCount()).toBe(0);
  });

  it.each([
    ["wand", 120],
    ["quick-select", 60],
  ] as const)("%s를 켜면 원고 전체 조작 대신 현재 도구의 허용 오차를 바꾼다", async (pixelTool, limit) => {
    const setWandTolerance = vi.fn(), setQuickSelectTolerance = vi.fn(), setPixelBrushRadius = vi.fn();
    const session = createClaritySession({
      tool: "select", pixelTool, pixelToolArmed: true, setWandTolerance, setQuickSelectTolerance, setPixelBrushRadius,
      wandTolerance: 32, quickSelectTolerance: 18, pixelBrushRadius: 28,
    });
    render(<StudioDrawingClarityProvider session={session}><StudioDrawingClarityBar session={session} /></StudioDrawingClarityProvider>);
    const tolerance = await screen.findByRole("slider", { name: "허용 오차" });
    expect(tolerance).toHaveProperty("max", String(limit));
    fireEvent.change(tolerance, { target: { value: "44" } });
    expect(pixelTool === "wand" ? setWandTolerance : setQuickSelectTolerance).toHaveBeenCalledExactlyOnceWith(44);
    expect(pixelTool === "wand" ? setQuickSelectTolerance : setWandTolerance).not.toHaveBeenCalled();
    const radius = screen.queryByRole("slider", { name: "반경" });
    if (pixelTool === "quick-select") {
      fireEvent.change(radius!, { target: { value: "12" } });
      expect(setPixelBrushRadius).toHaveBeenCalledExactlyOnceWith(12);
    } else {
      expect(radius).toBeNull();
    }
  });

  it.each([
    ["full", "wand", "자동 선택"],
    ["simple", "quick-select", "빠른 선택"],
    ["focus", "poly-lasso", "다각 선택"],
    ["simple", "brush", "선택 브러시"],
  ])("%s 화면은 첫 입력 전에도 %s 이름과 끄는 동작을 한 자리에서 보인다", (uiDensityMode, pixelTool, name) => {
    const activatePrimaryCanvasTool = vi.fn();
    const session = createClaritySession({
      uiDensityMode, tool: "select", pixelTool, pixelToolArmed: false, activatePrimaryCanvasTool,
    });
    render(<StudioDrawingClarityProvider session={session}><StudioDrawingClarityBar session={session} /></StudioDrawingClarityProvider>);
    const active = screen.getByRole("button", { name: name + " 끝내기" });
    expect(active.textContent).toContain(name);
    expect(active.getAttribute("aria-pressed")).toBe("true");
    expect(active.querySelector("svg")).toBeTruthy();
    expect(document.querySelector("[data-studio-object-lasso]")).toBeNull();
    fireEvent.click(active);
    expect(activatePrimaryCanvasTool).toHaveBeenCalledExactlyOnceWith("select");
  });

  it.each([
    ["focus", "머리줄", '[data-studio-header-zone="actions"]'],
    ["simple", "옵션 줄", ".studio-drawing-clarity-context-row"],
    ["full", "옵션 줄", ".studio-drawing-clarity-context-row"],
  ] as const)("%s 화면의 일반·퀵 모드 단추 자리는 %s 하나뿐이다", (uiDensityMode, _place, container) => {
    const session = createClaritySession({ uiDensityMode });
    render(<StudioDrawingClarityProvider session={session}><StudioDrawingClarityBar session={session} /></StudioDrawingClarityProvider>);
    const slots = document.querySelectorAll("#studio-document-quick-mode-slot");
    expect(slots).toHaveLength(1);
    expect(slots[0]?.closest(container)).not.toBeNull();
    // 고른 그림의 작업 자리는 옵션 줄의 직계 자식이어야 접힌 줄에서도 CSS가 골라 띄운다.
    expect(document.querySelectorAll(".studio-drawing-clarity-context-row > .studio-drawing-selection-slot")).toHaveLength(1);
  });

  it("켜 둔 올가미는 옵션 줄이 접힌 화면에서도 머리줄의 단추로 끈다", () => {
    const places = (uiDensityMode: string, tool = "select") => {
      const session = createClaritySession({ uiDensityMode, tool });
      const { unmount } = render(<StudioDrawingClarityProvider session={session}><StudioDrawingClarityBar session={session} /></StudioDrawingClarityProvider>);
      const found = [...document.querySelectorAll('[data-studio-object-lasso="true"]')].map((button) => button.closest(".studio-drawing-clarity-context-row") ? "옵션 줄" : "머리줄");
      unmount();
      return found;
    };
    expect([places("simple"), places("focus")]).toEqual([["옵션 줄"], []]);
    setStudioObjectSelectShape("lasso");
    // 옵션 줄이 펴져 있으면 머리줄의 단추는 CSS가 숨겨 하나만 보인다.
    expect([places("simple"), places("focus"), places("focus", "draw")]).toEqual([["머리줄", "옵션 줄"], ["머리줄"], []]);
    expect(chromeCss).toContain('[data-studio-editor="true"]:not([data-studio-chrome-compact="true"]) .studio-lasso-while-on {\n  display: none;\n}');
    setStudioObjectSelectShape("rect");
  });

  it("비교 막대는 휴대폰 배치에서만 위로 올리고, 입력 안내가 있으면 그 아래에 둔다", () => {
    const mobile = '[data-studio-editor="true"][data-studio-drawing-clarity-mobile="true"]';
    expect(chromeCss).toContain(`${mobile} [data-studio-opening-compare] {\n  top: 0.75rem;\n  bottom: auto;\n}`);
    expect(chromeCss).toContain(`${mobile} #studio-canvas-workspace:has([data-studio-canvas-input-notice]) > [data-studio-opening-compare] {\n  top: 7rem;\n}`);
  });

  it("옵션 줄을 접어도 고른 그림의 작업만 캔버스 위에 띄우고, 띄운 줄은 캔버스를 밀지 않는다", () => {
    const row = '[data-studio-editor="true"][data-studio-chrome-compact="true"] .studio-drawing-clarity-context-row';
    const filled = ".studio-drawing-selection-slot:not(:empty)";
    expect(chromeCss).toContain(`${row}:not(:has(> ${filled})),\n${row} > :not(.studio-drawing-selection-slot) {\n  display: none;\n}`);
    const floating = chromeCss.slice(chromeCss.indexOf(`${row}:has(> ${filled}) {`)).split("}")[0] ?? "";
    // 위아래 여백의 합이 줄 높이(44px)를 지운다: 6px - 44px - 6px = -44px.
    expect(floating).toContain("margin-block: 0.375rem calc(-44px - 0.375rem)");
    expect(floating).toContain("pointer-events: none");
    expect(chromeCss.slice(chromeCss.indexOf(`${row} > ${filled} {`)).split("}")[0]).toContain("pointer-events: auto");
  });

  it("uses pure OKLCH CSS tokens without hex/rgb/backdrop-filter/transition-all and enforces 44px hit targets", () => {
    expect(chromeCss).not.toMatch(/backdrop-filter|transition:\s*all|#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/iu);
    expect(chromeCss).toContain("min-width: 44px");
    expect(chromeCss).toContain("min-height: 44px");
    expect(chromeCss).toContain("prefers-reduced-motion: reduce");
    expect(chromeCss).toContain("prefers-contrast: more");
    expect(chromeCss).toContain("forced-colors: active");

    render(
      <StudioActionButton unavailableReason="먼저 레이어를 잠금 해제해 주세요">
        <span>칠하기</span>
      </StudioActionButton>,
    );
    const btn = screen.getByRole("button", { name: "칠하기" });
    expect(btn.getAttribute("aria-disabled")).toBe("true");
  });
});

describe("Core Tool Groups, 7-Menu Projection & 1-Click Pro Disclosure (UX-03)", () => {
  it("projects 5 focus / 9 simple core action groups and verifies all menus fit cleanly inside 7 standard groups", () => {
    expect(resolveCoreActionProjection("focus").visibleGroupCount).toBe(5);
    expect(resolveCoreActionProjection("simple").visibleGroupCount).toBe(9);
    expect(resolveCoreActionProjection("full").proPanelsExpanded).toBe(true);

    const mockGroups = STUDIO_MENU_GROUP_SPEC.map((g) => ({
      id: g.id,
      label: g.id,
      items: [{ id: `${g.id}-sample`, label: g.id, onSelect: vi.fn() }],
    }));
    const report = verifySevenMenuProjectionCoverage(mockGroups);
    expect(report.standardGroupCount).toBe(7);
    expect(report.preservedAllCommands).toBe(true);
  });

  it("toggles Pro disclosure via 1-click or Backquote while deferring during active stroke and ignoring inputs", () => {
    const onChangeDensity = vi.fn();
    const { result, rerender } = renderHook(
      (props: { mode: "focus" | "simple" | "full"; drawing: boolean }) =>
        useStudioProgressiveDisclosure({
          uiDensityMode: props.mode,
          isDrawingStroke: props.drawing,
          onChangeDensity,
        }),
      { initialProps: { mode: "simple", drawing: false } },
    );

    act(() => result.current.toggleProDisclosure());
    expect(onChangeDensity).toHaveBeenCalledWith("full");

    // Defer when active stroke is running
    rerender({ mode: "full", drawing: true });
    act(() => result.current.toggleProDisclosure());
    expect(onChangeDensity).toHaveBeenCalledTimes(1);

    rerender({ mode: "full", drawing: false });
    expect(onChangeDensity).toHaveBeenCalledWith("simple");

    // Backquote inside input must not toggle mode
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    fireEvent.keyDown(input, { code: "Backquote" });
    expect(onChangeDensity).toHaveBeenCalledTimes(2);
    input.remove();

    fireEvent.keyDown(window, { code: "Backquote" });
    expect(onChangeDensity).toHaveBeenCalledTimes(3);
  });
});

describe("Stage-Lens 5-Stage Continuity & Honest SaveProof (UX-04)", () => {
  it("never claims local-saved before durable receipt generation matches and bans internal technical jargon", () => {
    const store = createStudioSaveSyncSignalStore();
    store.noteEditGeneration(5);
    const pendingProof = deriveStudioSaveProof(store.getSignals());
    expect(pendingProof.state).toBe("offline-queued");

    store.noteDurableReceipt({ savedAtMs: Date.now(), authority: "opfs-journal", sequence: 5, revision: 5, generation: 5 });
    const savedProof = deriveStudioSaveProof(store.getSignals());
    expect(savedProof.state).toBe("local-saved");

    for (const view of [pendingProof, savedProof, deriveStudioSaveProof(store.getSignals(), { readOnly: true })]) {
      const combined = `${view.chipLabel} ${view.detailMessage}`.toLowerCase();
      for (const banned of STUDIO_FORBIDDEN_DEFAULT_UI_TERMS) {
        expect(combined).not.toContain(banned.toLowerCase());
      }
    }
  });

  it("renders 5 workflow stages preserving document actions and opens SaveProof popover", () => {
    const store = createStudioSaveSyncSignalStore();
    store.noteEditGeneration(1);
    store.noteDurableReceipt({ savedAtMs: Date.now(), authority: "opfs-journal", sequence: 1, revision: 1, generation: 1 });
    const onSelectWorkMode = vi.fn();
    const onRequestSave = vi.fn();

    render(
      <StudioStageLens
        workMode="draw"
        saveSyncStore={store}
        onSelectWorkMode={onSelectWorkMode}
        onRequestSave={onRequestSave}
      />,
    );

    const steps = screen.getAllByRole("button").filter((b) => b.hasAttribute("data-studio-stage-step"));
    expect(steps).toHaveLength(5);
    for (const step of steps) expect(step.getAttribute("data-tooltip")).toBe(step.lastElementChild?.textContent);
    const proof = document.querySelector('[data-studio-save-proof-chip="true"]');
    expect(proof?.getAttribute("data-tooltip")).toBe(proof?.textContent);
    fireEvent.click(document.querySelector('[data-studio-stage-step="material"]')!);
    expect(onSelectWorkMode).toHaveBeenCalledWith("all");

    fireEvent.click(document.querySelector('[data-studio-save-proof-chip="true"]')!);
    expect(screen.getByRole("dialog", { name: "저장 상태 안내" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "지금 저장" }));
    expect(onRequestSave).toHaveBeenCalledTimes(1);
  });
});

describe("Mobile Single Dock & Stylus Palm/Hover Guard (UX-05)", () => {
  it("preserves pressure === 0 in coalesced stylus samples, isolates palm touch & hover, and forwards via KonvaInputAdapter", () => {
    const samples = collectStylusActualSamples({
      pointerType: "pen",
      pointerId: 10,
      clientX: 10,
      clientY: 20,
      pressure: 0,
      buttons: 1,
      timeStamp: 100,
      getCoalescedEvents: () => [
        { pointerType: "pen", pointerId: 10, clientX: 10, clientY: 20, pressure: 0, buttons: 1, timeStamp: 100 },
        { pointerType: "pen", pointerId: 10, clientX: 14, clientY: 24, pressure: 0.4, buttons: 1, timeStamp: 104 },
      ],
    });
    expect(samples).toHaveLength(2);
    expect(samples[0]!.pressure).toBe(0);

    // Broad palm touch within 500ms of pen stroke -> rejected
    const palmCheck = shouldRejectStylusTouchOrHover({
      activeSession: null,
      activeDrawing: null,
      lastPenActivityTimestampMs: 100,
      event: { pointerType: "touch", pointerId: 2, width: 42, height: 42, timeStamp: 200 },
    });
    expect(palmCheck).toEqual({ reject: true, reason: "broad-palm-contact" });

    // Pen hover (buttons=0, pressure=0) -> flagged hover-only
    const hoverCheck = shouldRejectStylusTouchOrHover({
      activeSession: null,
      activeDrawing: null,
      event: { pointerType: "pen", pointerId: 10, buttons: 0, pressure: 0, timeStamp: 250 },
    });
    expect(hoverCheck).toEqual({ reject: true, reason: "pen-hover" });

    // Forward coalesced samples cleanly through KonvaInputAdapter
    const client = new WorkerEngineClient({ crossOriginIsolatedHint: false });
    const adapter = new KonvaInputAdapter(client);
    const batch = adapter.forwardSamples(
      samples.map((s) => ({
        x: s.clientX,
        y: s.clientY,
        pressure: s.pressure,
        tiltX: s.tiltX,
        tiltY: s.tiltY,
        twist: s.twist,
        speed: 0,
        timestampMs: s.timeStamp,
        toolId: 1,
        colorRgba: 0xff000000,
        strokePhase: 1,
        pointerType: 1,
      })),
    );
    expect(batch.pushedCount).toBe(2);
    expect(batch.droppedCount).toBe(0);
    expect(createCommandRingTransport({ crossOriginIsolatedHint: false }).mode).toBe("transferable-fallback");
    client.dispose();
  });

  it("verifies Loop 2 StudioActionButton pressed contract, StageLens Escape/outside-close/focus restore, and non-reactive drawingRef + F1/Cmd+K", () => {
    const view = render(
      <>
        <StudioActionButton pressed={false}>토글 끔</StudioActionButton>
        <StudioActionButton pressed={true}>토글 켬</StudioActionButton>
        <StudioActionButton>일반 동작</StudioActionButton>
      </>,
    );
    expect(screen.getByRole("button", { name: "토글 끔" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: "토글 켬" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "일반 동작" }).hasAttribute("aria-pressed")).toBe(false);
    view.unmount();

    // StageLens popover Escape + close button restore focus, outside pointerdown dismisses.
    const store = createStudioSaveSyncSignalStore();
    render(
      <div>
        <button type="button" data-testid="outside-btn">바깥</button>
        <StudioStageLens
          workMode="draw"
          saveSyncStore={store}
          onSelectWorkMode={vi.fn()}
          onRequestSave={vi.fn()}
        />
      </div>,
    );
    const chip = document.querySelector<HTMLButtonElement>('[data-studio-save-proof-chip="true"]')!;
    fireEvent.click(chip);
    expect(screen.getByRole("dialog", { name: "저장 상태 안내" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "저장 상태 안내" })).toBeNull();
    expect(document.activeElement).toBe(chip);

    fireEvent.click(chip);
    fireEvent.click(document.querySelector('[data-studio-save-proof-close="true"]')!);
    expect(screen.queryByRole("dialog", { name: "저장 상태 안내" })).toBeNull();
    expect(document.activeElement).toBe(chip);

    fireEvent.click(chip);
    fireEvent.pointerDown(screen.getByTestId("outside-btn"));
    expect(screen.queryByRole("dialog", { name: "저장 상태 안내" })).toBeNull();
    cleanup();

    // useStudioProgressiveDisclosure flushes via pointerup when non-reactive ref clears and invokes search before preventDefault.
    const drawingRef = { current: { active: true } as unknown };
    const onChangeDensity = vi.fn();
    let defaultPreventedDuringCallback: boolean | undefined;
    const onOpenCommandSearch = vi.fn(() => {
      defaultPreventedDuringCallback = false;
    });
    const { result } = renderHook(() =>
      useStudioProgressiveDisclosure({
        uiDensityMode: "simple",
        isDrawingStrokeRef: drawingRef,
        onChangeDensity,
        onOpenCommandSearch,
      }),
    );

    act(() => result.current.toggleProDisclosure());
    expect(onChangeDensity).not.toHaveBeenCalled();

    // Simulate canvas stroke end clearing mutable ref without React re-render.
    drawingRef.current = null;
    act(() => {
      window.dispatchEvent(new Event("pointerup"));
    });
    expect(onChangeDensity).toHaveBeenCalledExactlyOnceWith("full");

    const f1Event = new KeyboardEvent("keydown", { key: "F1", cancelable: true });
    onOpenCommandSearch.mockImplementationOnce(() => {
      defaultPreventedDuringCallback = f1Event.defaultPrevented;
    });
    window.dispatchEvent(f1Event);
    expect(onOpenCommandSearch).toHaveBeenCalledTimes(1);
    expect(defaultPreventedDuringCallback).toBe(false);
    expect(f1Event.defaultPrevented).toBe(true);
  });

  it("unifies 5-stage + SaveProof without duplicate switcher/save, keeps one mobile dock with handedness in the More row, and keeps offscreen canvas attached on resize", async () => {
    const fullSession = createClaritySession({ uiDensityMode: "full" });

    const desktopView = render(
      <div data-studio-editor="true">
        <StudioDrawingClarityProvider session={fullSession}>
          <StudioDrawingClarityBar session={fullSession} />
        </StudioDrawingClarityProvider>
      </div>,
    );
    const header = document.querySelector<HTMLElement>('[data-studio-drawing-clarity-header="true"]')!;
    expect(header.querySelectorAll('[data-studio-workflow-switcher="true"]')).toHaveLength(1);
    expect(header.querySelectorAll('[data-studio-stage-lens-wrap="true"]')).toHaveLength(1);
    expect(header.querySelector('[data-studio-clarity-save="true"]')).toBeNull();
    expect(header.querySelector('[data-studio-pro-disclosure-toggle="true"]')?.getAttribute("aria-pressed")).toBe("true");
    desktopView.unmount();

    // Verify normalized settings retain valid workspaceControlSide cleanly.
    const persisted = normalizeStudioAppSettings({
      general: { workspaceControlSide: "left" },
    });
    expect(persisted.general.workspaceControlSide).toBe("left");
    expect(normalizeStudioAppSettings({ general: { workspaceControlSide: "center" } }).general.workspaceControlSide).toBeUndefined();

    // Mobile eraser state & dock mutual exclusion
    const commitAppSettings = vi.fn();
    const persistStudioWorkspaceState = vi.fn();
    const mobileSession = { ...fullSession, isMobile: true, appSettings: persisted, uiDensityMode: "simple" as const,
      currentStudioWorkspaceDeviceKind: () => "mobile" as const,
      studioMenubarContentHandlers: { ...fullSession.studioMenubarContentHandlers, persistStudioWorkspaceState },
      studioLeftToolRailHandlers: createLeftToolRailHandlers({ commitAppSettings }) };
    render(
      <div data-studio-editor="true">
        <StudioDrawingClarityProvider session={mobileSession}>
          <StudioDrawingClarityBar session={mobileSession} />
        </StudioDrawingClarityProvider>
      </div>,
    );
    // 폰은 아래 도크 하나만 둔다: 같은 펜·지우개·색·되돌리기를 다시 띄우는 떠 있는 도크가 없다.
    expect(document.querySelector('[data-studio-thumb-arc-dock="true"]')).toBeNull();
    expect(chromeCss).not.toContain("studio-thumb-arc-dock");
    // 왼손 배치는 더보기 시트 맨 위 줄에서 바꾼다(눌린 상태 = 지금 왼손).
    fireEvent.click(screen.getByLabelText("더보기 · 도구와 도움말"));
    const handedness = await screen.findByRole("button", { name: "왼손 배치" });
    expect(handedness.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(handedness);
    expect(persistStudioWorkspaceState).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ mobileControlSide: "right" }));
    expect(commitAppSettings).not.toHaveBeenCalled();

    // Offscreen raster layer acquires client once and handles resize + stroke events without re-mounting.
    const onReady = vi.fn();
    const layerView = render(
      <StudioOffscreenPaintRasterLayer
        enabled
        documentWidth={400}
        documentHeight={300}
        surfaceBounds={{ left: 0, top: 0, width: 400, height: 300 }}
        onReady={onReady}
      />,
    );
    const canvasEl = document.querySelector('[data-studio-offscreen-raster-layer="true"]');
    expect(canvasEl).not.toBeNull();
    layerView.rerender(
      <StudioOffscreenPaintRasterLayer
        enabled
        documentWidth={800}
        documentHeight={600}
        surfaceBounds={{ left: 10, top: 20, width: 800, height: 600 }}
        onReady={onReady}
      />,
    );
    expect(document.querySelector('[data-studio-offscreen-raster-layer="true"]')).toBe(canvasEl);
    expect(STUDIO_OFFSCREEN_STROKE_EVENT).toBe("studio:offscreen-stroke-sample");
    dispatchStudioOffscreenStrokeSample({
      x: 20, y: 20, pressure: 0.5, tiltX: 0, tiltY: 0, twist: 0, speed: 0,
      timestampMs: 100, toolId: 1, colorRgba: 0xff000000, strokePhase: 0, pointerType: 1,
    });
  });
});
