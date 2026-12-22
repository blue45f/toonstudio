import { STUDIO_ERASER_PRESETS, studioEraserDisplayName } from "../brush/studio-eraser-presets";
import { studioBrushDisplayName } from "../brush/studio-brush-discovery";
import { resolveStudioBrushPresetOperation } from "../brush/brush";
import {
  PRESSURE_CURVE_PRESETS,
  type PressureCurveControlPoints,
  type PressureCurvePresetId,
} from "../drawing/studio-pressure-curve-and-colordrop";
import {
  DEFAULT_QUICK_MENU_SLOTS,
  QUICK_MENU_ACTION_LABELS_EN,
  QUICK_MENU_ACTION_LABELS_KO,
  type QuickMenuActionId,
  type QuickMenuSlot,
} from "../drawing/studio-quickmenu-and-quickshape";
import { loadQuickMenuSlots } from "../drawing/studio-quickmenu-preferences";
import { Compass, Gauge, Minus, Plus, SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

import { studioUiDensityAllows, type StudioUiDensityMode } from "../studio-ui-density";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioToolArtwork } from "../tool-artwork/StudioToolArtwork";
import { normalizeHexColor } from "../color/color-utils";
import { cycleStudioStabilizerStrength } from "../workspace/draw-prefs";
import { drawingCommandShortcut, type DrawingCommandSettings } from "./studio-drawing-command-shortcut";
import { StudioRadialQuickDialTriggerAndHost } from "../shortcuts/StudioRadialQuickDialTriggerAndHost";
import { useStudioDrawingClarity } from "./StudioDrawingClarityContext";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";
import type { StudioContextMiniDockMode } from "./StudioContextMiniDock";
import type { StudioShortcutHudCue } from "./StudioVisualShortcutHud";
import {
  countActiveAuxiliaryTools,
  formatPressurePresetLabel,
  formatStabilizerLabel,
  mapPressurePresetToFoleyCurve,
  readStudioShellHandedness,
  resolveNextPressurePreset,
  resolveNextSymmetryMode,
  stepBrushWidth,
  stepBrushWidthFromWheel,
  syncStudioShellHandedness,
  syncStudioShellZenFocus,
  toggleDrawingHandedness,
  type StudioDrawingErgonomicsSymmetryType,
  type StudioDrawingHandedness,
} from "./studio-drawing-ergonomics-presets";
import { StudioDrawingAuxGuideChips, StudioDrawingInputHudStrip } from "./StudioDrawingInputHudStrip";
import { StudioDrawingErgonomicsOverlays } from "./StudioDrawingErgonomicsOverlays";
import { StudioLiveFoleyFeelControls } from "./StudioLiveFoleyFeelControls";
import { cycleLiveFoleyPreset, getLiveFoleyState, setStudioPressureCurvePreset, subscribeLiveFoleyState } from "./studio-live-stroke-foley-bridge";
import { cycleLiveNibVfxMode, getLiveNibVfxMode, subscribeLiveNibVfxMode } from "./studio-live-nib-vfx-bridge";
import { getStudioRebelleEnvironment, subscribeStudioRebelleEnvironment } from "../brush/studio-rebelle-physics-store";
import { cycleStudioTactileReliefMode, getStudioTactileReliefMode, hydrateInteractiveStudioTactileReliefMode, subscribeStudioTactileReliefMode } from "../brush/studio-tactile-physical-relief-runtime";
import { StudioDrawingOptionsPopoverFrame, StudioDrawingZoomMenu } from "./StudioDrawingOptionsRowControls";
import { StudioDrawingEngineStatusChip, StudioDrawingOptionSegments } from "./StudioDrawingOptionSegments";
import { StudioDrawingTransparentColorButton } from "./StudioDrawingTransparentColorButton";
import { StudioTransparentColorChipMark } from "../workspace/StudioTransparentColorToggle";
import { studioRowPopoverAnchor, useStudioRowPopoverDismiss, type StudioRowPopoverAnchor } from "./use-studio-row-popover";
import type { StudioDrawingOptionActions, StudioDrawingOptionId } from "./studio-drawing-option-commands";
import { loadRadialQuickMenuSlots } from "./studio-radial-quickmenu-preferences";

import "./StudioDrawingJewelChrome.css";

export type { StudioDrawingErgonomicsSymmetryType };

export type StudioDrawingErgonomicsSession = Pick<
  StudioCuttoonEditorViewSession,
  | "activeSurfaceReviewLocked"
  | "pageEditLocked"
  | "canvasInteractionBlocked"
  | "scopedCanvasDrawingAvailable"
  | "tool"
  | "drawMode"
  | "activatePrimaryCanvasTool"
  | "strokeWidth"
  | "setStrokeWidth"
  | "stabilizer"
  | "setStabilizer"
  | "showWebtoonGuides"
  | "setShowWebtoonGuides"
  | "effScale"
  | "setZoom"
  | "zoomLocked"
  | "viewTransformSuppressed"
  | "bg3dOpen"
  | "exportMenuOpen"
  | "setExportMenuOpen"
> & {
  readonly groups?: StudioCuttoonEditorViewSession["groups"];
  readonly masterEditMode?: boolean;
  readonly studioInspectorAsideHandlers?: Pick<StudioCuttoonEditorViewSession["studioInspectorAsideHandlers"], "handleLayerNavigatorAction">;
  readonly studioLeftToolRailHandlers: Pick<StudioCuttoonEditorViewSession["studioLeftToolRailHandlers"], "toggleBg3dEditor">;
  readonly appSettings?: DrawingCommandSettings;
  readonly brush?: string;
  readonly activeCatalogBrush?: {
    readonly id: string;
    readonly name: string;
  };
  readonly brushOpacity?: number;
  readonly brushCatalogSession?: {
    readonly placement: string;
  } | null;
  readonly color?: string;
  readonly setColor?: (hex: string) => void;
  readonly canvasFlipH?: boolean;
  readonly symmetryType?: string;
  readonly changeStudioSymmetryType?: (next: StudioDrawingErgonomicsSymmetryType) => void;
  readonly perspectiveRulerActive?: boolean;
  readonly setPerspectiveRulerActive?: (
    action: boolean | ((current: boolean) => boolean),
  ) => void;
  readonly vanishingPoints?: readonly { readonly id: string; readonly x: number; readonly y: number }[];
  readonly toggleCanvasFlipX?: () => void;
  readonly proDrawPrefs?: { readonly sizeLocked?: boolean };
  readonly studioBrushCatalogHandlers?: {
    readonly toggle?: (
      placement: "desktop-dock" | "mobile-sheet",
      trigger: HTMLButtonElement,
    ) => void;
  };
  readonly studioOptionsBarsHandlers?: {
    readonly toggleSizeLock?: () => void;
    readonly toggleQuickShape?: () => void;
    readonly flipCanvasHorizontal?: () => void;
    readonly openBrushStudio?: (trigger?: HTMLElement | null) => void;
  };
  readonly studioToolBeltContentHandlers?: { readonly setActualPixelView?: () => void };
  readonly pressureCurvePreset?: PressureCurvePresetId;
  readonly onChangePressureCurvePreset?: (
    next: PressureCurvePresetId,
    curve: PressureCurveControlPoints,
  ) => void;
  /** 도형 스냅의 실제 상태. 레일·인스펙터·검색과 같은 세션 값을 읽고 `toggleQuickShape`로 바꾼다. */
  readonly quickShapeActive?: boolean;
  readonly quickMenuSlots?: readonly QuickMenuSlot[];
  readonly onChangeQuickMenuSlots?: (next: readonly QuickMenuSlot[]) => void;
  readonly undo?: () => void;
  readonly redo?: () => void;
  readonly setEyedropperActive?: (next: boolean) => void;
  readonly canvasOnlyMode?: boolean;
  readonly setCanvasOnlyMode?: (action: boolean | ((current: boolean) => boolean)) => void;
  /** 밀도. 없으면 전체(지금 배치)로 본다. 간단히·집중은 옵션 토글을 `옵션` 팝오버로 모은다. */
  readonly uiDensityMode?: StudioUiDensityMode;
  readonly studioMenubarContentHandlers?: { readonly zoomToFit?: () => void };
  /** 채우기는 선택 도구 위에서 켜지는 모드다. 색을 쓰는 도구라 색 칩을 보인다. */
  readonly advancedFillActive?: boolean;
  readonly advancedFillArmed?: boolean;
};

/** 팝오버 안 필기음·펜촉 효과·실물 질감 칩이 눌림으로 보이는지(StudioLiveFoleyFeelControls와 같은 판정). */
function readLiveFeelPressed() {
  const foley = getLiveFoleyState();
  return { foley: !foley.muted && foley.preset !== "silent-focus", nib: getLiveNibVfxMode() !== "off", tactile: getStudioTactileReliefMode() !== "off", foil: getStudioRebelleEnvironment().metallicPigment !== "none" };
}

/** 현재 브러시와 두께를 먼저 배치하고 제작 단계 바로가기·멀티 입력 HUD를 같은 줄 끝에 둔다. */
export function StudioDrawingQuickErgonomicsBar({
  session: s,
  onOptionActions,
  hidePreviewToggle = false,
}: {
  readonly session: StudioDrawingErgonomicsSession;
  /** 옮긴 옵션 토글을 검색(F1·⌘K)에서 실행하도록 처리기를 올려 보낸다. */
  readonly onOptionActions?: (actions: StudioDrawingOptionActions | null) => void;
  /** 행 1 `미리보기`가 이미 보일 때 행 2 중복 미리보기 버튼을 숨긴다. */
  readonly hidePreviewToggle?: boolean;
}) {
  const clarity = useStudioDrawingClarity();
  const bt = useBilingual("studio.drawingClarity");
  const [localPressurePreset, setLocalPressurePreset] = useState<PressureCurvePresetId>("linear");
  const [quickWheelOpen, setQuickWheelOpen] = useState(false);
  const [quickWheelAnchor, setQuickWheelAnchor] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const [miniDockOpen, setMiniDockOpen] = useState(false);
  // 전체: 핵심 7~8개 컨트롤만 행 2에 남기고 저빈도 보조 도구는 `옵션 · N개 켜짐` 팝오버로 접어 둔다.
  const optionsInline = studioUiDensityAllows(s.uiDensityMode ?? "full", "context-aux");
  const [auxState, setAuxState] = useState({ inline: optionsInline, collapsed: true });
  if (auxState.inline !== optionsInline) setAuxState({ inline: optionsInline, collapsed: true });
  const auxCollapsed = auxState.inline === optionsInline ? auxState.collapsed : true;
  const setAuxCollapsed = (next: boolean) => setAuxState({ inline: optionsInline, collapsed: next });
  const [optionsAnchor, setOptionsAnchor] = useState<StudioRowPopoverAnchor | null>(null);
  const [dialTriggerHost, setDialTriggerHost] = useState<HTMLSpanElement | null>(null);
  const optionsTriggerRef = useRef<HTMLElement | null>(null);
  const optionsPanelRef = useRef<HTMLDivElement>(null);
  const optionsPanelId = useId();
  const optionsPopoverOpen = !auxCollapsed && optionsAnchor !== null;
  useStudioRowPopoverDismiss(optionsPopoverOpen, () => setAuxCollapsed(true), [optionsTriggerRef, optionsPanelRef], () => optionsTriggerRef.current);
  const [localZenFocus, setLocalZenFocus] = useState(false);
  const [liveFeel, setLiveFeel] = useState(() => readLiveFeelPressed());
  useEffect(() => {
    const sync = () => setLiveFeel((current) => {
      const next = readLiveFeelPressed();
      return next.foley === current.foley && next.nib === current.nib && next.tactile === current.tactile && next.foil === current.foil ? current : next;
    });
    // 칩이 팝오버 안에 있어 아직 마운트되지 않았어도 저장된 실물 질감 설정을 먼저 읽는다(칩과 같은 수화).
    hydrateInteractiveStudioTactileReliefMode();
    sync();
    const stops = [subscribeLiveFoleyState(sync), subscribeLiveNibVfxMode(sync), subscribeStudioTactileReliefMode(sync), subscribeStudioRebelleEnvironment(sync)];
    return () => stops.forEach((stop) => stop());
  }, []);
  const [handedness, setHandedness] = useState<StudioDrawingHandedness>(() => readStudioShellHandedness());
  const [shortcutCue, setShortcutCue] = useState<StudioShortcutHudCue | null>(null);
  const quickWheelTriggerRef = useRef<HTMLButtonElement>(null);
  const colorInputRef = useRef<HTMLInputElement>(null);
  const miniDockTriggerRef = useRef<HTMLButtonElement>(null);
  const activePressurePreset = s.pressureCurvePreset ?? localPressurePreset;
  const activePressureCurve = PRESSURE_CURVE_PRESETS[activePressurePreset];
  const activeFoleyPressureCurve = mapPressurePresetToFoleyCurve(activePressurePreset);
  const pressurePresetLabel = formatPressurePresetLabel(activePressurePreset, bt);
  const activeQuickShapeEnabled = Boolean(s.quickShapeActive);
  const [localQuickMenuSlots, setLocalQuickMenuSlots] = useState<readonly QuickMenuSlot[]>(() => loadQuickMenuSlots());
  const activeQuickMenuSlots = s.quickMenuSlots ?? localQuickMenuSlots ?? DEFAULT_QUICK_MENU_SLOTS;
  const [radialSlots, setRadialSlots] = useState(() => loadRadialQuickMenuSlots(activeQuickMenuSlots));
  const activeQuickMenuCount = activeQuickMenuSlots.length;
  const zenFocus = s.canvasOnlyMode ?? localZenFocus;
  const pushCue = useCallback((keycap: string, label: string, value?: string) => {
    setShortcutCue({ id: Date.now() + Math.random(), keycap, label, value });
  }, []);
  const blocked = s.activeSurfaceReviewLocked || s.pageEditLocked || (s.canvasInteractionBlocked && s.scopedCanvasDrawingAvailable !== true);
  const blockedReason = s.activeSurfaceReviewLocked
    ? bt("검수 잠금 상태에서는 그리기 옵션을 바꿀 수 없어요", "Drawing options are locked during review")
    : s.pageEditLocked
      ? bt("현재 페이지 편집이 잠겨 있어 옵션을 바꿀 수 없어요", "Page editing is locked")
      : s.canvasInteractionBlocked && s.scopedCanvasDrawingAvailable !== true
        ? bt("현재 편집 권한이 잠겨 있어 그리기 옵션을 바꿀 수 없어요", "Drawing options are currently locked")
        : undefined;
  const sizeLocked = Boolean(s.proDrawPrefs?.sizeLocked);
  const zoomPercent = Math.max(1, Math.round((Number.isFinite(s.effScale) ? s.effScale : 1) * 100));
  const zoomDisabled = Boolean(s.zoomLocked || s.viewTransformSuppressed);
  const zoomDisabledReason = s.zoomLocked
    ? bt("캔버스 배율이 잠겨 있어요", "Canvas zoom is locked")
    : s.viewTransformSuppressed ? bt("현재 보기 변환이 일시 제한되어 있어요", "View transform is temporarily unavailable") : undefined;
  const activeDrawMode = s.tool !== "draw" ? "inactive" : s.drawMode === "eraser" ? "eraser" : s.drawMode === "shape" ? "shape" : s.drawMode === "pixel" ? "pixel" : "pen";
  const roundedWidth = Math.max(1, Math.round(Number.isFinite(s.strokeWidth) ? s.strokeWidth : 4));
  const opacityPercent = Math.max(1, Math.min(100, Math.round((Number.isFinite(s.brushOpacity) ? (s.brushOpacity ?? 1) : 1) * 100)));
  const eraserBrushSelected =
    resolveStudioBrushPresetOperation(s.brush) === "erase" ||
    resolveStudioBrushPresetOperation(s.activeCatalogBrush?.id) === "erase";
  const defaultEraserPreset = STUDIO_ERASER_PRESETS[0];
  const activeBrushName =
    activeDrawMode === "eraser" && !eraserBrushSelected
      ? studioEraserDisplayName(defaultEraserPreset.id, defaultEraserPreset.name, bt) ?? bt("지우개", "Eraser")
      : studioBrushDisplayName(s.activeCatalogBrush?.id, studioEraserDisplayName(s.activeCatalogBrush?.id, s.activeCatalogBrush?.name?.trim(), bt), bt) ||
        (activeDrawMode === "eraser" ? bt("지우개", "Eraser") : bt("G펜", "G-Pen"));
  const brushCatalogOpen = s.brushCatalogSession?.placement === "desktop-dock";
  const normalizedColor = normalizeHexColor(s.color ?? "#111111") ?? "#111111";
  const decrease = drawingCommandShortcut(s.appSettings, "brush-smaller", bt("브러시 크기 줄이기", "Decrease brush size"));
  const increase = drawingCommandShortcut(s.appSettings, "brush-larger", bt("브러시 크기 키우기", "Increase brush size"));
  const widthReadoutId = useId();
  const optionsLiveSummaryId = useId();
  const blockedReasonId = useId();
  const minWidthReasonId = useId();
  const maxWidthReasonId = useId();
  const zoomReasonId = useId();
  const minWidthDisabled = blocked || s.strokeWidth <= 1;
  const maxWidthDisabled = blocked || s.strokeWidth >= 200;
  const minWidthReason = blocked ? blockedReason : s.strokeWidth <= 1 ? bt("이미 가장 얇은 두께예요 (1px)", "Minimum brush size (1px) reached") : undefined;
  const maxWidthReason = blocked ? blockedReason : s.strokeWidth >= 200 ? bt("이미 가장 두꺼운 두께예요 (200px)", "Maximum brush size (200px) reached") : undefined;
  const stabilizerSafe = Math.max(0, Math.min(3, Math.round(Number.isFinite(s.stabilizer) ? s.stabilizer : 0)));
  const stabilizerLabel = formatStabilizerLabel(s.stabilizer, bt);
  const optionsLiveSummary = `${bt("현재 도구", "Current tool")} ${activeBrushName}, ${bt("두께", "Size")} ${roundedWidth}px, ${bt("불투명도", "Opacity")} ${opacityPercent}%, ${stabilizerLabel}, ${bt("배율", "Zoom")} ${zoomPercent}%`;
  // `옵션 · N개 켜짐`의 N은 팝오버 안에서 눌림으로 보이는 토글 수와 같아야 한다(필기음·펜촉 효과·실물 질감 포함).
  const auxCountInput = {
    stabilizer: stabilizerSafe,
    pressurePreset: activePressurePreset,
    quickShapeEnabled: activeQuickShapeEnabled,
    sizeLocked,
    canvasFlipH: Boolean(s.canvasFlipH),
    symmetryType: s.symmetryType,
    perspectiveRulerActive: s.perspectiveRulerActive,
    showWebtoonGuides: s.showWebtoonGuides,
  };
  const liveFeelCount = Object.values(liveFeel).filter(Boolean).length;
  const activeAuxCount = liveFeelCount + countActiveAuxiliaryTools(auxCountInput);
  // 보정·필압·대칭은 늘 보이는 줄이라 `더보기` 개수에서 뺀다.
  const moreActiveCount = liveFeelCount + countActiveAuxiliaryTools({ ...auxCountInput, stabilizer: 0, pressurePreset: "linear", symmetryType: "none" });

  useEffect(() => {
    if (s.pressureCurvePreset) {
      setStudioPressureCurvePreset(mapPressurePresetToFoleyCurve(s.pressureCurvePreset));
    }
  }, [s.pressureCurvePreset]);

  useEffect(() => {
    syncStudioShellZenFocus(zenFocus);
    return () => {
      syncStudioShellZenFocus(false);
    };
  }, [zenFocus]);

  const handleToggleZenFocus = useCallback(() => {
    const next = !zenFocus;
    setLocalZenFocus(next);
    syncStudioShellZenFocus(next);
    s.setCanvasOnlyMode?.(next);
    pushCue("`", bt("캔버스만 보기", "Canvas only"), next ? bt("켬", "On") : bt("끔", "Off"));
  }, [bt, pushCue, s, zenFocus]);

  const handleToggleHandedness = useCallback(() => {
    setHandedness((prev) => {
      const next = toggleDrawingHandedness(prev);
      syncStudioShellHandedness(next);
      pushCue(
        "L",
        bt("레일 방향", "Rail side"),
        next === "left" ? bt("왼손(우측)", "Left (Right rail)") : bt("오른손(좌측)", "Right (Left rail)"),
      );
      return next;
    });
  }, [bt, pushCue]);

  const resetZoomToActualPixel = useCallback(() => {
    if (zoomDisabled) return;
    pushCue("0", bt("배율 맞춤", "Reset zoom"), "100%");
    if (s.studioToolBeltContentHandlers?.setActualPixelView) {
      s.studioToolBeltContentHandlers.setActualPixelView();
      return;
    }
    s.setZoom(1);
  }, [bt, pushCue, s, zoomDisabled]);

  // 퀵 휠 '화면 맞춤'은 원고 전체 보기다(예전에는 100%로 가는 오류가 있었다).
  const fitCanvas = useCallback(() => {
    if (zoomDisabled) return;
    pushCue("0", bt("원고 전체 보기", "Fit draft"));
    if (s.studioMenubarContentHandlers?.zoomToFit) s.studioMenubarContentHandlers.zoomToFit();
    else resetZoomToActualPixel();
  }, [bt, pushCue, resetZoomToActualPixel, s, zoomDisabled]);

  const handleQuickWheelAction = useCallback(
    (actionId: QuickMenuActionId) => {
      pushCue("Q", bt(QUICK_MENU_ACTION_LABELS_KO[actionId], QUICK_MENU_ACTION_LABELS_EN[actionId]));
      if (actionId === "undo") { s.undo?.(); }
      else if (actionId === "cycle-stabilizer") { s.setStabilizer((current) => cycleStudioStabilizerStrength(current)); }
      else if (actionId === "toggle-quickshape") { quickShapeToggleRef.current(); }
      else if (actionId === "toggle-size-lock") { s.studioOptionsBarsHandlers?.toggleSizeLock?.(); }
      else if (actionId === "cycle-symmetry") { s.changeStudioSymmetryType?.(resolveNextSymmetryMode(s.symmetryType)); }
      else if (actionId === "toggle-webtoon-guides") { s.setShowWebtoonGuides((visible) => !visible); }
      else if (actionId === "redo") { s.redo?.(); }
      else if (actionId === "eyedropper") { s.setEyedropperActive?.(true); }
      else if (actionId === "flip-canvas-h") {
        if (s.studioOptionsBarsHandlers?.flipCanvasHorizontal) s.studioOptionsBarsHandlers.flipCanvasHorizontal();
        else s.toggleCanvasFlipX?.();
      } else if (actionId === "fit-canvas") { fitCanvas(); }
      else if (actionId === "toggle-alpha-lock" || actionId === "toggle-clipping-mask" || actionId === "merge-down" || actionId === "clear-layer") {
        const trigger = quickWheelTriggerRef.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : document.body);
        clarity?.open("layers", trigger);
      } else if (actionId === "colordrop-fill") { s.activatePrimaryCanvasTool("draw", "pen"); }
    },
    [bt, clarity, fitCanvas, pushCue, s],
  );

  useEffect(() => {
    const handleGlobalQuickWheelKey = (event: KeyboardEvent) => {
      // 휠 단축키는 Q 하나다. Shift+Q는 빠른 액세스 팔레트 단축키라(studio-page-shortcut-dispatcher) 여기서 휠까지
      // 열면 화면 전체를 덮는 휠 배경이 막 열린 빠른 액세스를 가려 누를 수 없게 된다. 다른 처리기가 이미 쓴 키도 넘긴다.
      if (blocked || event.repeat || event.defaultPrevented || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key !== "q" && event.key !== "Q") return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      event.preventDefault();
      setQuickWheelAnchor(null);
      setQuickWheelOpen((open) => !open);
    };
    window.addEventListener("keydown", handleGlobalQuickWheelKey);
    return () => window.removeEventListener("keydown", handleGlobalQuickWheelKey);
  }, [blocked]);

  const cycleStabilizer = () => s.setStabilizer((current) => cycleStudioStabilizerStrength(current));
  const applyPressurePreset = (next: PressureCurvePresetId) => {
    setLocalPressurePreset(next);
    setStudioPressureCurvePreset(mapPressurePresetToFoleyCurve(next));
    s.onChangePressureCurvePreset?.(next, PRESSURE_CURVE_PRESETS[next]);
  };
  const toggleQuickShape = () => s.studioOptionsBarsHandlers?.toggleQuickShape?.();
  const quickShapeToggleRef = useRef(toggleQuickShape);
  useEffect(() => { quickShapeToggleRef.current = toggleQuickShape; });
  const toggleOptions = (trigger: HTMLElement) => {
    optionsTriggerRef.current = trigger;
    setOptionsAnchor(studioRowPopoverAnchor(trigger));
    setAuxCollapsed(!auxCollapsed);
  };
  const drawingTool = s.tool === "draw";
  const colorTool = (drawingTool && activeDrawMode !== "eraser") || Boolean(s.advancedFillActive || s.advancedFillArmed);
  const optionRunRef = useRef<Partial<Record<StudioDrawingOptionId, () => void>>>({});
  const optionRuns: Partial<Record<StudioDrawingOptionId, () => void>> = {
    stabilizer: cycleStabilizer,
    quickshape: toggleQuickShape,
    "size-lock": s.studioOptionsBarsHandlers?.toggleSizeLock,
    foley: () => { cycleLiveFoleyPreset(); },
    "nib-vfx": () => { cycleLiveNibVfxMode(); },
    tactile: () => { cycleStudioTactileReliefMode(); },
    symmetry: s.changeStudioSymmetryType ? () => s.changeStudioSymmetryType?.(resolveNextSymmetryMode(s.symmetryType)) : undefined,
    "quick-wheel": () => { setQuickWheelAnchor(null); setQuickWheelOpen((open) => !open); },
    "mini-dock": () => setMiniDockOpen((open) => !open),
    zen: handleToggleZenFocus,
    handedness: handleToggleHandedness,
    // 색 칩은 집중 화면 구성 등에서 숨을 수 있다. 검색에서 고르면 펜을 들고 같은 색 칩을 연다.
    color: s.setColor ? () => {
      if (!colorTool) s.activatePrimaryCanvasTool("draw", "pen");
      requestAnimationFrame(() => {
        const input = colorInputRef.current;
        try { input?.showPicker(); } catch { input?.click(); }
      });
    } : undefined,
  };
  useEffect(() => { optionRunRef.current = optionRuns; });
  useEffect(() => {
    if (!onOptionActions) return;
    onOptionActions({
      run: (id) => {
        const action = optionRunRef.current[id];
        if (!action) return false;
        action();
        return true;
      },
      blocked,
      blockedReason,
    });
    return () => onOptionActions(null);
  }, [blocked, blockedReason, onOptionActions]);

  const zoomKeycap = (id: "fit-view" | "actual-size-view") =>
    drawingCommandShortcut(s.appSettings, id, "").title.split(" · ")[1]?.replace("Ctrl/⌘+", "⌘");
  const optionsStrip = (
    <StudioDrawingInputHudStrip
      layout={optionsInline ? "inline" : "options"}
      showOptions={optionsInline || drawingTool}
      optionsPanelId={optionsPopoverOpen ? optionsPanelId : undefined}
      activeAuxCount={activeAuxCount}
      auxCollapsed={auxCollapsed}
      onToggleAuxCollapsed={toggleOptions}
      zenFocus={zenFocus}
      onToggleZenFocus={handleToggleZenFocus}
      handedness={handedness}
      onToggleHandedness={handleToggleHandedness}
      tool={s.tool}
      blocked={blocked}
      hidePreviewToggle={hidePreviewToggle}
    />
  );
  const auxGuideChips = (
    <StudioDrawingAuxGuideChips
      session={s} blocked={blocked} blockedReason={blockedReason} blockedReasonId={blockedReasonId}
      quickShapeEnabled={activeQuickShapeEnabled} quickMenuSlotCount={activeQuickMenuCount} onToggleQuickShape={toggleQuickShape} cyclingChips={optionsInline}
    />
  );
  const wrapOptions = (pod: ReactNode) => !optionsAnchor ? null
    : <StudioDrawingOptionsPopoverFrame id={optionsPanelId} anchor={optionsAnchor} panelRef={optionsPanelRef}>{pod}</StudioDrawingOptionsPopoverFrame>;
  const miniDockMode: StudioContextMiniDockMode = s.bg3dOpen ? "bg3d" : activeDrawMode === "eraser" ? "eraser" : s.tool === "select" ? "select" : "pen";

  return (
    <div
      className="studio-drawing-ergonomics-bar"
      role="toolbar"
      aria-label={bt(
        "그리기 옵션 · 빠른 작업 동선과 브러시 보조",
        "Drawing options · Quick workflow and brush ergonomics",
      )}
      data-own-control-size="true"
      data-studio-quick-ergonomics="true"
      data-studio-draw-options="true"
      data-studio-active-draw-mode={activeDrawMode}
      data-studio-compact-aux-collapsed={auxCollapsed ? "true" : "false"}
      data-studio-context-aux={optionsInline ? "inline" : "popover"}
      data-studio-zen-focus={zenFocus ? "true" : "false"}
      data-studio-handedness={handedness}
    >
      {/* 포드 2: 브러시 · 두께 · 주 색 인스트루먼트 포드 */}
      <div
        className="studio-drawing-instrument-pod studio-drawing-instrument-pod--brush"
        role="group"
        data-studio-instrument-pod="brush"
        aria-label={bt("브러시, 두께 및 주 색", "Brush, size, and primary color")}
      >
        {optionsInline || drawingTool ? <button
          type="button"
          className="studio-drawing-ergonomics-chip"
          disabled={blocked}
          aria-expanded={brushCatalogOpen}
          aria-haspopup="dialog"
          aria-describedby={blocked && blockedReason ? blockedReasonId : undefined}
          data-studio-disabled-reason={blocked && blockedReason ? blockedReason : undefined}
          aria-label={
            activeDrawMode === "eraser"
              ? `${bt("현재 도구", "Current tool")} ${activeBrushName}, ${roundedWidth}px, ${bt("지우기 강도", "Erase opacity")} ${opacityPercent}%, ${bt("지우개 선택 열기", "Open eraser picker")}`
              : `${bt("현재 도구", "Current tool")} ${activeBrushName}, ${roundedWidth}px, ${bt("불투명도", "Opacity")} ${opacityPercent}%, ${bt("브러시 선택 열기", "Open brush picker")}`
          }
          data-studio-brush-active-pill="true"
          data-studio-active-tool-summary={activeDrawMode === "eraser" ? "eraser" : "pen"}
          data-studio-core-draw-control="brush"
          onClick={(event) => {
            if (s.tool !== "draw") {
              s.activatePrimaryCanvasTool("draw", "pen");
            }
            if (s.studioBrushCatalogHandlers?.toggle) {
              s.studioBrushCatalogHandlers.toggle("desktop-dock", event.currentTarget);
              return;
            }
            clarity?.open("brush", event.currentTarget);
          }}
          data-tooltip={bt("브러시", "Brushes")}
          data-tooltip-description={blocked ? undefined : bt("펜과 지우개 종류를 골라요.", "Pick a pen or eraser.")}
        >
          <span
            aria-hidden="true"
            className="studio-drawing-ergonomics-dot"
            style={{
              backgroundColor: activeDrawMode === "eraser" ? "var(--color-fg-3)" : normalizedColor,
              opacity: opacityPercent / 100,
            }}
          />
          <span className="studio-drawing-brush-label">{bt("브러시", "Brushes")}</span><span className="studio-drawing-brush-name">{activeBrushName}</span>
          <StudioToolArtwork tool={activeDrawMode === "eraser" ? "eraser" : activeDrawMode === "pen" ? "pen" : "brush"} className="studio-brush-picker-art" />
        </button> : null}

        {/* 간단히: 두께는 가장자리 세로 슬라이더와 [ ] 키로 */}
        {optionsInline ? <div
          className="studio-drawing-stepper"
          role="group"
          aria-label={bt("브러시 두께 빠른 조절", "Quick brush size control")}
          data-studio-brush-width-wheel="true"
          onWheel={(event) => {
            if (blocked || event.deltaY === 0) return;
            event.preventDefault();
            s.setStrokeWidth((current) => {
              const next = stepBrushWidthFromWheel(current, event.deltaY, event.shiftKey);
              pushCue("Wheel", bt("브러시 두께", "Brush size"), `${next}px`);
              return next;
            });
          }}
        >
          <button
            type="button"
            className="studio-drawing-stepper-btn"
            disabled={minWidthDisabled}
            onClick={() => s.setStrokeWidth((current) => stepBrushWidth(current, -1))}
            aria-label={bt("브러시 크기 줄이기", "Decrease brush size")}
            aria-describedby={minWidthDisabled && minWidthReason ? (blocked ? blockedReasonId : minWidthReasonId) : widthReadoutId}
            data-studio-disabled-reason={minWidthDisabled ? minWidthReason : undefined}
            data-tooltip={decrease.label}
            data-tooltip-shortcut={decrease.display}
            aria-keyshortcuts={decrease["aria-keyshortcuts"]}
          >
            <Minus size={17} aria-hidden />
          </button>
          <button
            id={widthReadoutId}
            type="button"
            className="studio-drawing-stepper-readout"
            onClick={(event) => clarity?.open("brush", event.currentTarget)}
            aria-label={`${bt("현재 브러시 두께", "Current brush size")} ${roundedWidth}px`}
            aria-expanded={clarity?.panel === "brush"}
            data-tooltip={bt("두께", "Size")}
            data-tooltip-description={bt("누르면 브러시 설정이 열려요. 휠로 두께를 바꿔요.", "Opens brush settings. Scroll to change size.")}
          >
            <span>{bt("두께", "Size")} {roundedWidth}px</span>
          </button>
          <button
            type="button"
            className="studio-drawing-stepper-btn"
            disabled={maxWidthDisabled}
            onClick={() => s.setStrokeWidth((current) => stepBrushWidth(current, 1))}
            aria-label={bt("브러시 크기 키우기", "Increase brush size")}
            aria-describedby={maxWidthDisabled && maxWidthReason ? (blocked ? blockedReasonId : maxWidthReasonId) : widthReadoutId}
            data-studio-disabled-reason={maxWidthDisabled ? maxWidthReason : undefined}
            data-tooltip={increase.label}
            data-tooltip-shortcut={increase.display}
            aria-keyshortcuts={increase["aria-keyshortcuts"]}
          >
            <Plus size={17} aria-hidden />
          </button>
        </div> : null}

        {s.setColor && (optionsInline || colorTool) ? (
          <span
            className="studio-drawing-color-swatch-ring"
            data-studio-color-swatch-ring="true"
            data-disabled={blocked ? "true" : undefined}
          >
            <span
              className="studio-drawing-color-swatch-fill"
              style={{ backgroundColor: normalizedColor }}
              aria-hidden="true"
            />
            <StudioTransparentColorChipMark className="inset-[11px] rounded-full" />
            <input
              ref={colorInputRef}
              type="color"
              className="studio-drawing-ergonomics-color"
              aria-label={bt("주 색 선택", "Select primary color")}
              aria-describedby={blocked && blockedReason ? blockedReasonId : undefined}
              data-studio-disabled-reason={blocked && blockedReason ? blockedReason : undefined}
              data-tooltip={bt("색", "Color")}
              data-tooltip-description={blocked ? undefined : bt("선과 채우기에 쓸 색을 골라요.", "Pick the color for lines and fills.")}
              disabled={blocked}
              value={normalizedColor}
              onChange={(event) => s.setColor?.(event.currentTarget.value)}
            />
          </span>
        ) : null}
        {activeDrawMode === "pen" ? <StudioDrawingTransparentColorButton settings={s.appSettings} disabledReason={blockedReason} disabledReasonId={blockedReasonId} /> : null}
        {optionsInline ? null : optionsStrip}
      </div>

      {/* 포드 3: 필기감 핵심(보정·필압)만 행 2에 유지하고, 저빈도 보조·보기 도구는 `옵션` 팝오버로 모은다 */}
      {optionsInline ? <div
        className="studio-drawing-instrument-pod studio-drawing-instrument-pod--feel"
        role="group"
        data-studio-instrument-pod="feel"
        aria-label={bt("필기감 및 보조 도구", "Stroke feel and auxiliary guides")}
      >
        <div className="studio-drawing-stabilizer-group" role="group" aria-label={bt("손떨림 보정 강도 조절", "Stroke stabilizer control")}>
          <button
            type="button"
            className="studio-drawing-ergonomics-chip"
            disabled={blocked}
            aria-pressed={s.stabilizer > 0}
            aria-describedby={blocked && blockedReason ? blockedReasonId : undefined}
            data-studio-disabled-reason={blocked && blockedReason ? blockedReason : undefined}
            onClick={cycleStabilizer}
            data-tooltip={bt("손떨림 보정", "Stabilizer")}
            data-tooltip-description={blocked ? undefined : bt("누를 때마다 끔·약함·표준·강함으로 바뀌어요.", "Each press steps Off, Low, Std, High.")}
          >
            <SlidersHorizontal size={17} strokeWidth={1.75} aria-hidden />
            <span>{stabilizerLabel}</span>
          </button>
          <input
            type="range"
            min={0}
            max={3}
            step={1}
            disabled={blocked}
            aria-label={bt("손떨림 보정 슬라이더", "Stabilizer strength slider")}
            aria-valuetext={stabilizerLabel}
            aria-describedby={blocked && blockedReason ? blockedReasonId : undefined}
            value={stabilizerSafe}
            onChange={(event) => s.setStabilizer(Number(event.currentTarget.value))}
            className="studio-drawing-stabilizer-slider"
          />
        </div>

        <button
          type="button"
          className="studio-drawing-ergonomics-chip"
          disabled={blocked}
          aria-pressed={activePressurePreset !== "linear"}
          aria-describedby={blocked && blockedReason ? blockedReasonId : undefined}
          data-studio-disabled-reason={blocked && blockedReason ? blockedReason : undefined}
          data-studio-pressure-preset={activePressurePreset}
          data-studio-pressure-curve={activeFoleyPressureCurve}
          data-studio-pressure-bezier={`${activePressureCurve.x1},${activePressureCurve.y1},${activePressureCurve.x2},${activePressureCurve.y2}`}
          onClick={() => applyPressurePreset(resolveNextPressurePreset(activePressurePreset))}
          data-tooltip={bt("필압", "Pressure")}
          data-tooltip-description={blocked ? undefined : bt("누를 때마다 표준·부드러움·단단함·강약으로 바뀌어요.", "Each press steps Linear, Soft, Firm, Expressive.")}
        >
          <Gauge size={17} aria-hidden />
          <span>{pressurePresetLabel}</span>
        </button>
      </div> : null}

      {optionsPopoverOpen && optionsAnchor ? wrapOptions(<div
        className="studio-drawing-instrument-pod studio-drawing-instrument-pod--feel"
        role="group"
        data-studio-instrument-pod={optionsInline ? undefined : "feel"}
        aria-label={bt("필기감 및 보조 도구", "Stroke feel and auxiliary guides")}
      >
        {optionsInline ? (
          <StudioLiveFoleyFeelControls blocked={blocked} blockedReason={blockedReason} blockedReasonId={blockedReasonId} hidePressureChip onPushCue={pushCue} />
        ) : (
          <StudioDrawingOptionSegments blocked={blocked} blockedReasonId={blockedReasonId} stabilizer={stabilizerSafe} onStabilizer={(next) => s.setStabilizer(next)}
            pressurePreset={activePressurePreset} onPressurePreset={applyPressurePreset} symmetry={s.symmetryType} onSymmetry={s.changeStudioSymmetryType} onPushCue={pushCue} drawMode={activeDrawMode} moreActiveCount={moreActiveCount}>
            {auxGuideChips}<StudioDrawingEngineStatusChip />
          </StudioDrawingOptionSegments>
        )}
        {optionsInline ? auxGuideChips : null}
        {optionsInline ? (
          <>
            <button
              ref={quickWheelTriggerRef}
              type="button"
              className="studio-drawing-ergonomics-chip"
              disabled={blocked}
              aria-pressed={quickWheelOpen}
              aria-keyshortcuts="Q"
              data-studio-quick-wheel-trigger="true" data-studio-compact-icon-chip="true" data-studio-aux-control="true"
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setQuickWheelAnchor({ x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.bottom + 112) });
                setQuickWheelOpen((open) => !open);
              }}
              data-tooltip={bt("퀵 휠", "Quick wheel")}
              data-tooltip-shortcut="Q"
            >
              <Compass size={17} aria-hidden />
              <span>{bt("퀵 휠", "Wheel")}</span>
            </button>
            <span ref={setDialTriggerHost} className="contents" />
            <button
              ref={miniDockTriggerRef}
              type="button"
              className="studio-drawing-ergonomics-chip"
              disabled={blocked}
              aria-pressed={miniDockOpen}
              data-studio-mini-dock-toggle="true" data-studio-compact-icon-chip="true" data-studio-aux-control="true"
              onClick={() => setMiniDockOpen((open) => !open)}
              data-tooltip={bt("미니 독", "Mini dock")}
              data-tooltip-description={bt("두께·불투명도를 바꾸는 작은 바를 열고 닫아요.", "Opens or closes the small size and opacity bar.")}
            >
              <SlidersHorizontal size={17} aria-hidden />
              <span>{bt("미니 독", "Mini dock")}</span>
            </button>
          </>
        ) : null}
      </div>) : null}

      {/* 포드 4(좌): 배율 · 집중 · 방향 뷰 캡슐 (8방향 다이얼 호스트는 상시 유지, 버튼은 전체 밀도 `옵션` 팝오버로 이동) */}
      <div
        className="studio-drawing-instrument-pod studio-drawing-instrument-pod--view"
        role="group"
        data-studio-instrument-pod="view"
        aria-label={bt("배율, 집중 및 보기 도구", "Zoom, focus, and view tools")}
      >
        {optionsInline ? <button
          type="button"
          className="studio-drawing-ergonomics-chip studio-drawing-ergonomics-chip--zoom"
          disabled={zoomDisabled}
          aria-pressed={zoomPercent === 100}
          aria-describedby={zoomDisabled && zoomDisabledReason ? zoomReasonId : undefined}
          data-studio-disabled-reason={zoomDisabled && zoomDisabledReason ? zoomDisabledReason : undefined}
          onClick={resetZoomToActualPixel}
          aria-label={`${bt("캔버스 배율", "Canvas zoom")} ${zoomPercent}% · ${bt("100% 실제 크기로 맞추기", "Reset to 100%")}`}
          data-tooltip={bt("실제 크기 100%", "Actual size 100%")}
        >
          <span>{zoomPercent}%</span>
        </button> : (
          <StudioDrawingZoomMenu
            zoomPercent={zoomPercent}
            disabled={zoomDisabled}
            disabledReason={zoomDisabledReason}
            disabledReasonId={zoomReasonId}
            onFit={fitCanvas}
            onActualSize={resetZoomToActualPixel}
            onZoomIn={() => s.setZoom((current) => Math.min(8, current * 1.25))}
            onZoomOut={() => s.setZoom((current) => Math.max(0.1, current / 1.25))}
            fitKeycap={zoomKeycap("fit-view")}
            actualKeycap={zoomKeycap("actual-size-view")}
          />
        )}

        <StudioRadialQuickDialTriggerAndHost
          session={s}
          blocked={blocked}
          onPushCue={pushCue}
          onResetZoom={resetZoomToActualPixel}
          hideTrigger={optionsInline && !optionsPopoverOpen}
          triggerTarget={optionsInline ? dialTriggerHost : undefined}
        />

        {optionsInline ? optionsStrip : null}
      </div>

      <StudioDrawingErgonomicsOverlays
        session={s}
        bt={bt}
        blocked={blocked}
        miniDockOpen={miniDockOpen}
        miniDockMode={miniDockMode}
        roundedWidth={roundedWidth}
        opacityPercent={opacityPercent}
        stabilizerSafe={stabilizerSafe}
        normalizedColor={normalizedColor}
        quickWheelOpen={quickWheelOpen}
        setQuickWheelOpen={setQuickWheelOpen}
        quickWheelAnchor={quickWheelAnchor}
        setQuickWheelAnchor={setQuickWheelAnchor}
        activeBrushName={activeBrushName}
        activeQuickMenuSlots={activeQuickMenuSlots}
        radialSlots={radialSlots}
        setRadialSlots={setRadialSlots}
        setLocalQuickMenuSlots={setLocalQuickMenuSlots}
        shortcutCue={shortcutCue}
        pushCue={pushCue}
        onOpenLayers={() => clarity?.open("layers", miniDockTriggerRef.current ?? document.body)}
        onQuickWheelAction={handleQuickWheelAction}
      />

      {blocked && blockedReason ? <span id={blockedReasonId} className="sr-only">{blockedReason}</span> : null}
      {!blocked && s.strokeWidth <= 1 && minWidthReason ? <span id={minWidthReasonId} className="sr-only">{minWidthReason}</span> : null}
      {!blocked && s.strokeWidth >= 200 && maxWidthReason ? <span id={maxWidthReasonId} className="sr-only">{maxWidthReason}</span> : null}
      {zoomDisabled && zoomDisabledReason ? <span id={zoomReasonId} className="sr-only">{zoomDisabledReason}</span> : null}
      <span
        id={optionsLiveSummaryId}
        className="sr-only"
        aria-live="polite"
        aria-atomic="true"
        data-studio-options-live-summary="true"
      >
        {optionsLiveSummary}
      </span>
    </div>
  );
}
