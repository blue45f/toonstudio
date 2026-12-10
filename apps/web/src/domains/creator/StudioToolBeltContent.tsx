import { memo } from "react";

import { StudioToolbarDivider } from "./studio-chrome-ui";
import { studioToolButtonClass } from "./studio-panel-ui";
import {
  studioUiDensityAllows,
  type StudioUiChromeRegion,
  type StudioUiFirstScreenExposure,
} from "./studio-ui-density";
import { studioWorkModeAllowsRegion } from "./studio-cuttoon-editor/runtime/studio-work-mode-gating";
import type { StudioWorkMode } from "./studio-work-mode";
import { TOOL_BELT_HINTS } from "./StudioToolBeltHints";
import { StudioToolBeltCanvasControls } from "./StudioToolBeltCanvasControls";
import { StudioToolBeltCreateModeGroups } from "./StudioToolBeltCreateModeGroups";
import { StudioToolBeltQuickActions } from "./StudioToolBeltQuickActions";

import type {
  StudioAiAssistToolId,
  StudioAiRecentPromptsState,
} from "./ai/studio-ai-assist-ux";
import type {
  StudioAiImageSize,
  StudioAiSettings,
  StudioTextAiProvenance,
  StudioTextAiTransport,
} from "./ai/studio-ai-client";
import type {
  StudioAiObservableResult,
  StudioAiPendingOperationInput,
} from "./ai/studio-ai-provenance-recorder";
import type { StudioBg3dSceneDocument } from "./bg3d/studio-bg3d-scene-document";
import type { DialogueSuggestionCandidate } from "./lettering/studio-dialogue-suggest";
import type { StudioRasterAsset } from "./render/studio-raster-assets";
import type {
  StudioAssetFavoriteId,
  StudioAssetFavoriteState,
} from "./studio-asset-favorites";
import type { StudioAsset } from "./studio-asset-library";
import type { BubbleVariant, TemplateSpec } from "./studio-assets";
import type { BgScene } from "./studio-bg-scenes";
import type { BrandKit } from "./studio-brand-kit";
import type { StudioClip } from "./studio-clips";
import type { DrawMode, StudioMenu, Tool } from "./studio-editor-tool-model";
import type { El, ImageEl } from "./studio-element-model";
import type { StudioEmeresLibraryItem } from "./studio-emeres-library";
import type {
  MagicResizePreset,
  MagicResizeStrategy,
} from "./studio-magic-resize";
import type { PageState } from "./studio-page-state";
import type { PaletteSuggestion } from "./studio-palette-suggest";
import type { PanelLayoutPreset } from "./studio-panel-layouts";
import type { StudioPublishAiProvenance } from "./studio-publish-preflight";
import type { SceneTemplate } from "./studio-scene-templates";
import type {
  StudioServerAiProviderPreference,
  StudioServerAiStatus,
} from "./studio-server-ai-client";
import type { SfxPreset } from "./studio-sfx-presets";
import type { StudioSharedDocument } from "./studio-shared-document-client";
import type { StudioStockPhoto } from "./studio-stock-image-client";
import type { StudioToolbarGroupId } from "./studio-toolbar-groups";
import type {
  StudioAssetShareOptions,
  StudioAssetSortOrder,
  StudioAssetTab,
} from "./StudioAssetMenuPanel";
import type { StudioDialogueTranslateSurface } from "./StudioDialogueTranslatePanel";
import type { CreatorAssetReportReason } from "@/shared/lib/creator-asset-contract";
import type {
  GeneratedAssetQuality,
  GeneratedAssetSize,
  SharedAssetCatalogItem,
} from "@/platform/creator-client";

const STUDIO_CANVAS_IMAGE_ACCEPT =
  "image/*,.bmp,.dib,.tga,.icb,.vda,.vst,.ppm,.pam,.qoi,.tif,.tiff,.hdr";

const toolBtn = (active: boolean) => studioToolButtonClass(active, { dense: true });

/** Icon-only belt buttons: keep the 44px touch-target contract on coarse pointers
 *  (the dense px-3 padding alone leaves a 14–15px glyph at ~40px width). */
const iconToolBtnTouch = "pointer-coarse:min-w-11 pointer-coarse:justify-center";

// undo/redo/history 힌트는 실제 렌더 주체인 StudioToolBeltQuickActions 의
// QUICK_ACTION_HINTS 가 단독 소유한다 — 여기 사본은 죽은 중복이라 제거했다.
export type StudioToolBeltHintMap = typeof TOOL_BELT_HINTS;

export type StudioBgScene = BgScene;

export type StudioFxAsset = {
  id: string;
  label: string;
  svg: string;
  width: number;
  height: number;
};

export type StudioEmeresTemplate = {
  id: string;
  label: string;
  category: string;
  svg: string;
  width: number;
  height: number;
  tip: string;
};

export type StudioOptionalAssetPacks = {
  bgSceneSections: Array<{ genre: string; scenes: StudioBgScene[] }>;
  bgSceneGenreGroups: Array<{ genre: string; scenes: StudioBgScene[] }>;
  comicVectorStickers: StudioFxAsset[];
  creatureStickers: StudioFxAsset[];
  propStickers: StudioFxAsset[];
  fxOverlays: StudioFxAsset[];
  emeresSections: Array<{ category: string; templates: StudioEmeresTemplate[] }>;
  emeresUnderlayOpacity: number;
};

export type StudioSceneTemplatePacks = {
  categories: Array<{ id: string; label: string }>;
  templates: SceneTemplate[];
};

export type StudioSfxPacks = {
  categories: Array<{ id: SfxPreset["category"]; label: string }>;
  presets: SfxPreset[];
};

export type FxPickerSection =
  | "all"
  | "raster"
  | "sfx"
  | "emoji"
  | "comic"
  | "creature"
  | "prop"
  | "lines"
  | "overlay";

export interface StudioToolBeltContentHandlers {
  insertSavedBg3dMaterial?: import("./studio-cuttoon-editor/studio-saved-bg3d-insertion").InsertSavedBg3dMaterial;
  onSavedLocalAsset?: (asset: StudioAsset) => void;
  /**
   * 선택/그리기 전환의 단일 정본. 진행 중인 획 취소 → 픽셀 도구 disarm(스포이드 포함) →
   * tool/drawMode 커밋을 한 순서로 수행한다. 도구 벨트가 setTool/setDrawMode를 직접 만지면
   * 같은 명령이 진입점마다 다른 부수효과를 갖게 되므로 항상 이 핸들러를 거친다.
   */
  activatePrimaryCanvasTool: (tool: "select" | "draw", drawMode?: DrawMode) => void;
  openFrameAnimationForSelected: () => void;
  addBgScene: (bg: StudioBgScene) => boolean;
  addBubble: (
    variant: BubbleVariant,
    at?: { x: number; y: number; },
    editImmediately?: boolean
  ) => void;
  addBuiltinRasterAsset: (asset: StudioRasterAsset) => Promise<boolean | void>;
  addCatalogElement: (item: { svg: string; width: number; height: number; label: string; }) => boolean;
  /**
   * Elements 3D rail: open BG3D / VRM with a one-shot template·primitive·prop seed.
   * Host owns seed state so drag/drop and click share one entry.
   */
  openStudioObjectInsert: (request: {
    readonly openTarget: "bg3d-editor" | "vrm-poser" | "bg3d-templates";
    readonly sourceId: string;
  }) => void;
  addDiagonalSplit: () => void;
  addDialogueBubbles: (targetFrameId?: string) => Promise<void>;
  addDialogueSuggestionToScript: (candidate: DialogueSuggestionCandidate) => void;
  addEmeresLibraryItem: (item: StudioEmeresLibraryItem) => void;
  addEmeresTemplate: (t: StudioEmeresTemplate) => void;
  addFocusLines: () => void;
  addFrame: () => void;
  addFxOverlay: (svgMarkup: string, w: number, h: number) => void;
  addRenderedImage: (
    src: string,
    width: number,
    height: number,
    aiProvenance?: StudioPublishAiProvenance,
    isAnimatedGif?: boolean,
    elementPatch?: Partial<ImageEl> & { name?: string }
  ) => boolean;
  addSceneTemplate: (template: SceneTemplate) => Promise<boolean | void>;
  addSfxPreset: (preset: SfxPreset) => Promise<void>;
  addSpeedLines: () => void;
  addSticker: (emoji: string, at?: { x: number; y: number; }) => void;
  addText: (at?: { x: number; y: number; }, editImmediately?: boolean) => void;
  addTone: (svg: string) => Promise<void>;
  announceDrawingShortcut: (message: string) => void;
  applyAiAssistPresetPrompt: (tool: StudioAiAssistToolId, prompt: string) => void;
  applyBrandKitFont: (font: string) => void;
  applyBrandKitLogo: (kit: BrandKit) => void;
  applyCollage: (payload: { canvasH: number; canvasBg: string; frames: readonly { x: number; y: number; width: number; height: number; bg: string; stroke: string; strokeWidth: number; name: string; groupId: string; }[]; groupId: string; imagePlacements: readonly { imageId: string; slotIndex: number; x: number; y: number; width: number; height: number; }[]; replaceExisting: boolean; }) => void;
  applyMagicResizePreset: (preset: MagicResizePreset) => void;
  applyPanelLayout: (layout: PanelLayoutPreset) => Promise<void>;
  applyStudioBackgroundFill: (payload: { kind: "solid" | "gradient" | "svg"; color?: string; stops?: string[]; direction?: "vertical" | "horizontal"; svg?: string; width?: number; height?: number; label?: string; presetId?: string; }) => Promise<void>;
  applyTemplate: (tpl: TemplateSpec) => void;
  beginTrackedStudioAiOperation: (scope: string, input: Omit<StudioAiPendingOperationInput, "id">) => string;
  cancelSuggestDialogueLines?: () => void;
  deleteClip: (id: string) => Promise<void>;
  disarmAllPixelTools: () => void;
  ensureRecentColorsLoaded: () => void;
  enterCanvasOnlyMode: () => void;
  executeSuggestColorPalette: () => Promise<void>;
  executeSuggestDialogueLines: (localOnly?: boolean) => Promise<void>;
  fitCanvasToWidth: () => void;
  handleRenameAsset: (id: string) => Promise<void>;
  insertAiCompositionNote: (text: string, targetPageId?: string) => void;
  insertClip: (clip: StudioClip) => void;
  insertDialogueSuggestionToSelected: (candidate: DialogueSuggestionCandidate) => void;
  insertStockImage: (photo: StudioStockPhoto, dataUrl: string, width: number, height: number) => void;
  loadSharedAssets: () => Promise<void>;
  loadMoreSharedAssets: () => Promise<void>;
  onDeleteAsset: (id: string) => Promise<void>;
  onDeleteSharedAsset: (id: string) => Promise<void>;
  onReportSharedAsset: (asset: SharedAssetCatalogItem, reason: CreatorAssetReportReason, details: string) => Promise<void>;
  onGenerateAiBackground: () => void;
  onCancelAiBackground?: () => void;
  onGenerateAiCharacter: () => void;
  onCancelAiCharacter?: () => void;
  onCancelSuggestColorPalette?: () => void;
  onGenerateAsset: () => Promise<void>;
  onPickImage: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  onShareAsset: (asset: StudioAsset, options: StudioAssetShareOptions) => Promise<void>;
  onUploadAsset: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  onUseSharedAsset: (asset: SharedAssetCatalogItem) => Promise<void>;
  openFeatureTutorial: (tutorialId?: string | null) => void;
  openInspectorRoute: (route: import("./studio-inspector-layout").StudioInspectorRoute) => void;
  pendingTextAiProviderContext: () => import( "./ai/studio-ai-provenance-recorder").StudioAiOperationProviderContext;
  redo: () => void;
  rememberColor: (c: string) => void;
  removeEmeresUnderlays: () => void;
  resetView: () => void;
  setActualPixelView: () => void;
  saveSelectionAsClip: () => Promise<void>;
  saveSuggestedPaletteToLibrary: (suggestion: PaletteSuggestion) => void;
  setCanvasH: (newH: number | ((prev: number) => number)) => void;
  settleTrackedTextAiOperation: (operationId: string, result: StudioAiObservableResult, textProvenance?: StudioTextAiProvenance, aborted?: boolean) => void;
  toggleAdvancedFill: () => void;
  toggleAssetFavorite: (id: StudioAssetFavoriteId) => void;
  toggleFullscreen: () => void;
  toggleMaximize: () => void;
  toggleSelectedFrameDiagonal: () => void;
  undo: () => void;
  updateAiSettings: (next: StudioAiSettings) => void;
  updateServerAiProvider: (next: StudioServerAiProviderPreference) => void;
}

export interface StudioToolBeltContentProps {
  activePage: PageState;
  activeServerAiProviderLabel: string;
  activeSurfaceReviewLocked: boolean;
  activeToolbarGroup: StudioToolbarGroupId | null;
  advancedFillActive: boolean;
  advancedFillUnsupportedReason: string | null;
  aiAssistTool: StudioAiAssistToolId;
  aiBgBusy: boolean;
  aiBgError: string | null;
  aiBgPrompt: string;
  aiBgSize: StudioAiImageSize;
  aiCharacterBusy: boolean;
  aiCharacterError: string | null;
  aiCharacterPrompt: string;
  aiCompositionDraft: string;
  aiDialogueSuggestBusy: boolean;
  aiDialogueSuggestCandidates: DialogueSuggestionCandidate[] | null;
  aiDialogueSuggestError: string | null;
  aiDialogueSuggestIncludeContext: boolean;
  aiDialogueSuggestLockedTarget?: import("./studio-cuttoon-edit/studio-host-wave2-ai-assist-helpers").StudioAiDialogueLockedTarget | null;
  aiDialogueSuggestSituation: string;
  aiPaletteSuggestBusy: boolean;
  aiPaletteSuggestError: string | null;
  aiPaletteSuggestion: PaletteSuggestion | null;
  aiPaletteSuggestMood: string;
  aiPaletteSuggestSavedMsg: string | null;
  aiRecentPrompts: StudioAiRecentPromptsState;
  aiSettings: StudioAiSettings;
  assetFavoriteOnly: boolean;
  assetFavoriteState: StudioAssetFavoriteState;
  assetGenerating: boolean;
  assetPrompt: string;
  assetPromptName: string;
  assetPromptQuality: GeneratedAssetQuality;
  assetPromptSize: GeneratedAssetSize;
  assets: StudioAsset[];
  assetSearchQuery: string;
  assetsLoading: boolean;
  assetSortOrder: StudioAssetSortOrder;
  assetTab: StudioAssetTab;
  bg: string;
  bg3dOpen: boolean;
  bgGrad: string[] | null;
  bgSceneGenreFilter: string;
  bgSceneSearchQuery: string;
  bgSceneSectionsFiltered: { genre: string; scenes: StudioBgScene[]; }[];
  builtinRasterBusyId: string | null;
  canvasH: number;
  canvasOnlyMode: boolean;
  clips: StudioClip[];
  collaborationDocumentLocked: boolean;
  collaborationLockMessage: () => string;
  color: string;
  commentsOpen: boolean;
  configuredServerAiProviders: { id: import("./studio-server-ai-client").StudioServerAiProvider; label: string; configured: boolean; model: string; }[];
  continuityOpen: boolean;
  dialogueScript: string;
  drawMode: DrawMode;
  elements: El[];
  emeresCategoryFilter: string;
  emeresFlatCatalog: StudioEmeresTemplate[];
  emeresSearchQuery: string;
  emeresSectionsFiltered: { category: string; templates: StudioEmeresTemplate[]; }[];
  emeresSimilarAnchor: StudioEmeresTemplate | null;
  emeresSimilarSiblings: StudioEmeresTemplate[];
  emeresTab: "mine" | "catalog";
  emeresUnderlayCount: number;
  frameAnimOpen: boolean;
  frameAnimTargetId: string | null;
  fxComicFiltered: StudioFxAsset[];
  fxCreatureFiltered: StudioFxAsset[];
  fxEmojisFiltered: string[];
  fxLinePresetsFiltered: { id: "focus" | "speed"; label: string; }[];
  fxOverlaysFiltered: StudioFxAsset[];
  fxPickerHasResults: boolean;
  fxPickerSection: FxPickerSection;
  fxPropFiltered: StudioFxAsset[];
  fxQuery: string;
  fxRasterFiltered: readonly StudioRasterAsset[];
  fxSearchQuery: string;
  fxSectionVisible: (section: Exclude<FxPickerSection, "all">) => boolean;
  fxSfxFiltered: SfxPreset[];
  hi: number;
  history: PageState[][];
  historyPanelOpen: boolean;
  isFullscreen: boolean;
  magicResizeStrategy: MagicResizeStrategy;
  masterEditMode: boolean;
  maximized: boolean;
  menu: StudioMenu | null;
  menuRef: import("react").RefObject<HTMLDivElement | null>;
  openStudioCommentCount: number;
  pageEditLocked: boolean;
  pageReviewOpen: boolean;
  mannequinPoserOpen: boolean;
  panelLayoutPresets: PanelLayoutPreset[];
  panelLayoutsError: string | null;
  panelLayoutsLoading: boolean;
  poserVrmOpen: boolean;
  characterShaperOpen: boolean;
  presentationPanelsHidden: boolean;
  publishingId: string | null;
  rasterFavoriteOnly: boolean;
  readerPreviewOpen: boolean;
  recentColors: string[];
  referencePanelOpen: boolean;
  renamingAssetId: string | null;
  renamingAssetName: string;
  sceneSimilarAnchor: SceneTemplate | null;
  sceneSimilarSiblings: SceneTemplate[];
  sceneTemplates: StudioSceneTemplatePacks;
  sceneTemplatesError: string | null;
  sceneTemplatesLoading: boolean;
  selected: El | null;
  serverAiProvider: StudioServerAiProviderPreference;
  serverAiStatus: StudioServerAiStatus | null;
  setAiAssistTool: import("react").Dispatch<import("react").SetStateAction<StudioAiAssistToolId>>;
  setAiBgPrompt: import("react").Dispatch<import("react").SetStateAction<string>>;
  setAiBgSize: import("react").Dispatch<import("react").SetStateAction<StudioAiImageSize>>;
  setAiCharacterPrompt: import("react").Dispatch<import("react").SetStateAction<string>>;
  setAiCompositionDraft: import("react").Dispatch<import("react").SetStateAction<string>>;
  setAiDialogueSuggestIncludeContext: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setAiDialogueSuggestSituation: import("react").Dispatch<import("react").SetStateAction<string>>;
  setAiPaletteSuggestMood: import("react").Dispatch<import("react").SetStateAction<string>>;
  setAiRecentPrompts: import("react").Dispatch<import("react").SetStateAction<StudioAiRecentPromptsState>>;
  setAssetFavoriteOnly: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setAssetPrompt: import("react").Dispatch<import("react").SetStateAction<string>>;
  setAssetPromptName: import("react").Dispatch<import("react").SetStateAction<string>>;
  setAssetPromptQuality: import("react").Dispatch<import("react").SetStateAction<GeneratedAssetQuality>>;
  setAssetPromptSize: import("react").Dispatch<import("react").SetStateAction<GeneratedAssetSize>>;
  setAssetSearchQuery: import("react").Dispatch<import("react").SetStateAction<string>>;
  setAssetSortOrder: import("react").Dispatch<import("react").SetStateAction<StudioAssetSortOrder>>;
  setAssetTab: import("react").Dispatch<import("react").SetStateAction<StudioAssetTab>>;
  setBg3dInitialDataUrl: import("react").Dispatch<import("react").SetStateAction<string | undefined>>;
  setBg3dInitialElementId: import("react").Dispatch<import("react").SetStateAction<string | undefined>>;
  setBg3dInitialScene: import("react").Dispatch<import("react").SetStateAction<StudioBg3dSceneDocument | undefined>>;
  setBg3dOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setBgSceneGenreFilter: import("react").Dispatch<import("react").SetStateAction<string>>;
  setBgSceneSearchQuery: import("react").Dispatch<import("react").SetStateAction<string>>;
  setColor: import("react").Dispatch<import("react").SetStateAction<string>>;
  setCommentsOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setContinuityOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setDialogueBatchOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setDialogueScript: import("react").Dispatch<import("react").SetStateAction<string>>;
  setDialogueTranslateOpen: import("react").Dispatch<import("react").SetStateAction<StudioDialogueTranslateSurface>>;
  setDrawMode: import("react").Dispatch<import("react").SetStateAction<DrawMode>>;
  setEmeresCategoryFilter: import("react").Dispatch<import("react").SetStateAction<string>>;
  setEmeresSearchQuery: import("react").Dispatch<import("react").SetStateAction<string>>;
  setEmeresSimilarAnchorId: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setEmeresTab: import("react").Dispatch<import("react").SetStateAction<"mine" | "catalog">>;
  setFxPickerSection: import("react").Dispatch<import("react").SetStateAction<FxPickerSection>>;
  setFxSearchQuery: import("react").Dispatch<import("react").SetStateAction<string>>;
  setHistoryPanelOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setLeftPanelOpen?: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setMagicResizeStrategy: import("react").Dispatch<import("react").SetStateAction<MagicResizeStrategy>>;
  setMenu: import("react").Dispatch<import("react").SetStateAction<StudioMenu | null>>;
  setMannequinPoserOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setPageReviewOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setPoserVrmOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setCharacterShaperOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setRasterFavoriteOnly: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setReferencePanelOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setRenamingAssetId: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setRenamingAssetName: import("react").Dispatch<import("react").SetStateAction<string>>;
  setScale: import("react").Dispatch<import("react").SetStateAction<number>>;
  setScenarioOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setSceneSimilarAnchorId: import("react").Dispatch<import("react").SetStateAction<string | null>>;
  setScrollPreviewOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setReaderPreviewOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setStoryboardGridOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setRightPanelOpen?: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setTeamPanelOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setTimelapseOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setTimelineOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  setToneSearchQuery: import("react").Dispatch<import("react").SetStateAction<string>>;
  setTool: import("react").Dispatch<import("react").SetStateAction<Tool>>;
  setZoom: import("react").Dispatch<import("react").SetStateAction<number>>;
  sfxError: string | null;
  sfxLoading: boolean;
  sfxPacks: StudioSfxPacks | null;
  shared: SharedAssetCatalogItem[];
  sharedDocument: StudioSharedDocument | null;
  sharedError: string | null;
  sharedHasMore: boolean;
  sharedLoading: boolean;
  sharedLoadingMore: boolean;
  studioBgSceneAssetsError: string | null;
  studioBgSceneAssetsLoaded: boolean;
  studioBgSceneAssetsLoading: boolean;
  studioEmeresAssetsError: string | null;
  studioEmeresAssetsLoaded: boolean;
  studioEmeresAssetsLoading: boolean;
  studioOptionalAssets: StudioOptionalAssetPacks;
  studioSfx: StudioSfxPacks;
  studioStickerAssetsError: string | null;
  studioStickerAssetsLoaded: boolean;
  studioStickerAssetsLoading: boolean;
  teamPanelOpen: boolean;
  textAiConfigured: boolean;
  textAiTransport: StudioTextAiTransport;
  timelineOpen: boolean;
  toneSearchQuery: string;
  tool: Tool;
  uiDensityMode: "focus" | "simple" | "full";
  /** Stage work mode from useStudioPreferencesRuntime. Optional until the host
   *  wires it: absent means "all" (no work-mode folding), matching the
   *  optional-until-wired pattern of the density toggles. */
  workMode?: StudioWorkMode;
  /** Persisted first-screen expansion of the advanced clusters (simple mode only);
   *  also lifts work-mode folds when true. */
  uiAdvancedToolsExpanded?: boolean;
  /** First-screen exposure judgment from the density model; gates advanced cluster mounts in simple mode. */
  uiFirstScreenExposure?: (region: StudioUiChromeRegion) => StudioUiFirstScreenExposure;
  visibleLeftPanelOpen: boolean;
  visibleRightPanelOpen: boolean;
  toggleWorkspaceWideMode: () => void;
  wrapRef: import("react").RefObject<HTMLDivElement | null>;
  zoom: number;
  stableHandlers: StudioToolBeltContentHandlers;
}

export const StudioToolBeltContent = memo(function StudioToolBeltContent(
  props: StudioToolBeltContentProps
) {
  const {
    canvasOnlyMode,
    collaborationDocumentLocked,
    collaborationLockMessage,
    hi,
    history,
    historyPanelOpen,
    isFullscreen,
    maximized,
    presentationPanelsHidden,
    setHistoryPanelOpen,
    setZoom,
    uiDensityMode,
    visibleLeftPanelOpen,
    visibleRightPanelOpen,
    toggleWorkspaceWideMode,
    zoom,
    stableHandlers,
  } = props;
  const isWorkspaceWideMode = !visibleLeftPanelOpen && !visibleRightPanelOpen;
  const isUndoDisabled = hi === 0 || collaborationDocumentLocked;
  const isRedoDisabled = hi >= history.length - 1 || collaborationDocumentLocked;
  const {
    enterCanvasOnlyMode,
    fitCanvasToWidth,
    redo,
    resetView,
    setActualPixelView,
    toggleFullscreen,
    toggleMaximize,
    undo,
  } = stableHandlers;

  const fitCanvasToWidthWithFocus = () => {
    fitCanvasToWidth();
    if (!isWorkspaceWideMode && !presentationPanelsHidden) {
      toggleWorkspaceWideMode();
    }
  };

  return (
    <>
        {/* 모바일: 가로 스크롤 가능 힌트(좌측 페이드). 데스크톱에선 숨김. */}
        <span aria-hidden className="pointer-events-none sticky left-0 -ml-1 h-8 w-2 shrink-0 self-stretch bg-gradient-to-r from-panel to-transparent lg:hidden" />
        {/* Quick Actions — undo/redo/history always near the left of the top bar.
            Work-mode gate: composed with the density verdict like every other
            chrome region (studio-work-mode-gating.ts). "quick-actions" is
            never folded by the current work-mode matrix and mode "all" (or an
            unwired host) is the identity, so this renders exactly as before
            until a mode actually folds the region. */}
        {studioUiDensityAllows(uiDensityMode, "quick-actions")
          && studioWorkModeAllowsRegion(props.workMode ?? "all", "quick-actions", props.uiAdvancedToolsExpanded === true) ? (
          <StudioToolBeltQuickActions
            collaborationDocumentLocked={collaborationDocumentLocked}
            collaborationLockMessage={collaborationLockMessage}
            buttonClass={iconToolBtnTouch}
            hi={hi}
            history={history}
            historyPanelOpen={historyPanelOpen}
            isRedoDisabled={isRedoDisabled}
            isUndoDisabled={isUndoDisabled}
            redo={redo}
            setHistoryPanelOpen={setHistoryPanelOpen}
            toolBtn={toolBtn}
            undo={undo}
          />
        ) : null}
        <StudioToolbarDivider />
        <StudioToolBeltCreateModeGroups
          hints={TOOL_BELT_HINTS}
          studioCanvasImageAccept={STUDIO_CANVAS_IMAGE_ACCEPT}
          toolBelt={props}
        />
        {/* 줌·화면 맞춤·캔버스 최대화 — 모바일은 하단 도구막대가 대체 */}
        <StudioToolBeltCanvasControls
          canvasOnlyMode={canvasOnlyMode}
          isFullscreen={isFullscreen}
          maximized={maximized}
          presentationPanelsHidden={presentationPanelsHidden}
          zoom={zoom}
          isWorkspaceWideMode={isWorkspaceWideMode}
          toolBtn={toolBtn}
          setZoom={setZoom}
          enterCanvasOnlyMode={enterCanvasOnlyMode}
          onFitCanvasToWidth={fitCanvasToWidthWithFocus}
          resetView={resetView}
          setActualPixelView={setActualPixelView}
          toggleWorkspaceWideMode={toggleWorkspaceWideMode}
          toggleMaximize={toggleMaximize}
          toggleFullscreen={toggleFullscreen}
          hints={{
            zoomOut: TOOL_BELT_HINTS.zoomOut,
            zoomIn: TOOL_BELT_HINTS.zoomIn,
            actualSize: TOOL_BELT_HINTS.actualSize,
            fitWidth: TOOL_BELT_HINTS.fitWidth,
            resetView: TOOL_BELT_HINTS.resetView,
            workspaceFocus: TOOL_BELT_HINTS.workspaceFocus,
            workspaceRestore: TOOL_BELT_HINTS.workspaceRestore,
            maximizeWindow: TOOL_BELT_HINTS.maximizeWindow,
            restoreWindow: TOOL_BELT_HINTS.restoreWindow,
            fullscreen: TOOL_BELT_HINTS.fullscreen,
            exitFullscreen: TOOL_BELT_HINTS.exitFullscreen,
            canvasOnly: TOOL_BELT_HINTS.canvasOnly,
          }}
        />
    </>
  );
});
