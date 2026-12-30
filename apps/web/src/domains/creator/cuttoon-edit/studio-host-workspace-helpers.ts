import type { ChangeEvent, Dispatch, MutableRefObject, SetStateAction } from "react";
import { isStudioMarqueeRelease } from "../canvas/studio-marquee-press";
import type { StudioKonvaEventLike } from "../canvas/studio-stage-handle-types";

import { STUDIO_WORK_ASSET_MAX_ASSETS_PER_WORK } from "@/shared/lib/studio-work-asset-contract";
import { studioBrushPackFormatOf } from "../brush/studio-brush-pack-format";
import { createStudioBrushImportReport, studioBrushImportSummary, type StudioBrushImportReport } from "../brush/studio-brush-import-feedback";
import type { StudioLetteringEditTarget } from "../lettering/studio-pending-text-insert";
import type { ProductBrushLibraryRepository } from "../project/page-editor-runtime-loaders";
import type { StudioQuickAccessState } from "../studio-quick-access";
import { measureStudioBubbleCommitHeight } from "./studio-host-canvas-element-helpers";

import { projectStudioFilterMaskSurfacesForRender } from "../filter/studio-filter-mask-surface-projection";
import {
  clearStudioLayerSolo,
  toggleStudioLayerSolo,
  type StudioLayerSoloState,
} from "../layer/studio-layer-solo";
import type { StudioCommentPinClickPayload } from "../live/StudioLiveCanvasOverlay";
import { CANVAS_W } from "../studio-assets";
import type {
  StudioCommentThreadSessionEvent,
  StudioCommentThreadSessionState,
} from "../review/comment-thread-session";
import type {
  StudioCommentAnchor,
  StudioCommentThread,
  StudioCommentsDocument,
} from "../review/comments";
import type { DrawEl, El } from "../studio-element-model";
import { pressStartsStudioLasso } from "../selection/studio-object-select-shape";
import {
  currentSelectionIds,
  planGroupClickSelection,
  planGroupEnter,
  type GroupSelectionState,
} from "../workspace/group-selection";
import { seekStudioHistoryJournalToPagesDepth } from "../studio-history-journal";
import type { LayerGroup } from "../layer/layers";
import { composeThumbPage, type DocumentMaster } from "../workspace/master-page";
import type { StudioPageHistoryJournal, StudioQuickAccessIntegrationModule } from "../project/page-editor-types";
import type { PageState } from "../project/page-state";
import {
  resolveStudioDurableProjectPages,
  type StudioProjectSnapshot,
} from "../studio-project-snapshot";
import {
  projectStudioWorkAssetPageForReadOnlyPreview,
  type StudioWorkAssetRenderPlaceholder,
} from "../project/work-asset-render-projection";
import { resolveStudioWorkspaceWidePanelToggle } from "../project/workspace-wide-mode";
import type { StudioCommentThreadPopoverTarget } from "./studio-host-comment-projection-helpers";

export function projectStudioWorkAssetPreviewPage(input: {
  readonly page: PageState;
  readonly master: DocumentMaster<El>;
  readonly workAssetHydrationRevision: number;
  readonly resolveWorkAssetState: Parameters<typeof projectStudioWorkAssetPageForReadOnlyPreview>[0]["resolveState"];
  readonly filterMaskHydrationRevision: number;
  readonly resolveFilterMaskState: Parameters<typeof projectStudioFilterMaskSurfacesForRender<El>>[0]["resolveState"];
}): PageState {
  const projectedPage = projectStudioWorkAssetPageForReadOnlyPreview({
    page: composeThumbPage(input.master, input.page),
    hydrationRevision: input.workAssetHydrationRevision,
    resolveState: input.resolveWorkAssetState,
  });
  const maskProjection = projectStudioFilterMaskSurfacesForRender<El>({
    elements: projectedPage.elements,
    hydrationRevision: input.filterMaskHydrationRevision,
    resolveState: input.resolveFilterMaskState,
  });
  return maskProjection.elements === projectedPage.elements
    ? projectedPage
    : { ...projectedPage, elements: maskProjection.elements };
}

export function deriveStudioWorkAssetRenderPlaceholders(
  limitExceeded: boolean,
  placeholders: StudioWorkAssetRenderPlaceholder[],
): StudioWorkAssetRenderPlaceholder[] {
  return limitExceeded
    ? [{
        assetId: "reference-limit",
        elementType: "image",
        status: "error",
        x: 36,
        y: 36,
        width: CANVAS_W - 72,
        height: 120,
        rotation: 0,
        label: "공동 작업 소재 참조가 너무 많아요",
        message: `한 작품에서 동시에 복원할 수 있는 소재는 ${STUDIO_WORK_ASSET_MAX_ASSETS_PER_WORK}개예요.`,
      }]
    : placeholders;
}

export function runStudioToggleCanvasWideMode(input: {
  readonly presentationPanelsHiddenRef: MutableRefObject<boolean>;
  readonly leftPanelOpenRef: MutableRefObject<boolean>;
  readonly rightPanelOpenRef: MutableRefObject<boolean>;
  readonly visibleLeftPanelOpenRef: MutableRefObject<boolean>;
  readonly visibleRightPanelOpenRef: MutableRefObject<boolean>;
  readonly canvasWidePanelRestoreRef: MutableRefObject<{ left: boolean; right: boolean }>;
  readonly setLeftPanelOpenWithOverride: (open: boolean, options?: { preserveWideRestore?: boolean }) => void;
  readonly setRightPanelOpenWithOverride: (open: boolean, options?: { preserveWideRestore?: boolean }) => void;
}): void {
  if (input.presentationPanelsHiddenRef.current) return;
  const isWorkspaceWideMode =
    !input.visibleLeftPanelOpenRef.current && !input.visibleRightPanelOpenRef.current;
  const next = resolveStudioWorkspaceWidePanelToggle({
    leftPanelOpen: input.leftPanelOpenRef.current,
    rightPanelOpen: input.rightPanelOpenRef.current,
    visibleLeftPanelOpen: input.visibleLeftPanelOpenRef.current,
    visibleRightPanelOpen: input.visibleRightPanelOpenRef.current,
    presentationPanelsHidden: input.presentationPanelsHiddenRef.current,
  });
  if (isWorkspaceWideMode) {
    const { left: restoreLeft, right: restoreRight } = input.canvasWidePanelRestoreRef.current;
    input.setLeftPanelOpenWithOverride(restoreLeft);
    input.setRightPanelOpenWithOverride(restoreRight);
    return;
  }
  input.canvasWidePanelRestoreRef.current = {
    left: input.leftPanelOpenRef.current,
    right: input.rightPanelOpenRef.current,
  };
  input.setLeftPanelOpenWithOverride(next.leftPanelOpen, { preserveWideRestore: true });
  input.setRightPanelOpenWithOverride(next.rightPanelOpen, { preserveWideRestore: true });
}

export function runStudioSelectElementFromCanvas(input: {
  readonly elementId: string;
  readonly evt?: StudioKonvaEventLike<MouseEvent | TouchEvent>;
  readonly forceGroupEnter: boolean;
  readonly elements: El[];
  readonly groups: LayerGroup[];
  readonly selectedIdRef: MutableRefObject<string | null>;
  readonly marqueeIdsRef: MutableRefObject<string[]>;
  readonly activeGroupIdRef: MutableRefObject<string | null>;
  readonly applyGroupSelectionState: (next: GroupSelectionState) => void;
  readonly announceDrawingShortcut: (message: string) => void;
}): void {
  if (input.evt && isStudioMarqueeRelease(input.evt)) return;
  const nativeEvent = input.evt?.evt as (MouseEvent & Partial<TouchEvent>) | undefined;
  const additive = nativeEvent?.shiftKey === true;
  const current: GroupSelectionState = {
    selectedId: input.selectedIdRef.current,
    marqueeIds: input.marqueeIdsRef.current,
    activeGroupId: input.activeGroupIdRef.current,
  };
  // 올가미로 고르는 중에는 누르기만 해서는 고르지 않는다. 끌지 않고 뗐을 때 고른다.
  const pressing = input.evt?.type === "mousedown" || input.evt?.type === "pointerdown";
  if (pressing && nativeEvent && pressStartsStudioLasso(nativeEvent, input.elementId, currentSelectionIds(current))) return;
  const next =
    input.forceGroupEnter && !additive
      ? planGroupEnter({ items: input.elements, groups: input.groups, clickedId: input.elementId })
      : planGroupClickSelection({
          items: input.elements,
          groups: input.groups,
          clickedId: input.elementId,
          current,
          additive,
        });
  input.applyGroupSelectionState(next);
  if (
    input.forceGroupEnter
    && next.activeGroupId
    && next.activeGroupId !== current.activeGroupId
  ) {
    input.announceDrawingShortcut("그룹 내부 편집 · Esc로 그룹 전체 선택");
  }
}

export function runStudioToggleLocalHidden(input: {
  readonly id: string;
  readonly layerSoloState: StudioLayerSoloState;
  readonly setLayerSoloState: Dispatch<SetStateAction<StudioLayerSoloState>>;
  readonly setLocalHiddenElementIds: Dispatch<SetStateAction<ReadonlySet<string>>>;
}): void {
  if (input.layerSoloState.soloId !== null) {
    const cleared = clearStudioLayerSolo(input.layerSoloState);
    input.setLayerSoloState(cleared.state);
    input.setLocalHiddenElementIds(() => {
      const next = new Set(cleared.localHiddenIds);
      if (next.has(input.id)) next.delete(input.id);
      else next.add(input.id);
      return next;
    });
    return;
  }
  input.setLocalHiddenElementIds((prev) => {
    const next = new Set(prev);
    if (next.has(input.id)) next.delete(input.id);
    else next.add(input.id);
    return next;
  });
}

export function runStudioToggleLayerSolo(input: {
  readonly id: string;
  readonly elements: readonly El[];
  readonly layerSoloState: StudioLayerSoloState;
  readonly localHiddenElementIds: ReadonlySet<string>;
  readonly setLayerSoloState: Dispatch<SetStateAction<StudioLayerSoloState>>;
  readonly setLocalHiddenElementIds: Dispatch<SetStateAction<ReadonlySet<string>>>;
  readonly announceDrawingShortcut: (message: string) => void;
}): void {
  const result = toggleStudioLayerSolo({
    state: input.layerSoloState,
    targetId: input.id,
    allItemIds: input.elements.map((element) => element.id),
    currentLocalHidden: input.localHiddenElementIds,
  });
  input.setLayerSoloState(result.state);
  input.setLocalHiddenElementIds(result.localHiddenIds);
  input.announceDrawingShortcut(
    result.state.soloId ? "레이어 솔로 · 이 레이어만 표시" : "레이어 솔로 해제",
  );
}

export function runStudioOpenCommentThreadPopover(input: {
  readonly payload: StudioCommentPinClickPayload;
  readonly selection: { readonly selected: StudioCommentThread; readonly cluster: readonly StudioCommentThread[] } | null;
  readonly sessionRef: MutableRefObject<StudioCommentThreadSessionState>;
  readonly documentRef: MutableRefObject<StudioCommentsDocument>;
  readonly unreadThreadIds: ReadonlySet<string>;
  readonly refreshComments: () => void;
  readonly announceDrawingShortcut: (message: string) => void;
  readonly setInteractionNotice: (notice: string | null) => void;
  readonly preloadPopover: () => void;
  readonly stopPlacementSession: () => void;
  readonly clearPointComposer: () => void;
  readonly closeSidePanels: () => void;
  readonly selectAnchor: (anchor: StudioCommentAnchor) => void;
  readonly setPopoverTarget: (target: StudioCommentThreadPopoverTarget | null) => void;
  readonly dispatchSession: (event: StudioCommentThreadSessionEvent) => void;
  readonly markRead: (threadId: string) => Promise<boolean>;
}): void {
  if (!input.selection) {
    input.refreshComments();
    input.announceDrawingShortcut("댓글 위치가 변경되어 목록을 다시 확인해요");
    return;
  }
  const currentDraft = input.sessionRef.current.draft;
  if (
    currentDraft?.body.trim()
    && !input.selection.cluster.some((thread) => thread.id === currentDraft.threadId)
  ) {
    input.setInteractionNotice("작성 중인 빠른 답글이 있어요. 기존 핀에서 등록하거나 내용을 비운 뒤 다른 핀을 열어 주세요.");
    input.announceDrawingShortcut("작성 중인 답글을 먼저 확인하세요");
    return;
  }
  const triggerBounds = input.payload.trigger.getBoundingClientRect();
  const screenPoint = {
    x: triggerBounds.left + triggerBounds.width / 2,
    y: triggerBounds.top + triggerBounds.height / 2,
  };
  input.preloadPopover();
  input.setInteractionNotice(null);
  input.stopPlacementSession();
  input.clearPointComposer();
  input.closeSidePanels();
  input.selectAnchor(input.payload.anchor);
  input.setPopoverTarget({
    pinKey: input.payload.pinKey,
    anchor: input.payload.anchor,
    screenPoint,
    anchorElement: input.payload.trigger,
  });
  input.dispatchSession({
    type: "session.open",
    surface: "pin-quick-reply",
    reason: "canvas-pin",
    threads: input.documentRef.current.threads.filter((thread) => !thread.resolved),
    preferredThreadId: input.selection.selected.id,
    unreadThreadIds: input.unreadThreadIds,
    clusterThreadIds: input.selection.cluster.map((thread) => thread.id),
  });
  void input.markRead(input.selection.selected.id).catch(() => false);
}

export function runStudioOpenCommentThreadInReview(input: {
  readonly threadId: string;
  readonly documentRef: MutableRefObject<StudioCommentsDocument>;
  readonly unreadThreadIds: ReadonlySet<string>;
  readonly setPopoverTarget: (target: StudioCommentThreadPopoverTarget | null) => void;
  readonly setInteractionNotice: (notice: string | null) => void;
  readonly dispatchSession: (event: StudioCommentThreadSessionEvent) => void;
  readonly requestFocus: (threadId: string) => void;
  readonly openInbox: () => void;
  readonly markRead: (threadId: string) => Promise<boolean>;
}): void {
  input.setPopoverTarget(null);
  input.setInteractionNotice(null);
  input.dispatchSession({
    type: "session.open",
    surface: "review-panel",
    reason: "review-panel",
    threads: input.documentRef.current.threads,
    preferredThreadId: input.threadId,
    unreadThreadIds: input.unreadThreadIds,
  });
  input.requestFocus(input.threadId);
  input.openInbox();
  void input.markRead(input.threadId).catch(() => false);
}

export function runStudioSelectCommentSharedReplyThread(input: {
  readonly threadId: string;
  readonly sessionRef: MutableRefObject<StudioCommentThreadSessionState>;
  readonly documentRef: MutableRefObject<StudioCommentsDocument>;
  readonly unreadThreadIds: ReadonlySet<string>;
  readonly setInteractionNotice: (notice: string | null) => void;
  readonly requestFocus: (threadId: string) => void;
  readonly dispatchSession: (event: StudioCommentThreadSessionEvent) => void;
  readonly markRead: (threadId: string) => Promise<boolean>;
}): void {
  const currentDraft = input.sessionRef.current.draft;
  if (currentDraft?.body.trim() && currentDraft.threadId !== input.threadId) {
    input.setInteractionNotice("다른 댓글에 작성 중인 답글이 있어요. 기존 초안을 등록하거나 내용을 비운 뒤 이동해 주세요.");
    input.requestFocus(currentDraft.threadId);
    return;
  }
  input.setInteractionNotice(null);
  input.dispatchSession({
    type: "session.open",
    surface: "review-panel",
    reason: "focus-request",
    threads: input.documentRef.current.threads,
    preferredThreadId: input.threadId,
    unreadThreadIds: input.unreadThreadIds,
  });
  void input.markRead(input.threadId).catch(() => false);
}

export function runStudioJumpToHistoryIndex(input: {
  readonly index: number;
  readonly masterEditMode: boolean;
  readonly collaborationDocumentLocked: boolean;
  readonly advancedFillRunIdRef: MutableRefObject<number>;
  readonly advancedFillAbortRef: MutableRefObject<AbortController | null>;
  readonly clearAdvancedFillState: () => void;
  readonly pages: PageState[];
  readonly pagesHistory: PageState[][];
  readonly pagesHi: number;
  readonly publishCrdtHistoryTransition: (fromPages: PageState[], toPages: PageState[]) => boolean;
  readonly rebaseHistoryJournal: (pages: PageState[], historyIndex: number) => void;
  readonly historyJournalRef: MutableRefObject<StudioPageHistoryJournal>;
  readonly commitHistoryJournal: (journal: StudioPageHistoryJournal) => void;
  readonly setPagesHi: (index: number) => void;
}): void {
  if (input.masterEditMode || input.collaborationDocumentLocked) return;
  input.advancedFillRunIdRef.current += 1;
  input.advancedFillAbortRef.current?.abort();
  input.advancedFillAbortRef.current = null;
  input.clearAdvancedFillState();
  const nextIndex = Math.max(0, Math.min(input.pagesHistory.length - 1, input.index));
  const nextSnapshot = input.pagesHistory[nextIndex];
  if (nextSnapshot && !input.publishCrdtHistoryTransition(input.pages, nextSnapshot)) return;
  if (nextIndex !== input.pagesHi && nextSnapshot) {
    input.rebaseHistoryJournal(nextSnapshot, nextIndex);
  }
  input.commitHistoryJournal(
    seekStudioHistoryJournalToPagesDepth(input.historyJournalRef.current, nextIndex),
  );
  input.setPagesHi(nextIndex);
}

export function buildStudioCurrentProjectSnapshot(input: {
  readonly pendingStrokeCommits?: { readonly pageId: string; readonly strokes: readonly DrawEl[] } | null;
  readonly recoveredMasterStroke?: DrawEl | null;
  readonly defaultPendingStrokeCommits: { readonly pageId: string; readonly strokes: readonly DrawEl[] } | null;
  readonly pagesHistory: PageState[][];
  readonly historyIndex: number;
  readonly fallbackPages: PageState[];
  readonly isPendingStrokeDurable: (stroke: DrawEl) => boolean;
  readonly buildSnapshot: (
    pages: PageState[],
    savedAt: string,
    recoveredMasterStroke?: DrawEl | null,
  ) => StudioProjectSnapshot;
}): StudioProjectSnapshot {
  const pendingBatch = input.pendingStrokeCommits === undefined
    ? input.defaultPendingStrokeCommits
    : input.pendingStrokeCommits;
  const durablePages = resolveStudioDurableProjectPages({
    pagesHistory: input.pagesHistory,
    historyIndex: input.historyIndex,
    fallbackPages: input.fallbackPages,
    pendingStrokeCommits: pendingBatch,
    isPendingStrokeDurable: input.isPendingStrokeDurable,
  }).pagesList as PageState[];
  return input.buildSnapshot(durablePages, new Date().toISOString(), input.recoveredMasterStroke);
}

export async function runStudioOpenQuickAccessPalette({
  currentWorkspaceOwnerScope, quickAccessIntegration, quickAccessState,
  quickAccessLoadedOwnerScopeRef, quickAccessLoadEpochRef, quickAccessOwnerScopeRef,
  quickAccessIntegrationRef, quickAccessPersistenceWarningRef,
  loadStudioQuickAccessIntegration, showLoadedStudioQuickAccessPalette,
  setQuickAccessPaletteLoading, setQuickAccessIntegration, setQuickAccessState,
  announceDrawingShortcut, loadFailedMessage,
}: {
  readonly currentWorkspaceOwnerScope: string;
  readonly quickAccessIntegration: StudioQuickAccessIntegrationModule | null;
  readonly quickAccessState: StudioQuickAccessState | null;
  readonly quickAccessLoadedOwnerScopeRef: MutableRefObject<string | null>;
  readonly quickAccessLoadEpochRef: MutableRefObject<number>;
  readonly quickAccessOwnerScopeRef: MutableRefObject<string>;
  readonly quickAccessIntegrationRef: MutableRefObject<StudioQuickAccessIntegrationModule | null>;
  readonly quickAccessPersistenceWarningRef: MutableRefObject<boolean>;
  readonly loadStudioQuickAccessIntegration: () => Promise<StudioQuickAccessIntegrationModule>;
  /** 검색에서 고정할 때는 팔레트를 열거나 캔버스 초점을 옮기지 않는다. */
  readonly showLoadedStudioQuickAccessPalette?: () => void;
  readonly setQuickAccessPaletteLoading: Dispatch<SetStateAction<boolean>>;
  readonly setQuickAccessIntegration: Dispatch<SetStateAction<StudioQuickAccessIntegrationModule | null>>;
  readonly setQuickAccessState: Dispatch<SetStateAction<StudioQuickAccessState | null>>;
  readonly announceDrawingShortcut: (message: string) => void;
  readonly loadFailedMessage: string;
}): Promise<boolean> {
  const ownerScope = currentWorkspaceOwnerScope;
  if (quickAccessOwnerScopeRef.current !== ownerScope) return false;
  if (
    quickAccessIntegration
    && quickAccessState
    && quickAccessLoadedOwnerScopeRef.current === ownerScope
  ) {
    showLoadedStudioQuickAccessPalette?.();
    return true;
  }
  const requestEpoch = ++quickAccessLoadEpochRef.current;
  setQuickAccessPaletteLoading(true);
  try {
    const runtime = await loadStudioQuickAccessIntegration();
    if (requestEpoch !== quickAccessLoadEpochRef.current || quickAccessOwnerScopeRef.current !== ownerScope) {
      return false;
    }
    const loadResult = await runtime.loadStudioQuickAccessState(ownerScope);
    if (requestEpoch !== quickAccessLoadEpochRef.current || quickAccessOwnerScopeRef.current !== ownerScope) {
      return false;
    }
    // 읽지 못한 세트에 기본 명령을 덮어쓰지 않는다. 기존 팔레트는 세션 모드를 유지한다.
    if (!showLoadedStudioQuickAccessPalette && loadResult.authority !== "sqlite-opfs") return false;
    quickAccessLoadedOwnerScopeRef.current = ownerScope;
    quickAccessIntegrationRef.current = runtime;
    setQuickAccessIntegration(runtime);
    setQuickAccessState(loadResult.state);
    if (loadResult.authority === "memory-only") {
      quickAccessPersistenceWarningRef.current = true;
      announceDrawingShortcut("SQLite/OPFS를 열지 못해 빠른 액세스 변경은 현재 세션에만 유지돼요");
    }
    showLoadedStudioQuickAccessPalette?.();
    return true;
  } catch (error) {
    console.error("Failed to load Studio Quick Access:", error);
    if (showLoadedStudioQuickAccessPalette && requestEpoch === quickAccessLoadEpochRef.current
      && quickAccessOwnerScopeRef.current === ownerScope) announceDrawingShortcut(loadFailedMessage);
    return false;
  } finally {
    if (requestEpoch === quickAccessLoadEpochRef.current) {
      setQuickAccessPaletteLoading(false);
    }
  }
}

export async function runStudioHandleBrushPackImportFromMenu({
  event, openBrushLibraryFromMenu, announceDrawingShortcut, setError,
  setBrushPackImporting, productBrushRepository, refreshSavedBrushesFromRepository,
  loadBrushPackImporter, messages, onBrushImported,
}: {
  readonly event: ChangeEvent<HTMLInputElement>;
  readonly openBrushLibraryFromMenu: () => void;
  readonly announceDrawingShortcut: (message: string) => void;
  readonly setError: Dispatch<SetStateAction<string | null>>;
  readonly setBrushPackImporting: Dispatch<SetStateAction<boolean>>;
  readonly productBrushRepository: () => Promise<ProductBrushLibraryRepository>;
  readonly refreshSavedBrushesFromRepository: (product: ProductBrushLibraryRepository) => Promise<unknown>;
  readonly loadBrushPackImporter: () => Promise<typeof import("../brush/studio-brush-pack-import")>;
  readonly onBrushImported?: (report: StudioBrushImportReport) => void;
  readonly messages: {
    readonly formatUnknown: string;
    readonly abrRedirect: string;
    readonly jsonRedirect: string;
    readonly noNewItems: string;
    readonly importFailed: string;
  };
}): Promise<void> {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  const format = studioBrushPackFormatOf(file.name, file.type);
  if (format === null) {
    setError(messages.formatUnknown);
    return;
  }
  if (format === "abr" || format === "json") {
    openBrushLibraryFromMenu();
    announceDrawingShortcut(format === "abr" ? messages.abrRedirect : messages.jsonRedirect);
    return;
  }
  setBrushPackImporting(true);
  try {
    const importer = await loadBrushPackImporter();
    const product = await productBrushRepository();
    let committed: Awaited<ReturnType<typeof importer.importAndCommitStudioBrushProgramFile>>;
    switch (format) {
      case "myb": committed = await importer.importAndCommitStudioBrushProgramFile(file, "myb", product.repository); break;
      case "kpp": committed = await importer.importAndCommitStudioBrushProgramFile(file, "kpp", product.repository); break;
      case "sut": committed = await importer.importAndCommitStudioBrushProgramFile(file, "sut", product.repository); break;
      case "sutg": committed = await importer.importAndCommitStudioBrushProgramFile(file, "sutg", product.repository); break;
      case "bundle": case "brushset": committed = await importer.importAndCommitStudioBrushProgramFile(file, format, product.repository); break;
    }
    if (committed.saved.savedCount === 0) {
      setError(messages.noNewItems);
      return;
    }
    await refreshSavedBrushesFromRepository(product);
    const report = createStudioBrushImportReport(committed, product.authority);
    onBrushImported?.(report);
    announceDrawingShortcut(studioBrushImportSummary(report));
    openBrushLibraryFromMenu();
  } catch (caught) {
    const { resolveStudioBrushPackErrorFromCause } = await import(
      "../status-i18n/studio-producer-error-i18n-brush"
    );
    setError(
      resolveStudioBrushPackErrorFromCause(caught)
      ?? (caught instanceof Error ? caught.message : messages.importFailed),
    );
  } finally {
    setBrushPackImporting(false);
  }
}

export function runStudioFilterPreflightEffect<
  TContext extends {
    readonly input: Parameters<typeof import("../render/studio-raster-edit-preparation")["planStudioEditableRasterCopy"]>[0];
  },
>({
  studioDirectImageFilterTarget, viewTransformSuppressed, timelinePlaying,
  drawingRef, studioFilterPreflightContextRef, studioSelectedFilterLayerId,
  setStudioFilterDocumentPreflightReason,
}: {
  readonly studioDirectImageFilterTarget: boolean;
  readonly viewTransformSuppressed: boolean;
  readonly timelinePlaying: boolean;
  readonly drawingRef: MutableRefObject<unknown>;
  readonly studioFilterPreflightContextRef: MutableRefObject<((
    label: string,
    runtime: typeof import("../render/studio-raster-edit-preparation"),
    selectedLayerId?: string,
  ) => TContext) | null>;
  readonly studioSelectedFilterLayerId?: string | null;
  readonly setStudioFilterDocumentPreflightReason: Dispatch<SetStateAction<string | null>>;
}): (() => void) | undefined {
  if (studioDirectImageFilterTarget) {
    setStudioFilterDocumentPreflightReason(null);
    return undefined;
  }
  if (viewTransformSuppressed || timelinePlaying) return undefined;
  let cancelled = false;
  const handle = globalThis.setTimeout(() => {
    if (cancelled || drawingRef.current) return;
    void Promise.all([
      import("../render/studio-raster-edit-preparation"),
      import("../status-i18n/studio-producer-error-i18n-exports-raster"),
    ])
      .then(([rasterRuntime, rasterI18n]) => {
        if (cancelled) return;
        const buildContext = studioFilterPreflightContextRef.current;
        if (!buildContext) return;
        const context = buildContext("필터 사전점검", rasterRuntime, studioSelectedFilterLayerId ?? undefined);
        const planned = rasterRuntime.planStudioEditableRasterCopy(context.input, true);
        setStudioFilterDocumentPreflightReason(
          planned.ok ? null : rasterI18n.resolveStudioRasterEditReason(planned.reason),
        );
      })
      .catch(() => {
        if (!cancelled) setStudioFilterDocumentPreflightReason(null);
      });
  }, 260);
  return () => {
    cancelled = true;
    globalThis.clearTimeout(handle);
  };
}

export function runStudioCommitEditText({
  finalValue, editing, elementById, webtoonTheme, addEl, patchEl, setEditing,
  endLiveResourceEdit, authorityChangedMessage, insertFailedMessage,
}: {
  readonly finalValue: string;
  readonly editing: (StudioLetteringEditTarget & { canInsert?: () => boolean }) | null;
  readonly elementById: ReadonlyMap<string, El>;
  readonly webtoonTheme: "classic" | "soft" | "vivid";
  readonly addEl: (el: El) => boolean;
  readonly patchEl: (id: string, patch: Partial<El>) => boolean;
  readonly setEditing: Dispatch<SetStateAction<(StudioLetteringEditTarget & { canInsert?: () => boolean }) | null>>;
  readonly endLiveResourceEdit: () => void;
  readonly authorityChangedMessage: string;
  readonly insertFailedMessage: string;
}): string | undefined {
  if (editing?.pendingText) {
    if (!editing.canInsert?.()) return authorityChangedMessage;
    if (!finalValue.trim()) return undefined;
    if (!addEl({ ...editing.pendingText, text: finalValue })) return insertFailedMessage;
    setEditing(null);
    return undefined;
  }
  try {
    if (editing) {
      const el = elementById.get(editing.id);
      const height = el && el.type === "bubble"
        ? measureStudioBubbleCommitHeight(el, finalValue, webtoonTheme)
        : undefined;
      patchEl(editing.id, { text: finalValue, ...(height !== undefined ? { height } : {}) } as Partial<El>);
    }
    setEditing(null);
  } finally {
    endLiveResourceEdit();
  }
  return undefined;
}
