import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioCrdtDocument } from "./studio-crdt-document";
import { publishStudioCrdtDrawGraphDiff } from "./studio-crdt-scene-publisher";
import {
  appendStudioRetainedStrokeRealtimeHistoryRange,
  discardStudioRetainedStrokeRedo,
  prepareStudioPendingStrokeCommitPage,
  publishStudioRetainedStrokeHistory,
  restoreStudioRetainedStrokeCommitBatch,
  resumeStudioRetainedStrokeHistory,
  studioRetainedStrokeRealtimeIdsForRedo,
  studioRetainedStrokeRealtimeIdsForUndo,
  truncateStudioRetainedStrokeRealtimeHistoryRanges,
  type StudioRetainedStrokeQueuedBatch,
  type StudioRetainedStrokeRealtimeHistoryRange,
  type StudioRetainedStrokeUndoneBatch,
} from "../workspace/retained-stroke-history";

import type { DrawEl } from "../studio-element-model";
import type { PageState } from "../project/page-state";

const eraser: DrawEl = {
  id: "eraser", type: "draw", mode: "eraser", kind: "freehand", brush: "standard-eraser",
  points: [10, 10, 50, 50], pressures: [0.5, 0.5], stroke: "#000000", strokeWidth: 20,
};
const blank: PageState[] = [{ id: "page", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080 }];
const pending = { pageId: "page", strokes: [eraser] };
const documents: StudioCrdtDocument[] = [];

afterEach(() => {
  for (const document of documents.splice(0)) document.destroy();
  vi.useRealTimers();
});

function retainedRedoFixture(strokes: DrawEl[] = [eraser]) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "queueMicrotask"] });
  const document = new StudioCrdtDocument();
  documents.push(document);
  const state = {
    pages: [...blank, { ...blank[0]!, id: "other-page" }],
    activePageId: "page",
    historyIndex: 3,
    blocked: false,
  };
  const pendingBatch = { pageId: "page", strokes };
  const undone = { current: {
    ...pendingBatch, retryCount: 0, historyIndex: state.historyIndex,
  } as StudioRetainedStrokeUndoneBatch | null };
  const queued = { current: null as StudioRetainedStrokeQueuedBatch | null };
  publishStudioCrdtDrawGraphDiff(document, blank, [{ ...blank[0]!, elements: strokes }]);
  const publish = vi.fn((before: readonly PageState[], after: readonly PageState[]) => {
    publishStudioCrdtDrawGraphDiff(document, before, after, { registerNewDraws: false });
    return true;
  });
  publishStudioRetainedStrokeHistory(state.pages, pendingBatch, "undo", publish);
  publish.mockClear();
  const context = {
    undone,
    pending: queued,
    getHistoryIndex: () => state.historyIndex,
    getPages: () => state.pages,
    getActivePageId: () => state.activePageId,
    isBlocked: () => state.blocked,
    flushPending: vi.fn(() => false),
    publish,
    onResumed: vi.fn(),
    showOverlay: vi.fn(),
    showEraser: vi.fn(),
    persist: vi.fn(),
    retryDelayMs: 500,
    maxRetries: 4,
  };
  return { state, undone, queued, document, context };
}

describe("retained stroke history", () => {
  it("tombstones deferred live ink on Undo, restores it on Redo, and keeps it deleted on a new edit", () => {
    const document = new StudioCrdtDocument();
    const livePages = [{ ...blank[0]!, elements: [eraser] }];
    publishStudioCrdtDrawGraphDiff(document, blank, livePages);
    const publish = (before: readonly PageState[], after: readonly PageState[]) => {
      publishStudioCrdtDrawGraphDiff(document, before, after, { registerNewDraws: false });
      return true;
    };
    expect(publishStudioRetainedStrokeHistory(blank, pending, "undo", publish)).toBe(true);
    expect(document.getStroke("eraser", true)?.deleted).toBe(true);
    expect(publishStudioRetainedStrokeHistory(blank, pending, "redo", publish)).toBe(true);
    expect(document.getStroke("eraser", true)?.deleted).toBe(false);
    expect(publishStudioRetainedStrokeHistory(blank, pending, "undo", publish)).toBe(true);
    const next = { ...eraser, id: "next", mode: "pen" as const, brush: "pen" as const };
    publishStudioCrdtDrawGraphDiff(document, blank, [{ ...blank[0]!, elements: [next] }]);
    expect(document.getStrokes().map(stroke => stroke.id)).toEqual(["next"]);
    expect(blank[0]!.elements).toEqual([]);
    expect(pending.strokes).toEqual([eraser]);
    document.destroy();
  });

  it("undoes a retained stroke that a peer already echoed into the current page", () => {
    const livePages = [{ ...blank[0]!, elements: [eraser] }];
    const publish = vi.fn(() => true);

    expect(publishStudioRetainedStrokeHistory(livePages, pending, "undo", publish)).toBe(true);
    expect(publish).toHaveBeenCalledExactlyOnceWith(
      [{ ...blank[0]!, elements: [eraser] }],
      blank,
    );

    publish.mockClear();
    expect(publishStudioRetainedStrokeHistory(livePages, pending, "redo", publish)).toBe(true);
    expect(publish).toHaveBeenCalledExactlyOnceWith(
      blank,
      [{ ...blank[0]!, elements: [eraser] }],
    );
  });

  it("preserves the pending batch when its page or publication is unavailable", () => {
    const publish = vi.fn(() => false);
    expect(publishStudioRetainedStrokeHistory([], pending, "undo", publish)).toBe(false);
    expect(publish).not.toHaveBeenCalled();
    expect(publishStudioRetainedStrokeHistory(blank, pending, "undo", publish)).toBe(false);
    expect(pending.strokes).toEqual([eraser]);
  });

  it("restores the original page's CRDT and queue after switching pages, even if canonical flush fails", () => {
    const { state, undone, queued, document, context } = retainedRedoFixture();
    state.activePageId = "other-page";
    const batch = undone.current!;
    expect(resumeStudioRetainedStrokeHistory(context)).toBe(true);
    expect(document.getStroke(eraser.id)).toMatchObject({ pageId: "page", deleted: false });
    expect(queued.current).toMatchObject({ pageId: "page", retryCount: 1 });
    expect(queued.current!.strokes).toBe(batch.strokes);
    expect(undone.current).toBeNull();
    expect(context.flushPending).toHaveBeenCalledTimes(1);
    expect(context.showOverlay).not.toHaveBeenCalled();
    expect(context.showEraser).not.toHaveBeenCalled();
    expect(context.onResumed).toHaveBeenCalledOnce();
    expect(context.persist).not.toHaveBeenCalled();
    vi.runAllTicks();
    expect(context.persist).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(500);
    expect(context.flushPending).toHaveBeenCalledTimes(2);
    expect(queued.current!.strokes).toBe(batch.strokes);
    expect(state.pages[1]!.elements).toEqual([]);
  });

  it("restores eraser and overlay presentation only on the owning active page, once", () => {
    const pencil: DrawEl = { ...eraser, id: "pencil", mode: "pen", brush: "pencil" };
    const { context, queued, document } = retainedRedoFixture([pencil, eraser]);
    expect(resumeStudioRetainedStrokeHistory(context)).toBe(true);
    expect(context.showEraser).toHaveBeenCalledExactlyOnceWith(eraser);
    expect(context.showOverlay).toHaveBeenCalledExactlyOnceWith([pencil.id, eraser.id]);
    expect(document.getStrokes().map(stroke => stroke.id)).toEqual([pencil.id, eraser.id]);
    expect(context.flushPending).not.toHaveBeenCalled();
    expect(queued.current?.pageId).toBe("page");
    expect(resumeStudioRetainedStrokeHistory(context)).toBe(false);
    expect(context.publish).toHaveBeenCalledOnce();
    expect(context.showEraser).toHaveBeenCalledOnce();
  });

  it("never resurrects ink when a pre-existing pending queue cannot flush", () => {
    const { undone, queued, document, context } = retainedRedoFixture();
    const batch = undone.current;
    const existing = { pageId: "other-page", strokes: [], retryCount: 2, timer: null };
    queued.current = existing;
    expect(resumeStudioRetainedStrokeHistory(context)).toBe(false);
    expect(context.flushPending).toHaveBeenCalledOnce();
    expect(context.publish).not.toHaveBeenCalled();
    expect(document.getStroke(eraser.id, true)?.deleted).toBe(true);
    expect(undone.current).toBe(batch);
    expect(queued.current).toBe(existing);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["queue", "history", "batch", "blocked"])(
    "revalidates %s after a successful preparation flush",
    (change) => {
      const { state, undone, queued, context } = retainedRedoFixture();
      const existing = { ...pending, retryCount: 1, timer: null };
      queued.current = existing;
      context.flushPending.mockImplementation(() => {
        queued.current = change === "queue" ? existing : null;
        if (change === "history") state.historyIndex += 1;
        if (change === "batch") undone.current = { ...undone.current! };
        if (change === "blocked") state.blocked = true;
        return true;
      });
      expect(resumeStudioRetainedStrokeHistory(context)).toBe(false);
      expect(context.publish).not.toHaveBeenCalled();
      expect(context.onResumed).not.toHaveBeenCalled();
    },
  );

  it("uses the current post-flush snapshot when publishing the resumed batch", () => {
    const { state, queued, context } = retainedRedoFixture();
    queued.current = { pageId: "other-page", strokes: [], retryCount: 0, timer: null };
    context.flushPending.mockImplementation(() => {
      queued.current = null;
      state.pages = state.pages.map(page => ({ ...page, bg: "#ffddaa" }));
      return true;
    });
    expect(resumeStudioRetainedStrokeHistory(context)).toBe(true);
    expect(context.publish.mock.calls[0]![0]).toBe(state.pages);
    expect(context.publish.mock.calls[0]![1][0]!.bg).toBe("#ffddaa");
  });

  it.each(["missing-page", "publication", "blocked", "history"])(
    "preserves Redo and avoids timers when %s prevents resurrection",
    (failure) => {
      const { state, undone, queued, document, context } = retainedRedoFixture();
      const batch = undone.current;
      if (failure === "missing-page") state.pages = [];
      if (failure === "publication") context.publish.mockReturnValue(false);
      if (failure === "blocked") state.blocked = true;
      if (failure === "history") state.historyIndex -= 1;
      expect(resumeStudioRetainedStrokeHistory(context)).toBe(false);
      expect(undone.current).toBe(batch);
      expect(queued.current).toBeNull();
      expect(document.getStroke(eraser.id, true)?.deleted).toBe(true);
      expect(context.onResumed).not.toHaveBeenCalled();
      expect(context.showOverlay).not.toHaveBeenCalled();
      expect(context.persist).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("invalidates a retained redo exactly once for a successful edit and cannot resurrect it later", () => {
    const { undone, document, context } = retainedRedoFixture();
    const discard = vi.fn();
    expect(discardStudioRetainedStrokeRedo(undone, discard)).toBe(true);
    expect(discard).toHaveBeenCalledExactlyOnceWith([eraser.id]);
    expect(discardStudioRetainedStrokeRedo(undone, discard)).toBe(false);
    expect(resumeStudioRetainedStrokeHistory(context)).toBe(false);
    expect(context.publish).not.toHaveBeenCalled();
    expect(document.getStroke(eraser.id, true)?.deleted).toBe(true);
  });

  it("retains the authoritative original-page payload after exhausting canonical commit retries", () => {
    const { undone, queued } = retainedRedoFixture();
    const batch = undone.current!;
    const flush = vi.fn(() => {
      restoreStudioRetainedStrokeCommitBatch(queued, queued.current!, retry);
      return false;
    });
    const retry = { flush, retryDelayMs: 500, maxRetries: 2 };
    restoreStudioRetainedStrokeCommitBatch(queued, batch, retry);
    expect(queued.current?.retryCount).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(flush).toHaveBeenCalledTimes(2);
    expect(queued.current).toMatchObject({ pageId: "page", retryCount: 3, timer: null });
    expect(queued.current!.strokes).toBe(batch.strokes);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(5000);
    expect(flush).toHaveBeenCalledTimes(2);
  });

  it("starts a fresh bounded retry on Redo after the original canonical retries were exhausted", () => {
    const { undone, queued, context } = retainedRedoFixture();
    undone.current!.retryCount = 99;
    context.flushPending.mockImplementation(() => { queued.current = null; return true; });
    expect(resumeStudioRetainedStrokeHistory(context)).toBe(true);
    expect(queued.current?.retryCount).toBe(1);
    vi.advanceTimersByTime(500);
    expect(context.flushPending).toHaveBeenCalledOnce();
    expect(queued.current).toBeNull();
  });
});

describe("realtime stroke history ranges", () => {
  it("coalesces adjacent deferred batches", () => {
    let ranges: readonly StudioRetainedStrokeRealtimeHistoryRange[] = [];
    ranges = appendStudioRetainedStrokeRealtimeHistoryRange(ranges, ["a", "b"], 2);
    ranges = appendStudioRetainedStrokeRealtimeHistoryRange(ranges, ["c"], 3);
    expect(ranges).toEqual([{
      strokeIds: ["a", "b", "c"],
      baseIndex: 0,
      finalIndex: 3,
    }]);
    expect(studioRetainedStrokeRealtimeIdsForUndo(ranges, 1)).toEqual(["a", "b", "c"]);
    expect(studioRetainedStrokeRealtimeIdsForRedo(ranges, 2, 3)).toEqual(["a", "b", "c"]);
  });

  it("cuts only the future side when a new branch starts after undo", () => {
    const ranges: readonly StudioRetainedStrokeRealtimeHistoryRange[] = [
      { strokeIds: ["a", "b", "c"], baseIndex: 0, finalIndex: 3 },
      { strokeIds: ["d", "e"], baseIndex: 4, finalIndex: 6 },
    ];
    expect(truncateStudioRetainedStrokeRealtimeHistoryRanges(ranges, 5)).toEqual([
      ranges[0],
      { strokeIds: ["d"], baseIndex: 4, finalIndex: 5 },
    ]);
    expect(truncateStudioRetainedStrokeRealtimeHistoryRanges(ranges, 3)).toEqual([ranges[0]]);
    expect(truncateStudioRetainedStrokeRealtimeHistoryRanges(ranges, 0)).toEqual([]);
  });

  it("keeps separate ranges across a non-stroke history step", () => {
    let ranges: readonly StudioRetainedStrokeRealtimeHistoryRange[] = [];
    ranges = appendStudioRetainedStrokeRealtimeHistoryRange(ranges, ["a"], 1);
    ranges = appendStudioRetainedStrokeRealtimeHistoryRange(ranges, ["b"], 3);
    expect(ranges).toEqual([
      { strokeIds: ["a"], baseIndex: 0, finalIndex: 1 },
      { strokeIds: ["b"], baseIndex: 2, finalIndex: 3 },
    ]);
    expect(studioRetainedStrokeRealtimeIdsForUndo(ranges, 2)).toEqual([]);
    expect(studioRetainedStrokeRealtimeIdsForUndo(ranges, 3)).toEqual(["b"]);
  });
});

describe("cross-page deferred stroke admission", () => {
  it("flushes the original page synchronously even while the new pointer is still finishing", () => {
    const { queued } = retainedRedoFixture();
    queued.current = { pageId: "page", strokes: [eraser], retryCount: 0, timer: null };
    const oldBatch = queued.current;
    const synchronous = { current: false };
    const committed: StudioRetainedStrokeQueuedBatch[] = [];
    const flush = vi.fn(() => {
      // Mirrors the host's drawingRef gate: without the scoped override this defers and returns true.
      if (!synchronous.current) return true;
      committed.push(queued.current!);
      queued.current = null;
      return true;
    });
    expect(prepareStudioPendingStrokeCommitPage(queued, "other-page", synchronous, flush)).toBe(true);
    expect(committed).toEqual([oldBatch]);
    expect(queued.current).toBeNull();
    expect(synchronous.current).toBe(false);
  });

  it.each([false, true])("retains the old batch when flushing returns %s without releasing it", (result) => {
    const { queued } = retainedRedoFixture();
    queued.current = { pageId: "page", strokes: [eraser], retryCount: 4, timer: null };
    const oldBatch = queued.current;
    const synchronous = { current: false };
    expect(prepareStudioPendingStrokeCommitPage(queued, "other-page", synchronous, () => result)).toBe(false);
    expect(queued.current).toBe(oldBatch);
    expect(synchronous.current).toBe(false);
  });

  it("accepts the current page batch installed by a completed flush without replacing its strokes", () => {
    const { queued } = retainedRedoFixture();
    queued.current = { pageId: "page", strokes: [eraser], retryCount: 0, timer: null };
    const incoming = { pageId: "other-page", strokes: [{ ...eraser, id: "newer" }], retryCount: 0, timer: null };
    expect(prepareStudioPendingStrokeCommitPage(queued, "other-page", { current: false }, () => {
      queued.current = incoming;
      return true;
    })).toBe(true);
    expect(queued.current).toBe(incoming);
  });

  it("does not flush a same-page or empty batch and restores an enclosing override on exceptions", () => {
    const { queued } = retainedRedoFixture();
    const synchronous = { current: true };
    const flush = vi.fn(() => { throw new Error("commit failed"); });
    expect(prepareStudioPendingStrokeCommitPage(queued, "page", synchronous, flush)).toBe(true);
    queued.current = { pageId: "page", strokes: [eraser], retryCount: 0, timer: null };
    expect(prepareStudioPendingStrokeCommitPage(queued, "page", synchronous, flush)).toBe(true);
    expect(flush).not.toHaveBeenCalled();
    expect(() => prepareStudioPendingStrokeCommitPage(queued, "other-page", synchronous, flush)).toThrow("commit failed");
    expect(synchronous.current).toBe(true);
  });
});
