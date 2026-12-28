import { useStudioMobileDockChromeFlags } from "./hardware/studio-mobile-chrome-flags";
import { useStudioMobileDockMetrics } from "./hardware/useStudioMobileDockMetrics";
import { useStudioDockPressFeedback } from "./studio-cuttoon-editor/use-studio-dock-press-feedback";
import { useIsTablet } from "@/shared/hooks/use-media-query";
import { studioSelectionCommandsInOptionRow, useStudioDrawingClarity } from "./studio-cuttoon-editor/StudioDrawingClarityContext";
import {
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronUp,
  Download,
  Copy,
  Files,
  Grid3X3,
  Hand,
  Layers,
  Lock,
  LockOpen,
  MessageCircle,
  MessageSquareText,
  Minus,
  MousePointer2,
  Maximize2,
  PaintBucket,
  Palette,
  Plus,
  Redo2,
  RotateCcw,
  Scissors,
  Search,
  SlidersHorizontal,
  Square,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { Suspense, memo, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { StudioDualColorWell } from "./workspace/StudioDualColorWell";
import { StudioTransparentColorChipMark } from "./workspace/StudioTransparentColorToggle";
import { useStudioColorWorkspace } from "./color/StudioColorWorkspaceContext";
import { requestStudioAllTools } from "./inspector/toolbar-channel";
import { hasMarketplaceBrushStudioIntent } from "./assets/marketplace-brush-studio-intent";
import { preloadStudioAssetToolPopoverBody } from "./workspace/tool-belt-lazy-ui";
import { studioTouchGestureHint } from "./studio-cuttoon-editor/studio-palm-rejection";
import type { StudioTouchTapPreferences } from "./studio-cuttoon-editor/studio-touch-gesture-policy";
import { StudioToolArtwork } from "./tool-artwork/StudioToolArtwork";
import { STUDIO_DRAW_SHAPE_PICKER_KINDS } from "./brush/studio-draw-hud";
import { StudioMobileQuickSwatches } from "./color/StudioMobileQuickSwatches";
import { StudioMobileBrushTuning } from "./studio-cuttoon-editor/StudioMobileBrushTuning";
import { resolveStudioBrushPresetOperation } from "./brush/brush";
import { StudioContextActionButton, StudioDockButton, StudioDockNavButton } from "./workspace/chrome-tool-buttons";
import { elementLabel } from "./workspace/element-label";
import { requestStudioCommandSearch } from "./studio-help-center-channel";
import { preloadStudioInspectorDrawingSurface } from "./inspector/inspector-aside-loader";
import { localizeStudioText } from "./workspace/localize-text";
import { frozenStatus4Text } from "./studio-media-poser-status-i18n";
import {
  STUDIO_MOBILE_DRAW_SHEET_COMPACT_MIN_HEIGHT,
  STUDIO_MOBILE_DRAW_SHEET_DEFAULT_SNAP,
  STUDIO_MOBILE_PAGES_SHEET_ID,
  STUDIO_MOBILE_SHEET_DEFAULT_SNAP,
  studioMobileSheetHeight,
  studioMobileSheetSizeStyle,
  type StudioMobileSheetSnap,
} from "./hardware/mobile-sheet-snap";
import { STUDIO_EASE } from "./studio-panel-ui";
import { StudioMobileFilterSelect } from "./filter/StudioMobileFilterSelect";
import { StudioMobileDrawModeSelector } from "./studio-cuttoon-editor/StudioMobileDrawModeSelector";
import { StudioMobileBrushQuickBridge } from "./studio-shell/StudioMobileBrushQuickBridge";
import { StudioCanvasGestureGuidePopover } from "./studio-shell/StudioCanvasGestureGuidePopover";
import { triggerTactileTick } from "./studio-shell/studio-tactile-feedback";
import { eraseToIntersectionLabel, eraseToIntersectionTip } from "./drawing/vector-erase-labels";
import { StudioColorBlindPreviewToggle } from "./StudioColorBlindPreviewToggle";
import { StudioEraserQuickPicker } from "./workspace/StudioEraserQuickPicker";
import { studioBrushDisplayName } from "./brush/studio-brush-discovery";
import { studioEraserDisplayName, studioQuickEraserId } from "./brush/studio-eraser-presets";
import { imageToolReason } from "./inspector/image-tool-reasons";
import { StudioLineCorrectionControls } from "./workspace/StudioLineCorrectionControls";
import { StudioMobileFillBar } from "./workspace/StudioMobileFillBar";
import {
  StudioLivingInkControls,
  type StudioLivingInkControlsProps,
} from "./StudioLivingInkControls";
import { StudioSavedBrushShelf } from "./workspace/StudioSavedBrushShelf";
import type {
  StudioBrushDefaultRestoreDirection,
  StudioBrushDefaultRestoreTransaction,
} from "./brush/studio-brush-default-restore";
import type {
  NormalizedStudioBrushDynamicsSettings,
  StudioBrushDynamicsPresetId,
} from "./brush/studio-brush-dynamics";
import type { StudioBrushEngineProgramSet } from "./brush/studio-brush-engine-program-set";
import type {
  DeletedBrushRecord,
  StudioBrushSnapshot,
  StudioBrushStampTuning,
  StudioSavedBrush,
} from "./brush/studio-brush-library";
import type {
  StudioBrushCatalogCloseReason,
  StudioBrushCatalogPlacement,
  StudioBrushCatalogRestoredView,
} from "./brush/StudioBrushLibrarySheet";
import type { StudioStabilizerMode } from "./brush/studio-stroke-stabilizer";
import type { StudioBrushDefaultRestoreViewState } from "./brush/useStudioBrushBaselineController";
import type { StudioFilterKind } from "./filter/studio-filter-menu";
import type { BrushPreset } from "./brush/brush";
import type { CvdMode } from "./studio-color-vision-model";
import type { StudioBrushTrayItem } from "./workspace/creative-ux";
import type {
  DrawMode,
  DrawShapeKind,
  StudioMenu,
  Tool,
} from "./workspace/editor-tool-model";
import type { El } from "./studio-element-model";
import type { StudioInspectorRoute } from "./studio-inspector-layout";
import { StudioMobileQuickModeSlot } from "./studio-cuttoon-editor/StudioMobileQuickModeSlot";
import type { StudioProDrawPrefs } from "./workspace/draw-prefs";
import type { StudioWorkspaceState } from "./studio-workspaces";
import { useI18n, useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const ZOOM_MIN = 0.2;
const ZOOM_MAX = 5;
const MOBILE_DRAW_SETTINGS_ID = "studio-mobile-draw-settings";
const MOBILE_WORKSPACE_TOOLS_ID = "studio-mobile-workspace-tools";
type StudioDrawSheetStyle = CSSProperties & {
  "--studio-draw-sheet-height": string;
  "--studio-draw-sheet-reserved-bottom": string;
};
function clampZoom(z: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 20) / 20));
}
function studioDrawSheetSizeStyle(
  snap: StudioMobileSheetSnap,
  keyboardInset: number,
): StudioDrawSheetStyle {
  // 작은 화면에서 rem 기준이 줄어도 44px 터치 목표와 안전 영역은 그대로 남긴다.
  // 펼침 메뉴는 도크 위에 겹치므로 한 줄 도크 실측치와 64px 최소 여백만 예약한다.
  const reservedBottom =
    `calc(max(var(--studio-canvas-bottom-inset, 7rem), var(--studio-mobile-dock-measured-height, 0px), calc(64px + env(safe-area-inset-bottom))) + ${keyboardInset}px)`;
  const height = studioMobileSheetHeight(
    snap, reservedBottom,
    snap === "compact" ? STUDIO_MOBILE_DRAW_SHEET_COMPACT_MIN_HEIGHT : undefined,
  );
  return {
    "--studio-draw-sheet-height": height,
    "--studio-draw-sheet-reserved-bottom": reservedBottom,
    bottom: "var(--studio-draw-sheet-reserved-bottom)",
    height: "var(--studio-draw-sheet-height)",
    maxHeight: "var(--studio-draw-sheet-height)",
    scrollPaddingTop: "calc(var(--studio-mobile-draw-header-height, 5rem) + 0.75rem)",
    scrollPaddingBottom: "0.75rem",
  };
}
export interface StudioBrushCatalogHandlers {
  selectionLifecycle?: (event: import("./brush/studio-pending-catalog-input").StudioBrushSelectionLifecycle) => void;
  close: (
    reason: StudioBrushCatalogCloseReason
  ) => void;
  selectBrushId: (brushId: string) => void;
  toggle: (
    placement: StudioBrushCatalogPlacement,
    trigger: HTMLButtonElement
  ) => void;
  toggleFavorite: (brushId: string) => void;
  /** Records where the artist left the catalogue so the next visit reopens there. */
  rememberView?: (view: StudioBrushCatalogRestoredView, operation?: "paint" | "erase", ownerScope?: string) => void;
}

export interface StudioMobileEditingDockHandlers {
  openSelectionTransform?: () => void;
  activateCanvasTool: (
    tool: "select" | "draw",
    drawMode?: DrawMode
  ) => void;
  applyBuiltInBrushPreset: (preset: BrushPreset) => void;
  /** 엔진 조합 변경 — 브러시 스튜디오의 조합 탭이 호출한다. */
  onBrushEngineProgramsChange?: (next: StudioBrushEngineProgramSet | null) => void;
  applyBrushDefaultRestoreTransaction: (
    transaction: StudioBrushDefaultRestoreTransaction,
    direction: StudioBrushDefaultRestoreDirection,
  ) => void;
  applyDynamicsPreset: (id: StudioBrushDynamicsPresetId, settings: NormalizedStudioBrushDynamicsSettings) => void;
  applySavedBrush: (saved: StudioSavedBrush) => void;
  dismissBrushManager: () => void;
  dismissMobileHint: () => void;
  duplicateSelected: () => void;
  /** 선택한 말풍선·글자를 캔버스 위 편집기로 연다(데스크톱 선택 옵션 바와 같은 구현). */
  editSelectionText: () => void;
  fitCanvasToWidth: () => void;
  openBrushManager: (launcher: HTMLButtonElement) => void;
  openInspectorRoute: (
    route: StudioInspectorRoute, mobileSheetTarget?: StudioMobileSheet | null, options?: { readonly revealCompactClarity?: boolean },
  ) => void;
  openStudioFilter: (kind: StudioFilterKind) => void;
  queueBrushDelete: (deleted: DeletedBrushRecord) => void;
  redo: () => void;
  removeSelected: () => void;
  reorder: (dir: "front" | "back" | "forward" | "backward") => void;
  restoreBrushDefaults: () => void;
  toggleAdvancedFill: () => void;
  /** 선택(그룹 상속 포함)의 잠금을 토글한다 — 데스크톱 선택 명령 레인과 같은 구현. */
  toggleSelectionLock: () => void;
  toggleStudioCommentPinPlacement: () => void;
  undo: () => void;
  handleDownload?: () => void;
}

export interface StudioMobileEditingDockUi {
  StudioBrushLibraryPanel: typeof import("./studio-page-lazy-ui").StudioBrushLibraryPanel;
  StudioBrushStudio: typeof import("./studio-page-lazy-ui").StudioBrushStudio;
  StudioMobileSheetHandle: typeof import("./hardware/StudioMobileSheetHandle").StudioMobileSheetHandle;
  StudioShapePickerGrid: typeof import("./studio-page-lazy-ui").StudioShapePickerGrid;
  StudioUnifiedBrushPicker: typeof import("./studio-page-lazy-ui").StudioUnifiedBrushPicker;
  loadStudioBrushStudio: typeof import("./studio-page-lazy-ui").loadStudioBrushStudio;
}

export type StudioMobileSheet =
  | "draw"
  | "pages"
  | "props"
  | "brushes"
  | "color-vision"
  | null;

export interface StudioMobileEditingDockProps {
  touchPreferences: StudioTouchTapPreferences;
  activeCatalogBrushId: string;
  activeCatalogBrushName: string;
  activeSavedBrushId: string | null;
  activeSurfaceReviewLocked: boolean;
  advancedFillActive: boolean;
  advancedFillUnsupportedReason: string | null;
  brush: string;
  brushCatalogHandlers: StudioBrushCatalogHandlers;
  brushCatalogItems?: readonly StudioBrushTrayItem[];
  brushCatalogOpen: boolean;
  brushDefaultRestore: StudioBrushDefaultRestoreViewState;
  brushDynamics: NormalizedStudioBrushDynamicsSettings;
  brushManagerSheetRef: import("react").RefObject<HTMLDivElement | null>;
  brushOpacity: number;
  collaborationDocumentLocked: boolean;
  commentPinArmed: boolean;
  color: string;
  colorBlindPreview: CvdMode;
  colorVisionSheetRef: import("react").RefObject<HTMLElement | null>;
  currentBrushSnapshot: StudioBrushSnapshot;
  drawMode: DrawMode;
  drawShape: DrawShapeKind;
  drawSheetRef: import("react").RefObject<HTMLDivElement | null>;
  /** CSP vector eraser: click freehand to erase between nearest intersections. */
  eraseToIntersection?: boolean;
  filterMutationLocked: boolean;
  filterPreparationBusy: boolean;
  filterTargetLabel: import("./filter/studio-filter-target-presentation").StudioFilterTargetLabel;
  filterUnavailableReason: string | null;
  /** 원고 명령이 판정한 가용성. 지연 확정 획과 협업 범위의 기록까지 포함한다. */
  undoDisabled: boolean;
  redoDisabled: boolean;
  isMobile: boolean;
  livingInk: StudioLivingInkControlsProps;
  marqueeIds: string[];
  mobileBrushDockButtonRef: import("react").RefObject<HTMLButtonElement | null>;
  mobileKeyboardInset: number;
  mobileQuickActionsButton: ReactNode;
  mobileSheet: StudioMobileSheet;
  postCorrection: number;
  preserveCorners: boolean;
  pressureCurve: number;
  pressureMinSize?: number;
  setPressureMinSize?: (value: number) => void;
  proDrawPrefs: StudioProDrawPrefs;
  quickActionsOpen: boolean;
  savedBrushes: StudioSavedBrush[];
  /** Page-owned product authority shared with imports and the desktop projection. */
  openBrushLibraryRepository?: () => Promise<
    import("./brush/studio-brush-library-sqlite-repository").ProductBrushLibraryRepository
  >;
  selected: El | null;
  /**
   * 현재 선택이 (그룹 상속을 포함해) 잠겨 있는지. 빠른 작업 바의 잠금 버튼 라벨이
   * 실제로 일어날 동작을 가리키게 하려면 토글 구현과 같은 판정을 써야 한다.
   */
  selectionLocked: boolean;
  /**
   * 말풍선이면 "대사 편집", 글자·스티커면 "글자 편집", 편집할 수 없으면 null.
   * 데스크톱 선택 옵션 바와 같은 계산 결과를 그대로 받는다.
   */
  selectionTextEditLabel: "대사 편집" | "글자 편집" | null;
  setBrushDynamics: import("react").Dispatch<import("react").SetStateAction<NormalizedStudioBrushDynamicsSettings>>;
  setBrushOpacity: import("react").Dispatch<import("react").SetStateAction<number>>;
  setColor: import("react").Dispatch<import("react").SetStateAction<string>>;
  setColorBlindPreview: import("react").Dispatch<import("react").SetStateAction<CvdMode>>;
  setDrawMode: import("react").Dispatch<import("react").SetStateAction<DrawMode>>;
  setDrawShape: import("react").Dispatch<import("react").SetStateAction<DrawShapeKind>>;
  setEraseToIntersection?: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setMarqueeIds: import("react").Dispatch<import("react").SetStateAction<string[]>>;
  setMenu: import("react").Dispatch<import("react").SetStateAction<StudioMenu | null>>;
  setMobileSheet: import("react").Dispatch<import("react").SetStateAction<StudioMobileSheet>>;
  setPostCorrection: import("react").Dispatch<import("react").SetStateAction<number>>;
  setPreserveCorners: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setPressureCurve: import("react").Dispatch<import("react").SetStateAction<number>>;
  setQuickStartOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setSavedBrushes: import("react").Dispatch<import("react").SetStateAction<StudioSavedBrush[]>>;
  setSelectedId: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setShapeFill: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setStampTuning: import("react").Dispatch<import("react").SetStateAction<StudioBrushStampTuning | null>>;
  setStabilizer: import("react").Dispatch<import("react").SetStateAction<number>>;
  setStabilizerMode: import("react").Dispatch<import("react").SetStateAction<StudioStabilizerMode>>;
  setStrokeWidth: import("react").Dispatch<import("react").SetStateAction<number>>;
  setTiltEnabled: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setTipAngle: import("react").Dispatch<import("react").SetStateAction<number>>;
  setTipRoundness: import("react").Dispatch<import("react").SetStateAction<number>>;
  setTool: import("react").Dispatch<import("react").SetStateAction<Tool>>;
  setUseVelocityPressure: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setVelocitySensitivity: import("react").Dispatch<import("react").SetStateAction<number>>;
  setZoom: import("react").Dispatch<import("react").SetStateAction<number>>;
  shapeFill: boolean;
  showMobileHint: boolean;
  stabilizer: number;
  stabilizerMode: StudioStabilizerMode;
  stampTuning: StudioBrushStampTuning | null;
  strokeWidth: number;
  tiltEnabled: boolean;
  tipAngle: number;
  tipRoundness: number;
  tool: Tool;
  ui: StudioMobileEditingDockUi;
  useVelocityPressure: boolean;
  velocitySensitivity: number;
  workspaceState: StudioWorkspaceState;
  zoom: number;
  /** 화면에 보이는 원고 배율(맞춤 배율 × 확대). 굵기 미리보기를 실제 크기로 그린다. */
  viewScale?: number;
  stableHandlers: StudioMobileEditingDockHandlers;
}

export const StudioMobileEditingDock = memo(function StudioMobileEditingDock({
  touchPreferences,
  activeCatalogBrushId,
  activeCatalogBrushName,
  activeSavedBrushId,
  activeSurfaceReviewLocked,
  advancedFillActive,
  advancedFillUnsupportedReason,
  brush,
  brushCatalogHandlers,
  brushCatalogItems,
  brushCatalogOpen,
  brushDefaultRestore,
  brushDynamics,
  brushManagerSheetRef,
  brushOpacity,
  collaborationDocumentLocked,
  commentPinArmed,
  color,
  colorBlindPreview,
  colorVisionSheetRef,
  currentBrushSnapshot,
  drawMode,
  drawShape,
  drawSheetRef,
  eraseToIntersection = false,
  filterMutationLocked,
  filterPreparationBusy,
  filterTargetLabel,
  filterUnavailableReason,
  undoDisabled,
  redoDisabled,
  isMobile,
  livingInk,
  marqueeIds,
  mobileBrushDockButtonRef,
  mobileKeyboardInset,
  mobileQuickActionsButton,
  mobileSheet,
  postCorrection,
  preserveCorners,
  pressureCurve,
  pressureMinSize,
  setPressureMinSize,
  proDrawPrefs,
  quickActionsOpen,
  savedBrushes,
  openBrushLibraryRepository,
  selected,
  selectionLocked,
  selectionTextEditLabel,
  setBrushDynamics,
  setBrushOpacity,
  setColor,
  setColorBlindPreview,
  setDrawShape,
  setEraseToIntersection,
  setMarqueeIds,
  setMenu,
  setMobileSheet,
  setPostCorrection,
  setPreserveCorners,
  setPressureCurve,
  setQuickStartOpen,
  setSavedBrushes,
  setSelectedId,
  setShapeFill,
  setStampTuning,
  setStabilizer,
  setStabilizerMode,
  setStrokeWidth,
  setTiltEnabled,
  setTipAngle,
  setTipRoundness,
  setUseVelocityPressure,
  setVelocitySensitivity,
  setZoom,
  shapeFill,
  showMobileHint,
  stabilizer,
  stabilizerMode,
  stampTuning,
  strokeWidth,
  tiltEnabled,
  tipAngle,
  tipRoundness,
  tool,
  ui,
  useVelocityPressure,
  velocitySensitivity,
  workspaceState,
  zoom,
  viewScale = 1,
  stableHandlers,
}: StudioMobileEditingDockProps) {
  const {
    StudioBrushLibraryPanel,
    StudioBrushStudio,
    StudioMobileSheetHandle,
    StudioShapePickerGrid,
    StudioUnifiedBrushPicker,
    loadStudioBrushStudio,
  } = ui;
  const {
    activateCanvasTool,
    applyBuiltInBrushPreset,
    onBrushEngineProgramsChange,
    applyBrushDefaultRestoreTransaction,
    applyDynamicsPreset,
    applySavedBrush,
    dismissBrushManager,
    dismissMobileHint,
    duplicateSelected,
    editSelectionText,
    fitCanvasToWidth,
    openBrushManager,
    openSelectionTransform,
    openInspectorRoute,
    openStudioFilter,
    queueBrushDelete,
    redo,
    removeSelected,
    reorder,
    restoreBrushDefaults,
    toggleAdvancedFill,
    toggleSelectionLock,
    toggleStudioCommentPinPlacement,
    undo,
    handleDownload,
  } = stableHandlers;
  const isTablet = useIsTablet();
  const phoneDockVisible = isMobile && !isTablet;
  const measuredDockRef = useRef<HTMLElement>(null);
  useStudioMobileDockMetrics(phoneDockVisible, measuredDockRef, drawSheetRef);
  const t = useT();
  const bt = useBilingual("studio.mobileDock");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  // 이름과 까닭은 값으로도 쓰이므로 보이는 자리에서만 화면 언어로 고른다. 작가가 붙인 이름은 그대로다.
  const shownBrushName = (name: string) => studioEraserDisplayName(brush, studioBrushDisplayName(brush, name, bt), bt) ?? name;
  const restoreSource = shownBrushName(brushDefaultRestore.sourceName), currentBrushName = shownBrushName(activeCatalogBrushName);
  const textEditAction = selectionTextEditLabel === "대사 편집" ? bt("대사 편집", "Edit dialogue") : bt("글자 편집", "Edit text");
  const korean = useI18n((state) => state.lang).startsWith("ko");
  const fillBlockedReason = imageToolReason(advancedFillUnsupportedReason, korean);
  const clarity = useStudioDrawingClarity(), mobileClarity = clarity?.active === true && phoneDockVisible;
  useStudioDockPressFeedback(measuredDockRef, phoneDockVisible);
  const localizedWorkspaceToggle = localizeStudioText(t, "작업 메뉴", "studio.mobileDock.workspaceToggle");
  // 도크 라벨은 로케일 팩 키를 우선하고, 팩이 아직 안 붙었거나 키가 없으면 저작 한국어로 되돌아온다.
  // 기존 키가 정확히 같은 의미면 새 키를 만들지 않고 재사용한다(75개 팩 전부에 이미 번역이 있다).
  const label = {
    dock: localizeStudioText(t, "스튜디오 모바일 도구막대", "studio.mobileDock.label"),
    drawingTools: localizeStudioText(t, "드로잉 도구", "studio.mobileDock.drawingTools"),
    workspaceTools: localizeStudioText(t, "작업 공간", "studio.mobileDock.workspaceTools"),
    pages: localizeStudioText(t, "페이지", "studio.mobileDock.tool.pages"),
    export: localizeStudioText(t, "내보내기", "studio.mobileDock.tool.export"),
    exportAria: localizeStudioText(t, "현재 페이지 다운로드", "studio.commandBar.command.download"),
    search: localizeStudioText(t, "찾기", "studio.mobileDock.tool.search"),
    searchAria: localizeStudioText(t, "기능·설정 찾기", "studio.commandSearch.label"),
    searchTitle: localizeStudioText(
      t,
      "기능·설정 찾기 · 다른 앱 용어로도 검색",
      "studio.mobileDock.tool.search.title",
    ),
    select: localizeStudioText(t, "선택", "studio.settings.tool.select"),
    pen: localizeStudioText(t, "펜", "studio.settings.tool.pen"),
    pixel: localizeStudioText(t, "픽셀", "studio.mobileDock.tool.pixel"),
    eraser: localizeStudioText(t, "지우개", "studio.settings.tool.eraser"),
    fill: localizeStudioText(t, "채우기", "studio.mainMenu.item.draw.fill"),
    shape: localizeStudioText(t, "도형", "studio.mobileDock.tool.shape"),
    undo: localizeStudioText(t, "되돌리기", "studio.mobileDock.tool.undo"),
    undoAria: localizeStudioText(t, "실행취소", "studio.mainMenu.item.edit.command.undo"),
    redo: localizeStudioText(t, "다시", "studio.mobileDock.tool.redo"),
    redoAria: localizeStudioText(t, "다시실행", "studio.mainMenu.item.edit.command.redo"),
    color: localizeStudioText(t, "브러시 색상", "studio.toolsCompanion.review.brushColor"),
    brush: localizeStudioText(t, "브러시", "studio.quickStart.step.brush-kit.label"),
    pagesOpenAria: localizeStudioText(t, "페이지 목록 열기", "studio.mobileDock.pagesOpen"),
    pagesCloseAria: localizeStudioText(t, "페이지 목록 닫기", "studio.mobileDock.pagesClose"),
    brushSettings: localizeStudioText(
      t,
      "브러시 설정 (굵기·색·프리셋)",
      "studio.mobileDock.brushSettings",
    ),
    // 한국어 팩의 레거시 "작업"·"도구"는 무엇이 펼쳐지는지 설명하지 못했다. 기존 키의
    // 다른 로케일 번역(Tools 등)은 유지하면서 한국어 표시만 동작에 맞는 이름으로 정리한다.
    workspaceToggle:
      localizedWorkspaceToggle === "작업" || localizedWorkspaceToggle === "도구"
        ? "작업 메뉴"
        : localizedWorkspaceToggle,
    collapse: localizeStudioText(t, "접기", "studio.toolsCompanion.layoutSettings.collapse"),
  };
  // 브러시 시트는 판단 대상인 캔버스 위에 뜬다. medium 으로 열면 360×640 에서 캔버스가 126행(19.7%)만
  // 남아 굵기를 바꿔도 결과를 볼 수 없다. compact 로 열고 그래버로 승격하게 둔다.
  const [drawSheetSnap, setDrawSheetSnap] = useState<StudioMobileSheetSnap>(
    STUDIO_MOBILE_DRAW_SHEET_DEFAULT_SNAP,
  );
  const [brushManagerSheetSnap, setBrushManagerSheetSnap] = useState<StudioMobileSheetSnap>(
    STUDIO_MOBILE_SHEET_DEFAULT_SNAP,
  );
  const [workspaceDockExpanded, setWorkspaceDockExpanded] = useState<boolean>(false);
  const scrollDescriptionId = useId();
  const [colorToolsOpen, setColorToolsOpen] = useState(false);
  const colorToolsButtonRef = useRef<HTMLButtonElement>(null);
  const workspaceToggleRef = useRef<HTMLButtonElement>(null);
  const workspacePanelRef = useRef<HTMLElement>(null);
  const suppressBrushHintOnReturnFocusRef = useRef(false);
  const drawSettingsLauncherRef = useRef<HTMLButtonElement | null>(null);
  const toggleDrawSettings = (launcher: HTMLButtonElement) => {
    drawSettingsLauncherRef.current = mobileSheet === "draw" ? null : launcher;
    setMobileSheet((sheet) => (sheet === "draw" ? null : "draw"));
  };
  const dismissDrawSettings = () => {
    const launcher = drawSettingsLauncherRef.current;
    drawSettingsLauncherRef.current = null;
    suppressBrushHintOnReturnFocusRef.current = true;
    setMobileSheet(null);
    const fallback = mobileBrushDockButtonRef.current ?? measuredDockRef.current?.querySelector<HTMLElement>('[aria-controls="studio-mobile-draw-settings"]');
    const target = launcher?.isConnected && !launcher.disabled ? launcher : fallback;
    target?.focus({ preventScroll: true });
  };
  const mobileControlSide = workspaceState.mobileControlSide === "left" ? "left" : "right";
  const colorWorkspace = useStudioColorWorkspace();
  const mobileColorControlsRef = useRef<HTMLElement>(null);
  const colorVisionOpen = mobileSheet === "color-vision";
  const safeMobileKeyboardInset = Number.isFinite(mobileKeyboardInset)
    ? Math.max(0, Math.round(mobileKeyboardInset))
    : 0;
  const drawSettingsOpen = mobileSheet === "draw";
  const drawSettingsVisible = drawSettingsOpen && !brushCatalogOpen;
  const brushStudioRequested = drawSettingsOpen || (isMobile && typeof window !== "undefined" && hasMarketplaceBrushStudioIntent(window.location.search));
  const [brushEditorOpened, setBrushEditorOpened] = useState(false);
  useEffect(() => {
    if (isMobile && brushStudioRequested) setBrushEditorOpened(true);
  }, [isMobile, brushStudioRequested]);
  const selectionModeActive = tool === "select" && !advancedFillActive;
  const penModeActive = tool === "draw" && drawMode === "pen";
  const pixelModeActive = tool === "draw" && drawMode === "pixel";
  const eraserModeActive = tool === "draw" && drawMode === "eraser";
  const shapeModeActive = tool === "draw" && drawMode === "shape";
  const eraserPresetActive =
    drawMode === "eraser" && resolveStudioBrushPresetOperation(brush) === "erase";
  const activeEraserQuickId = studioQuickEraserId(brush);
  const undoUnavailableTitle = collaborationDocumentLocked ? frozenStatus4Text("studio.frozenStatus4.dock.historyLocked", "공동 작업 문서 잠금을 해제한 뒤 편집 기록을 이동할 수 있어요.") : frozenStatus4Text("studio.frozenStatus4.dock.undoEmpty", "아직 되돌릴 편집 기록이 없어요.");
  const redoUnavailableTitle = collaborationDocumentLocked ? frozenStatus4Text("studio.frozenStatus4.dock.historyLocked", "공동 작업 문서 잠금을 해제한 뒤 편집 기록을 이동할 수 있어요.") : frozenStatus4Text("studio.frozenStatus4.dock.redoEmpty", "다시 적용할 편집 기록이 없어요.");
  const brushDefaultRestoreModified = brushDefaultRestore.modifiedCount > 0;
  const brushDefaultRestoreDisabled =
    brushDefaultRestore.loading
    || !brushDefaultRestore.available
    || (!brushDefaultRestoreModified && !brushDefaultRestore.undoAvailable);
  const brushDefaultRestoreDescriptionId =
    `${scrollDescriptionId}-brush-default-restore`;
  const brushDefaultRestoreDescription = brushDefaultRestore.loading ? frozenStatus4Text("studio.frozenStatus4.dock.restoreDescChecking", { source: restoreSource }, "{source} 기본값을 확인하고 있어요.") : !brushDefaultRestore.available ? frozenStatus4Text("studio.frozenStatus4.dock.restoreDescReselect", "브러시 목록에서 다시 선택하면 안전한 기본값 기준을 새로 불러와요.")
    : brushDefaultRestore.undoAvailable ? frozenStatus4Text("studio.frozenStatus4.dock.restoreDescUndoable", "방금 적용한 전체 설정 복원을 한 번 되돌릴 수 있어요.") : brushDefaultRestoreModified ? frozenStatus4Text("studio.frozenStatus4.dock.restoreDescModified", { count: brushDefaultRestore.modifiedCount }, "굵기, 불투명도, 필압, 보정, 촉 중 {count}개 설정이 기본값과 달라요. 현재 색상은 그대로 둬요.") : frozenStatus4Text("studio.frozenStatus4.dock.restoreDescDefault", "굵기, 불투명도, 필압, 보정, 촉이 이미 기본값이에요. 현재 색상은 그대로 둬요.");
  const brushDefaultRestoreLabel = brushDefaultRestore.loading
    ? frozenStatus4Text("studio.frozenStatus4.dock.restoreBusyLabel", "확인 중")
    : !brushDefaultRestore.available
      ? bt("기준 없음", "No default")
      : brushDefaultRestore.undoAvailable
        ? bt("복원 되돌리기", "Undo restore")
        : brushDefaultRestoreModified
          ? bt("기본값 복원", "Restore defaults")
          : bt("기본값", "Defaults");
  const selectedSupportsContextFilter =
    marqueeIds.length === 0 &&
    selected !== null;
  const workspaceDockHasActiveTool =
    selectionModeActive || pixelModeActive || shapeModeActive || advancedFillActive ||
    commentPinArmed ||
    quickActionsOpen ||
    mobileSheet === "pages" ||
    mobileSheet === "props" ||
    mobileSheet === "color-vision";
  const workspaceToggleAccessibleLabel = workspaceDockExpanded
    ? `${label.collapse} · ${label.workspaceToggle}`
    : label.workspaceToggle;
  useEffect(() => {
    if (!isMobile || mobileSheet === null) return;
    setQuickStartOpen(false);
    if (mobileSheet !== "color-vision") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setMobileSheet(null);
      (measuredDockRef.current?.querySelector<HTMLElement>('[data-studio-color-vision-trigger="true"]') ?? workspaceToggleRef.current)?.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isMobile, mobileSheet, setMobileSheet, setQuickStartOpen]);
  useEffect(() => {
    if (!isMobile) {
      setWorkspaceDockExpanded(false);
      setColorToolsOpen(false);
      return;
    }
    if (mobileClarity && workspaceDockExpanded) { setWorkspaceDockExpanded(false); return; }
    if (!workspaceDockExpanded && !colorToolsOpen) return;
    const panel = workspaceDockExpanded ? workspacePanelRef.current : mobileColorControlsRef.current;
    panel?.querySelector<HTMLButtonElement>("[data-studio-mobile-sheet-close]")?.focus();
    const onOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && measuredDockRef.current?.contains(event.target)) return;
      // 색상 팝오버는 포털이므로 내부 조작을 도크 밖 클릭으로 오인하지 않는다.
      if (event.target instanceof Element && event.target.closest('[role="dialog"], [data-studio-color-popover]')) return;
      // 열린 팝오버를 닫는 첫 탭이 캔버스에 잉크 점을 남기지 않도록, 캔버스로 가는 누름은 닫기만 하고 여기서 멈춘다.
      if (event.target instanceof Element && event.target.closest("[data-studio-canvas-viewport]")) { event.preventDefault(); event.stopPropagation(); }
      setWorkspaceDockExpanded(false);
      setColorToolsOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !(event.target instanceof Node) || !panel?.contains(event.target)) return;
      event.stopPropagation();
      if (workspaceDockExpanded) {
        setWorkspaceDockExpanded(false);
        workspaceToggleRef.current?.focus();
      } else {
        setColorToolsOpen(false);
        colorToolsButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onOutsidePointer, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onOutsidePointer, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isMobile, mobileClarity, workspaceDockExpanded, colorToolsOpen]);

  const penHintPreviewProps = penModeActive
    ? {
        hintPreview: "draw-settings" as const,
        hintPreviewVariant: drawSettingsOpen ? "collapse" as const : "expand" as const,
      }
    : { hintPreview: "ink" as const };
  const shapeHintPreviewProps = shapeModeActive
    ? {
        hintPreview: "draw-settings" as const,
        hintPreviewVariant: drawSettingsOpen ? "collapse" as const : "expand" as const,
      }
    : {
        hintPreview: "shape" as const,
        hintPreviewVariant: drawShape,
      };
  const contextRowOpen = isMobile && !studioSelectionCommandsInOptionRow(clarity) && !mobileSheet && !quickActionsOpen && !showMobileHint && !colorToolsOpen;
  const selectionActionsOpen = contextRowOpen && !advancedFillActive && Boolean(selected || marqueeIds.length > 0);
  const mobileCoachVisible = showMobileHint && !mobileSheet && !quickActionsOpen;
  const dockSheetActive = (isMobile && (mobileSheet === "brushes" || drawSettingsVisible || colorVisionOpen)) || (phoneDockVisible && (colorToolsOpen || workspaceDockExpanded));
  useStudioMobileDockChromeFlags(measuredDockRef, { dockPresent: phoneDockVisible, dockCompact: phoneDockVisible && !workspaceDockExpanded, selectionActionsOpen, drawSheetActive: isMobile && drawSettingsVisible, sheetActive: dockSheetActive, coachActive: mobileCoachVisible });
  const contextRowBottom = `calc(var(--studio-canvas-bottom-inset, 7rem) + 0.35rem + ${safeMobileKeyboardInset}px)`;
  const historyActions = <>
              <StudioDockButton
                icon={Undo2}
                label={mobileClarity ? bt("되돌리기", "Undo") : label.undo} className={mobileClarity ? "whitespace-nowrap" : undefined} /* 그리기 독: 보이는 이름 = 접근 이름(되돌리기 / 다시 하기), 한 줄 */
                data-studio-primary-action="undo"
                hintDescription={bt("마지막 편집을 한 단계 되돌려요. 공동 작업 변경 이력도 함께 안전하게 되돌아가요.", "Undoes your last edit. The shared history stays in step when you work with others.")}
                hintUnavailableReason={undoDisabled ? undoUnavailableTitle : undefined}
                disabled={undoDisabled}
                title={undoDisabled ? undoUnavailableTitle : mobileClarity ? bt("되돌리기", "Undo") : bt("실행취소", "Undo")}
                onClick={() => {
                  setWorkspaceDockExpanded(false);
                  setColorToolsOpen(false);
                  undo();
                }}
                aria-label={mobileClarity ? bt("되돌리기", "Undo") : label.undo === label.undoAria ? label.undo : `${label.undo} · ${label.undoAria}`}
              />
              <StudioDockButton
                icon={Redo2}
                label={mobileClarity ? bt("다시 하기", "Redo") : label.redo} className={mobileClarity ? "whitespace-nowrap" : undefined}
                data-studio-primary-action="redo"
                hintDescription={bt("되돌린 편집을 한 단계 다시 적용해요.", "Brings back the edit you just undid.")}
                hintUnavailableReason={redoDisabled ? redoUnavailableTitle : undefined}
                disabled={redoDisabled}
                title={redoDisabled ? redoUnavailableTitle : mobileClarity ? bt("다시 하기", "Redo") : bt("다시실행", "Redo")}
                onClick={() => {
                  setWorkspaceDockExpanded(false);
                  setColorToolsOpen(false);
                  redo();
                }}
                aria-label={mobileClarity ? bt("다시 하기", "Redo") : label.redo === label.redoAria ? label.redo : `${label.redo} · ${label.redoAria}`}
              />
  </>;
  return (
    <>
        {/* Photoshop Mobile식 선택 문맥 작업바. 속성 패널까지 왕복하지 않고 가장 빈번한 후속 행동을
            엄지 영역에 노출한다. 선택이 없거나 시트/첫 안내가 열리면 캔버스를 가리지 않도록 숨긴다.

            모바일에는 상단 선택 레인(선택 옵션 44px + 선택 명령 51px)이 아예 없다 — 그 95px 은
            전부 그리기 면적으로 돌아갔다. 대신 레인에만 있던 두 명령(잠금 · 대사/글자 편집)을
            이 바가 넘겨받는다. 라벨과 아이콘은 데스크톱 레인과 같은 용어를 쓴다. */}
        {contextRowOpen && advancedFillActive ? <StudioMobileFillBar bottom={contextRowBottom} onTurnOff={toggleAdvancedFill} /> : null}
        {selectionActionsOpen ? (
          <div
            role="toolbar"
            aria-label={bt("선택 항목 빠른 작업", "Quick actions for the selection")}
            data-studio-mobile-selection-actions="true"
            className="fixed left-[max(0.5rem,env(safe-area-inset-left))] right-[max(0.5rem,env(safe-area-inset-right))] z-[53] mx-auto flex max-w-[34rem] items-center gap-1 overflow-x-auto overscroll-x-contain rounded-2xl border border-line bg-panel p-1.5 shadow-lg [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:hidden"
            style={{ bottom: contextRowBottom }}
          >
            <div className="w-[4.75rem] shrink-0 px-2">
              <p className="truncate text-xs font-bold text-fg">
                {marqueeIds.length > 0 ? say("{count}개 선택", "{count} selected", { count: marqueeIds.length }) : selected ? elementLabel(selected) : bt("선택", "Selection")}
              </p>
              <p className="text-xs font-medium text-fg-3">{bt("빠른 작업", "Quick actions")}</p>
            </div>
            <span aria-hidden className="h-8 w-px shrink-0 bg-line" />
            {openSelectionTransform ? <StudioContextActionButton
              icon={Maximize2} label={bt("변형", "Transform")} disabled={selectionLocked}
              title={selectionLocked ? frozenStatus4Text("studio.frozenStatus4.dock.transformLocked", "잠긴 선택 항목은 변형할 수 없어요") : bt("선택한 레이어의 위치·크기·회전", "Position, size, and rotation of the selected layer")}
              data-studio-mobile-transform="true" onClick={openSelectionTransform}
            /> : null}
            <StudioContextActionButton
              icon={SlidersHorizontal}
              label={bt("속성", "Properties")}
              data-studio-selection-properties-trigger="true"
              onClick={() => {
                openInspectorRoute({ primary: "properties" }, "props");
                // Keep the thumb-bar action responsive even when the shared route helper defers
                // sheet presentation for desktop-to-mobile layout stabilization. The helper still
                // records this button as the return-focus target; this immediate state write only
                // removes the otherwise visible two-frame dead period.
                setMobileSheet("props");
              }}
            />
            {/* 말풍선·글자를 고른 순간에만 뜬다. 더블탭으로도 편집에 들어가지만 그건 보이지
                않는 제스처라, 데스크톱 선택 옵션 바와 같은 자리·같은 라벨로 노출해 둔다.
                잠기거나 검수 잠금이면 라벨이 null 로 와서 항목 자체가 사라진다. */}
            {selectionTextEditLabel && marqueeIds.length === 0 ? (
              <StudioContextActionButton
                icon={MessageSquareText}
                label={textEditAction}
                className="whitespace-nowrap"
                title={say("{action} · 요소를 더블탭해도 열려요", "{action} · You can also double-tap the item", { action: textEditAction })}
                onClick={editSelectionText}
              />
            ) : null}
            {selectedSupportsContextFilter ? (
              <StudioMobileFilterSelect
                filterMutationLocked={filterMutationLocked}
                filterPreparationBusy={filterPreparationBusy}
                filterTargetLabel={filterTargetLabel}
                filterUnavailableReason={filterUnavailableReason}
                onSelect={openStudioFilter}
                placement="context"
              />
            ) : null}
            {selected?.type === "image" && marqueeIds.length === 0 ? (
              <StudioContextActionButton
                icon={PaintBucket}
                label={bt("채우기", "Fill")}
                active={advancedFillActive}
                title={fillBlockedReason
                  ? say("{reason} 눌러서 사용할 수 있는 이미지 레이어를 찾거나 조건을 확인하세요.", "{reason} Tap to find an image layer you can fill, or to see what's needed.", { reason: fillBlockedReason })
                  : bt("고급 채우기", "Advanced fill")}
                onClick={toggleAdvancedFill}
              />
            ) : null}
            <StudioContextActionButton icon={Copy} label={bt("복제", "Duplicate")} onClick={duplicateSelected} />
            {selected && marqueeIds.length === 0 ? (
              <>
                <StudioContextActionButton icon={ArrowUpToLine} label={bt("맨 앞으로", "To front")} onClick={() => reorder("front")} />
                <StudioContextActionButton icon={ArrowDownToLine} label={bt("맨 뒤로", "To back")} onClick={() => reorder("back")} />
              </>
            ) : null}
            {/* 잠금은 상단 레인에만 있던 명령이라 모바일에서 사라지면 안 된다. 그룹 상속 잠금과
                다중 선택까지 데스크톱과 같은 구현으로 처리한다. */}
            <StudioContextActionButton
              icon={selectionLocked ? LockOpen : Lock}
              label={selectionLocked ? bt("잠금 해제", "Unlock") : bt("잠금", "Lock")}
              className="whitespace-nowrap"
              active={selectionLocked}
              title={selectionLocked
                ? bt("잠금을 풀어 다시 옮기고, 변형하고, 편집할 수 있게 해요.", "Unlocks the item so you can move, transform, and edit it again.")
                : bt("선택한 요소를 고정해 실수로 옮기거나 고치지 않게 막아요.", "Locks the selected item so it can't be moved or changed by accident.")}
              onClick={toggleSelectionLock}
            />
            <StudioContextActionButton icon={Trash2} label={marqueeIds.length > 1 ? say("{count}개 삭제", "Delete {count}", { count: marqueeIds.length }) : bt("삭제", "Delete")} danger onClick={removeSelected} />
            <StudioContextActionButton
              icon={X}
              label={bt("선택 해제", "Deselect")}
              onClick={() => {
                setSelectedId(null);
                setMarqueeIds([]);
              }}
            />
            {mobileClarity ? <StudioMobileQuickModeSlot /> : null}
          </div>
        ) : null}

        {/* 모바일 첫 사용 안내 — 하단 도구막대 + 두 손가락 이동/확대를 한 줄로. 1회만, 시트가 떠 있지 않을 때만. */}
        {mobileCoachVisible && (
          <div
            role="status"
            data-studio-canvas-transient="coach"
            data-studio-mobile-coach="true"
            className="fixed inset-x-3 z-[66] mx-auto flex max-w-[32rem] items-start gap-2.5 rounded-2xl border border-accent/30 bg-panel p-3 shadow-lg motion-safe:animate-hud-in lg:hidden"
            style={{
              bottom: `calc(var(--studio-canvas-bottom-inset, 7rem) + 0.5rem + ${safeMobileKeyboardInset}px)`,
            }}
          >
            <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
              <Hand size={15} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[0.8rem] font-semibold text-fg">{bt("한 손으로 그려보세요", "Draw with one hand")}</p>
              <p className="mt-0.5 text-xs leading-snug text-fg-3">
                {bt("아래 막대에서", "In the bar below, pick the")}{" "}<span className="font-medium text-fg-2">{bt("펜·픽셀 펜·지우개·도형", "pen, pixel pen, eraser, or shape tool")}</span>{bt("을 고르고,", ", then tap")}{" "}
                <span className="font-medium text-fg-2">{bt("브러시", "Brush")}</span>{bt("를 눌러 굵기·색을 바꿔요.", " to change its size and color.")}{" "}
                {studioTouchGestureHint(touchPreferences, bt)}
              </p>
            </div>
            <button
              type="button"
              onClick={dismissMobileHint}
              className="grid size-11 shrink-0 place-items-center rounded-xl text-fg-3 hover:bg-raised"
              aria-label={bt("안내 닫기", "Close this tip")}
            >
              <X size={15} aria-hidden />
            </button>
          </div>
        )}

        {isMobile && mobileSheet === "brushes" ? (
          <div
            ref={brushManagerSheetRef}
            role="dialog"
            aria-modal="true"
            data-studio-sheet-id="brushes"
            data-studio-mobile-sheet="true"
            data-studio-sheet-snap={brushManagerSheetSnap}
            data-popup-kind="sheet"
            aria-label={bt("내 브러시 관리", "My brushes")}
            tabIndex={-1}
            data-studio-shortcut-boundary="true"
            className="fixed inset-x-0 z-[60] mx-auto max-w-[34rem] overflow-y-auto overscroll-contain rounded-t-3xl border border-line bg-panel px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl transition-[height,max-height] duration-300 ease-out motion-reduce:transition-none lg:hidden"
            style={{
              bottom: safeMobileKeyboardInset,
              ...studioMobileSheetSizeStyle(
                brushManagerSheetSnap,
                safeMobileKeyboardInset,
              ),
            }}
          >
            <div className="sticky top-0 z-10 -mx-3 mb-2 border-b border-line bg-panel px-3">
              <StudioMobileSheetHandle
                active
                kind="brushes"
                label={bt("내 브러시 관리", "My brushes")}
                onDismiss={dismissBrushManager}
                onSnapChange={(nextSnap) => { triggerTactileTick(); setBrushManagerSheetSnap(nextSnap); }}
                sheetRef={brushManagerSheetRef}
                snap={brushManagerSheetSnap}
              />
              <div className="flex min-h-12 items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-fg">{bt("내 브러시 관리", "My brushes")}</p>
                  <p className="text-xs text-fg-3">{bt("저장·고정·복제·이름 변경·내보내기", "Save, pin, duplicate, rename, and export")}</p>
                </div>
                <button
                  type="button"
                  onClick={dismissBrushManager}
                  className="grid size-11 place-items-center rounded-xl text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  aria-label={bt("브러시 관리 닫기", "Close my brushes")}
                  data-autofocus
                >
                  <X size={18} aria-hidden />
                </button>
              </div>
            </div>
            <StudioMobileBrushQuickBridge
              activeBrushName={currentBrushName}
              savedCount={savedBrushes.length}
              onOpenDrawSettings={() => {
                dismissBrushManager();
                setMobileSheet("draw");
              }}
            />
            <Suspense fallback={<p className="py-6 text-center text-xs text-fg-3">{frozenStatus4Text("studio.frozenStatus4.dock.brushLoading", "브러시를 불러오는 중…")}</p>}>
              <StudioBrushLibraryPanel
                currentSnapshot={currentBrushSnapshot}
                brushes={savedBrushes}
                activeBrushId={activeSavedBrushId}
                onBrushesChange={setSavedBrushes}
                onApplyBrush={applySavedBrush}
                onBrushDeleted={queueBrushDelete}
                {...(openBrushLibraryRepository
                  ? { repositoryFactory: openBrushLibraryRepository }
                  : {})}
              />
            </Suspense>
          </div>
        ) : null}

        {/* 모바일 브러시 설정은 도크 위에서 캔버스를 계속 보여 준다. */}
        {isMobile && (
          <div
            id={MOBILE_DRAW_SETTINGS_ID}
            ref={drawSheetRef}
            role={drawSettingsVisible ? "dialog" : undefined}
            aria-label={drawSettingsVisible ? bt("브러시 설정", "Brush settings") : undefined}
            aria-modal={drawSettingsVisible ? false : undefined}
            aria-hidden={drawSettingsVisible ? undefined : true}
            tabIndex={drawSettingsVisible ? -1 : undefined}
            data-studio-sheet-id="draw"
            data-studio-mobile-sheet={mobileSheet === "draw" ? "draw" : undefined}
            data-studio-sheet-snap={drawSheetSnap}
            onKeyDown={(event) => {
              if (event.key === "Escape" && drawSettingsVisible) { event.preventDefault(); event.stopPropagation(); dismissDrawSettings(); }
            }}
            className={cn(
              "fixed inset-x-0 z-[54] mx-auto max-w-[34rem] flex flex-col overflow-hidden overscroll-contain rounded-2xl border border-line bg-panel p-3 shadow-xl transition-[transform,opacity,height,max-height] duration-300 ease-out motion-reduce:transition-none lg:hidden",
              drawSettingsVisible ? "pointer-events-auto translate-y-0 opacity-100" : "pointer-events-none translate-y-3 opacity-0"
            )}
            inert={drawSettingsVisible ? undefined : true}
            style={studioDrawSheetSizeStyle(drawSheetSnap, safeMobileKeyboardInset)}
          >
            <div data-studio-mobile-draw-header="true" className="relative z-10 shrink-0 -mx-3 -mt-3 mb-2 border-b border-line/70 bg-panel px-3">
              <StudioMobileSheetHandle
                active={mobileSheet === "draw"}
                kind="draw"
                label={bt("브러시 설정", "Brush settings")}
                onDismiss={dismissDrawSettings}
                onSnapChange={(nextSnap) => { triggerTactileTick(); setDrawSheetSnap(nextSnap); }}
                sheetRef={drawSheetRef}
                snap={drawSheetSnap}
              />
              <div className="pointer-events-none relative -mt-5 flex min-h-12 items-center justify-between [&>button]:pointer-events-auto">
                <p className="text-sm font-semibold text-fg">
                  {drawMode === "eraser"
                    ? say("{name} 설정", "{name} settings", { name: eraserPresetActive ? currentBrushName : bt("지우개", "Eraser") })
                    : drawMode === "shape" ? bt("도형 설정", "Shape settings")
                      : drawMode === "pixel" ? bt("픽셀 펜 설정", "Pixel pen settings") : bt("브러시 설정", "Brush settings")}
                </p>
                <button
                  type="button"
                  onClick={dismissDrawSettings}
                  className="grid size-11 place-items-center rounded-xl text-fg-3 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  aria-label={bt("브러시 설정 닫기", "Close brush settings")}
                  data-autofocus
                >
                  <X size={16} aria-hidden />
                </button>
              </div>
            </div>

            <div data-studio-mobile-draw-scroll="true" className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
            {/* 굵기·색이 시트의 첫 화면에 오도록 유지한다. 이 둘은 캔버스를 보면서 조절하는 값이라
                프리셋·선 보정보다 먼저 와야 compact 스냅에서도 스크롤 없이 손이 닿는다. */}
            {/* 지금 획 + 굵기 + 투명도 — 큰 터치 슬라이더 */}
            <StudioMobileBrushTuning
              drawMode={drawMode} color={color} strokeWidth={strokeWidth} brushOpacity={brushOpacity} viewScale={viewScale}
              opacityAvailable={drawMode !== "eraser" || eraserPresetActive}
              onStrokeWidth={setStrokeWidth} onOpacity={setBrushOpacity}
            />

            {drawMode !== "eraser" ? <button type="button" className="mb-3 flex min-h-11 w-full items-center gap-2 rounded-lg border border-line px-3 text-sm"
              onClick={() => { setMobileSheet(null); setWorkspaceDockExpanded(false); setColorToolsOpen(true); }}>
              <span className="size-6 rounded border border-line-strong" style={{ background: color }} aria-hidden />{bt("색상 편집 ·", "Edit color ·")}{" "}{color.toUpperCase()}
            </button> : null}

            {/* 모드 전환 — 일반 브러시와 1px raw 픽셀 도구를 같은 것으로 오인하지 않게 분리한다. */}
            <StudioMobileDrawModeSelector
              drawMode={drawMode}
              labels={{ pen: label.pen, pixel: bt("픽셀 펜", "Pixel pen"), eraser: label.eraser, shape: label.shape }}
              onSelect={(mode) => { triggerTactileTick(); activateCanvasTool("draw", mode); }}
            />

            {drawMode === "pixel" ? (
              <div
                data-studio-mobile-pixel-pencil-identity="true"
                role="status"
                className="mb-2.5 flex items-center gap-3 rounded-2xl border border-accent/40 bg-accent-soft/30 p-3"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent/12 text-accent" aria-hidden>
                  <Grid3X3 size={20} strokeWidth={2} />
                </span>
                <span className="min-w-0">
                  <strong className="block text-xs font-extrabold text-fg">{bt("픽셀 펜 · 1px 고정", "Pixel pen · Always 1px")}</strong>
                  <span className="mt-1 block text-xs leading-relaxed text-fg-3">
                    {bt("격자 정렬 · 안티앨리어싱 없음 · 필압 없음 · 선 보정 없음", "Snaps to the grid. No smoothing, pressure, or line correction.")}
                  </span>
                </span>
              </div>
            ) : null}

            {drawMode === "eraser" && setEraseToIntersection ? (
              <div
                data-studio-mobile-erase-to-intersection="true"
                className="mb-2.5 rounded-2xl border border-line bg-card/60 p-3"
              >
                <button
                  type="button"
                  aria-pressed={eraseToIntersection}
                  aria-label={eraseToIntersectionLabel(bt)}
                  data-studio-erase-to-intersection="true"
                  onClick={() => {
                    setEraseToIntersection((prev) => !prev);
                  }}
                  className={cn(
                    "flex min-h-12 w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
                    eraseToIntersection
                      ? "border-accent/60 bg-accent-soft/40 text-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised"
                  )}
                >
                  <span
                    className={cn(
                      "grid size-10 shrink-0 place-items-center rounded-xl",
                      eraseToIntersection ? "bg-accent/15 text-accent" : "bg-raised text-fg-3"
                    )}
                    aria-hidden
                  >
                    <Scissors size={18} strokeWidth={1.9} />
                  </span>
                  <span className="min-w-0">
                    <strong className="block text-xs font-extrabold text-fg">
                      {eraseToIntersectionLabel(bt)}
                    </strong>
                    <span className="mt-0.5 block text-xs leading-relaxed text-fg-3">
                      {eraseToIntersection
                        ? bt("켜져 있어요. 자유선 위를 탭하면 교차점 사이만 지워요", "On. Tap a freehand line to erase only the part between two crossings.")
                        : eraseToIntersectionTip(bt)}
                    </span>
                  </span>
                </button>
              </div>
            ) : null}

            {drawMode === "eraser" && mobileSheet === "draw" ? (
              <section
                aria-label={bt("지우개 종류", "Eraser presets")}
                className="mb-2.5 rounded-2xl border border-line/70 bg-card/45 p-2"
              >
                <div className="mb-2 flex items-center justify-between gap-2 px-1">
                  <div>
                    <p className="text-xs font-extrabold text-fg">{bt("지우개 종류", "Eraser presets")}</p>
                    <p className="mt-0.5 text-xs text-fg-3">
                      {bt("한 번에 지울 양과 남는 결과를 보고 선택하세요.", "Choose a tip and compare how much ink one stroke removes.")}
                    </p>
                  </div>
                </div>
                <StudioEraserQuickPicker
                  selectedId={activeEraserQuickId}
                  onSelect={(id) => brushCatalogHandlers.selectBrushId(id)}
                  placement="mobile"
                />
              </section>
            ) : null}

            {/* 펜 프리셋 — 데스크톱과 같은 현재/빠른 선반/전체 카탈로그 구조 */}
            {drawMode === "pen" && mobileSheet === "draw" && (
              <>
                <StudioSavedBrushShelf
                  brushes={savedBrushes}
                  activeBrushId={activeSavedBrushId}
                  onApply={applySavedBrush}
                  onManage={(event) => openBrushManager(event.currentTarget)}
                />
                <div className="mb-2.5">
                  <Suspense fallback={<div className="skeleton skeleton-group h-24 rounded-xl" aria-hidden />}>
                    <div
                      data-studio-mobile-unified-brush-layout="true"
                      className="min-w-0 [&_[data-studio-brush-tray=true]]:min-w-0 [&_[data-studio-brush-tray=true]>[role=listbox]]:min-w-0 [&_[data-studio-brush-tray=true]>[role=listbox]]:flex-1"
                    >
                      <StudioUnifiedBrushPicker
                        activeBrushId={brush}
                        activeCatalogBrushId={activeCatalogBrushId}
                        activeCatalogBrushName={activeCatalogBrushName}
                        brushOpacity={brushOpacity}
                        brushCatalogItems={brushCatalogItems}
                        catalogOpen={brushCatalogOpen}
                        color={color}
                        proDrawPrefs={proDrawPrefs}
                        stampTuning={stampTuning}
                        stabilizer={stabilizer}
                        stabilizerMode={stabilizerMode}
                        strokeWidth={strokeWidth}
                        tipAngle={tipAngle}
                        tipRoundness={tipRoundness}
                        onStampTuningChange={setStampTuning}
                        onSelectBrush={applyBuiltInBrushPreset}
                        onSelectBrushId={brushCatalogHandlers.selectBrushId}
                        onToggleCatalog={(trigger) =>
                          brushCatalogHandlers.toggle("mobile-sheet", trigger)
                        }
                        onToggleFavoriteBrush={brushCatalogHandlers.toggleFavorite}
                      />
                    </div>
                  </Suspense>
                </div>
                {livingInk.supported ? (
                  <section
                    aria-label={bt("수채 번짐 빠른 도구", "Quick watercolor tools")}
                    data-studio-mobile-living-ink="true"
                    data-studio-brush-behavior="wash"
                    className="mb-2.5 rounded-2xl border border-line/70 bg-card/70 p-2"
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2 px-0.5">
                      <p className="text-xs font-bold text-fg-2">{bt("수채 번짐", "Watercolor bleed")}</p>
                      <p className="text-xs text-fg-3">{bt("안료 · 물 · 정착 · 지우기 · 크기·농도는 위와 동일", "Pigment, water, dry, erase. Uses the size and strength above.")}</p>
                    </div>
                    <div className="overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      <StudioLivingInkControls {...livingInk} />
                    </div>
                  </section>
                ) : null}
              </>
            )}

            {drawMode === "pen" ? (
              <div
              className={cn(
                "mt-2.5 rounded-xl border p-2.5",
                brushDefaultRestoreModified
                  ? "border-accent/45 bg-accent-soft/25"
                  : "border-line/70 bg-card/55",
              )}
              data-studio-mobile-brush-default-restore="true"
              data-studio-brush-preset-modified={
                brushDefaultRestoreModified ? "true" : "false"
              }
              data-studio-brush-preset-modified-count={
                brushDefaultRestore.modifiedCount
              }
            >
              <div className="flex items-center gap-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-fg-2">
                    {say("{name} 기본값", "{name} defaults", { name: restoreSource })}
                  </p>
                  <p
                    id={brushDefaultRestoreDescriptionId}
                    className="mt-0.5 text-xs leading-relaxed text-fg-3"
                  >
                    {brushDefaultRestoreDescription}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={brushDefaultRestoreDisabled}
                  aria-busy={brushDefaultRestore.loading}
                  aria-describedby={brushDefaultRestoreDescriptionId}
                  aria-label={
                    brushDefaultRestore.loading
                      ? frozenStatus4Text("studio.frozenStatus4.dock.restoreAriaLoading", { source: restoreSource }, "{source} 기본값을 불러오는 중")
                      : !brushDefaultRestore.available
                        ? frozenStatus4Text("studio.frozenStatus4.dock.restoreAriaUnavailable", { source: restoreSource }, "{source} 기본값 없음, 브러시를 다시 선택하세요")
                        : brushDefaultRestore.undoAvailable
                          ? say("{name} 기본값 복원 되돌리기", "Undo restoring {name} to its defaults", { name: restoreSource })
                          : brushDefaultRestoreModified
                            ? say("{name} 기본값으로 복원, 변경된 설정 {count}개", "Restore {name} to its defaults. Changed settings: {count}", { name: restoreSource, count: brushDefaultRestore.modifiedCount })
                            : say("{name} 기본값, 변경된 설정 없음", "{name} is at its defaults", { name: restoreSource })
                  }
                  onClick={restoreBrushDefaults}
                  className={cn(
                    "flex min-h-11 min-w-[7rem] shrink-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold",
                    STUDIO_EASE,
                    brushDefaultRestore.loading
                      ? "cursor-wait border-line bg-card text-fg-3"
                      : brushDefaultRestoreDisabled
                        ? "cursor-not-allowed border-line bg-card text-fg-3 opacity-55"
                        : brushDefaultRestoreModified
                          ? "border-accent/55 bg-accent text-on-accent hover:bg-accent-2"
                          : "border-line-strong bg-card text-fg-2 hover:bg-raised",
                  )}
                >
                  {brushDefaultRestore.undoAvailable ? (
                    <Undo2 size={15} aria-hidden />
                  ) : (
                    <RotateCcw
                      size={15}
                      className={cn(
                        brushDefaultRestore.loading
                          && "animate-spin motion-reduce:animate-none",
                      )}
                      aria-hidden
                    />
                  )}
                  <span>{brushDefaultRestoreLabel}</span>
                  {brushDefaultRestoreModified ? (
                    <span
                      aria-hidden
                      className="grid min-w-4 place-items-center rounded-full bg-current/10 px-1 text-xs tabular-nums"
                    >
                      {brushDefaultRestore.modifiedCount}
                    </span>
                  ) : null}
                </button>
              </div>
              </div>
            ) : null}

            {drawMode !== "shape" && drawMode !== "pixel" ? (
              <>
                <StudioLineCorrectionControls
                  density="touch"
                  stabilizer={stabilizer}
                  onStabilizerChange={setStabilizer}
                  mode={stabilizerMode}
                  onModeChange={setStabilizerMode}
                  postCorrection={postCorrection}
                  onPostCorrectionChange={setPostCorrection}
                  preserveCorners={preserveCorners}
                  onPreserveCornersChange={setPreserveCorners}
                />
                <Suspense fallback={<div className="skeleton skeleton-group h-48 rounded-xl" aria-hidden />}>
                  {brushStudioRequested || brushEditorOpened ? <StudioBrushStudio
                    density="touch"
                    brushId={brush}
                    strokeWidth={strokeWidth}
                    color={color}
                    currentSnapshot={currentBrushSnapshot}
                    savedBrushBaseline={activeSavedBrushId ? savedBrushes.find(({ id }) => id === activeSavedBrushId) ?? null : null}
                    settings={brushDynamics}
                    onSettingsChange={setBrushDynamics}
                    onSelectDynamicsPreset={applyDynamicsPreset}
                    useVelocityPressure={useVelocityPressure}
                    onUseVelocityPressureChange={setUseVelocityPressure}
                    velocitySensitivity={velocitySensitivity}
                    onVelocitySensitivityChange={setVelocitySensitivity}
                    pressureCurve={pressureCurve}
                    onPressureCurveChange={setPressureCurve}
                    pressureMinSize={pressureMinSize ?? 0}
                    onPressureMinSizeChange={setPressureMinSize ?? (() => undefined)}
                    tiltEnabled={tiltEnabled}
                    onTiltEnabledChange={setTiltEnabled}
                    tipAngle={tipAngle}
                    onTipAngleChange={setTipAngle}
                    tipRoundness={tipRoundness}
                    onTipRoundnessChange={setTipRoundness}
                    onRestoreDefaults={applyBrushDefaultRestoreTransaction}
                    onEngineProgramsChange={onBrushEngineProgramsChange}
                    onBeforeOpen={() => setQuickStartOpen(false)}
                  /> : null}
                </Suspense>
              </>
            ) : null}

            {/* 도형 모양 + 채우기 — Photopea/Canva glyph strip (mobile touch) */}
            {drawMode === "shape" && (
              <div className="mt-2.5 border-t border-line/60 pt-2.5">
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-fg-3">
                  {bt("도형 모양", "Shape")}
                </p>
                <Suspense fallback={<div className="h-24 rounded-xl bg-raised/40" aria-hidden />}>
                  <StudioShapePickerGrid
                    activeKind={drawShape}
                    filled={shapeFill}
                    onSelect={(kind) => setDrawShape(kind as DrawShapeKind)}
                    kinds={STUDIO_DRAW_SHAPE_PICKER_KINDS}
                    className="grid-cols-4"
                  />
                </Suspense>
                <button
                  type="button"
                  aria-pressed={shapeFill}
                  disabled={drawShape === "line" || drawShape === "arrow"}
                  title={bt("채우기", "Fill")}
                  aria-label={bt("도형 채우기", "Fill the shape")}
                  onClick={() => setShapeFill((v) => !v)}
                  className={cn(
                    "mt-2 grid min-h-11 w-full place-items-center rounded-lg border transition-colors",
                    drawShape === "line" || drawShape === "arrow"
                      ? "cursor-not-allowed border-line bg-card text-fg-3 opacity-50"
                      : shapeFill
                        ? "border-accent/60 bg-accent-soft/50 text-accent"
                        : "border-line bg-card text-fg-2"
                  )}
                >
                  <PaintBucket size={18} aria-hidden />
                </button>
              </div>
            )}
            </div>
          </div>
        )}

        {isMobile && colorVisionOpen ? (
          <section
            ref={colorVisionSheetRef}
            role="dialog"
            aria-modal="true"
            aria-label={bt("색각 검수", "Color vision check")}
            tabIndex={-1}
            data-studio-mobile-sheet="true"
            data-studio-shortcut-boundary="true"
            className="fixed left-[max(0.5rem,env(safe-area-inset-left))] right-[max(0.5rem,env(safe-area-inset-right))] z-[60] mx-auto max-h-[calc(100dvh-9rem-env(safe-area-inset-top))] max-w-[32rem] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-panel p-3 shadow-xl lg:hidden"
            style={{ bottom: `calc(var(--studio-canvas-bottom-inset, 7rem) + 0.5rem + ${safeMobileKeyboardInset}px)` }}
          >
            <div className="mb-2 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-xs font-bold text-fg">{bt("색각·명암 검수", "Color vision and contrast check")}</h2>
                <p className="text-xs text-fg-3">{bt("원고는 그대로 두고 화면 표시만 바꿔요.", "Changes only how the screen looks, not your page.")}</p>
              </div>
              <button
                type="button"
                data-autofocus
                onClick={() => { setMobileSheet(null); (measuredDockRef.current?.querySelector<HTMLElement>('[data-studio-color-vision-trigger="true"]') ?? workspaceToggleRef.current)?.focus({ preventScroll: true }); }}
                className="grid size-11 shrink-0 place-items-center rounded-xl text-fg-2 hover:bg-raised"
                aria-label={bt("색각 검수 닫기", "Close the color vision check")}
              >
                <X size={17} aria-hidden />
              </button>
            </div>
            <div className="overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <StudioColorBlindPreviewToggle value={colorBlindPreview} onChange={setColorBlindPreview} />
            </div>
          </section>
        ) : null}

        {phoneDockVisible && (
          <nav
            aria-label={label.dock}
            data-studio-mobile-editing-dock="true"
            data-studio-mobile-sheet-open={mobileSheet !== null || colorToolsOpen || workspaceDockExpanded ? "true" : undefined}
            data-studio-mobile-primary-layout={mobileClarity ? "simple" : undefined}
            ref={measuredDockRef}
            data-studio-mobile-dock-expanded={workspaceDockExpanded ? "true" : "false"}
            onFocusCapture={(event) => {
              if (!suppressBrushHintOnReturnFocusRef.current) return;
              suppressBrushHintOnReturnFocusRef.current = false;
              event.stopPropagation();
            }}
            className="fixed inset-x-0 bottom-0 z-[55] border-t border-line bg-panel pb-[max(0.35rem,env(safe-area-inset-bottom))] pl-[max(6px,env(safe-area-inset-left))] pr-[max(6px,env(safe-area-inset-right))] pt-1.5 lg:hidden [&_button]:min-h-[44px] [&_button]:min-w-[44px]"
            style={{ bottom: safeMobileKeyboardInset }}
          >
            {mobileClarity ? <span id={`${scrollDescriptionId}-pen-retap`} hidden>{bt("다시 누르면 브러시 설정", "Tap again for brush settings")}</span> : null}
            <StudioCanvasGestureGuidePopover
              touchPreferences={touchPreferences}
              hidden={mobileSheet !== null || brushCatalogOpen || colorToolsOpen || workspaceDockExpanded || quickActionsOpen || showMobileHint || Boolean(selected) || marqueeIds.length > 0}
              onOpen={() => { setWorkspaceDockExpanded(false); setColorToolsOpen(false); setMobileSheet(null); }}
            />
            <div role="toolbar" aria-label={label.drawingTools} data-studio-mobile-primary-actions="true"
              className={cn("grid min-w-0 items-stretch gap-1 [&>span>button]:w-full [&>button]:w-full", mobileClarity ? "grid-cols-7" : "grid-cols-6", mobileClarity && "gap-0.5")}>
              <StudioDockButton
                ref={mobileBrushDockButtonRef}
                swatch={mobileClarity && penModeActive ? <span className="relative inline-flex"><StudioToolArtwork tool="pen" variant="glyph" /><ChevronUp aria-hidden size={12} strokeWidth={2.5} data-studio-pen-retap-cue="true" className="absolute -right-3.5 top-0" /></span> : <StudioToolArtwork tool="pen" variant="glyph" />}
                label={label.pen} aria-describedby={mobileClarity && penModeActive ? `${scrollDescriptionId}-pen-retap` : undefined}
                data-studio-primary-action="draw"
                hintDescription={penModeActive
                  ? drawSettingsOpen
                    ? bt("열려 있는 브러시 설정을 닫고 펜으로 그리던 캔버스로 돌아가요.", "Closes the brush settings and goes back to drawing with the pen.")
                    : bt("펜은 그대로 두고 브러시 설정을 열어 굵기, 색, 필압, 보정을 조절해요.", "Keeps the pen and opens its settings: size, color, pressure, and correction.")
                  : bt("필압과 보정이 적용되는 자유선을 그려요. 선택한 뒤 다시 누르면 브러시 설정을 열 수 있어요.", "Draws freehand lines with pressure and correction. Tap it again to open the brush settings.")}
                {...penHintPreviewProps}
                hintShortcut="B"
                active={penModeActive}
                disabled={activeSurfaceReviewLocked}
                title={activeSurfaceReviewLocked ? bt("편집 잠금을 해제한 뒤 펜을 사용할 수 있어요", "Unlock editing to use the pen") : bt("펜 (B)", "Pen (B)")}
                onClick={(event) => {
                  triggerTactileTick(); setWorkspaceDockExpanded(false); setColorToolsOpen(false);
                  if (penModeActive) { toggleDrawSettings(event.currentTarget); return; }
                  activateCanvasTool("draw", "pen"); setMenu(null); setMobileSheet(null);
                }}
                aria-pressed={penModeActive}
                aria-expanded={penModeActive ? drawSettingsOpen : undefined}
                aria-controls={penModeActive ? MOBILE_DRAW_SETTINGS_ID : undefined}
              />
              <StudioDockButton
                swatch={<StudioToolArtwork tool="eraser" variant="glyph" />}
                label={label.eraser}
                data-studio-mobile-tool="eraser"
                hintDescription={eraserModeActive
                  ? drawSettingsOpen
                    ? bt("지우개 설정을 닫고 캔버스로 돌아가요.", "Closes the eraser settings and goes back to the canvas.")
                    : bt("지우개는 그대로 두고 설정을 열어 굵기, 강도, 종류를 조절해요.", "Keeps the eraser and opens its settings: size, strength, and kind.")
                  : bt("지금 레이어의 획을 지워요. 선택한 뒤 다시 누르면 지우개 설정을 열 수 있어요.", "Erases strokes on the current layer. Tap it again to open the eraser settings.")}
                hintShortcut="E"
                active={eraserModeActive}
                disabled={activeSurfaceReviewLocked}
                title={activeSurfaceReviewLocked ? bt("편집 잠금을 해제한 뒤 지우개를 사용할 수 있어요", "Unlock editing to use the eraser") : bt("지우개 (E)", "Eraser (E)")}
                onClick={(event) => {
                  triggerTactileTick(); setWorkspaceDockExpanded(false); setColorToolsOpen(false);
                  if (eraserModeActive) { toggleDrawSettings(event.currentTarget); return; }
                  activateCanvasTool("draw", "eraser"); setMenu(null); setMobileSheet(null);
                }}
                aria-pressed={eraserModeActive}
                aria-expanded={eraserModeActive ? drawSettingsOpen : undefined}
                aria-controls={eraserModeActive ? MOBILE_DRAW_SETTINGS_ID : undefined}
              />
              <button type="button" ref={colorToolsButtonRef}
                aria-label={label.color} aria-controls={`${scrollDescriptionId}-colors`} aria-expanded={colorToolsOpen}
                onClick={() => { triggerTactileTick(); setWorkspaceDockExpanded(false); setMobileSheet(null); setColorToolsOpen((open) => !open); }}
                className={cn("flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-semibold text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent", colorToolsOpen ? "bg-accent-soft" : "hover:bg-raised")}
              >
                <span aria-hidden className="relative h-5 w-7">
                  <span className="absolute bottom-0 right-0 size-4 rounded-md shadow-[0_0_0_2px_var(--color-panel),0_0_0_3.5px_var(--color-fg-2)]" style={{ backgroundColor: colorWorkspace?.secondary ?? "#ffffff" }} />
                  <span data-studio-dock-primary-chip="true" className="absolute left-0 top-0 size-4 rounded-md shadow-[0_0_0_2px_var(--color-panel),0_0_0_3.5px_var(--color-fg-2)]" style={{ backgroundColor: color }} />
                  <StudioTransparentColorChipMark className="left-0 top-0 size-4 rounded-md" />
                </span>
                <span className="max-w-full truncate">{bt(mobileClarity ? "색" : "색상", "Color")}</span>
              </button>
              {historyActions}
              {mobileClarity ? <><StudioDockButton swatch={<StudioToolArtwork tool="layers" variant="glyph" />} label={bt("레이어", "Layers")} aria-label={bt("레이어 열기", "Open layers")} onClick={() => { setWorkspaceDockExpanded(false); setMenu(null); openInspectorRoute({ primary: "layers" }, "props"); }} /><span id="studio-drawing-clarity-mobile-more-slot" className="studio-drawing-clarity-more-slot" /></> : <button
                type="button" ref={workspaceToggleRef}
                aria-controls={MOBILE_WORKSPACE_TOOLS_ID} aria-expanded={workspaceDockExpanded}
                aria-label={workspaceToggleAccessibleLabel} title={workspaceToggleAccessibleLabel}
                data-studio-mobile-workspace-toggle="true"
                onFocus={preloadStudioInspectorDrawingSurface} onPointerDown={preloadStudioInspectorDrawingSurface} onPointerEnter={preloadStudioInspectorDrawingSurface}
                onClick={() => { triggerTactileTick(); setColorToolsOpen(false); setMobileSheet(null); setWorkspaceDockExpanded((expanded) => !expanded); }}
                className={cn("relative flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-semibold text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent", workspaceDockExpanded ? "bg-accent-soft text-accent" : "hover:bg-raised")}
              >
                <Grid3X3 size={18} aria-hidden />
                <span>{workspaceDockExpanded ? label.collapse : label.workspaceToggle}</span>
                {!workspaceDockExpanded && workspaceDockHasActiveTool ? <span aria-hidden className="absolute right-1 top-1 size-1.5 rounded-full bg-accent" /> : null}
              </button>}
            </div>
            <section id={`${scrollDescriptionId}-colors`} ref={mobileColorControlsRef} hidden={!colorToolsOpen}
              aria-label={label.color} aria-hidden={!colorToolsOpen} data-studio-mobile-color-controls="true"
              data-studio-mobile-sheet="colors" data-studio-shortcut-boundary="true"
              className="absolute left-[max(6px,env(safe-area-inset-left))] right-[max(6px,env(safe-area-inset-right))] bottom-[calc(100%_+_0.5rem)] rounded-2xl border border-line bg-panel p-3 shadow-xl"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">{label.color}</span>
                <button type="button" data-studio-mobile-sheet-close="true" aria-label={`${label.color} · ${label.collapse}`} className="grid size-11 place-items-center rounded-xl hover:bg-raised"
                  onClick={() => { setColorToolsOpen(false); colorToolsButtonRef.current?.focus(); }}><X size={18} aria-hidden /></button>
              </div>
              <StudioDualColorWell compact primary={color} secondary={colorWorkspace?.secondary} className="justify-center border-0! bg-transparent! p-0! [&_button]:min-h-[44px] [&_button]:min-w-[44px]"
                brushEraseAvailable={penModeActive} onPrimaryChange={setColor} onSecondaryChange={colorWorkspace?.onSecondaryChange} onCanvasSampleStart={() => { setColorToolsOpen(false); requestAnimationFrame(() => colorToolsButtonRef.current?.focus()); }}
                onSwap={colorWorkspace ? () => { colorWorkspace.onPrimaryChange(colorWorkspace.secondary); colorWorkspace.onSecondaryChange(colorWorkspace.primary); } : undefined} />
              {colorToolsOpen ? <StudioMobileQuickSwatches color={color} onPick={setColor} /> : null}
            </section>
            <section id={MOBILE_WORKSPACE_TOOLS_ID} ref={workspacePanelRef} hidden={!workspaceDockExpanded}
              aria-label={label.workspaceToggle} aria-hidden={!workspaceDockExpanded} data-studio-mobile-workspace-menu="true"
              data-studio-mobile-sheet="tools" data-studio-shortcut-boundary="true"
              className="absolute left-[max(6px,env(safe-area-inset-left))] right-[max(6px,env(safe-area-inset-right))] bottom-[calc(100%_+_0.5rem)] max-h-[min(60dvh,420px)] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-panel p-2 shadow-xl"
            >
              <div className="mb-2 flex items-center justify-between gap-2 border-b border-line pb-1">
                <div className="min-w-0 px-1"><p className="text-sm font-semibold text-fg">{label.workspaceToggle}</p><p aria-label={bt("현재 도구", "Current tool")} className="truncate text-xs text-fg-2">{currentBrushName}</p></div>
                <button type="button" data-studio-mobile-sheet-close="true" aria-label={`${label.workspaceToggle} · ${label.collapse}`} className="grid size-11 place-items-center rounded-xl hover:bg-raised"
                  onClick={() => { setWorkspaceDockExpanded(false); workspaceToggleRef.current?.focus(); }}><X size={18} aria-hidden /></button>
              </div>
              <div role="toolbar" aria-label={`${label.workspaceToggle} · ${label.drawingTools}`} className="mb-2 grid grid-cols-4 gap-1 [&>span>button]:w-full">
              <StudioDockButton
                icon={MousePointer2}
                label={label.select}
                hintDescription={bt("요소를 선택해 옮기고, 크기를 바꾸고, 정렬해요. 세부 값은 속성 패널에서 바꿔요.", "Pick items to move, resize, and align them. Set exact values in Properties.")}
                hintShortcut="V"
                active={selectionModeActive}
                onClick={() => { triggerTactileTick(); setWorkspaceDockExpanded(false); activateCanvasTool("select"); setMenu(null); setMobileSheet(null); }}
                aria-pressed={selectionModeActive}
              />
              <StudioDockButton
                icon={Grid3X3}
                label={label.pixel}
                hintDescription={pixelModeActive
                  ? drawSettingsOpen
                    ? bt("픽셀 펜 설정을 닫고 1px 도트 작업으로 돌아가요.", "Closes the pixel pen settings and goes back to 1px dots.")
                    : bt("픽셀 펜은 그대로 두고 색과 불투명도 설정을 열어요.", "Keeps the pixel pen and opens its color and opacity.")
                  : bt("안티앨리어싱, 필압, 선 보정 없이 격자에 1px 픽셀을 또렷하게 찍어요.", "Puts crisp 1px dots on the grid, with no smoothing, pressure, or correction.")}
                hintPreview="pixel-ink"
                hintShortcut="P"
                active={pixelModeActive}
                disabled={activeSurfaceReviewLocked}
                title={activeSurfaceReviewLocked ? bt("편집 잠금을 해제한 뒤 픽셀 펜을 사용할 수 있어요", "Unlock editing to use the pixel pen") : bt("픽셀 펜 (P)", "Pixel pen (P)")}
                onClick={(event) => {
                  triggerTactileTick(); setWorkspaceDockExpanded(false);
                  if (pixelModeActive) { toggleDrawSettings(workspaceToggleRef.current ?? event.currentTarget); return; }
                  activateCanvasTool("draw", "pixel"); setMenu(null); setMobileSheet(null);
                }}
                aria-pressed={pixelModeActive}
                aria-expanded={pixelModeActive ? drawSettingsOpen : undefined}
                aria-controls={pixelModeActive ? MOBILE_DRAW_SETTINGS_ID : undefined}
              />
              <StudioDockButton
                icon={PaintBucket}
                label={label.fill}
                hintDescription={fillBlockedReason
                  ? say("{reason} 누르면 채울 수 있는 래스터 이미지 하나를 찾거나, 필요한 조건을 확인할 수 있어요.", "{reason} Tap to find an image you can fill, or to see what's needed.", { reason: fillBlockedReason })
                  : bt("래스터의 닫힌 영역을 탭해 색을 채워요. 경계와 참조 범위는 채우기 속성에서 조절해요.", "Tap a closed area of an image to fill it. Set the edges and the reference in the fill properties.")}
                hintShortcut="G"
                active={advancedFillActive}
                title={fillBlockedReason
                  ? say("{reason} 눌러서 사용할 수 있는 이미지 레이어를 찾거나 조건을 확인하세요.", "{reason} Tap to find an image layer you can fill, or to see what's needed.", { reason: fillBlockedReason })
                  : bt("채우기 (G)", "Paint bucket (G)")}
                onClick={() => { triggerTactileTick(); setWorkspaceDockExpanded(false); setMenu(null); setMobileSheet(null); toggleAdvancedFill(); }}
                aria-pressed={advancedFillActive}
              />
              <StudioDockButton
                icon={Square}
                label={label.shape}
                hintDescription={shapeModeActive
                  ? drawSettingsOpen
                    ? bt("열려 있는 도형 설정을 닫고 캔버스로 돌아가 지금 도형을 계속 놓아요.", "Closes the shape settings so you can keep adding this shape.")
                    : bt("도형 모드는 그대로 두고 설정을 열어 종류, 채우기, 선 굵기를 조절해요.", "Keeps the shape tool and opens its settings: kind, fill, and line width.")
                  : bt("선, 사각형, 타원, 화살표를 깔끔한 벡터 도형으로 빠르게 놓아요.", "Adds clean vector lines, rectangles, ellipses, and arrows.")}
                {...shapeHintPreviewProps}
                active={shapeModeActive}
                disabled={activeSurfaceReviewLocked}
                title={activeSurfaceReviewLocked ? bt("편집 잠금을 해제한 뒤 도형을 사용할 수 있어요", "Unlock editing to use shapes") : bt("도형", "Shape")}
                onClick={(event) => {
                  triggerTactileTick(); setWorkspaceDockExpanded(false);
                  if (shapeModeActive) { toggleDrawSettings(workspaceToggleRef.current ?? event.currentTarget); return; }
                  activateCanvasTool("draw", "shape"); setMenu(null); setMobileSheet(null);
                }}
                aria-pressed={shapeModeActive}
                aria-expanded={shapeModeActive ? drawSettingsOpen : undefined}
                aria-controls={shapeModeActive ? MOBILE_DRAW_SETTINGS_ID : undefined}
              />
              {handleDownload ? (
                <StudioDockButton
                  icon={Download}
                  label={label.export}
                  hintDescription={bt("지금 페이지를 고른 배율과 이미지 형식으로 바로 내보내요.", "Exports this page right away at the size and format you chose.")}
                  data-studio-primary-action="export"
                  aria-label={label.exportAria}
                  onClick={() => {
                    setWorkspaceDockExpanded(false);
                    void handleDownload();
                  }}
                />
              ) : null}
              <StudioDockButton
                label={label.brush}
                hintDescription={drawSettingsOpen
                  ? bt("열려 있는 브러시 설정을 닫고 캔버스로 돌아가요.", "Closes the brush settings and goes back to the canvas.")
                  : bt("브러시 설정을 열어 굵기, 불투명도, 색, 보정, 프리셋을 한곳에서 조절해요.", "Opens the brush settings: size, opacity, color, correction, and presets in one place.")}
                hintPreview="draw-settings"
                hintPreviewVariant={drawSettingsOpen ? "collapse" : "expand"}
                aria-expanded={drawSettingsOpen}
                aria-controls={MOBILE_DRAW_SETTINGS_ID}
                aria-label={label.brushSettings}
                onPointerEnter={() => void loadStudioBrushStudio()}
                onFocus={(event) => {
                  void loadStudioBrushStudio();
                  if (!suppressBrushHintOnReturnFocusRef.current) return;
                  suppressBrushHintOnReturnFocusRef.current = false;
                  // The non-modal sheet restores keyboard focus to this launcher after closing.
                  // Keep that accessibility contract, but do not let the synthetic return-focus
                  // bubble into StudioToolHint and cover the touch canvas with a rich coach.
                  event.stopPropagation();
                }}
                onClick={(event) => { setWorkspaceDockExpanded(false); void loadStudioBrushStudio(); setMenu(null); toggleDrawSettings(workspaceToggleRef.current ?? event.currentTarget); }}
                swatch={(
                  <span
                    aria-hidden
                    className="size-[19px] rounded-full border-2 border-current"
                    style={drawMode === "eraser" ? undefined : { backgroundColor: color, borderColor: "oklch(0.95 0.01 85 / 0.45)" }}
                  />
                )}
              />
                <StudioDockNavButton icon={Layers} label={bt("레이어", "Layers")} aria-label={bt("레이어 열기", "Open layers")} aria-haspopup="dialog"
                  onClick={() => { workspaceToggleRef.current?.focus({ preventScroll: true }); setWorkspaceDockExpanded(false); setMenu(null); openInspectorRoute({ primary: "layers" }, "props"); }} />
                <StudioDockNavButton icon={Search} label={bt("소재 찾기", "Find assets")} aria-haspopup="dialog"
                  onClick={() => { setWorkspaceDockExpanded(false); setMobileSheet(null); preloadStudioAssetToolPopoverBody(); setMenu("asset"); }} />
                <StudioDockNavButton icon={Grid3X3} label={bt("전체 도구", "All tools")} aria-label={bt("전체 도구 열기", "Open all tools")}
                  onClick={(event) => { setWorkspaceDockExpanded(false); setMobileSheet(null); setMenu(null); requestStudioAllTools(workspaceToggleRef.current ?? event.currentTarget); }} />
              </div>
            <div
              id={`${MOBILE_WORKSPACE_TOOLS_ID}-navigation`}
              className="grid min-w-0 grid-cols-4 gap-1 border-t border-line/60 pt-2"
              role="toolbar"
              aria-label={label.workspaceTools}
              data-studio-mobile-control-side={mobileControlSide}
            >
              <StudioDockNavButton
                icon={commentPinArmed ? X : MessageCircle}
                label={commentPinArmed ? bt("취소", "Cancel") : bt("댓글", "Comment")}
                active={commentPinArmed}
                aria-pressed={commentPinArmed}
                aria-label={commentPinArmed ? bt("댓글 위치 선택 취소", "Cancel placing a comment") : bt("캔버스 위치 댓글", "Comment on a spot")}
                title={commentPinArmed ? bt("댓글 위치 선택 취소", "Cancel placing a comment") : bt("캔버스 위치 댓글", "Comment on a spot")}
                data-studio-mobile-comment-trigger="true"
                className="min-h-11 min-w-11 shrink-0"
                onClick={() => {
                  setMobileSheet(null);
                  setWorkspaceDockExpanded(false);
                  toggleStudioCommentPinPlacement();
                }}
              />
              {mobileControlSide === "left" ? (
                <div
                  className="flex size-11 min-h-11 min-w-11 shrink-0 [&>button]:min-h-11 [&>button]:min-w-11 [&>button]:text-xs [&>button]:leading-tight"
                  data-studio-mobile-quick-actions-slot="left"
                >
                  {mobileQuickActionsButton}
                </div>
              ) : null}
              <div
                className="contents"
                data-studio-mobile-workspace-grid="true"
              >
                <div
                  className="contents"
                  data-studio-mobile-workspace-items="true"
                >
                <StudioDockNavButton
                  icon={Layers}
                  label={bt("작업 패널", "Work panel")}
                  aria-label={bt("작업 패널", "Work panel")}
                  title={mobileSheet === "props"
                    ? bt("작업 패널 닫기", "Close the work panel")
                    : bt("작업 패널 열기 · 대상·레이어·문서", "Open the work panel · Selection, layers, document")}
                  aria-haspopup="dialog"
                  aria-expanded={mobileSheet === "props"}
                  active={mobileSheet === "props"}
                  onFocus={preloadStudioInspectorDrawingSurface}
                  onPointerDown={preloadStudioInspectorDrawingSurface}
                  onPointerEnter={preloadStudioInspectorDrawingSurface}
                  onClick={() => {
                    if (mobileSheet === "props") {
                      setMobileSheet(null);
                      return;
                    }
                    setWorkspaceDockExpanded(false);
                    openInspectorRoute(
                      {
                        primary:
                          selected || tool === "draw"
                            ? "properties"
                            : "layers",
                      },
                      "props"
                    );
                  }}
                />
                {/*
                  통합 검색(F1)의 트리거는 데스크톱 인스펙터 안에만 있어 모바일에서는 눈에 보이는
                  진입점이 없었다(UX 감사 2026-09-02 §6). 도크의 '찾기'가 같은 다이얼로그를 연다.
                */}
                <StudioDockNavButton
                  icon={Search}
                  label={label.search}
                  aria-label={label.searchAria}
                  title={label.searchTitle}
                  aria-haspopup="dialog"
                  data-studio-mobile-search-trigger="true"
                  onClick={() => {
                    setWorkspaceDockExpanded(false);
                    requestStudioCommandSearch({ scope: "all" });
                  }}
                />
                <StudioDockNavButton
                  icon={Files}
                  label={label.pages}
                  aria-label={mobileSheet === "pages" ? label.pagesCloseAria : label.pagesOpenAria}
                  aria-controls={STUDIO_MOBILE_PAGES_SHEET_ID}
                  aria-haspopup="dialog"
                  aria-expanded={mobileSheet === "pages"}
                  active={mobileSheet === "pages"}
                  onClick={() => { setWorkspaceDockExpanded(false); setMobileSheet((s) => (s === "pages" ? null : "pages")); }}
                />
                <StudioMobileFilterSelect
                  filterMutationLocked={filterMutationLocked}
                  filterPreparationBusy={filterPreparationBusy}
                  filterTargetLabel={filterTargetLabel}
                  filterUnavailableReason={filterUnavailableReason}
                  onSelect={openStudioFilter}
                  placement="workspace"
                />
                <StudioDockNavButton
                  icon={Plus}
                  label={bt("새 작업", "New")}
                  aria-label={bt("빠른 시작 · 새 작업 열기", "Quick start · New work")}
                  aria-haspopup="dialog"
                  title={bt("템플릿과 웹툰 마법사로 새 작업 시작", "Start something new from a template or the webtoon wizard")}
                  onClick={() => {
                    setMobileSheet(null);
                    setWorkspaceDockExpanded(false);
                    setQuickStartOpen(true);
                  }}
                />
                <StudioDockNavButton
                  icon={Palette}
                  label={bt("색각", "Colors")}
                  aria-label={bt("색각·명암 검수", "Color vision and contrast check")}
                  active={colorVisionOpen || colorBlindPreview !== "none"}
                  aria-pressed={colorVisionOpen}
                  data-studio-color-vision-trigger="true"
                  onClick={() => { setWorkspaceDockExpanded(false); setMobileSheet((sheet) =>
                    sheet === "color-vision" ? null : "color-vision"
                  ); }}
                />
                <div className="col-span-3 flex min-w-0 items-center justify-between rounded-xl bg-card">
                  <button
                    type="button"
                    onClick={() => { triggerTactileTick(); setZoom((z) => clampZoom(z - 0.25)); }}
                    disabled={zoom <= ZOOM_MIN}
                    title={zoom <= ZOOM_MIN ? bt("최소 배율에 도달했어요.", "Minimum zoom reached.") : bt("축소", "Zoom out")}
                    data-unavailable-reason={zoom <= ZOOM_MIN ? bt("최소 배율에 도달했어요.", "Minimum zoom reached.") : undefined}
                    className="grid size-11 place-items-center rounded-lg text-fg-2 transition-colors hover:bg-raised disabled:opacity-40"
                    aria-label={bt("축소", "Zoom out")}
                  >
                    <Minus size={16} aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => { triggerTactileTick(); fitCanvasToWidth(); }}
                    className="min-h-11 min-w-11 flex-1 rounded-lg px-1 py-2 text-center text-xs font-semibold tabular-nums text-fg transition-colors hover:bg-raised"
                    aria-label={bt("화면 폭에 맞춤", "Fit to screen width")}
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => { triggerTactileTick(); setZoom((z) => clampZoom(z + 0.25)); }}
                    disabled={zoom >= ZOOM_MAX}
                    title={zoom >= ZOOM_MAX ? bt("최대 배율에 도달했어요.", "Maximum zoom reached.") : bt("확대", "Zoom in")}
                    data-unavailable-reason={zoom >= ZOOM_MAX ? bt("최대 배율에 도달했어요.", "Maximum zoom reached.") : undefined}
                    className="grid size-11 place-items-center rounded-lg text-fg-2 transition-colors hover:bg-raised disabled:opacity-40"
                    aria-label={bt("확대", "Zoom in")}
                  >
                    <Plus size={16} aria-hidden />
                  </button>
                </div>
                </div>
              </div>
              {mobileControlSide === "right" ? (
                <div
                  className="flex size-11 min-h-11 min-w-11 shrink-0 [&>button]:min-h-11 [&>button]:min-w-11 [&>button]:text-xs [&>button]:leading-tight"
                  data-studio-mobile-quick-actions-slot="right"
                >
                  {mobileQuickActionsButton}
                </div>
              ) : null}
            </div>
            </section>
          </nav>
        )}
    </>
  );
});
