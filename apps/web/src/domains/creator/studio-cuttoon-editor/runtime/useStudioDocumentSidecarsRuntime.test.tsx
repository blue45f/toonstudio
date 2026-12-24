// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { appendStudioAiOperation } from "../../ai/studio-ai-provenance";
import { hydrateStudioAiImageReferenceDocument } from "../../ai/studio-ai-image-reference-roles";
import { StudioCrdtDocument } from "../../live/studio-crdt-document";
import { publishStudioCrdtDrawGraphDiff } from "../../live/studio-crdt-scene-publisher";
import { addStudioCommentReply, addStudioCommentThread, createEmptyStudioCommentsDocument } from "../../review/comments";
import { createStudioHistoryJournal } from "../../studio-history-journal";
import { addStudioReleaseScheduleItem } from "../../workspace/release-schedule";
import { DEFAULT_STUDIO_REFERENCE_BOARD_ITEM_VIEW } from "../../studio-reference-board";
import { discardStudioRetainedStrokeRedo, resumeStudioRetainedStrokeHistory, undoStudioRetainedStrokeHistory } from "../../workspace/retained-stroke-history";
import { StudioWorkAssetHydrator } from "../../project/work-asset-hydrator";
import { createStudioDeferredStrokeCommitEngine } from "../studio-deferred-stroke-commit";

import { useStudioDocumentSidecarsRuntime } from "./useStudioDocumentSidecarsRuntime";
import { useStudioCommentDocumentsRuntime } from "./useStudioCommentDocumentsRuntime";
import { useStudioDocumentAccessRuntime } from "./useStudioDocumentAccessRuntime";

import type { StudioPageHistoryJournal } from "../../history/studio-page-sidecars-controller";
import type { DrawEl } from "../../studio-element-model";
import type { PageState } from "../../project/page-state";
import type { StudioReferenceBoardItem } from "../../studio-reference-board";
import type { StudioRetainedStrokeQueuedBatch, StudioRetainedStrokeUndoneBatch } from "../../workspace/retained-stroke-history";
import type { StudioDeferredStrokeCommitEngineContext } from "../studio-deferred-stroke-commit";

afterEach(cleanup);
const stroke: DrawEl = { id: "retained", type: "draw", mode: "pen", kind: "freehand", brush: "pencil", points: [1, 1, 5, 5], stroke: "#000", strokeWidth: 3 };
type Sidecars = ReturnType<typeof useStudioDocumentSidecarsRuntime>;
const edits: Array<[string, (sidecars: Sidecars) => void]> = [
  ["master", sidecars => sidecars.setMaster({ elements: [stroke] })],
  ["release schedule", sidecars => sidecars.setReleaseSchedule(previous => addStudioReleaseScheduleItem(previous, { id: "release", title: "Episode 1" }))],
  ["publication analytics", sidecars => sidecars.setPublicationAnalytics(previous => ({ ...previous, records: [{
    id: "record", destination: "other", source: { kind: "manual", label: "manual" }, date: "2026-09-07",
    episode: "1", title: "Episode 1", views: 20, likes: 2, comments: 1, subscribersGained: 1, revenue: null, currency: null,
  }] }))],
  ["AI provenance", sidecars => sidecars.setAiProvenance(previous => appendStudioAiOperation(previous, {
    id: "operation", kind: "text", task: "scenario", provider: "deepseek", model: "deepseek-chat",
    transport: "server", promptVersion: 1, prompt: "test", createdAt: new Date("2026-09-07T00:00:00Z"), status: "succeeded",
  }))],
  ["reference board", sidecars => sidecars.setReferenceBoard({ version: 1, items: [{
    id: "reference", asset: { sha256: `sha256:${"a".repeat(64)}` }, view: { ...DEFAULT_STUDIO_REFERENCE_BOARD_ITEM_VIEW },
  }] })],
];

function fixture() {
  const undone = { current: { pageId: "page", strokes: [stroke], retryCount: 0, historyIndex: 0 } as StudioRetainedStrokeUndoneBatch | null };
  const discardPixels = vi.fn();
  const markStudioDocumentChanged = vi.fn(() => true);
  const historyJournalRef: { current: StudioPageHistoryJournal } = { current: createStudioHistoryJournal() };
  const hook = renderHook(() => useStudioDocumentSidecarsRuntime({
    advanceStudioRevisionProjectGeneration: vi.fn(), beforeRecordSidecar: vi.fn(),
    onAcceptedMutation: () => { discardStudioRetainedStrokeRedo(undone, discardPixels); },
    markStudioDocumentChanged, historyJournalRef,
    commitStudioHistoryJournal: journal => { historyJournalRef.current = journal; },
  }));
  return { ...hook, undone, discardPixels, markStudioDocumentChanged, historyJournalRef };
}

describe("retained redo across document sidecar edits", () => {
  it.each(edits)("discards the retained branch after an accepted %s edit", (_name, edit) => {
    const editor = fixture();
    act(() => edit(editor.result.current));
    expect(editor.undone.current).toBeNull();
    expect(editor.discardPixels).toHaveBeenCalledExactlyOnceWith([stroke.id]);
  });

  it.each(edits)("preserves retained redo when a %s edit is rejected", (_name, edit) => {
    const editor = fixture();
    editor.markStudioDocumentChanged.mockReturnValue(false);
    const before = editor.undone.current;
    act(() => edit(editor.result.current));
    expect(editor.undone.current).toBe(before);
    expect(editor.discardPixels).not.toHaveBeenCalled();
  });

  it("preserves retained redo for identical document values and normalized reference no-ops", () => {
    const editor = fixture();
    const before = editor.undone.current;
    act(() => {
      const sidecars = editor.result.current;
      sidecars.setMaster(value => value);
      sidecars.setReleaseSchedule(sidecars.releaseSchedule);
      sidecars.setPublicationAnalytics(sidecars.publicationAnalytics);
      sidecars.setAiProvenance(sidecars.aiProvenance);
      sidecars.setReferenceBoard({ version: 1, items: [] });
      sidecars.setCharacterBible(value => value);
      sidecars.setWriterRoom(value => value);
    });
    expect(editor.undone.current).toBe(before);
    expect(editor.discardPixels).not.toHaveBeenCalled();
  });

  it("publishes one Reference snapshot after batched edits and keeps rejected or pending state private", () => {
    const editor = fixture();
    const initial = editor.result.current.referenceBoardCommittedSnapshotRef.current;
    const item = (id: string): StudioReferenceBoardItem => ({
      id, asset: { sha256: `sha256:${"a".repeat(64)}` }, view: { ...DEFAULT_STUDIO_REFERENCE_BOARD_ITEM_VIEW },
    });
    act(() => {
      expect(editor.result.current.setReferenceBoard({ version: 1, items: [item("first")] })).toBe(true);
      expect(editor.result.current.setReferenceBoard({ version: 1, items: [item("second")] })).toBe(true);
      expect(editor.result.current.referenceBoardLatestRequestedRef.current.items[0]?.id).toBe("second");
      expect(editor.result.current.referenceBoardCommittedSnapshotRef.current).toBe(initial);
    });
    const committed = editor.result.current.referenceBoardCommittedSnapshotRef.current;
    expect(committed).toEqual({ document: editor.result.current.referenceBoard, revision: initial.revision + 1 });
    expect(committed.document.items[0]?.id).toBe("second");

    editor.markStudioDocumentChanged.mockReturnValue(false);
    act(() => {
      expect(editor.result.current.setReferenceBoard({ version: 1, items: [item("rejected")] })).toBe(false);
    });
    expect(editor.result.current.referenceBoardCommittedSnapshotRef.current).toBe(committed);
    expect(editor.result.current.referenceBoardLatestRequestedRef.current).toBe(committed.document);

    const invalidations = editor.discardPixels.mock.calls.length;
    act(() => {
      editor.result.current.setReferenceBoardState({ version: 1, items: [item("hydrated")] });
      expect(editor.result.current.referenceBoardCommittedSnapshotRef.current).toBe(committed);
    });
    expect(editor.result.current.referenceBoardCommittedSnapshotRef.current).toEqual({
      document: editor.result.current.referenceBoard, revision: committed.revision + 1,
    });
    expect(editor.result.current.referenceBoard.items[0]?.id).toBe("hydrated");
    expect(editor.discardPixels).toHaveBeenCalledTimes(invalidations);
  });

  it.each(["undo", "redo"] as const)("keeps the retained branch while restoring journaled sidecar %s", direction => {
    const editor = fixture();
    const before = editor.undone.current;
    const original = editor.result.current.characterBible;
    const changed = { ...original, characters: [] };
    act(() => expect(editor.result.current.restoreStudioSidecarDocument({ kind: "sidecar", target: "characterBible", before: original, after: changed, at: 1 }, direction)).toBe(true));
    expect(editor.undone.current).toBe(before);
    expect(editor.discardPixels).not.toHaveBeenCalled();
  });

  it("acknowledges the actual accepted master elements before React renders and rejects denied commits", () => {
    const editor = fixture();
    act(() => {
      const sidecars = editor.result.current;
      expect(sidecars.setMaster(master => ({ ...master, elements: [stroke] }))).toBe(true);
      expect(sidecars.masterRef.current.elements).toEqual([stroke]);
      editor.markStudioDocumentChanged.mockReturnValue(false);
      expect(sidecars.setMaster(master => ({ ...master, elements: [] }))).toBe(false);
      expect(sidecars.masterRef.current.elements).toEqual([stroke]);
    });
  });

  it.each(["commit", "coalesced"] as const)("branches through the actual master %s engine path", kind => {
    const editor = fixture();
    const page = { id: "page", elements: [], bg: "#fff", bgGrad: null, canvasH: 1080 };
    const engine = createStudioDeferredStrokeCommitEngine({
      activePage: page, pages: [page], elements: [], masterEditMode: true,
      editorMountedRef: { current: true }, documentSaveInFlightRef: { current: false }, collaborationAccessRef: { current: { locked: false } },
      pagesHistoryRef: { current: [[page]] }, pagesHiRef: { current: 0 }, currentPageIdRef: { current: page.id },
      bg3dDccSourceRef: { current: null }, setSharedDocumentNotice: vi.fn(), setError: vi.fn(), setMaster: editor.result.current.setMaster,
    } as unknown as StudioDeferredStrokeCommitEngineContext);
    act(() => {
      editor.markStudioDocumentChanged.mockReturnValue(false);
      if (kind === "commit") expect(engine.commit([stroke])).toBe(false);
      else engine.commitCoalesced([stroke], "master");
      expect(editor.result.current.masterRef.current.elements).toHaveLength(0);
      editor.markStudioDocumentChanged.mockReturnValue(true);
      if (kind === "commit") expect(engine.commit([stroke])).toBe(true);
      else engine.commitCoalesced([stroke], "master");
    });
    expect(editor.result.current.master.elements).toHaveLength(1);
    expect(editor.undone.current).toBeNull();
    expect(editor.discardPixels).toHaveBeenCalledExactlyOnceWith([stroke.id]);
  });
});

function commentAndImageReferenceFixture() {
  const undone = { current: null as StudioRetainedStrokeUndoneBatch | null };
  const pending = { current: { pageId: "page", strokes: [stroke], retryCount: 0, timer: null } as StudioRetainedStrokeQueuedBatch | null };
  const discardPixels = vi.fn();
  const onAcceptedMutation = () => { discardStudioRetainedStrokeRedo(undone, discardPixels); };
  const hydrator = new StudioWorkAssetHydrator(null);
  const options = {
    announce: vi.fn(), getProjectSnapshot: () => ({}), instantWorkId: "instant", liveInviteRole: null, liveRoomQueryParam: null,
    remixId: null, reportError: vi.fn(), sessionDisplayName: null, setStudioWorkAssetLimitExceeded: vi.fn(),
    setStudioWorkAssetReferences: vi.fn(), studioAuthUserId: null, studioCrdtDocument: null,
    studioCrdtDocumentRef: { current: null }, studioCrdtReconciledDocument: null,
    studioCrdtSceneRuntimeRef: { current: null }, studioWorkAssetHydrator: hydrator, workId: null,
    onAcceptedMutation,
  };
  const hook = renderHook(() => {
    const access = useStudioDocumentAccessRuntime(options);
    const comments = useStudioCommentDocumentsRuntime({ markStudioDocumentChanged: access.markStudioDocumentChanged, onAcceptedMutation });
    return { ...access, ...comments };
  });
  act(() => {
    hook.result.current.setStudioCommentsState(addStudioCommentThread(createEmptyStudioCommentsDocument(), {
      id: "thread", anchor: { type: "page", pageId: "page" }, author: { displayName: "Editor" }, body: "Original comment",
    }));
    hook.result.current.setScenarioImageReferenceDocumentState(hydrateStudioAiImageReferenceDocument({ version: 1, references: [
      { id: "reference", role: "character", asset: { assetId: "asset" }, label: "Original reference" },
    ] }));
  });
  const document = new StudioCrdtDocument();
  const older = { ...stroke, id: "older" };
  const pages = [{ id: "page", elements: [older], bg: "#fff", bgGrad: null, canvasH: 1080 }];
  publishStudioCrdtDrawGraphDiff(document, [], [{ ...pages[0], elements: [older, stroke] }]);
  const publish = vi.fn((before: readonly PageState[], after: readonly PageState[]) => {
    publishStudioCrdtDrawGraphDiff(document, before, after, { registerNewDraws: false });
    return true;
  });
  const context = {
    undone, pending, getPages: () => pages, getHistoryIndex: () => 0, isBlocked: () => false, publish,
    persist: vi.fn(), onUndone: vi.fn(), onResumed: vi.fn(), getActivePageId: () => "page",
    flushPending: () => false, showOverlay: vi.fn(), showEraser: vi.fn(), retryDelayMs: 500, maxRetries: 0,
  };
  expect(undoStudioRetainedStrokeHistory(context)).toBe(true);
  expect(document.getStroke(stroke.id, true)?.deleted).toBe(true);
  publish.mockClear();
  return { ...hook, context, document, discardPixels, dispose: () => { hook.unmount(); hydrator.dispose(); document.destroy(); } };
}

type CommentAndReferenceRuntime = ReturnType<typeof commentAndImageReferenceFixture>["result"]["current"];
const commentAndReferenceEdits: Array<[string, (runtime: CommentAndReferenceRuntime) => void]> = [
  ["comment creation", runtime => { runtime.setStudioComments(previous => addStudioCommentThread(previous, {
    id: "new-comment", anchor: { type: "page", pageId: "page" }, author: { displayName: "Editor" }, body: "New comment",
  })); }],
  ["comment reply", runtime => { runtime.setStudioComments(previous => addStudioCommentReply(previous, "thread", {
    id: "reply", author: { displayName: "Editor" }, body: "Reply",
  })); }],
  ["AI reference addition", runtime => { runtime.setScenarioImageReferenceDocument(previous => ({ ...previous, references: [
    ...previous.references, { id: "second", role: "style", asset: { assetId: "second-asset" } },
  ] })); }],
  ["AI reference edit", runtime => { runtime.setScenarioImageReferenceDocument(previous => ({ ...previous, references: previous.references.map(reference => ({ ...reference, guidance: "Keep the silhouette" })) })); }],
  ["AI reference removal", runtime => { runtime.setScenarioImageReferenceDocument(previous => ({ ...previous, references: [] })); }],
];

describe("retained Undo followed by persisted comments or AI references", () => {
  it("keeps retained Redo across raw project restoration", () => {
    const editor = commentAndImageReferenceFixture();
    try {
      const generation = editor.result.current.studioRevisionProjectGenerationRef.current;
      act(() => {
        editor.result.current.setStudioCommentsState(createEmptyStudioCommentsDocument());
        editor.result.current.setScenarioImageReferenceDocumentState(hydrateStudioAiImageReferenceDocument(null));
      });
      expect(editor.result.current.studioComments.threads).toEqual([]);
      expect(editor.result.current.scenarioImageReferenceDocument.references).toEqual([]);
      expect(editor.result.current.studioRevisionProjectGenerationRef.current).toBe(generation);
      expect(editor.discardPixels).not.toHaveBeenCalled();
      expect(resumeStudioRetainedStrokeHistory(editor.context)).toBe(true);
      expect(editor.document.getStrokes().map(value => value.id)).toEqual(["older", stroke.id]);
    } finally { editor.dispose(); }
  });

  it("keeps retained Redo for unchanged values and a reply to a missing thread", () => {
    const editor = commentAndImageReferenceFixture();
    try {
      const generation = editor.result.current.studioRevisionProjectGenerationRef.current;
      act(() => {
        expect(editor.result.current.setStudioComments(value => value)).toBe(true);
        expect(editor.result.current.setScenarioImageReferenceDocument(value => value)).toBe(true);
        expect(editor.result.current.setStudioComments(value => addStudioCommentReply(value, "missing", {
          id: "reply", author: { displayName: "Editor" }, body: "No longer applicable",
        }))).toBe(true);
      });
      expect(editor.result.current.studioRevisionProjectGenerationRef.current).toBe(generation);
      expect(editor.discardPixels).not.toHaveBeenCalled();
      expect(resumeStudioRetainedStrokeHistory(editor.context)).toBe(true);
    } finally { editor.dispose(); }
  });

  it("composes two accepted replies before React renders without restoring the discarded branch", () => {
    const editor = commentAndImageReferenceFixture();
    try {
      const generation = editor.result.current.studioRevisionProjectGenerationRef.current;
      act(() => {
        for (const id of ["first", "second"]) {
          expect(editor.result.current.setStudioComments(value => addStudioCommentReply(value, "thread", {
            id, author: { displayName: "Editor" }, body: id,
          }))).toBe(true);
        }
      });
      expect(editor.result.current.studioComments.threads[0]?.replies.map(value => value.id)).toEqual(["first", "second"]);
      expect(editor.result.current.studioRevisionProjectGenerationRef.current).toBe(generation + 2);
      expect(editor.discardPixels).toHaveBeenCalledExactlyOnceWith([stroke.id]);
      expect(resumeStudioRetainedStrokeHistory(editor.context)).toBe(false);
    } finally { editor.dispose(); }
  });

  it("keeps the branch and generation when comment validation rejects a duplicate message", () => {
    const editor = commentAndImageReferenceFixture();
    try {
      const generation = editor.result.current.studioRevisionProjectGenerationRef.current;
      expect(() => editor.result.current.setStudioComments(value => addStudioCommentReply(value, "thread", {
        id: "thread", author: { displayName: "Editor" }, body: "Duplicate",
      }))).toThrow("duplicateId");
      expect(editor.result.current.studioComments.threads[0]?.replies).toEqual([]);
      expect(editor.result.current.studioRevisionProjectGenerationRef.current).toBe(generation);
      expect(editor.discardPixels).not.toHaveBeenCalled();
      expect(resumeStudioRetainedStrokeHistory(editor.context)).toBe(true);
    } finally { editor.dispose(); }
  });

  it.each(commentAndReferenceEdits)("does not resurrect undone ink after accepted %s", (_name, edit) => {
    const editor = commentAndImageReferenceFixture();
    try {
      const generation = editor.result.current.studioRevisionProjectGenerationRef.current;
      act(() => edit(editor.result.current));
      expect(resumeStudioRetainedStrokeHistory(editor.context)).toBe(false);
      expect(editor.document.getStrokes().map(value => value.id)).toEqual(["older"]);
      expect(editor.document.getStroke(stroke.id, true)?.deleted).toBe(true);
      expect(editor.context.publish).not.toHaveBeenCalled();
      expect(editor.discardPixels).toHaveBeenCalledExactlyOnceWith([stroke.id]);
      expect(editor.result.current.studioRevisionProjectGenerationRef.current).toBe(generation + 1);
    } finally { editor.dispose(); }
  });

  it.each(commentAndReferenceEdits)("preserves the document and retained Redo when saving rejects %s", (_name, edit) => {
    const editor = commentAndImageReferenceFixture();
    try {
      const comments = editor.result.current.studioComments;
      const references = editor.result.current.scenarioImageReferenceDocument;
      const generation = editor.result.current.studioRevisionProjectGenerationRef.current;
      editor.result.current.documentSaveInFlightRef.current = true;
      act(() => edit(editor.result.current));
      expect(editor.result.current.studioComments).toBe(comments);
      expect(editor.result.current.scenarioImageReferenceDocument).toBe(references);
      expect(editor.result.current.studioRevisionProjectGenerationRef.current).toBe(generation);
      expect(editor.discardPixels).not.toHaveBeenCalled();
      editor.result.current.documentSaveInFlightRef.current = false;
      expect(resumeStudioRetainedStrokeHistory(editor.context)).toBe(true);
      expect(editor.document.getStrokes().map(value => value.id)).toEqual(["older", stroke.id]);
    } finally { editor.dispose(); }
  });
});
