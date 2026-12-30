import type { StudioDrawingShortcutNoticeStore } from "../brush/studio-drawing-shortcut-notice-store";
import type { StudioInkMeshLivePreviewRuntime } from "../brush/studio-ink-mesh-live-preview-loader";
import type { FilterMaskPaintMode } from "../filter/studio-filter-mask";
import type { StudioFilterPreview } from "../filter/studio-filter-menu";
import type { StudioBlendPreview } from "../studio-blend-preview";
import type { LayerMaskPaintMode } from "../layer/studio-layer-mask";
import type { DialogueReplacePlan } from "../lettering/studio-dialogue-batch";
import type {
  StudioDialogueImportApplyResult,
  StudioDialogueImportMatchMode,
  StudioDialogueInterchangeDocument,
} from "../lettering/studio-dialogue-interchange";
import type { StudioCrdtDocument } from "../live/studio-crdt-document";
import type { StudioRasterOverlaySourceElement } from "../live/studio-crdt-raster-ui-bridge";
import type { StudioCanvasCommentPin } from "../live/studio-live-canvas-overlay-model";
import type { StudioLiveRoom } from "../live/studio-live-collaboration-room";
import type { StudioLiveDynamicBrushOverlayRenderer } from "../live/studio-live-dynamic-brush-overlay";
import type { StudioLiveGesturePreviewRoomAdapter } from "../live/studio-live-gesture-preview-room-adapter";
import type { StudioLiveInkOverlayRenderer, StudioLiveInkPredictionRenderer } from "../live/studio-live-ink-overlay";
import type { StudioLiveRetainedMediaOverlayRenderer } from "../live/studio-live-retained-media-overlay";
import type { StudioLiveStampOverlayRenderer } from "../live/studio-live-stamp-overlay";
import type { StudioLiveWetInkOverlayRenderer } from "../live/studio-live-wet-ink-overlay";
import type { StudioCommentPinClickPayload, StudioCommentPinReanchorPayload } from "../live/StudioLiveCanvasOverlay";
import type { StudioLivePressureStore } from "../live/StudioLiveInkHosts";
import type { StudioHokusaiLiveOverlayProjection } from "../render/studio-hokusai-live-brush-overlay";
import type { StudioRasterHandoffCandidate } from "../render/studio-raster-handoff-authority";
import type { StudioRasterVisibleDocumentRect } from "../render/studio-raster-visible-rect";
import type { StudioRenderSurfaceAuthority } from "../render/StudioRenderSurface";
import type { StudioGpuBackend, StudioGpuFrameReceipt } from "../render/studio-webgpu-frame-contract";
import type { StudioGpuStroke } from "../render/studio-webgpu-stroke";
import type { StudioWebGpuViewportSurfacePlan } from "../render/studio-webgpu-viewport";
import type { StudioAdvancedFillPreview } from "../fill/advanced-fill-preview";
import type { StudioAdvancedRuler, StudioAdvancedRulerDocument } from "../workspace/advanced-ruler-document";
import type { AnimationTimelineDoc } from "../timeline/anim-tracks";
import type { StudioAppSettings, StudioAppSettingsTab } from "../studio-app-settings";
import type { BrushPreset } from "../brush/brush";
import type { CropRect } from "../selection/crop";
import type { StudioDraftPreviewStore } from "../workspace/draft-preview-store";
import type {
  StudioDrawingPracticeDocument,
  StudioDrawingPracticeView,
} from "../drawing/drawing-practice-document";
import type { DrawMode, DrawShapeKind, StudioMenu, Tool } from "../workspace/editor-tool-model";
import type { DrawEl, El, ImageEl } from "../studio-element-model";
import type { StudioPaperSurfaceSettings } from "../brush/studio-paper-granulation-runtime";
import type { StudioLiveGesturePreviewRenderPlan } from "../live/studio-live-gesture-preview-projection";
import type { StudioTutorialTryAction } from "../workspace/feature-tutorials";
import type { OnionSkinSettings } from "../timeline/frame-animation";
import type { SharedGutterSegment } from "../studio-frame-folder";
import type { StudioGroupUniformResizeBounds } from "../studio-group-uniform-resize";
import type { HealCloneMode } from "../workspace/heal-clone";
import type { LayerGroup } from "../layer/layers";
import type { StudioLivingInkOverlayProjection } from "../brush/living-ink-overlay";
import type { DocumentMaster } from "../workspace/master-page";
import type { NodeEditHandle, NodeEditTool } from "../workspace/node-edit";
import type { PageGrade } from "../project/page-grade";
import type { PageState } from "../project/page-state";
import type { StudioDuplicateSelectionOptions } from "../project/page-clipboard-controller";
import type { PanelSplitPreview } from "./panel-split";
import type { VanishingPoint } from "../studio-perspective-guide";
import type { GuideLine, GuidePoint } from "../drawing/studio-perspective-guide";
import type { PuppetPin } from "../workspace/puppet-warp";
import type { QuickMaskBrushMode } from "../workspace/quick-mask";
import type { StudioScrollViewport, StudioScrollViewportStore } from "../workspace/scroll-viewport-store";
import type { StudioSkiaDocumentPresentationCandidate } from "../render/skia-committed-ink-bridge";
import type {
  PixelSelection,
  PolyLassoSession,
  SelectionDragState,
  SelectionFrame,
  SelPoint,
} from "../studio-selection-tools";
import type { SmartGuideOverlay } from "../workspace/smart-guides";
import type { StudioUiDensityMode } from "../studio-ui-density";
import type { StudioViewRotation } from "../studio-view-controls";
import type { StudioWorkAssetRenderPlaceholder, StudioWorkAssetRenderProjection } from "../project/work-asset-render-projection";
import type { CvdMode } from "../color/StudioColorBlindPreview";
import type { DialogueTranslationCardContextMap } from "../lettering/studio-dialogue-translate";
import type { StudioDialogueOcrTranslateRequest } from "../lettering/studio-dialogue-ocr-translate";
import type { StudioDialogueTranslateSurface } from "../lettering/StudioDialogueTranslatePanel";
import type {
  StudioWebGpuCanvasHandle,
  StudioWebGpuSurfaceFrameRequest,
} from "../workspace/StudioWebGpuCanvas";
import type {
  StudioCircleNodeLike,
  StudioExportStageLike,
  StudioGroupNodeLike,
  StudioKonvaEventLike,
  StudioLineNodeLike,
  StudioNodeLike,
  StudioReadonlyRef,
  StudioRectNodeLike,
  StudioSceneLayerLike,
  StudioSceneNodeLike,
  StudioSceneTransformerLike,
} from "./studio-stage-handle-types";
import type { StudioCanvasStatusRailProps } from "./StudioCanvasStatusRail";

export interface StudioCanvasViewportHandlers {
  activateCanvasTool: (tool: "select" | "draw", drawMode?: DrawMode) => void;
  addPage: () => void;
  /** 하단 페이지 스트립에서 끌어 놓거나 키보드로 바꾼 페이지 순서(index → index). */
  reorderPage: (fromIndex: number, toIndex: number) => void;
  closeViewToolWithFocus: (options?: { preferCanvas?: boolean }) => void;
  beginCanvasSelectionResize: (
    sourceBounds: StudioGroupUniformResizeBounds
  ) => boolean;
  /** Request renderer-owned cancellation; this must not release the page/CRDT writer lease. */
  cancelCanvasSelectionResize: () => void;
  /** Commit-port finalizer, called only after renderer close/settlement acknowledges completion. */
  finalizeCanvasSelectionResize: () => void;
  commitCanvasSelectionResize: (
    targetBounds: StudioGroupUniformResizeBounds,
    rotationDeg: number
  ) => boolean;
  fitCanvasToViewport: () => void;
  fitCanvasToWidth: () => void;
  onWebGpuFrameInvalid: () => void;
  onWebGpuFrameRequest: (request: StudioWebGpuSurfaceFrameRequest) => void;
  onWebGpuFrameReady: (receipt: StudioGpuFrameReceipt) => void;
  onWebGpuDeviceLost: () => void;
  onWebGpuBackendChange: (backend: StudioGpuBackend) => void;
  canSkiaDocumentPublishOverSettledInk?: (
    candidate: StudioSkiaDocumentPresentationCandidate
  ) => boolean;
  onSkiaDocumentAuthorityChange?: (authority: StudioRenderSurfaceAuthority) => void;
  onSkiaDocumentVisiblePresentation?: (
    presentation: StudioSkiaDocumentPresentationCandidate
  ) => void;
  setWebGpuCanvasHandle: (handle: StudioWebGpuCanvasHandle | null) => void;
  setHokusaiLiveOverlaySurface: (
    surface: StudioHokusaiLiveOverlaySurfaceBinding | null
  ) => void;
  setLivingInkOverlaySurface: (
    surface: StudioLivingInkOverlaySurfaceBinding | null
  ) => void;
  onHokusaiCanonicalImageReady: (
    elementId: string,
    pngHash: `sha256:${string}`,
  ) => void;
  onLivingInkCanonicalImageReady: (
    elementId: string,
    pngHash: `sha256:${string}`,
    routeKey: string,
  ) => void;
  setElementNodeRef(elId: string, node: StudioNodeLike | null): void;
  isCanvasGroupDragActive: (elementId: string) => boolean;
  selectElementFromCanvas(
    elementId: string,
    evt?: StudioKonvaEventLike<MouseEvent | TouchEvent>,
    forceGroupEnter?: boolean
  ): void;
  commitTextTransformEnd(elId: string, fontSize: number, e: StudioKonvaEventLike<Event>, opts: { minFontSize: number; patchWidth?: boolean }): void;
  acknowledgeAiNotice: () => void;
  alignSelected: (mode: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom" | "distributeH" | "distributeV") => void;
  zoomToSelection: () => void;
  flipSelected: (axis: "horizontal" | "vertical") => void;
  applyAdvancedFillPreview: () => void;
  applyBuiltInBrushPreset: (preset: BrushPreset) => void;
  applyDialogueReplacePlan: (plan: DialogueReplacePlan) => boolean | void;
  importDialogueInterchange: (
    document: StudioDialogueInterchangeDocument,
    mode: StudioDialogueImportMatchMode
  ) => Promise<StudioDialogueImportApplyResult>;
  applyTranslationDraft: () => void;
  cancelAdvancedFillPreview: () => void;
  cancelAiNotice: () => void;
  captureAnimFrame: (elId: string) => Promise<void>;
  captureTimelineKeyframe: (trackId: string, frameIndex: number) => Promise<void>;
  clearAdvancedFillTapGesture: () => void;
  clearAutosave: () => void | Promise<void>;
  clearCanvasSelection: () => void;
  commitAppSettings: (next: StudioAppSettings) => void;
  retryAppSettingsPersistence: () => void;
  commitCoalesced: (nextElements: El[], key: string) => void;
  cancelEditText: () => void;
  commitEditText: (finalValue: string) => void;
  commitPages: (nextPages: PageState[], options?: { bypassReviewLock?: boolean; }) => boolean;
  commitDrawingPracticeView: (patch: Partial<StudioDrawingPracticeView>) => void;
  designateHistoryBrushSource: (index: number) => void;
  dismissQuickStart: () => void;
  yieldQuickStart?: () => void;
  downloadAutosaveBackup: () => void;
  duplicateSelected: (options?: StudioDuplicateSelectionOptions) => boolean | void;
  endLiveResourceEdit: () => void;
  enterCanvasOnlyMode: () => void;
  executeGenerateTranslations: (cardContexts?: DialogueTranslationCardContextMap, ocr?: StudioDialogueOcrTranslateRequest) => Promise<void>;
  groupSelectedElements: () => void;
  ungroupSelectedElements: () => void;
  toggleSelectedElementsLocked: () => void;
  reorderSelectedElements: (direction: "front" | "back") => void;
  mergeSelectedBubbles: () => void;
  mergeSelectedCuts: () => void;
  handleTutorialTry: (
    action: StudioTutorialTryAction,
    trigger: HTMLButtonElement,
  ) => void;
  openBrushCatalogFromHelp: (trigger: HTMLButtonElement) => void;
  hideBrushCursor: () => void;
  hideFilterMaskCursor: () => void;
  hideHealCloneCursors: () => void;
  hideHistoryBrushCursor: () => void;
  hideLayerMaskCursor: () => void;
  hideSmudgeCursor: () => void;
  jumpToHistoryIndex: (index: number) => void;
  moveVanishingPointById: (id: string, x: number, y: number) => void;
  previewVanishingPointById: (id: string, x: number, y: number) => void;
  setPerspectiveEyeLevelY: (y: number) => void;
  previewPerspectiveEyeLevelY: (y: number) => void;
  previewIsometricOrigin: (x: number, y: number) => void;
  commitIsometricOrigin: (x: number, y: number) => void;
  previewAdvancedRuler: (id: string, patch: Partial<StudioAdvancedRuler>) => void;
  patchAdvancedRuler: (id: string, patch: Partial<StudioAdvancedRuler>) => void;
  cancelStudioDrawingAssistPreview: () => void;
  nodeInteractionBegin: (elementId: string) => boolean;
  onStageDown(e: StudioKonvaEventLike<MouseEvent | TouchEvent>): void;
  onStageDragEnd: () => void;
  onStageDragMove(e: StudioKonvaEventLike<DragEvent>): void;
  onStageMove(e: StudioKonvaEventLike<MouseEvent | TouchEvent>): void;
  onStagePointerCancel(e: StudioKonvaEventLike<MouseEvent | TouchEvent>): void;
  onStageUp(e: StudioKonvaEventLike<MouseEvent | TouchEvent>): void;
  onWrapDragLeave: (e: React.DragEvent) => void;
  onWrapDragOver: (e: React.DragEvent) => void;
  onWrapDrop: (e: React.DragEvent) => Promise<void>;
  onWrapMouseDown: (e: React.MouseEvent) => void;
  onWrapMouseMove: (e: React.MouseEvent) => void;
  onWrapMouseUp: () => void;
  openFeatureTutorial: (tutorialId?: string | null) => void;
  openQuickComicWizard: () => void;
  openQuickStartMenu: (nextMenu: Extract<StudioMenu, "template" | "char" | "bubble">) => void;
  patchDialogueText: (pageId: string, elId: string, text: string) => boolean | void;
  patchEl: (id: string, patch: Partial<El>) => void;
  patchElCoalesced: (id: string, patch: Partial<El>, key: string) => void;
  patchTranslateDraft: (id: string, text: string) => void;
  removeSelected: () => void;
  restoreAutosave: () => Promise<void>;
  resetView: () => void;
  rotateCanvasView: (direction: "left" | "right") => void;
  selectDialogueElement: (pageId: string, elId: string) => void;
  openStudioCommentThreadPopover: (payload: StudioCommentPinClickPayload) => void;
  reanchorStudioCommentPin: (payload: StudioCommentPinReanchorPayload) => void;
  stopStudioCommentPlacementSession: () => void;
  setMaster: (next: Parameters<import("react").Dispatch<import("react").SetStateAction<DocumentMaster<El>>>>[0]) => void;
  setCurrentPageId: (value: import("react").SetStateAction<string>) => boolean;
  setRightPanelOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setStudioUiDensity: (mode: StudioUiDensityMode) => void;
  snapBoundFunc: (pos: { x: number; y: number; }) => { x: number; y: number; };
  startEditText: (id: string) => void;
  startFromExample: () => Promise<void>;
  setActualPixelView: () => void;
  switchToDialogueLocale: (locale: string, base?: readonly PageState[]) => boolean;
  toggleAdvancedFill: () => void;
  toggleHorizontalCanvasView: () => void;
  updateActivePage: (patch: Partial<Omit<PageState, "id">>) => void;
  beginSharedGutterDrag: (segment: SharedGutterSegment) => void;
  previewSharedGutterDrag: (segment: SharedGutterSegment, delta: number) => void;
  commitSharedGutterDrag: (segment: SharedGutterSegment, delta: number) => void;
  beginVerticalGapDrag: (segment: SharedGutterSegment) => void;
  previewVerticalGapDrag: (segment: SharedGutterSegment, delta: number) => void;
  commitVerticalGapDrag: (segment: SharedGutterSegment, delta: number) => void;
  setContextMenu: import("react").Dispatch<import("react").SetStateAction<import("./studio-canvas-menu-state").StudioCanvasMenuState>>;
  setError: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setStudioRasterHandoffCandidate: import("react").Dispatch<import("react").SetStateAction<StudioRasterHandoffCandidate | null>>;
  setTool: import("react").Dispatch<import("react").SetStateAction<Tool>>;
}

export interface StudioHokusaiLiveOverlaySurfaceBinding {
  readonly canvas: HTMLCanvasElement;
  readonly projection: StudioHokusaiLiveOverlayProjection;
  /** Any change invalidates pixels composed against the previous viewport transform. */
  readonly surfaceKey: string;
}

export interface StudioLivingInkOverlaySurfaceBinding {
  readonly canvas: HTMLCanvasElement;
  readonly projection: StudioLivingInkOverlayProjection;
  /** Any page/viewport transform change invalidates pending ImageBitmap presentation. */
  readonly surfaceKey: string;
}

export interface StudioCanvasViewportProps {
  liveDynamicBrushOverlayRenderer: StudioLiveDynamicBrushOverlayRenderer;
  liveWetInkOverlayRenderer: StudioLiveWetInkOverlayRenderer;
  inkMeshLivePreviewRuntime: StudioInkMeshLivePreviewRuntime | null;
  liveInkPredictionRenderer: StudioLiveInkPredictionRenderer;
  liveRetainedMediaOverlayRenderer: StudioLiveRetainedMediaOverlayRenderer;
  liveStampOverlayRenderer: StudioLiveStampOverlayRenderer;
  bubbleShapeActiveHandleIndex: number | null;
  draftPreviewStore: StudioDraftPreviewStore;
  liveDrawPressureStore: StudioLivePressureStore;
  liveInkOverlayRenderer: StudioLiveInkOverlayRenderer;
  nodeEditActiveHandleIndex: number | null;
  activeCatalogBrushName: string;
  activeDialogueLocale: string;
  activePage: PageState;
  activePageIndex: number;
  activeSurfaceReviewLocked: boolean;
  activeServerAiProviderLabel: string;
  advancedFillActive: boolean;
  advancedFillArmed: boolean;
  advancedFillBusy: boolean;
  advancedFillPreview: StudioAdvancedFillPreview | null;
  advancedRulers: StudioAdvancedRulerDocument;
  aiNoticeOpen: boolean;
  animTimeline: AnimationTimelineDoc;
  appSettings: StudioAppSettings;
  appSettingsInitialTab: StudioAppSettingsTab;
  appSettingsOpen: boolean;
  appSettingsPersistenceState: "loading" | "saved" | "session-only";
  authorizedWorkAssetScopeId: string | null;
  autosaveRestoreBlockedReason: "legacy-unversioned" | "work-mismatch" | "revision-mismatch" | null;
  bg: string;
  bgGrad: string[] | null;
  brush: string;
  brushCursorRef: StudioReadonlyRef<StudioGroupNodeLike | null>;
  strokeGuideRef: StudioReadonlyRef<StudioLineNodeLike | null>;
  brushOpacity: number;
  bubbleShapeArmed: boolean;
  /** 말풍선 꼬리가 가리킬 곳이나 색 범위의 색을 캔버스에서 찍는 중. */
  canvasPickArmed: boolean;
  bubbleShapeDraft: { elId: string; points: number[]; } | null;
  bubbleShapeHandles: NodeEditHandle[];
  canvasFlipH: boolean;
  canvasRotation: StudioViewRotation;
  canvasH: number;
  canvasStartGuideReady: boolean;
  canvasOnlyMode: boolean;
  /**
   * 플로팅 3D 레퍼런스 오버레이(B-5) 옵트인. true일 때 캔버스 뷰포트 위에
   * `StudioReferenceOverlay`를 마운트한다. 기본 false — 기존 캔버스 동작 불변.
   */
  referenceOverlayEnabled?: boolean;
  canvasInteractionBlocked: boolean;
  canvasInputStatus?: import("./studio-canvas-input-status").StudioCanvasInputStatus;
  hardCanvasInteractionBlock: boolean;
  collaborationDocumentLocked: boolean;
  collaborationDocumentUnavailable: boolean;
  joinedStudioLiveJam: boolean;
  commentQuickReplyActive: boolean;
  collaborationLockMessage: () => string;
  closeViewToolWithFocus: (options?: { preferCanvas?: boolean }) => void;
  colorBlindPreview: CvdMode;
  commentPinArmed: boolean;
  cropArmed: boolean;
  cropRect: CropRect | null;
  dialogueBatchOpen: boolean;
  /** 닫힘(false) 또는 처음 보여 줄 화면 — 메뉴의 대사 번역/현지화 QA 두 진입점이 이 값으로 갈린다. */
  dialogueTranslateOpen: StudioDialogueTranslateSurface;
  drawingRef: import("react").RefObject<DrawEl | null>;
  drawingShortcutNoticeStore: StudioDrawingShortcutNoticeStore;
  drawingPractice: StudioDrawingPracticeDocument | null;
  drawingPracticeSourceDataUrl: string | null;
  drawingPracticeCompareActive: boolean;
  drawMode: DrawMode;
  drawShape: DrawShapeKind;
  editing: import("../lettering/studio-pending-text-insert").StudioLetteringEditTarget | null;
  eyedropperActive: boolean;
  effScale: number;
  /** Settled scroll viewport of the canvas host. Frame-accurate values come from the store below. */
  canvasScrollViewport: StudioScrollViewport;
  /**
   * Live scroll viewport publisher. The clipped Stage has to follow the scroll offset every frame,
   * and the React snapshot above is deliberately deferred to gesture settle, so the Stage tracks
   * this store imperatively instead of re-rendering the editor once per pan frame.
   */
  scrollViewportStore: StudioScrollViewportStore;
  elementById: Map<string, El>;
  elements: El[];
  studioFilterPageComposite: (ImageEl & El) | null;
  studioBlendPreview: StudioBlendPreview | null;
  studioFilterPreview: StudioFilterPreview | null;
  followingStudioSessionId: string | null;
  frameAnimEl: ImageEl | null;
  frameAnimOpen: boolean;
  frameAnimTargetId: string | null;
  gpuCanvasShadowVisibleRef: import("react").RefObject<boolean>;
  gpuLiveInkPinnedRef: import("react").RefObject<boolean>;
  livingInkOverlayVisibleRef: import("react").RefObject<boolean>;
  gridSize: number;
  groups: LayerGroup[];
  guides: { x: number[]; y: number[]; };
  hasAutosave: boolean;
  /** 이 탭이 문서 저장을 맡는지 — follower 면 복구 배너 대신 읽기 전용 고지를 띄운다. */
  autosaveDocumentLeadership: StudioCanvasStatusRailProps["autosaveDocumentLeadership"];
  autosaveLiveJam: StudioCanvasStatusRailProps["autosaveLiveJam"];
  healCloneArmed: boolean;
  healCloneCursorRef: StudioReadonlyRef<StudioCircleNodeLike | null>;
  healCloneDragPreview: { points: SelPoint[]; } | null;
  healCloneRadius: number;
  healCloneSourceAnchor: SelPoint | null;
  healCloneSourceCursorRef: StudioReadonlyRef<StudioCircleNodeLike | null>;
  healCloneTool: HealCloneMode | null;
  autoColorScribbleCanvasArmed: boolean;
  historyBrushArmed: boolean;
  historyBrushCursorRef: StudioReadonlyRef<StudioCircleNodeLike | null>;
  historyBrushDragPreview: { points: SelPoint[]; } | null;
  historyBrushRadius: number;
  historyBrushSourceIndex: number | null;
  historyPanelOpen: boolean;
  isExporting: boolean;
  isMobile: boolean;
  isometricAngleDeg: number;
  isometricCellSize: number;
  isometricGridActive: boolean;
  isometricOriginX: number;
  isometricOriginY: number;
  isPanning: boolean;
  isSpacePressed: boolean;
  filterMaskCursorRef: StudioReadonlyRef<StudioCircleNodeLike | null>;
  filterMaskDragPreview: { points: SelPoint[]; } | null;
  filterMaskPaintArmed: boolean;
  filterMaskPaintMode: FilterMaskPaintMode;
  filterMaskRadius: number;
  layerMaskCursorRef: StudioReadonlyRef<StudioCircleNodeLike | null>;
  layerMaskDragPreview: { points: SelPoint[]; } | null;
  layerMaskPaintArmed: boolean;
  layerMaskPaintMode: LayerMaskPaintMode;
  layerMaskRadius: number;
  quickMaskArmed: boolean;
  quickMaskBrushMode: QuickMaskBrushMode;
  quickMaskDragPreview: { points: SelPoint[]; } | null;
  quickMaskRadius: number;
  quickMaskTintCanvas: HTMLCanvasElement | null;
  quickMaskTintColor: string;
  quickMaskTintOpacity: number;
  /** "나만 숨기기" — 문서(CRDT)에 없는, 이 클라이언트에서만 켠 로컬 숨김 대상. */
  localHiddenElementIds: ReadonlySet<string>;
  liveDraftDirectRef: import("react").RefObject<boolean>;
  draftPreviewDynamicLayerRef: StudioReadonlyRef<StudioSceneLayerLike | null>;
  draftPreviewNormalLayerRef: StudioReadonlyRef<StudioSceneLayerLike | null>;
  liveDraftLayerRef: StudioReadonlyRef<StudioSceneLayerLike | null>;
  liveDraftVisualRef: import("react").RefObject<DrawEl | null>;
  liveInkOverlayRendererRef: import("react").RefObject<StudioLiveInkOverlayRenderer>;
  mainLayerRef: StudioReadonlyRef<StudioSceneLayerLike | null>;
  /** Bumped when Escape/pointer-cancel cancels an in-flight selection resize outside Konva. */
  canvasSelectionResizeCancelSignal: number;
  marqueeIds: string[];
  /** 그룹 진입(더블클릭) 편집 중인 그룹 id — 경계 오버레이 표시용. */
  activeGroupId: string | null;
  marqueeRectNodeRef: StudioReadonlyRef<StudioRectNodeLike | null>;
  master: DocumentMaster<El>;
  masterEditMode: boolean;
  masterPanelOpen: boolean;
  masterRenderEls: El[];
  mobileImmersive: boolean;
  mobileKeyboardInset: number;
  navigate: import("react-router-dom").NavigateFunction;
  nodeEditArmed: boolean;
  nodeEditDraft: { elId: string; points: number[]; pressures: number[]; } | null;
  nodeEditHandles: NodeEditHandle[];
  nodeEditTool: NodeEditTool | null;
  nodeRefsRef: StudioReadonlyRef<Readonly<Record<string, StudioSceneNodeLike | null>>>;
  onionSkin: OnionSkinSettings;
  pageGrade: PageGrade;
  pageGradeCss: string;
  pages: PageState[];
  pageSequenceOpen: boolean;
  pagesHi: number;
  pagesHistory: PageState[][];
  studioRevisionProjectGeneration?: number;
  panelGutter: number;
  panelSplitArmed: boolean;
  panelSplitPreview: PanelSplitPreview | null;
  perspectiveRulerActive: boolean;
  /** drawing 레인 원근 가이드 격자(선택). 없으면 미표시 — 기존 동작과 동일. */
  drawingPerspectiveGuideSegments?: readonly GuideLine[];
  drawingPerspectiveGuideVanishingPoints?: readonly GuidePoint[];
  pixelDragPreview: SelectionDragState | null;
  pixelOverlayFrame: SelectionFrame | null;
  pixelOverlaySel: PixelSelection | null;
  pixelToolArmed: boolean;
  polyLassoHover: SelPoint | null;
  polyLassoSession: PolyLassoSession | null;
  pressureCurve: number;
  puppetWarpArmed: boolean;
  puppetWarpBusy: boolean;
  puppetWarpPins: PuppetPin[];
  quickShapeActive: boolean;
  remixId: string | null;
  saving: boolean;
  scale: number;
  autoFitMaximumScale: number;
  setScale: (scale: number) => void;
  selected: El | null;
  selectedId: string | null;
  setAppSettingsInitialTab: import("react").Dispatch<import("react").SetStateAction<StudioAppSettingsTab>>;
  setAppSettingsOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setBg3dOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setCanvasOnlyMode: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setContextMenu: import("react").Dispatch<import("react").SetStateAction<import("./studio-canvas-menu-state").StudioCanvasMenuState>>;
  setCurrentPageId: (value: import("react").SetStateAction<string>) => boolean;
  setDialogueBatchOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setDialogueTranslateOpen: import("react").Dispatch<import("react").SetStateAction<StudioDialogueTranslateSurface>>;
  setError: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setEyedropperActive: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setFollowingStudioSessionId: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setFrameAnimOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setFrameAnimTargetId: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setHistoryPanelOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setLeftPanelOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setMarqueeIds: import("react").Dispatch<import("react").SetStateAction<string[]>>;
  setMasterEditMode: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setMasterPanelOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setOnionSkin: import("react").Dispatch<import("react").SetStateAction<OnionSkinSettings>>;
  setPageSequenceOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setCharacterShaperOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setPuppetWarpPins: import("react").Dispatch<import("react").SetStateAction<PuppetPin[]>>;
  setQuickShapeActive: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setQuickStartOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setSelectedId: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setSharedDocumentNotice: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setShortcutsOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setStudioRasterHandoffCandidate: import("react").Dispatch<import("react").SetStateAction<StudioRasterHandoffCandidate | null>>;
  setSymmetryCenterX: import("react").Dispatch<import("react").SetStateAction<number>>;
  setSymmetryCenterY: import("react").Dispatch<import("react").SetStateAction<number>>;
  setTeamPanelOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setTimelineFocusedTrackId: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setTimelineOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setTimelinePlayhead: import("react").Dispatch<import("react").SetStateAction<number>>;
  setTimelinePlaying: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setTool: import("react").Dispatch<import("react").SetStateAction<Tool>>;
  setTranslateDraft: import("react").Dispatch<import("react").SetStateAction<Map<string, string> | null>>;
  setTranslateGlossary: import("react").Dispatch<import("react").SetStateAction<string>>;
  setTranslateTargetLocale: import("react").Dispatch<import("react").SetStateAction<string>>;
  setTutorialHubOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setUserGuides: import("react").Dispatch<import("react").SetStateAction<{ id: string; type: "v" | "h"; pos: number; }[]>>;
  setZoom: import("react").Dispatch<import("react").SetStateAction<number>>;
  shapeFill: boolean;
  shortcutsOpen: boolean;
  showGrid: boolean;
  showQuickStart: "requested" | "automatic" | false;
  showWebtoonGuides: boolean;
  smartGuides: SmartGuideOverlay;
  /** Axis-aligned abutting frame gutters (CSP co-edit handles). */
  sharedGutters: readonly SharedGutterSegment[];
  smudgeArmed: boolean;
  dodgeBurnArmed: boolean;
  dodgeBurnRadius: number;
  wetMixArmed: boolean;
  wetMixRadius: number;
  liquifyArmed: boolean;
  liquifyRadius: number;
  smudgeCursorRef: StudioReadonlyRef<StudioCircleNodeLike | null>;
  /** Live paint-retouch stroke trail (smudge / dodge-burn / wet-mix); mutated outside React. */
  paintRetouchStrokeLineRef: StudioReadonlyRef<StudioLineNodeLike | null>;
  /**
   * Live liquify warp preview (downscaled canvas/ImageData). Mutated outside React during drag;
   * cleared on pointerup before the full-resolution bake commits.
   */
  smudgeRadius: number;
  sourceHydrationPending: boolean;
  stabilizer: number;
  stabilizerMode: "standard" | "adaptive" | "precision" | "weighted";
  stageRef: StudioReadonlyRef<StudioExportStageLike | null>;
  strokeWidth: number;
  tipAngle: number;
  tipRoundness: number;
  studioCanvasCommentPins: StudioCanvasCommentPin[];
  studioCommentPinReanchorableThreadIds: ReadonlySet<string>;
  studioCommentPinReanchorDisabledReason?: string;
  studioCrdtDocument: StudioCrdtDocument | null;
  studioCrdtOperationSyncReady: boolean;
  studioLiveGesturePreviewAdapter: StudioLiveGesturePreviewRoomAdapter;
  studioLiveGesturePreviewAuthoritativeElementIds: ReadonlySet<string> | readonly string[];
  studioLiveRoomRef: import("react").RefObject<StudioLiveRoom | null>;
  studioRasterAuthorizedAuthorityKey: string | null;
  studioRasterHandoffBaseKey: string;
  studioRasterHandoffBlocked: boolean;
  studioRasterHandoffGates: { readonly exportActive: boolean; readonly masterEditActive: boolean; readonly editActive: boolean; readonly specialDraftActive: boolean; readonly postProcessingActive: boolean; };
  studioRasterHiddenOperationIds: ReadonlySet<string>;
  studioRasterOverlayElements: readonly StudioRasterOverlaySourceElement[];
  studioRasterVisibleDocumentRect: StudioRasterVisibleDocumentRect | null;
  studioWorkAssetRenderPlaceholders: StudioWorkAssetRenderPlaceholder[];
  studioWorkAssetRenderProjection: StudioWorkAssetRenderProjection<El>;
  symmetryCenterX: number;
  symmetryCenterY: number;
  symmetryRadialCount: number;
  symmetryType: "none" | "vertical" | "horizontal" | "radial" | "kaleidoscope" | "silk" | "interval";
  textAiConfigured: boolean;
  timelapseCapturing: boolean;
  timelineFocusedTrackId: string | null;
  timelineOpen: boolean;
  timelinePlayhead: number;
  timelinePlaying: boolean;
  timelinePreviewFrame: number;
  title: string;
  tool: Tool;
  viewTool: "zoom" | "rotate" | null;
  viewTransformSuppressed: boolean;
  translateBusy: boolean;
  translateDraft: Map<string, string> | null;
  translateError: string | null;
  translateGlossary: string;
  translateProgress: { done: number; total: number; } | null;
  translateTargetLocale: string;
  trRef: StudioReadonlyRef<StudioSceneTransformerLike | null>;
  tutorialHubOpen: boolean;
  tutorialInitialId: string | null;
  uiDensityMode: "simple" | "full" | "focus";
  userGuides: { id: string; type: "v" | "h"; pos: number; }[];
  vanishingPoints: VanishingPoint[];
  perspectiveEyeLevelY: number | null;
  perspectiveLockHorizon: boolean;
  webGpuPreviewAuthorized: boolean;
  webGpuPreviewStrokes: readonly StudioGpuStroke[];
  webGpuViewportSurface: StudioWebGpuViewportSurfacePlan | null;
  transientPenInkSurfaceEnabled: boolean;
  webtoonGuides: typeof import("../workspace/webtoon-guides") | null;
  webtoonTheme: "classic" | "soft" | "vivid";
  workHydrationFailed: boolean;
  workHydrationError?: string | null;
  onRetrySourceHydration?: () => void;
  workHydrationUnsupportedFormat: boolean;
  workId: string | null;
  wrapRef: import("react").RefObject<HTMLDivElement | null>;
  zoom: number;
  zoomLocked: boolean;
  setZoomLocked: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  zoomHostRef: import("react").RefObject<HTMLDivElement | null>;
  stableHandlers: StudioCanvasViewportHandlers;
  setRightPanelOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
}

/**
 * 문서 레이어(StudioCanvasViewportDocumentLayer) 전용 props.
 * 본체 props(StudioCanvasViewportProps)의 부분집합 + 레이어 전용 필드로 구성된다.
 */
export interface StudioCanvasViewportDocumentLayerProps {
  /** 지우는 중인 획과, 그 획이 지울 레이어. 레이어를 고르지 않았으면 본문 전체를 지운다. */
  eraseDraft?: import("react").ReactNode;
  eraseScope?: import("../layer/studio-layer-erase-scope").StudioEraseScope | null;
  activeGroupId: StudioCanvasViewportProps["activeGroupId"];
  activePage: StudioCanvasViewportProps["activePage"];
  activeSurfaceReviewLocked: StudioCanvasViewportProps["activeSurfaceReviewLocked"];
  advancedFillArmed: StudioCanvasViewportProps["advancedFillArmed"];
  advancedFillPreview: StudioCanvasViewportProps["advancedFillPreview"];
  animTimeline: StudioCanvasViewportProps["animTimeline"];
  bubbleShapeArmed: StudioCanvasViewportProps["bubbleShapeArmed"];
  canvasPickArmed: StudioCanvasViewportProps["canvasPickArmed"];
  eyedropperActive: StudioCanvasViewportProps["eyedropperActive"];
  bubbleShapeDraft: StudioCanvasViewportProps["bubbleShapeDraft"];
  canvasInteractionBlocked: StudioCanvasViewportProps["canvasInteractionBlocked"];
  commentPinArmed: StudioCanvasViewportProps["commentPinArmed"];
  canonicalDryMediaHiddenElementId: string | null;
  commitTextTransformEnd: StudioCanvasViewportHandlers["commitTextTransformEnd"];
  cropArmed: StudioCanvasViewportProps["cropArmed"];
  dodgeBurnArmed: StudioCanvasViewportProps["dodgeBurnArmed"];
  drawingRef: StudioCanvasViewportProps["drawingRef"];
  effScale: StudioCanvasViewportProps["effScale"];
  endLiveResourceEdit: StudioCanvasViewportHandlers["endLiveResourceEdit"];
  filterMaskPaintArmed: StudioCanvasViewportProps["filterMaskPaintArmed"];
  frameAnimOpen: StudioCanvasViewportProps["frameAnimOpen"];
  frameAnimTargetId: StudioCanvasViewportProps["frameAnimTargetId"];
  groupMovementBlockedIds: ReadonlySet<string>;
  groups: StudioCanvasViewportProps["groups"];
  healCloneArmed: StudioCanvasViewportProps["healCloneArmed"];
  autoColorScribbleCanvasArmed: StudioCanvasViewportProps["autoColorScribbleCanvasArmed"];
  historyBrushArmed: StudioCanvasViewportProps["historyBrushArmed"];
  isCanvasGroupDragActive: StudioCanvasViewportHandlers["isCanvasGroupDragActive"];
  isExporting: StudioCanvasViewportProps["isExporting"];
  layerMaskPaintArmed: StudioCanvasViewportProps["layerMaskPaintArmed"];
  liquifyArmed: StudioCanvasViewportProps["liquifyArmed"];
  localHiddenElementIds: StudioCanvasViewportProps["localHiddenElementIds"];
  marqueeIds: StudioCanvasViewportProps["marqueeIds"];
  masterEditMode: StudioCanvasViewportProps["masterEditMode"];
  masterRenderEls: StudioCanvasViewportProps["masterRenderEls"];
  nodeEditArmed: StudioCanvasViewportProps["nodeEditArmed"];
  nodeEditDraft: StudioCanvasViewportProps["nodeEditDraft"];
  nodeInteractionBegin: StudioCanvasViewportHandlers["nodeInteractionBegin"];
  onionSkin: StudioCanvasViewportProps["onionSkin"];
  onHokusaiCanonicalImageReady: StudioCanvasViewportHandlers["onHokusaiCanonicalImageReady"];
  onLivingInkCanonicalImageReady: StudioCanvasViewportHandlers["onLivingInkCanonicalImageReady"];
  pagesHi: StudioCanvasViewportProps["pagesHi"];
  paperSurfaceForPreview: StudioPaperSurfaceSettings;
  panelSplitArmed: StudioCanvasViewportProps["panelSplitArmed"];
  patchEl: (id: string, patch: Partial<El>) => void;
  patchElementAfterDragRestore: (id: string, patch: Partial<El>) => void;
  pixelToolArmed: StudioCanvasViewportProps["pixelToolArmed"];
  puppetWarpArmed: StudioCanvasViewportProps["puppetWarpArmed"];
  quickMaskArmed: StudioCanvasViewportProps["quickMaskArmed"];
  selectElementFromCanvas: StudioCanvasViewportHandlers["selectElementFromCanvas"];
  selectedId: StudioCanvasViewportProps["selectedId"];
  selectionLockState: "unlocked" | "locked" | "mixed";
  setElementNodeRef: StudioCanvasViewportHandlers["setElementNodeRef"];
  smudgeArmed: StudioCanvasViewportProps["smudgeArmed"];
  snapBoundFunc: StudioCanvasViewportHandlers["snapBoundFunc"];
  startEditText: StudioCanvasViewportHandlers["startEditText"];
  studioFilterPageComposite: StudioCanvasViewportProps["studioFilterPageComposite"];
  studioBlendPreview: StudioCanvasViewportProps["studioBlendPreview"];
  studioFilterPreview: StudioCanvasViewportProps["studioFilterPreview"];
  studioLiveGesturePreviewRenderPlan: StudioLiveGesturePreviewRenderPlan;
  studioRasterHiddenOperationIds: StudioCanvasViewportProps["studioRasterHiddenOperationIds"];
  studioWorkAssetRenderPlaceholders: StudioCanvasViewportProps["studioWorkAssetRenderPlaceholders"];
  studioWorkAssetRenderProjection: StudioCanvasViewportProps["studioWorkAssetRenderProjection"];
  timelineOpen: StudioCanvasViewportProps["timelineOpen"];
  timelinePlayhead: StudioCanvasViewportProps["timelinePlayhead"];
  timelinePlaying: StudioCanvasViewportProps["timelinePlaying"];
  timelinePreviewFrame: StudioCanvasViewportProps["timelinePreviewFrame"];
  timelapseCapturing: StudioCanvasViewportProps["timelapseCapturing"];
  tool: StudioCanvasViewportProps["tool"];
  webtoonTheme: StudioCanvasViewportProps["webtoonTheme"];
  wetMixArmed: StudioCanvasViewportProps["wetMixArmed"];
}

