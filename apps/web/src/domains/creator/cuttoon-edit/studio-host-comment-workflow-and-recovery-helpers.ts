import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { StudioAiComicComposerHandoff } from "../ai/studio-ai-comic-composer-handoff";
import type { StudioTextAiProvenance } from "../ai/studio-ai-client-lazy";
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
    input.announceDrawingShortcut(wasComposing ? "위치 댓글 작성 취소" : "댓글 핀 배치 취소");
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
