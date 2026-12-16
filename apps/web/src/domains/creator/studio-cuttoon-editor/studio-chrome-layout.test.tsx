// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_FORBIDDEN_DEFAULT_UI_TERMS } from "../workspace/product-ia";
import { createStudioSaveSyncSignalStore } from "../workspace/save-sync-signals";
import { STUDIO_MENU_GROUP_SPEC } from "../studio-main-menu-group-spec";
import { createCommandRingTransport } from "../wasm64/worker-pipeline/sab-command-ring";
import { KonvaInputAdapter } from "../wasm64/worker-pipeline/konva-input-adapter";
import { WorkerEngineClient } from "../wasm64/worker-pipeline/worker-engine-client";
import { StudioActionButton } from "./StudioActionButton";
import { StudioStageLens } from "./StudioStageLens";
import { StudioThumbArcDock } from "./StudioThumbArcDock";
import { resolveCoreActionProjection, verifySevenMenuProjectionCoverage } from "./studio-core-action-spec";
import { DeferredChromeTransitionQueue, resolveStudioChromeBudget } from "./studio-chrome-layout";
import { deriveStudioSaveProof } from "./studio-save-proof";
import { computeThumbArcDockPlan } from "./studio-thumb-arc-geometry";
import { collectStylusActualSamples, shouldRejectStylusTouchOrHover } from "./stylus-input-guard";
import { useStudioProgressiveDisclosure } from "./useStudioProgressiveDisclosure";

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

    expect(screen.getAllByRole("button").filter((b) => b.hasAttribute("data-studio-stage-step"))).toHaveLength(5);
    fireEvent.click(document.querySelector('[data-studio-stage-step="material"]')!);
    expect(onSelectWorkMode).toHaveBeenCalledWith("all");

    fireEvent.click(document.querySelector('[data-studio-save-proof-chip="true"]')!);
    expect(screen.getByRole("dialog", { name: "저장 상태 안내" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "지금 저장" }));
    expect(onRequestSave).toHaveBeenCalledTimes(1);
  });
});

describe("Mobile Thumb-Arc Dock & Stylus Palm/Hover Guard (UX-05)", () => {
  it("computes symmetric left/right thumb arc geometry preserving >= 88% viewport canvas", () => {
    const rightPlan = computeThumbArcDockPlan({ side: "right", viewportWidth: 390, viewportHeight: 844 });
    const leftPlan = computeThumbArcDockPlan({ side: "left", viewportWidth: 390, viewportHeight: 844 });
    expect(rightPlan.canvasRatioWithDock).toBeGreaterThanOrEqual(0.88);
    expect(rightPlan.slots[0]!.id).toBe("brush");
    expect(rightPlan.slots[0]!.xOffsetPx).toBeLessThan(rightPlan.slots[4]!.xOffsetPx);
    expect(leftPlan.slots[0]!.xOffsetPx).toBeGreaterThan(leftPlan.slots[4]!.xOffsetPx);

    const onToggleSide = vi.fn();
    render(
      <StudioThumbArcDock
        side="right"
        activeTool="draw"
        canUndo={true}
        onSelectBrush={vi.fn()}
        onSelectEraser={vi.fn()}
        onToggleColor={vi.fn()}
        onUndo={vi.fn()}
        onOpenMore={vi.fn()}
        onToggleSide={onToggleSide}
      />,
    );
    const sw = screen.getByRole("switch", { name: "왼손잡이 배치 전환" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(onToggleSide).toHaveBeenCalledWith("left");
  });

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
});
