import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from "react";
import {
  normalizeStudioAssetFavoriteState,
  removeStudioAssetFavorite,
  toggleStudioAssetFavorite,
  type StudioAssetFavoriteId,
  type StudioAssetFavoriteState,
} from "../assets/asset-favorites";
import { STUDIO_GUIDE_COLOR_EVENT, studioGuideColorForDocument } from "../canvas/studio-guide-color";
import type { StudioLayerNavigatorItem } from "../layer/studio-layer-navigator";
import type { StudioWorkspacePersistenceRuntime } from "../project/workspace-sqlite-runtime";
import type { El } from "../studio-element-model";
import type { StudioInspectorLayout } from "../studio-inspector-layout";
import { acquireProductStudioUiPreferencesRepository } from "../studio-legacy-editor-runtime-helpers";
import type { StudioBrushCatalogPlacement } from "../brush/StudioBrushLibrarySheet";
import type { StudioDrawingPaletteLayout } from "../brush/studio-drawing-palettes";
import {
  DEFAULT_STUDIO_PAPER_SURFACE,
  setStudioDocumentPaperSurface,
  type StudioPaperSurfaceSettings,
} from "../brush/studio-paper-granulation-runtime";
import {
  getStudioPaperSurfaceCatalogEntry,
  planStudioPaperSurfaceApply,
} from "../brush/studio-paper-surface-catalog";
import type { PaperGrainKind } from "../brush/studio-paper-texture";
import type { StudioLivingInkMaterialControls } from "../runtime-leaves/studio-living-ink-gpu-constants";
import type { StudioQuickActionsPreferences } from "../studio-quick-actions";
import type { PageState } from "../project/page-state";
import {
  areStudioWorkspaceLayoutsEqual,
  captureStudioWorkspaceDeviceLayout,
  normalizeStudioWorkspaceLayout,
  updateStudioWorkspaceLiveLayout,
  type StudioWorkspaceDeviceKind,
  type StudioWorkspaceState,
} from "../studio-workspaces";
import type { StudioMobileSheet } from "../StudioMobileEditingDock";
import type { AnimationTimelineDoc } from "../timeline/anim-tracks";
import type { StudioDrawingClarityBaseline } from "../studio-cuttoon-editor/StudioDrawingClarityPolicy";
import type { PendingStudioWorkspaceSync } from "../project/page-editor-ui-contracts";

export function runStudioDismissBrushManagerToDraw(input: {
  readonly setMobileSheet: (sheet: StudioMobileSheet | null) => void;
  readonly drawSheetRef: RefObject<HTMLDivElement | null>;
  readonly brushManagerReturnFocusRef: MutableRefObject<HTMLElement | null>;
}): void {
  input.setMobileSheet("draw");
  const focusLauncher = () => {
    const drawSheet = input.drawSheetRef.current;
    const rememberedLauncher = input.brushManagerReturnFocusRef.current;
    const managerLauncher = rememberedLauncher?.isConnected
      ? rememberedLauncher
      : drawSheet?.querySelector<HTMLButtonElement>('[data-studio-brush-manager-launcher="true"]');
    if (managerLauncher) input.brushManagerReturnFocusRef.current = managerLauncher;
    if (managerLauncher?.isConnected && !managerLauncher.closest("[inert]")) {
      managerLauncher.focus({ preventScroll: true });
    }
  };
  if (globalThis.requestAnimationFrame) {
    globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(focusLauncher));
  } else {
    globalThis.queueMicrotask?.(focusLauncher);
  }
}

export function runStudioDrawSheetFocusEffect(input: {
  readonly isMobile: boolean;
  readonly mobileSheet: StudioMobileSheet | null;
  readonly previousMobileSheetRef: MutableRefObject<StudioMobileSheet | null>;
  readonly drawSheetRef: RefObject<HTMLDivElement | null>;
  readonly mobileBrushDockButtonRef: RefObject<HTMLButtonElement | null>;
}): (() => void) | undefined {
  const previousMobileSheet = input.previousMobileSheetRef.current;
  input.previousMobileSheetRef.current = input.mobileSheet;
  if (!input.isMobile || input.mobileSheet !== "draw") return;
  const sheet = input.drawSheetRef.current;
  if (!sheet) return;
  const fallbackReturnTarget = input.mobileBrushDockButtonRef.current;
  const returnTarget =
    previousMobileSheet === "brushes"
      ? fallbackReturnTarget
      : document.activeElement instanceof HTMLElement
        ? document.activeElement
        : fallbackReturnTarget;
  if (previousMobileSheet !== "brushes") {
    sheet.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }
  return () => {
    globalThis.requestAnimationFrame?.(() => {
      if (!sheet.contains(document.activeElement)) return;
      const focusTarget =
        returnTarget?.isConnected && !returnTarget.closest("[inert]")
          ? returnTarget
          : fallbackReturnTarget;
      focusTarget?.scrollIntoView({
        behavior: "auto",
        block: "nearest",
        inline: "nearest",
      });
      focusTarget?.focus({ preventScroll: true });
    });
  };
}

export function runStudioWorkspacePersistEffect(input: {
  readonly currentWorkspaceOwnerScope: string;
  readonly workspaceRuntimeRef: MutableRefObject<StudioWorkspacePersistenceRuntime | null>;
  readonly workspacePersistence: {
    readonly ownerScope: string;
    readonly state: StudioWorkspaceState;
    readonly failure: unknown;
  };
  readonly studioDrawingClarityBaseline: StudioDrawingClarityBaseline | null;
  readonly studioRootRef: RefObject<HTMLDivElement | null>;
  readonly leftDragging: boolean;
  readonly rightDragging: boolean;
  readonly drawingPaletteDragging: boolean;
  readonly pendingExternalWorkspaceSync: PendingStudioWorkspaceSync | null;
  readonly inspectorLayout: StudioInspectorLayout;
  readonly authoredDesktop: StudioWorkspaceState["liveLayout"]["desktop"];
  readonly authoredDrawingPalettes: StudioDrawingPaletteLayout;
  readonly quickActionsPreferences: StudioQuickActionsPreferences;
  readonly workspaceDeviceKind: StudioWorkspaceDeviceKind | null;
  readonly persistState: (nextState: StudioWorkspaceState) => void;
}): void {
  const { workspacePersistence, persistState: persistStudioWorkspaceStateFromEffect } = input;
  const ownerScope = input.currentWorkspaceOwnerScope;
  const runtime = input.workspaceRuntimeRef.current;
  if (workspacePersistence.ownerScope !== ownerScope || runtime?.ownerScope !== ownerScope) return;
  if (
    input.studioDrawingClarityBaseline === null
    && workspacePersistence.failure === null
    && runtime.authority() !== "memory-only"
  ) {
    return;
  }
  if (input.studioRootRef.current?.dataset.studioDrawingClarity === "true") return;
  if (
    input.leftDragging
    || input.rightDragging
    || input.drawingPaletteDragging
    || input.pendingExternalWorkspaceSync
  ) {
    return;
  }
  const nextLayout = captureStudioWorkspaceDeviceLayout(
    workspacePersistence.state.liveLayout,
    normalizeStudioWorkspaceLayout(
      {
        inspector: input.inspectorLayout,
        desktop: input.authoredDesktop,
        drawingPalettes: input.authoredDrawingPalettes,
        quickActions: input.quickActionsPreferences,
      },
      workspacePersistence.state.liveLayout,
    ),
    input.workspaceDeviceKind,
  );
  if (areStudioWorkspaceLayoutsEqual(workspacePersistence.state.liveLayout, nextLayout)) return;
  persistStudioWorkspaceStateFromEffect(updateStudioWorkspaceLiveLayout(workspacePersistence.state, nextLayout));
}

export interface StudioHostAssetFavoriteWorkspace {
  readonly userId: string | null;
  readonly state: StudioAssetFavoriteState;
}

export function runCommitStudioAssetFavoriteState(input: {
  readonly studioAuthUserId: string | null;
  readonly state: StudioAssetFavoriteState;
  readonly assetFavoriteUserRevisionRef: MutableRefObject<number>;
  readonly assetFavoriteWorkspaceRef: MutableRefObject<StudioHostAssetFavoriteWorkspace>;
  readonly setAssetFavoriteWorkspace: Dispatch<SetStateAction<StudioHostAssetFavoriteWorkspace>>;
  readonly setAppSettingsPersistenceState: (next: "session-only") => void;
}): void {
  const next: StudioHostAssetFavoriteWorkspace = {
    userId: input.studioAuthUserId,
    state: input.state,
  };
  const commitRevision = input.assetFavoriteUserRevisionRef.current + 1;
  input.assetFavoriteUserRevisionRef.current = commitRevision;
  input.assetFavoriteWorkspaceRef.current = next;
  input.setAssetFavoriteWorkspace(next);
  void acquireProductStudioUiPreferencesRepository()
    .then((repository) => repository.saveAssetFavorites(input.studioAuthUserId, input.state))
    .catch(() => {
      if (input.assetFavoriteUserRevisionRef.current === commitRevision) {
        input.setAppSettingsPersistenceState("session-only");
      }
    });
}

export function runToggleStudioAssetFavorite(input: {
  readonly studioAuthUserId: string | null;
  readonly id: StudioAssetFavoriteId;
  readonly assetFavoriteUserRevisionRef: MutableRefObject<number>;
  readonly assetFavoriteWorkspaceRef: MutableRefObject<StudioHostAssetFavoriteWorkspace>;
  readonly setAssetFavoriteWorkspace: Dispatch<SetStateAction<StudioHostAssetFavoriteWorkspace>>;
  readonly setAppSettingsPersistenceState: (next: "session-only") => void;
}): void {
  const current = input.assetFavoriteWorkspaceRef.current;
  runCommitStudioAssetFavoriteState({
    studioAuthUserId: input.studioAuthUserId,
    state: toggleStudioAssetFavorite(
      current.userId === input.studioAuthUserId
        ? current.state
        : normalizeStudioAssetFavoriteState(undefined),
      input.id,
    ),
    assetFavoriteUserRevisionRef: input.assetFavoriteUserRevisionRef,
    assetFavoriteWorkspaceRef: input.assetFavoriteWorkspaceRef,
    setAssetFavoriteWorkspace: input.setAssetFavoriteWorkspace,
    setAppSettingsPersistenceState: input.setAppSettingsPersistenceState,
  });
}

export function runRemoveStudioAssetFavorite(input: {
  readonly studioAuthUserId: string | null;
  readonly id: StudioAssetFavoriteId;
  readonly assetFavoriteUserRevisionRef: MutableRefObject<number>;
  readonly assetFavoriteWorkspaceRef: MutableRefObject<StudioHostAssetFavoriteWorkspace>;
  readonly setAssetFavoriteWorkspace: Dispatch<SetStateAction<StudioHostAssetFavoriteWorkspace>>;
  readonly setAppSettingsPersistenceState: (next: "session-only") => void;
}): void {
  const current = input.assetFavoriteWorkspaceRef.current;
  runCommitStudioAssetFavoriteState({
    studioAuthUserId: input.studioAuthUserId,
    state: removeStudioAssetFavorite(
      current.userId === input.studioAuthUserId
        ? current.state
        : normalizeStudioAssetFavoriteState(undefined),
      input.id,
    ),
    assetFavoriteUserRevisionRef: input.assetFavoriteUserRevisionRef,
    assetFavoriteWorkspaceRef: input.assetFavoriteWorkspaceRef,
    setAssetFavoriteWorkspace: input.setAssetFavoriteWorkspace,
    setAppSettingsPersistenceState: input.setAppSettingsPersistenceState,
  });
}

export interface StudioPendingCanvasRotationScroll {
  readonly canvasRotation: number;
  readonly scrollLeft: number;
  readonly scrollTop: number;
}

export function runStudioRotationScrollRestoreEffect(input: {
  readonly canvasRotation: number;
  readonly pendingCanvasRotationScrollRef: MutableRefObject<StudioPendingCanvasRotationScroll | null>;
  readonly wrapRef: RefObject<HTMLDivElement | null>;
  readonly updateScrollPosRef: MutableRefObject<() => void>;
}): void {
  const pending = input.pendingCanvasRotationScrollRef.current;
  if (!pending || pending.canvasRotation !== input.canvasRotation) return;
  input.pendingCanvasRotationScrollRef.current = null;
  const wrap = input.wrapRef.current;
  if (!wrap) return;
  wrap.scrollLeft = pending.scrollLeft;
  wrap.scrollTop = pending.scrollTop;
  input.updateScrollPosRef.current();
}

export function runStudioFilterSessionCleanupEffect(input: {
  readonly studioFilterSession: unknown | null;
  readonly studioFilterDialogImage: El | null;
  readonly studioFilterSessionIdRef: MutableRefObject<number>;
  readonly studioFilterPreparationRunIdRef: MutableRefObject<number>;
  readonly studioFilterPreparationAbortRef: MutableRefObject<AbortController | null>;
  readonly studioFilterApplyBusyRef: MutableRefObject<boolean>;
  readonly setStudioFilterPreparationBusy: (next: boolean) => void;
  readonly setStudioFilterApplying: (next: boolean) => void;
  readonly setStudioFilterSession: (next: null) => void;
  readonly setStudioFilterPreview: (next: null) => void;
}): void {
  if (!input.studioFilterSession) return;
  if (input.studioFilterDialogImage?.type === "image") return;
  input.studioFilterSessionIdRef.current += 1;
  input.studioFilterPreparationRunIdRef.current += 1;
  input.studioFilterPreparationAbortRef.current?.abort();
  input.studioFilterPreparationAbortRef.current = null;
  input.studioFilterApplyBusyRef.current = false;
  input.setStudioFilterPreparationBusy(false);
  input.setStudioFilterApplying(false);
  input.setStudioFilterSession(null);
  input.setStudioFilterPreview(null);
}

export interface StudioLayerNavigatorCacheEntry {
  readonly zIndex: number;
  readonly masterEditMode: boolean;
  readonly animTimeline: AnimationTimelineDoc;
  readonly item: StudioLayerNavigatorItem;
}

export function runStudioSetPaperGrainKind(input: {
  readonly kind: PaperGrainKind;
  readonly activePagePaperSurface: StudioPaperSurfaceSettings | undefined;
  readonly markStudioDocumentChanged: () => boolean;
  readonly patchStudioLivingInkMaterial: (patch: Partial<StudioLivingInkMaterialControls>) => void;
  readonly updateActivePage: (patch: Partial<Omit<PageState, "id">>) => void;
}): void {
  const plan = planStudioPaperSurfaceApply({
    kind: input.kind,
    seed: input.activePagePaperSurface?.seed ?? DEFAULT_STUDIO_PAPER_SURFACE.seed,
  });
  if (!input.markStudioDocumentChanged()) return;
  setStudioDocumentPaperSurface(plan.surface);
  input.patchStudioLivingInkMaterial(plan.livingInk);
  input.updateActivePage({ paperSurface: plan.surface });
}

export function runStudioApplyPaperTintBackground(input: {
  readonly paperGrainKind: PaperGrainKind;
  readonly markStudioDocumentChanged: () => boolean;
  readonly updateActivePage: (patch: Partial<Omit<PageState, "id">>) => void;
}): void {
  if (!input.markStudioDocumentChanged()) return;
  const entry = getStudioPaperSurfaceCatalogEntry(input.paperGrainKind);
  input.updateActivePage({ bg: entry.tintBg, bgGrad: null });
}

export function runStudioGuideColorListenerEffect(
  applyGuideColorRef: MutableRefObject<(color: string) => void>,
): () => void {
  const onGuideColor = (event: Event) => {
    const detail = (event as CustomEvent<string>).detail;
    if (typeof detail === "string") applyGuideColorRef.current(detail);
  };
  window.addEventListener(STUDIO_GUIDE_COLOR_EVENT, onGuideColor);
  return () => window.removeEventListener(STUDIO_GUIDE_COLOR_EVENT, onGuideColor);
}

export function studioGuideColorDocumentValue(color: string): string | undefined {
  return studioGuideColorForDocument(color);
}

export function runStudioCloseBuiltInBrushCatalog(input: {
  readonly reason: string;
  readonly returnTarget: HTMLElement | null | undefined;
  readonly fallbackPaletteId?: string | null;
  readonly clearBrushCatalogSession: () => void;
  readonly suppressNextToolHintFocus: (target: HTMLElement) => void;
}): void {
  input.clearBrushCatalogSession();
  if (input.reason === "outside-pointer") return;
  const triggerDoc = input.returnTarget?.ownerDocument ?? globalThis.document;
  const target = input.returnTarget;
  const fallbackPaletteId = input.fallbackPaletteId ?? null;
  globalThis.requestAnimationFrame?.(() => {
    const candidate =
      target?.isConnected && !target.closest("[inert]")
        ? target
        : fallbackPaletteId && triggerDoc
          ? triggerDoc.querySelector<HTMLElement>(
              `[data-studio-drawing-palette-icon-trigger="${
                typeof CSS !== "undefined" && typeof CSS.escape === "function"
                  ? CSS.escape(fallbackPaletteId)
                  : fallbackPaletteId.replace(/["\\]/gu, "\\$&")
              }"]`,
            )
          : null;
    if (candidate?.isConnected && !candidate.closest("[inert]")) {
      if (input.reason === "selection") input.suppressNextToolHintFocus(candidate);
      candidate.focus({ preventScroll: true });
    }
  });
}

/**
 * 브러시 라이브러리를 시트로 열지, 떠 있는 창으로 열지.
 * 태블릿은 작업 패널이 옆에 붙어 있으므로 데스크톱처럼 창으로 연다. 이미 시트 안에 있을 때만 폰과 같은 길을 쓴다.
 */
export function studioBrushCatalogOpensAsSheet(input: {
  /** 1024px 미만인지(폰과 태블릿 모두). */
  readonly isMobile: boolean;
  readonly isTablet: boolean;
  readonly mobileSheet: StudioMobileSheet;
}): boolean {
  return input.isMobile && !(input.isTablet && input.mobileSheet === null);
}

/**
 * 열어 둔 브러시 라이브러리를 지금 화면에 그대로 둘 수 있는지.
 * 떠 있는 창은 태블릿에도 들어간다. 태블릿까지 `isMobile`로 묶어 닫으면 상단 막대의 브러시 단추가 아무 일도 하지 않는다.
 */
export function studioBrushCatalogFitsScreen(input: {
  readonly placement: StudioBrushCatalogPlacement;
  readonly tool: string;
  readonly mobileSheet: StudioMobileSheet;
  readonly isMobile: boolean;
  readonly isTablet: boolean;
}): boolean {
  return input.placement === "mobile-sheet"
    ? input.isMobile && input.mobileSheet === "draw"
    : input.tool === "draw" && (!input.isMobile || input.isTablet);
}

export function runStudioClearDrawingAssistPreviewEffect(input: {
  readonly shouldClear: boolean;
  readonly clearPreview: () => void;
}): void {
  if (input.shouldClear) input.clearPreview();
}
