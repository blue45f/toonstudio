import { preferredScrollBehavior } from "@/shared/lib/preferred-scroll-behavior";
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from "react";
import type { StudioAiComicComposerHandoff } from "../ai/studio-ai-comic-composer-handoff";
import type { StudioTextAiProvenance } from "../ai/studio-ai-response-parsing";
import { CANVAS_W } from "../studio-assets";
import { BRUSH_PRESETS, resolveStudioBrushPresetDrawMode, type BrushPreset } from "../brush/brush";
import type { StudioCompanionReviewControl } from "../workspace/companion-review-projection";
import { loadStudioWriterRoomRuntime } from "../studio-cuttoon-editor/runtime/loadStudioWriterRoomRuntime";
import type { DrawMode, Tool } from "../workspace/editor-tool-model";
import { elementLabel } from "../workspace/element-label";
import type { StudioInspectorRoute } from "../studio-inspector-layout";
import { pageDisplayName } from "../studio-page-meta";
import type { StudioToolsCompanionReviewProjectionInput } from "../workspace/tools-companion-runtime";
import type { StudioWriterRoomDocument, StudioWriterRoomStage } from "../studio-writer-room";
import type { StudioWriterRoomCanvasProjectionResult } from "../studio-writer-room-canvas-projection";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import type * as PublishPkgExport from "../export/studio-publish-package-export";
import type { PageState } from "../project/page-state";
import { readStudioProjectLibrary, type StudioProjectLibraryEntry } from "../project/project-library-reader";
import { reduceStudioCommentThreadSession } from "../review/comment-thread-session";
import { type StudioCommentActor, type StudioCommentAnchor, type StudioCommentsDocument } from "../review/comments";
import { buildStudioPublishPreflightInput } from "../runtime-leaves/studio-publish-preflight-input";
import type { El } from "../studio-element-model";
import type { StudioPublishAiProvenance, StudioPublishAiUsage, StudioPublishPreflightInput } from "../studio-publish-preflight";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { ScenarioPreviewItem } from "../workspace/scenario-layout";
import type { StudioTeamCommentMutationPlan } from "../workspace/team-comment-mutation-plan";
import type { StudioTeamCommentReadMarkingDeps } from "../workspace/team-comment-read-marking";
import { uid } from "../workspace/studio-id";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { planStudioScenarioProductionImport, runStudioExecuteSuggestColorPalette, runStudioExecuteSuggestDialogueLines, type StudioAiDialogueLockedTarget } from "./studio-host-ai-assist-helpers";

export type StudioCommentThreadSessionAction = Parameters<typeof reduceStudioCommentThreadSession>[1];

export function runStudioToggleCommentPinPlacement(input: {
  readonly commentPlacementPhaseRef: MutableRefObject<"idle" | "placing" | "composing">;
  readonly setStudioCommentInteractionNotice: Dispatch<SetStateAction<string | null>>;
  readonly stopStudioCommentPlacementSession: () => void;
  readonly setPointCommentComposer: (next: null) => void;
  readonly setPointCommentAnchor: Dispatch<SetStateAction<{ pageId: string; x: number; y: number } | null>>;
  readonly announceDrawingShortcut: (message: string) => void;
  readonly restoreStudioCanvasViewportFocus: () => void;
  readonly startStudioCommentPlacementSession: () => void;
}): void {
  input.setStudioCommentInteractionNotice(null);
  if (input.commentPlacementPhaseRef.current !== "idle") {
    const wasComposing = input.commentPlacementPhaseRef.current === "composing";
    input.stopStudioCommentPlacementSession();
    input.setPointCommentComposer(null);
    input.setPointCommentAnchor(null);
    input.announceDrawingShortcut(wasComposing
      ? translateBilingualPair("studio.shortcutNotice", "위치 댓글 작성 취소", "Comment writing cancelled")
      : translateBilingualPair("studio.shortcutNotice", "댓글 핀 배치 취소", "Comment pin placement cancelled"));
    if (wasComposing) input.restoreStudioCanvasViewportFocus();
    return;
  }
  input.startStudioCommentPlacementSession();
}

export function runExecuteLocalStudioCommentMutationPlan(input: {
  readonly plan: StudioTeamCommentMutationPlan;
  readonly collaborationDocumentLocked: boolean;
  readonly studioCommentViewDocumentRef: MutableRefObject<StudioCommentsDocument>;
  readonly studioCommentActor: StudioCommentActor;
  readonly applyLocalMutationPlan: (
    doc: StudioCommentsDocument,
    plan: StudioTeamCommentMutationPlan,
    actor: StudioCommentActor,
  ) => StudioCommentsDocument;
  readonly setStudioComments: (next: StudioCommentsDocument) => boolean;
  readonly setStudioCommentSyncError: Dispatch<SetStateAction<string | null>>;
}): boolean {
  if (input.collaborationDocumentLocked) return false;
  const next = input.applyLocalMutationPlan(
    input.studioCommentViewDocumentRef.current,
    input.plan,
    input.studioCommentActor,
  );
  if (!input.setStudioComments(next)) return false;
  input.setStudioCommentSyncError(null);
  return true;
}

export interface StudioPointCommentComposerSnapshot {
  readonly anchor: Extract<StudioCommentAnchor, { type: "point" }>;
  readonly commentId: string;
}

export function buildStudioTeamCommentReadMarkingDeps(
  deps: StudioTeamCommentReadMarkingDeps,
): StudioTeamCommentReadMarkingDeps {
  return deps;
}

export interface StudioScenarioPreviewState {
  readonly comicContext?: StudioAiComicComposerHandoff["comicContext"];
  readonly items: ScenarioPreviewItem[];
  readonly nextCanvasH: number;
  readonly characterDescription: string;
  readonly textAiProvenance: StudioTextAiProvenance | null;
}

export function runStudioImportScenarioProductionPlan(input: {
  readonly handoff: StudioAiComicComposerHandoff;
  readonly collaborationLocked: boolean;
  readonly scenarioBusy: boolean;
  readonly scenarioRegeneratingIndex: number | null;
  readonly scenarioApplyTarget: "current-page" | "new-page";
  readonly elements: readonly El[];
  readonly canvasW: number;
  readonly canvasH: number;
  readonly setScenarioApplyTarget: Dispatch<SetStateAction<"current-page" | "new-page">>;
  readonly setScenarioStoryText: Dispatch<SetStateAction<string>>;
  readonly setScenarioSceneCountHint: Dispatch<SetStateAction<number | undefined>>;
  readonly setScenarioImageReferenceDocument: (
    next: NonNullable<NonNullable<StudioAiComicComposerHandoff["comicContext"]>["imageReferences"]>,
  ) => void;
  readonly setScenarioError: Dispatch<SetStateAction<string | null>>;
  readonly setScenarioProgress: Dispatch<SetStateAction<{ done: number; total: number } | null>>;
  readonly setScenarioStageLabel: Dispatch<SetStateAction<string | null>>;
  readonly setScenarioResult: Dispatch<SetStateAction<StudioScenarioPreviewState | null>>;
}): void {
  if (input.collaborationLocked || input.scenarioBusy || input.scenarioRegeneratingIndex !== null) return;
  const plan = planStudioScenarioProductionImport({
    handoff: input.handoff,
    target: input.handoff.comicContext?.cover ? "new-page" : input.scenarioApplyTarget,
    elements: [...input.elements],
    canvasW: input.canvasW,
    canvasH: input.canvasH,
  });
  if (input.handoff.comicContext?.cover) input.setScenarioApplyTarget("new-page");
  input.setScenarioStoryText(plan.storyText);
  input.setScenarioSceneCountHint(plan.sceneCountHint);
  if (plan.comicContext?.imageReferences) {
    input.setScenarioImageReferenceDocument(plan.comicContext.imageReferences);
  }
  input.setScenarioError(null);
  input.setScenarioProgress(null);
  input.setScenarioStageLabel(null);
  input.setScenarioResult({
    items: plan.items,
    nextCanvasH: plan.nextCanvasH,
    characterDescription: plan.characterDescription,
    textAiProvenance: plan.comicContext?.planningProvenance ?? null,
    comicContext: plan.comicContext,
  });
}

export function runStudioInsertAiCompositionNote(input: {
  readonly text: string;
  readonly targetPageId?: string;
  readonly activePageId: string;
  readonly pages: readonly PageState[];
  readonly color: string;
  readonly commitPages: (nextPages: PageState[]) => boolean;
  readonly spawnCenter: (footprint: { width: number; height: number; margin?: number }) => [number, number];
  readonly addEl: (el: El) => boolean;
}): void {
  if (input.targetPageId && input.targetPageId !== input.activePageId) {
    const targetPage = input.pages.find((page) => page.id === input.targetPageId);
    if (!targetPage) return;
    const noteEl: El = {
      id: uid(),
      type: "text",
      text: input.text,
      x: Math.round(studioPageCanvasWidth(targetPage) / 2) - 130,
      y: Math.round(targetPage.canvasH / 2) - 70,
      width: 260,
      fontSize: 16,
      fill: input.color,
      rotation: 0,
    };
    input.commitPages(
      input.pages.map((page) =>
        page.id === input.targetPageId ? { ...page, elements: [...page.elements, noteEl] } : page,
      ),
    );
    return;
  }
  const [cx, cy] = input.spawnCenter({ width: 260, height: 140, margin: 8 });
  input.addEl({
    id: uid(),
    type: "text",
    text: input.text,
    x: cx - 130,
    y: cy - 70,
    width: 260,
    fontSize: 16,
    fill: input.color,
    rotation: 0,
  });
}

export async function runExecuteSuggestDialogueLines<TTicket = unknown>(input: {
  readonly pages: PageState[];
  readonly activePage: PageState;
  readonly selected: El | null;
  readonly setLockedTarget: Parameters<typeof runStudioExecuteSuggestDialogueLines<TTicket>>[0]["setLockedTarget"];
  readonly rest: Omit<
    Parameters<typeof runStudioExecuteSuggestDialogueLines<TTicket>>[0],
    "pages" | "activePageId" | "lockedTarget" | "setLockedTarget"
  >;
}): Promise<void> {
  const pageIndex = Math.max(0, input.pages.findIndex((page) => page.id === input.activePage.id));
  const lockedTarget: StudioAiDialogueLockedTarget | null =
    input.selected && (input.selected.type === "bubble" || input.selected.type === "text")
      ? {
          pageId: input.activePage.id,
          elementId: input.selected.id,
          pageLabel: input.activePage.name?.trim() || `${pageIndex + 1}컷`,
          originalText: input.selected.text,
        }
      : null;
  await runStudioExecuteSuggestDialogueLines({
    ...input.rest,
    pages: input.pages,
    activePageId: input.activePage.id,
    lockedTarget,
    setLockedTarget: input.setLockedTarget,
  });
}

export async function runExecuteSuggestColorPalette(input: {
  readonly captureMutationTicket: () => StudioEditorMutationTicket;
  readonly editorMountedRef: MutableRefObject<boolean>;
  readonly rest: Omit<
    Parameters<typeof runStudioExecuteSuggestColorPalette>[0],
    "isRequestScopeCurrent"
  >;
}): Promise<void> {
  const requestScope = input.captureMutationTicket();
  await runStudioExecuteSuggestColorPalette({
    ...input.rest,
    isRequestScopeCurrent: () => {
      const current = input.captureMutationTicket();
      return (
        input.editorMountedRef.current
        && current.authScopeKey === requestScope.authScopeKey
        && current.workId === requestScope.workId
        && current.accessGeneration === requestScope.accessGeneration
      );
    },
  });
}

export function findLocalStudioProjectForSave(input: {
  readonly projectId: string | null | undefined;
  readonly documentId: string | null | undefined;
}): { readonly project: StudioProjectLibraryEntry; readonly documentId: string } | null {
  if (typeof window === "undefined" || !input.projectId || !input.documentId) return null;
  const project =
    readStudioProjectLibrary(window.localStorage).projects.find(
      (candidate) => candidate.id === input.projectId,
    ) ?? null;
  return project ? { project, documentId: input.documentId } : null;
}

export function runOpenLocalStudioPersonalDrive(input: {
  readonly projectId: string | null | undefined;
  readonly documentId: string | null | undefined;
  readonly persistPendingStrokeEmergencyAutosave: (reason: "route-change") => void;
  readonly setFormalSaveOpen: Dispatch<SetStateAction<boolean>>;
  readonly navigate: (path: string) => void;
}): void {
  const context = findLocalStudioProjectForSave({
    projectId: input.projectId,
    documentId: input.documentId,
  });
  if (!context) return;
  input.persistPendingStrokeEmergencyAutosave("route-change");
  input.setFormalSaveOpen(false);
  input.navigate(`/studio?view=storage&project=${encodeURIComponent(context.project.id)}`);
}

export function runBuildStudioPublishPreflightInput(input: {
  readonly title: string;
  readonly tagsText: string;
  readonly publishAiUsage: StudioPublishAiUsage;
  readonly publishAiDisclosure: string;
  readonly threads: StudioCommentsDocument["threads"];
  readonly provenance: readonly StudioPublishAiProvenance[];
  readonly sourcePages: readonly PageState[];
}): StudioPublishPreflightInput {
  return buildStudioPublishPreflightInput(
    {
      title: input.title,
      tagsText: input.tagsText,
      publishAiUsage: input.publishAiUsage,
      publishAiDisclosure: input.publishAiDisclosure,
      commentThreads: input.threads,
    },
    input.provenance,
    input.sourcePages,
  );
}

export async function runExecuteStudioPublishPackageExport(
  snapshot: Parameters<typeof PublishPkgExport.executeStudioPublishPackageExport>[0],
): Promise<void> {
  const { executeStudioPublishPackageExport } = await import("../export/studio-publish-package-export");
  await executeStudioPublishPackageExport(snapshot);
}

export async function runDownloadStudioPublishPreflightReport(
  input: Parameters<typeof PublishPkgExport.downloadStudioPublishPreflightReport>[0],
): Promise<void> {
  const { downloadStudioPublishPreflightReport } = await import("../export/studio-publish-package-export");
  await downloadStudioPublishPreflightReport(input);
}

export async function runDownloadStudioPublishPackageManifest(
  input: Parameters<typeof PublishPkgExport.downloadStudioPublishPackageManifest>[0],
): Promise<void> {
  const { downloadStudioPublishPackageManifest } = await import("../export/studio-publish-package-export");
  await downloadStudioPublishPackageManifest(input);
}

export function buildStudioCompanionReviewProjectionInput({
  companionProjectionRevisionRef, studioRevisionProjectGenerationRef, wrapRef,
  effScale, canvasH, selectedId, elementById, studioCommentViewDocument, activePage,
  activePageIndex, masterEditMode, collaborationDocumentLocked, canScopedUndo,
  canScopedRedo, studioHistoryCanUndo, studioHistoryCanRedo, drawingRef,
  hasActivePointerSession, elements, pagesHistoryLength, pagesHi,
  studioTeamUnreadCommentIds, brush, activeCatalogBrushName, strokeWidth,
  brushOpacity, color,
}: {
  readonly companionProjectionRevisionRef: MutableRefObject<number>;
  readonly studioRevisionProjectGenerationRef: MutableRefObject<number>;
  readonly wrapRef: MutableRefObject<HTMLDivElement | null>;
  readonly effScale: number;
  readonly canvasH: number;
  readonly selectedId: string | null;
  readonly elementById: ReadonlyMap<string, El>;
  readonly studioCommentViewDocument: StudioCommentsDocument;
  readonly activePage: PageState;
  readonly activePageIndex: number;
  readonly masterEditMode: boolean;
  readonly collaborationDocumentLocked: boolean;
  readonly canScopedUndo: boolean;
  readonly canScopedRedo: boolean;
  readonly studioHistoryCanUndo: boolean;
  readonly studioHistoryCanRedo: boolean;
  readonly drawingRef: MutableRefObject<unknown>;
  readonly hasActivePointerSession: boolean;
  readonly elements: El[];
  readonly pagesHistoryLength: number;
  readonly pagesHi: number;
  readonly studioTeamUnreadCommentIds: readonly string[];
  readonly brush: string;
  readonly activeCatalogBrushName: string;
  readonly strokeWidth: number;
  readonly brushOpacity: number;
  readonly color: string;
}): StudioToolsCompanionReviewProjectionInput {
  companionProjectionRevisionRef.current = companionProjectionRevisionRef.current >= Number.MAX_SAFE_INTEGER
    ? 0
    : companionProjectionRevisionRef.current + 1;
  const wrap = wrapRef.current;
  const scrollWidth = Math.max(1, wrap?.scrollWidth ?? CANVAS_W * effScale);
  const scrollHeight = Math.max(1, wrap?.scrollHeight ?? canvasH * effScale);
  const selectedElement = selectedId ? elementById.get(selectedId) ?? null : null;
  const companionReviewComments = studioCommentViewDocument.threads;
  return {
    revision: companionProjectionRevisionRef.current,
    documentRevision: studioRevisionProjectGenerationRef.current,
    pageLabel: pageDisplayName(activePage, activePageIndex),
    selectionLabel: selectedElement ? elementLabel(selectedElement) : null,
    canUndo: !masterEditMode && (collaborationDocumentLocked ? canScopedUndo : studioHistoryCanUndo),
    canRedo: !masterEditMode && (collaborationDocumentLocked ? canScopedRedo : studioHistoryCanRedo),
    captureAllowed: drawingRef.current === null && !hasActivePointerSession,
    viewport: {
      x: Math.max(0, Math.min(1, (wrap?.scrollLeft ?? 0) / scrollWidth)),
      y: Math.max(0, Math.min(1, (wrap?.scrollTop ?? 0) / scrollHeight)),
      width: Math.max(0.01, Math.min(1, (wrap?.clientWidth ?? scrollWidth) / scrollWidth)),
      height: Math.max(0.01, Math.min(1, (wrap?.clientHeight ?? scrollHeight) / scrollHeight)),
    },
    selectedLayerId: selectedId,
    layers: elements,
    layerLabel: (layerId: string) => {
      const element = elementById.get(layerId);
      return element ? elementLabel(element) : "이름 없는 레이어";
    },
    historyLength: pagesHistoryLength,
    historyIndex: pagesHi,
    comments: companionReviewComments,
    unreadCommentIds: studioTeamUnreadCommentIds,
    brush: {
      id: brush,
      label: activeCatalogBrushName,
      size: strokeWidth,
      opacity: brushOpacity,
      color,
      choices: BRUSH_PRESETS,
    },
  };
}

export function runStudioCompanionControl({
  control, drawingRef, hasActivePointerSession, wrapRef, activeElementsRef,
  studioCommentViewDocumentRef, companionHistoryHandlerRef, brush,
  setSelectedId, setTool, openStudioCommentThreadInReview, applyBuiltInBrushPreset,
  setStrokeWidth, setBrushOpacity, setColor, activatePrimaryCanvasTool,
}: {
  readonly control: StudioCompanionReviewControl;
  readonly drawingRef: MutableRefObject<unknown>;
  readonly hasActivePointerSession: boolean;
  readonly wrapRef: MutableRefObject<HTMLDivElement | null>;
  readonly activeElementsRef: MutableRefObject<El[]>;
  readonly studioCommentViewDocumentRef: MutableRefObject<StudioCommentsDocument>;
  readonly companionHistoryHandlerRef: MutableRefObject<(action: "undo" | "redo") => void>;
  readonly brush: string;
  readonly setSelectedId: Dispatch<SetStateAction<string | null>>;
  readonly setTool: Dispatch<SetStateAction<Tool>>;
  readonly openStudioCommentThreadInReview: (threadId: string) => void;
  readonly applyBuiltInBrushPreset: (preset: BrushPreset) => void;
  readonly setStrokeWidth: Dispatch<SetStateAction<number>>;
  readonly setBrushOpacity: Dispatch<SetStateAction<number>>;
  readonly setColor: Dispatch<SetStateAction<string>>;
  readonly activatePrimaryCanvasTool: (tool: "select" | "draw", mode?: DrawMode, showToast?: boolean) => void;
}): void {
  switch (control.kind) {
    case "navigate": {
      if (drawingRef.current || hasActivePointerSession) return;
      const wrap = wrapRef.current;
      if (!wrap) return;
      const maximumLeft = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
      const maximumTop = Math.max(0, wrap.scrollHeight - wrap.clientHeight);
      const nextLeft = control.point.x * wrap.scrollWidth - wrap.clientWidth / 2;
      const nextTop = control.point.y * wrap.scrollHeight - wrap.clientHeight / 2;
      wrap.scrollLeft = Math.max(0, Math.min(maximumLeft, nextLeft));
      wrap.scrollTop = Math.max(0, Math.min(maximumTop, nextTop));
      return;
    }
    case "select-layer":
      if (!activeElementsRef.current.some((element) => element.id === control.layerId)) return;
      setSelectedId(control.layerId);
      setTool("select");
      return;
    case "history":
      companionHistoryHandlerRef.current(control.action);
      return;
    case "comment-focus":
      if (!studioCommentViewDocumentRef.current.threads.some((thread) => thread.id === control.threadId)) return;
      openStudioCommentThreadInReview(control.threadId);
      return;
    case "brush": {
      let applied = false;
      let presetApplied = false;
      if (control.patch.id !== undefined) {
        const preset = BRUSH_PRESETS.find((candidate) => candidate.id === control.patch.id);
        if (preset) {
          applyBuiltInBrushPreset(preset);
          applied = true;
          presetApplied = true;
        }
      }
      if (control.patch.size !== undefined) { setStrokeWidth(control.patch.size); applied = true; }
      if (control.patch.opacity !== undefined) { setBrushOpacity(control.patch.opacity); applied = true; }
      if (control.patch.color !== undefined) { setColor(control.patch.color.toLowerCase()); applied = true; }
      if (applied && !presetApplied) {
        activatePrimaryCanvasTool("draw", resolveStudioBrushPresetDrawMode(brush), true);
      }
      return;
    }
    default:
      return;
  }
}

export async function runStudioApplyWriterRoomAiReview({
  writerRoomAiReview, collaborationDocumentLocked, writerRoomAiBusy,
  captureStudioMutationTicket, canApplyStudioMutation,
  setWriterRoomAiBusy, setWriterRoom, setSharedDocumentNotice,
  setWriterRoomAiReview, setWriterRoomAiError, toolsLoadFailedMessage,
}: {
  readonly writerRoomAiReview: {
    readonly stage: StudioWriterRoomStage;
    readonly rationale: string;
    readonly draft: unknown;
    readonly textProvenance: StudioTextAiProvenance;
  } | null;
  readonly collaborationDocumentLocked: boolean;
  readonly writerRoomAiBusy: boolean;
  readonly captureStudioMutationTicket: () => StudioEditorMutationTicket;
  readonly canApplyStudioMutation: (ticket: StudioEditorMutationTicket) => boolean;
  readonly setWriterRoomAiBusy: Dispatch<SetStateAction<boolean>>;
  readonly setWriterRoom: (next: SetStateAction<StudioWriterRoomDocument>) => unknown;
  readonly setSharedDocumentNotice: Dispatch<SetStateAction<string | null>>;
  readonly setWriterRoomAiReview: Dispatch<SetStateAction<{
    stage: StudioWriterRoomStage;
    rationale: string;
    draft: unknown;
    textProvenance: StudioTextAiProvenance;
  } | null>>;
  readonly setWriterRoomAiError: Dispatch<SetStateAction<string | null>>;
  readonly toolsLoadFailedMessage: string;
}): Promise<void> {
  const review = writerRoomAiReview;
  if (!review || collaborationDocumentLocked || writerRoomAiBusy) return;
  const mutationTicket = captureStudioMutationTicket();
  setWriterRoomAiBusy(true);
  try {
    const { replaceStudioWriterRoomStage } = await loadStudioWriterRoomRuntime();
    if (!canApplyStudioMutation(mutationTicket)) return;
    setWriterRoom((current) => replaceStudioWriterRoomStage(current, review.stage, review.draft));
    setSharedDocumentNotice(null);
    setWriterRoomAiReview(null);
    setWriterRoomAiError(null);
  } catch {
    if (canApplyStudioMutation(mutationTicket)) {
      setWriterRoomAiError(toolsLoadFailedMessage);
    }
  } finally {
    if (canApplyStudioMutation(mutationTicket)) setWriterRoomAiBusy(false);
  }
}

export function runStudioApplyWriterRoomCanvasPlan({
  writerRoomCanvasPlan, pages, activePageId, buildAndInsertWriterRoomPages,
  commitPages, setCurrentPageId, setSelectedId, setMarqueeIds,
  setMasterEditMode, setTool, setError, setWriterRoomOpen,
  connectionErrorMessage, safetyCheckFailedMessage,
}: {
  readonly writerRoomCanvasPlan: StudioWriterRoomCanvasProjectionResult | null;
  readonly pages: PageState[];
  readonly activePageId: string;
  readonly buildAndInsertWriterRoomPages: (input: {
    readonly plan: StudioWriterRoomCanvasProjectionResult;
    readonly pages: PageState[];
    readonly activePageId: string;
  }) => { readonly createdPages: PageState[]; readonly nextPages: PageState[] } | null;
  readonly commitPages: (nextPages: PageState[]) => boolean;
  readonly setCurrentPageId: (next: string) => boolean;
  readonly setSelectedId: Dispatch<SetStateAction<string | null>>;
  readonly setMarqueeIds: Dispatch<SetStateAction<string[]>>;
  readonly setMasterEditMode: Dispatch<SetStateAction<boolean>>;
  readonly setTool: Dispatch<SetStateAction<Tool>>;
  readonly setError: Dispatch<SetStateAction<string | null>>;
  readonly setWriterRoomOpen: Dispatch<SetStateAction<boolean>>;
  readonly connectionErrorMessage: string;
  readonly safetyCheckFailedMessage: string;
}): void {
  const plan = writerRoomCanvasPlan;
  if (!plan || !plan.applyReadiness.canApply || plan.pageGrouping.pages.length === 0) {
    setError(connectionErrorMessage);
    return;
  }
  try {
    const built = buildAndInsertWriterRoomPages({ plan, pages, activePageId });
    if (!built) return;
    const { createdPages, nextPages } = built;
    if (!commitPages(nextPages)) return;
    const firstCreatedPage = createdPages[0];
    if (!firstCreatedPage) return;
    setCurrentPageId(firstCreatedPage.id);
    setSelectedId(null);
    setMarqueeIds([]);
    setMasterEditMode(false);
    setTool("select");
    setError(null);
    setWriterRoomOpen(false);
  } catch {
    setError(safetyCheckFailedMessage);
  }
}

export function runStudioOpenWorkMetadataStep({
  status, isMobile, mobileSheetAutofocusTargetRef, propsSheetRef, titleInputRef,
  setPendingSaveIntent, setMenu, openInspectorRoute, dismissQuickStart,
}: {
  readonly status: "published" | "draft";
  readonly isMobile: boolean;
  readonly mobileSheetAutofocusTargetRef: MutableRefObject<"default" | "publish-title">;
  readonly propsSheetRef: RefObject<HTMLElement | null>;
  readonly titleInputRef: RefObject<HTMLInputElement | null>;
  readonly setPendingSaveIntent: Dispatch<SetStateAction<"published" | "draft" | null>>;
  readonly setMenu: (next: null) => void;
  readonly openInspectorRoute: (route: StudioInspectorRoute, mobileTarget: "props" | null) => void;
  readonly dismissQuickStart: () => void;
}): void {
  setPendingSaveIntent(status);
  setMenu(null);
  if (isMobile) {
    mobileSheetAutofocusTargetRef.current = "publish-title";
  }
  openInspectorRoute({ primary: "publish" }, isMobile ? "props" : null);
  dismissQuickStart();
  globalThis.requestAnimationFrame(() => {
    propsSheetRef.current?.scrollTo({ top: 0, behavior: preferredScrollBehavior() });
    titleInputRef.current?.focus({ preventScroll: true });
  });
}
