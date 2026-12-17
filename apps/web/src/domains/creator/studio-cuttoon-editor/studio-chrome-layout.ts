/**
 * Adaptive Studio Chrome Layout Budget Solver:
 * guarantees >= 82% desktop (1024..2560px) and >= 88% mobile (320..767px) canvas area
 * and defers structural chrome transitions while an active brush stroke is in progress.
 */

import type { StudioUiDensityMode } from "../studio-ui-density";

export const STUDIO_EDITOR_CHROME_DIMENSIONS = Object.freeze({
  topbarHeightPx: 44,
  toolRailWidthPx: 48,
  contextRowHeightPx: 40,
  hitTargetMinPx: 44,
  inspectorMinPx: 280,
  inspectorMaxPx: 320,
  mobileThumbArcHeightPx: 52,
  mobileThumbArcWidthPx: 296,
  desktopMinCanvasRatio: 0.82,
  mobileMinCanvasRatio: 0.88,
} as const);

export interface StudioChromeBudgetInput {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly isMobile: boolean;
  readonly leftPanelOpen: boolean;
  readonly rightPanelOpen: boolean;
  readonly densityMode: StudioUiDensityMode;
  readonly contextRowRequested: boolean;
  readonly pinnedInspectorWidthPx?: number;
  readonly pinnedLeftWidthPx?: number;
}

export interface StudioChromeBudgetResult {
  readonly canvasAreaRatio: number;
  readonly guaranteedMinRatio: number;
  readonly meetsBudget: boolean;
  readonly inspectorMode: "pinned" | "drawer";
  readonly leftPanelMode: "pinned" | "drawer";
  readonly compactContextRow: boolean;
  readonly showToolRail: boolean;
  readonly chromeAreaPx: number;
  readonly canvasAreaPx: number;
}

function clampDim(value: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function computeDesktopChromeArea(params: {
  readonly w: number;
  readonly h: number;
  readonly topbarH: number;
  readonly contextH: number;
  readonly railW: number;
  readonly leftW: number;
  readonly rightW: number;
}): number {
  const usableH = Math.max(0, params.h - params.topbarH - params.contextH);
  const topPixels = params.w * Math.min(params.h, params.topbarH + params.contextH);
  const sidePixels = Math.min(params.w, params.railW + params.leftW + params.rightW) * usableH;
  return Math.min(params.w * params.h, topPixels + sidePixels);
}

export function resolveStudioChromeBudget(input: StudioChromeBudgetInput): StudioChromeBudgetResult {
  const w = clampDim(input.viewportWidth, 1440);
  const h = clampDim(input.viewportHeight, 900);
  const totalArea = w * h;
  const topbarH = STUDIO_EDITOR_CHROME_DIMENSIONS.topbarHeightPx;

  if (input.isMobile) {
    // Mobile Thumb-Arc Dock covers only lower-corner footprint (capped to <= viewport width).
    const dockW = Math.min(w, STUDIO_EDITOR_CHROME_DIMENSIONS.mobileThumbArcWidthPx);
    const dockH = STUDIO_EDITOR_CHROME_DIMENSIONS.mobileThumbArcHeightPx;
    const dockFootprint = dockW * dockH;
    const topStrip = Math.min(h, topbarH) * w;
    // If narrow mobile screen (<380px or <640px height) would cross <88% with dock footprint, use corner arc compact pill (56x56).
    const fullChromeArea = topStrip + dockFootprint;
    const fullRatio = (totalArea - fullChromeArea) / totalArea;
    const useCornerPill = fullRatio < STUDIO_EDITOR_CHROME_DIMENSIONS.mobileMinCanvasRatio;
    const effectiveChrome = useCornerPill ? topStrip + 52 * 52 : fullChromeArea;
    const canvasAreaPx = Math.max(0, totalArea - effectiveChrome);
    const canvasAreaRatio = canvasAreaPx / totalArea;
    return {
      canvasAreaRatio,
      guaranteedMinRatio: STUDIO_EDITOR_CHROME_DIMENSIONS.mobileMinCanvasRatio,
      meetsBudget: canvasAreaRatio >= STUDIO_EDITOR_CHROME_DIMENSIONS.mobileMinCanvasRatio,
      inspectorMode: "drawer",
      leftPanelMode: "drawer",
      compactContextRow: true,
      showToolRail: false,
      chromeAreaPx: effectiveChrome,
      canvasAreaPx,
    };
  }

  const railW = STUDIO_EDITOR_CHROME_DIMENSIONS.toolRailWidthPx;
  const requestedRightW = input.rightPanelOpen
    ? Math.max(STUDIO_EDITOR_CHROME_DIMENSIONS.inspectorMinPx, Math.min(STUDIO_EDITOR_CHROME_DIMENSIONS.inspectorMaxPx, input.pinnedInspectorWidthPx ?? 280))
    : 0;
  const requestedLeftW = input.leftPanelOpen ? Math.max(200, input.pinnedLeftWidthPx ?? 240) : 0;
  const requestedContextH = input.contextRowRequested && input.densityMode !== "focus"
    ? STUDIO_EDITOR_CHROME_DIMENSIONS.contextRowHeightPx
    : 0;

  // Step 1: check full pinned layout
  let inspectorMode: "pinned" | "drawer" = input.rightPanelOpen ? "pinned" : "drawer";
  let leftPanelMode: "pinned" | "drawer" = input.leftPanelOpen ? "pinned" : "drawer";
  let compactContextRow = requestedContextH === 0;
  let rightW = requestedRightW;
  let leftW = requestedLeftW;
  let contextH = requestedContextH;

  const ratioFor = (lW: number, rW: number, cH: number): number =>
    (totalArea - computeDesktopChromeArea({ w, h, topbarH, contextH: cH, railW, leftW: lW, rightW: rW })) / totalArea;

  if (ratioFor(leftW, rightW, contextH) < STUDIO_EDITOR_CHROME_DIMENSIONS.desktopMinCanvasRatio && leftPanelMode === "pinned") {
    leftPanelMode = "drawer";
    leftW = 0;
  }
  if (ratioFor(leftW, rightW, contextH) < STUDIO_EDITOR_CHROME_DIMENSIONS.desktopMinCanvasRatio && inspectorMode === "pinned") {
    inspectorMode = "drawer";
    rightW = 0;
  }
  if (ratioFor(leftW, rightW, contextH) < STUDIO_EDITOR_CHROME_DIMENSIONS.desktopMinCanvasRatio && contextH > 0) {
    compactContextRow = true;
    contextH = 0;
  }

  const chromeAreaPx = computeDesktopChromeArea({ w, h, topbarH, contextH, railW, leftW, rightW });
  const canvasAreaPx = Math.max(0, totalArea - chromeAreaPx);
  const canvasAreaRatio = canvasAreaPx / totalArea;

  return {
    canvasAreaRatio,
    guaranteedMinRatio: STUDIO_EDITOR_CHROME_DIMENSIONS.desktopMinCanvasRatio,
    meetsBudget: canvasAreaRatio >= STUDIO_EDITOR_CHROME_DIMENSIONS.desktopMinCanvasRatio,
    inspectorMode,
    leftPanelMode,
    compactContextRow,
    showToolRail: true,
    chromeAreaPx,
    canvasAreaPx,
  };
}

export class DeferredChromeTransitionQueue {
  private pending: (() => void)[] = [];
  private activeStroke = false;

  public setStrokeActive(active: boolean): void {
    const wasActive = this.activeStroke;
    this.activeStroke = active;
    if (wasActive && !active) {
      this.flushAfterStroke();
    }
  }

  public isStrokeActive(): boolean {
    return this.activeStroke;
  }

  public schedule(applyTransition: () => void): "applied" | "deferred-after-stroke" {
    if (this.activeStroke) {
      this.pending.push(applyTransition);
      return "deferred-after-stroke";
    }
    applyTransition();
    return "applied";
  }

  public pendingCount(): number {
    return this.pending.length;
  }

  public flushAfterStroke(): number {
    const items = this.pending.splice(0, this.pending.length);
    for (const fn of items) fn();
    return items.length;
  }
}

export function bindSurfaceModalFocusReturn(triggerElement: HTMLElement | null): () => void {
  return () => {
    if (triggerElement && triggerElement.isConnected) {
      triggerElement.focus();
    }
  };
}
