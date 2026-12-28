import { Clapperboard, Eraser, Eye, EyeOff, FlipHorizontal2, Grid3X3, Maximize2, Minimize2, MousePointer2, PaintBucket, Pencil, PenTool, Shapes, Compass, Square, Wind } from "lucide-react";
import { Fragment, Suspense, type Dispatch, type ReactNode, type SetStateAction } from "react";

import { studioDrawHudToolLabel, studioPressureCurveHudLabel, studioShapeFillHudLabel, studioShapeKindLabel, studioStabilizerHudLabel, studioSymmetryHudLabel } from "../brush/studio-draw-hud";
import { STUDIO_ICON_SIZE, StudioHudPill, StudioStatusBar } from "../workspace/chrome-ui";
import { elementLabel } from "../workspace/element-label";
import { StudioLivePressureHudPill } from "../studio-page-lazy-ui";
import { pageDisplayName } from "../studio-page-meta";
import { studioUiDensityDescription, studioUiDensityLabel, type StudioUiDensityMode } from "../studio-ui-density";
import { viewActionHint } from "../workspace/view-action-hints";
import { stepStudioViewZoom } from "../studio-view-controls";
import { StudioToolHintTarget } from "../inspector/StudioToolHint";
import { localizeText } from "./studio-canvas-viewport-primitives";
import { StudioViewInputModeControls } from "./StudioCanvasViewInputModeControls";
import { setStudioCanvasFocusMode } from "../studio-shell/studio-canvas-focus-mode";
import type { StudioLivePressureStore } from "../live/StudioLiveInkHosts";
import type { StudioAppSettings } from "../studio-app-settings";
import type { DrawMode, DrawShapeKind, Tool } from "../workspace/editor-tool-model";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import "./studio-canvas-stage-hud-i18n";

/** Viewport-owned values only: presentation changes never mutate the document or brush. */
export interface StudioCanvasStageHudContext {
  readonly activeCatalogBrushName: string;
  readonly activePage: PageState;
  readonly activePageIndex: number;
  readonly appSettings: StudioAppSettings;
  readonly brushOpacity: number;
  readonly canvasOnlyMode: boolean;
  readonly drawMode: DrawMode;
  readonly drawShape: DrawShapeKind;
  readonly enterCanvasOnlyMode: () => void;
  readonly eraserPresetActive: boolean;
  readonly fitCanvasToWidth: () => void;
  readonly isMobile: boolean;
  readonly liveDrawPressureStore: StudioLivePressureStore;
  readonly mobileImmersive: boolean;
  readonly pageSequenceOpen: boolean;
  readonly pressureCurve: number;
  readonly quickShapeActive: boolean;
  readonly scale: number;
  readonly selected: El | null;
  readonly setCanvasOnlyMode: Dispatch<SetStateAction<boolean>>;
  readonly setPageSequenceOpen: Dispatch<SetStateAction<boolean>>;
  readonly setStudioUiDensity: (mode: StudioUiDensityMode) => void;
  readonly setZoom: Dispatch<SetStateAction<number>>;
  readonly setZoomLocked: Dispatch<SetStateAction<boolean>>;
  readonly shapeFill: boolean;
  readonly stabilizer: number;
  readonly stabilizerMode: "standard" | "adaptive" | "precision" | "weighted";
  readonly strokeWidth: number;
  readonly symmetryType: "none" | "vertical" | "horizontal" | "radial" | "kaleidoscope" | "silk" | "interval";
  readonly t: (key: string) => string;
  readonly toggleWheelCanvasMode: () => void;
  readonly tool: Tool;
  readonly uiDensityMode: "simple" | "full" | "focus";
  readonly viewBusyReason: string | undefined;
  readonly viewTransformSuppressed: boolean;
  readonly zoom: number;
  readonly zoomInAtLimit: boolean;
  readonly zoomInUnavailableReason: string | undefined;
  readonly zoomLocked: boolean;
  readonly zoomOutAtLimit: boolean;
  readonly zoomOutUnavailableReason: string | undefined;
}
export function renderStudioCanvasStageHud({
  activeCatalogBrushName, activePage, activePageIndex, appSettings, brushOpacity, canvasOnlyMode,
  drawMode, drawShape, enterCanvasOnlyMode, eraserPresetActive, fitCanvasToWidth, isMobile,
  liveDrawPressureStore, mobileImmersive, pageSequenceOpen, pressureCurve, quickShapeActive,
  scale, selected, setCanvasOnlyMode, setPageSequenceOpen, setStudioUiDensity, setZoom,
  setZoomLocked, shapeFill, stabilizer, stabilizerMode, strokeWidth, symmetryType, t,
  toggleWheelCanvasMode, tool, uiDensityMode, viewBusyReason, viewTransformSuppressed,
  zoom, zoomInAtLimit, zoomInUnavailableReason, zoomLocked, zoomOutAtLimit, zoomOutUnavailableReason,
}: StudioCanvasStageHudContext): ReactNode {
  const showDetails = uiDensityMode !== "focus";
  return (
    <Fragment>
      {!canvasOnlyMode && !isMobile ? <StudioStatusBar className={cn("bottom-[calc(0.875rem+var(--studio-page-strip-offset,0px))]", mobileImmersive && "bottom-[calc(5.5rem+env(safe-area-inset-bottom))]")} style={tool === "draw" ? { bottom: "calc(var(--studio-draw-options-height, 3.75rem) + max(0.75rem, env(safe-area-inset-bottom)) + 0.75rem + var(--studio-page-strip-offset, 0px))" } : undefined}>
        {/* 화면 배율은 항상 먼저 보이게 둔다: 좁은 캔버스에서 이 바가 가로로 스크롤돼도 확대·축소·맞춤은 잘리지 않는다. */}
        <StudioHudPill>
          <StudioToolHintTarget hint={viewActionHint("zoomOut")} unavailableReason={zoomOutUnavailableReason} preferredSide="top"><button type="button" className={cn("grid size-11 place-items-center rounded font-semibold text-fg hover:bg-raised hover:text-accent", (viewTransformSuppressed || zoomLocked || zoomOutAtLimit) && "cursor-not-allowed opacity-40")} aria-label={translateBilingualPair("studio.statusBar", "축소", "Zoom out")} aria-disabled={viewTransformSuppressed || zoomLocked || zoomOutAtLimit ? true : undefined} onClick={() => { if (!viewTransformSuppressed && !zoomLocked && !zoomOutAtLimit) setZoom((current) => stepStudioViewZoom(current, -1)); }}>−</button></StudioToolHintTarget>
          <span className="min-w-[2.4rem] text-center font-semibold tabular-nums text-fg">{Math.round(zoom * scale * 100)}%</span>
          <StudioToolHintTarget hint={viewActionHint("zoomIn")} unavailableReason={zoomInUnavailableReason} preferredSide="top"><button type="button" className={cn("grid size-11 place-items-center rounded font-semibold text-fg hover:bg-raised hover:text-accent", (viewTransformSuppressed || zoomLocked || zoomInAtLimit) && "cursor-not-allowed opacity-40")} aria-label={translateBilingualPair("studio.statusBar", "확대", "Zoom in")} aria-disabled={viewTransformSuppressed || zoomLocked || zoomInAtLimit ? true : undefined} onClick={() => { if (!viewTransformSuppressed && !zoomLocked && !zoomInAtLimit) setZoom((current) => stepStudioViewZoom(current, 1)); }}>+</button></StudioToolHintTarget>
        </StudioHudPill>
        <StudioToolHintTarget hint={viewActionHint("fitWidth")} unavailableReason={viewBusyReason} preferredSide="top"><button type="button" onClick={() => { if (!viewTransformSuppressed) fitCanvasToWidth(); }} aria-disabled={viewTransformSuppressed ? true : undefined} className={cn("min-h-11 min-w-11 shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold text-fg-2 hover:bg-raised hover:text-fg", viewTransformSuppressed && "cursor-not-allowed opacity-40")}>{localizeText(t, "맞춤", "studio.canvas.fit")}</button></StudioToolHintTarget>
        <StudioHudPill title={pageDisplayName(activePage, activePageIndex)} className="max-w-[7rem] truncate"><button type="button" aria-expanded={pageSequenceOpen} aria-label={`${pageSequenceOpen ? translateBilingualPair("studio.statusBar", "페이지 시퀀스 닫기", "Close the page list") : translateBilingualPair("studio.statusBar", "페이지 시퀀스 열기", "Open the page list")} · ${pageDisplayName(activePage, activePageIndex)}`} onClick={() => setPageSequenceOpen((current) => !current)} className="inline-flex min-h-11 min-w-11 items-center gap-1 rounded-full px-1.5 text-fg transition-colors hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"><Clapperboard size={STUDIO_ICON_SIZE.subtab} aria-hidden /><span className="truncate">{pageDisplayName(activePage, activePageIndex)}</span></button></StudioHudPill>
        <StudioHudPill title={studioDrawHudToolLabel(tool === "draw" ? drawMode === "eraser" ? { mode: "eraser", widthPx: strokeWidth, ...(eraserPresetActive ? { brushName: activeCatalogBrushName, opacity01: brushOpacity } : {}) } : drawMode === "shape" ? { mode: "shape", shapeLabel: studioShapeKindLabel(drawShape) } : drawMode === "pixel" ? { mode: "pixel" } : { mode: "pen", brushName: activeCatalogBrushName, widthPx: strokeWidth, opacity01: brushOpacity } : tool === "select" ? { mode: "select", selectionLabel: selected ? elementLabel(selected) : null } : { mode: "other", label: String(tool) })} accent={tool === "draw"}>
          {tool === "draw" && drawMode === "eraser" ? <Eraser size={STUDIO_ICON_SIZE.subtab} strokeWidth={1.75} aria-hidden /> : tool === "draw" && drawMode === "shape" ? <Shapes size={STUDIO_ICON_SIZE.subtab} strokeWidth={1.75} aria-hidden /> : tool === "draw" && drawMode === "pixel" ? <Grid3X3 size={STUDIO_ICON_SIZE.subtab} strokeWidth={1.75} aria-hidden /> : tool === "draw" ? <Pencil size={STUDIO_ICON_SIZE.subtab} strokeWidth={1.75} aria-hidden /> : tool === "select" ? <MousePointer2 size={STUDIO_ICON_SIZE.subtab} strokeWidth={1.75} aria-hidden /> : <span className="tabular-nums">{String(tool)}</span>}
          {tool === "draw" ? <span className="max-w-[12rem] truncate tabular-nums">{drawMode === "shape" ? studioShapeKindLabel(drawShape) : drawMode === "pixel" ? "1px" : eraserPresetActive ? `${activeCatalogBrushName} · ${strokeWidth}px · ${Math.round(brushOpacity * 100)}%` : `${strokeWidth}px`}</span> : null}
        </StudioHudPill>
        {showDetails && tool === "draw" && drawMode === "pen" ? <>
          <StudioHudPill title={studioStabilizerHudLabel(stabilizer, stabilizerMode)}><Wind size={STUDIO_ICON_SIZE.subtab} strokeWidth={1.75} aria-hidden /><span className="tabular-nums">{stabilizer}</span></StudioHudPill>
          <StudioHudPill title={studioPressureCurveHudLabel(pressureCurve)}><PenTool size={STUDIO_ICON_SIZE.subtab} strokeWidth={1.75} aria-hidden /><span className="whitespace-nowrap">{studioPressureCurveHudLabel(pressureCurve)}</span></StudioHudPill>
          <Suspense fallback={null}><StudioLivePressureHudPill store={liveDrawPressureStore} /></Suspense>
        </> : null}
        {showDetails && tool === "draw" && drawMode === "shape" && studioShapeFillHudLabel(shapeFill, drawShape) ? <StudioHudPill accent title={localizeText(t, "도형 채우기", "studio.canvas.shapeFill")}><PaintBucket size={STUDIO_ICON_SIZE.subtab} strokeWidth={1.75} aria-hidden /><span className="whitespace-nowrap">{studioShapeFillHudLabel(shapeFill, drawShape)}</span></StudioHudPill> : null}
        {showDetails && tool === "draw" && drawMode !== "pixel" && symmetryType !== "none" ? <StudioHudPill accent title={studioSymmetryHudLabel(symmetryType) ?? translateBilingualPair("studio.statusBar", "대칭", "Symmetry")}><FlipHorizontal2 size={STUDIO_ICON_SIZE.subtab} strokeWidth={1.75} aria-hidden /><span className="whitespace-nowrap">{studioSymmetryHudLabel(symmetryType) ?? translateBilingualPair("studio.statusBar", "대칭", "Symmetry")}</span></StudioHudPill> : null}
        {showDetails && tool === "draw" && quickShapeActive ? <StudioHudPill accent title={t("studio.quickShape.title")}><Compass size={STUDIO_ICON_SIZE.subtab} strokeWidth={1.75} aria-hidden /><span className="whitespace-nowrap">{t("studio.quickShape.title")}</span></StudioHudPill> : null}
        <div className="flex shrink-0 items-center gap-px whitespace-nowrap [word-break:keep-all]" role="group" aria-label={localizeText(t, "레이아웃 모드", "studio.canvas.layoutMode")}>
          {([{ mode: "focus" as const, Icon: Minimize2 }, { mode: "simple" as const, Icon: Square }, { mode: "full" as const, Icon: Maximize2 }] as const).map(({ mode, Icon }) => <button key={mode} type="button" aria-pressed={uiDensityMode === mode} title={`${studioUiDensityLabel(mode, t)} — ${studioUiDensityDescription(mode, t)}`} aria-label={`${studioUiDensityLabel(mode, t)} — ${studioUiDensityDescription(mode, t)}`} onClick={() => { setStudioUiDensity(mode); setStudioCanvasFocusMode(mode === "focus" ? "focus" : "full-tools"); }} className={cn("inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent", uiDensityMode === mode ? "bg-accent text-on-accent" : "text-fg-3 hover:bg-raised hover:text-fg-2")}><Icon size={STUDIO_ICON_SIZE.subtab} strokeWidth={1.75} aria-hidden /><span className="shrink-0 whitespace-nowrap">{studioUiDensityLabel(mode, t)}</span></button>)}
        </div>
        <button type="button" onClick={() => { if (canvasOnlyMode) setCanvasOnlyMode(false); else enterCanvasOnlyMode(); }} aria-label={canvasOnlyMode ? localizeText(t, "도구 보기", "studio.canvas.canvasOnlyModeShowTools") : localizeText(t, "캔버스만 보기", "studio.canvas.canvasOnlyModeShowCanvasOnly")} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold text-fg-3 hover:bg-raised hover:text-fg" title={localizeText(t, "캔버스만 보기 · 도구 숨기기", "studio.canvas.canvasOnlyModeTitle")}>{canvasOnlyMode ? <><Eye size={STUDIO_ICON_SIZE.subtab} aria-hidden /><span>{localizeText(t, "도구", "studio.canvas.canvasOnlyModeTool")}</span></> : <><EyeOff size={STUDIO_ICON_SIZE.subtab} aria-hidden /><span>{localizeText(t, "캔버스만 보기", "studio.canvas.canvasOnlyModeShowCanvasOnly")}</span></>}</button>
        {(showDetails || zoomLocked) && <StudioViewInputModeControls wheelMode={appSettings.mouse.wheel} zoomLocked={zoomLocked} onToggleWheelMode={toggleWheelCanvasMode} onToggleZoomLock={() => setZoomLocked((current) => !current)} />}
      </StudioStatusBar> : null}
    </Fragment>
  );
}
