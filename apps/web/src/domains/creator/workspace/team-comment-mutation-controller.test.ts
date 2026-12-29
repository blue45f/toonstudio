import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createStudioCommentPinReanchor,
  createStudioTeamCommentLiveRefreshRuntime,
} from "../project/page-comments-runtime";
import type { StudioCommentsDocument } from "../review/comments";
import type { StudioTeamCommentCapabilities } from "./team-comment-client";
import {
  executeStudioTeamCommentMutation,
  type StudioTeamCommentMutationFlight,
} from "./team-comment-mutation-controller";
import {
  StudioTeamCommentOperationScopeRegistry,
  type StudioTeamCommentOperationContext,
} from "./team-comment-operation-scope";

const resolveErrorMock = vi.fn<(cause: unknown) => Promise<string | null>>();
const getThreadMock = vi.fn();
const reanchorThreadMock = vi.fn();
const toLocalThreadMock = vi.fn();

vi.mock("../status-i18n/studio-producer-error-i18n-comments-loader", () => ({
  resolveStudioCommentClusterErrorFromCauseAsync: (cause: unknown) => resolveErrorMock(cause),
}));

vi.mock("../studio-page-lazy-ui", () => ({
  loadStudioTeamCommentClient: async () => ({
    getStudioTeamCommentThread: getThreadMock,
    reanchorStudioTeamCommentThread: reanchorThreadMock,
    studioTeamCommentThreadToLocalThread: toLocalThreadMock,
    createStudioTeamCommentMutationId: () => "mut-reanchor-1",
  }),
}));

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const ALL_CAPABILITIES: StudioTeamCommentCapabilities = {
  comment: true,
  resolve: true,
  internal: true,
  reanchor: true,
} as StudioTeamCommentCapabilities;

function createPointDocument(): StudioCommentsDocument {
  return {
    version: 1,
    threads: [
      {
        id: "thread-1",
        anchor: { type: "point", pageId: "page-1", x: 0.2, y: 0.3 },
        author: { id: "user-1", displayName: "작가" },
        body: "배치 조정",
        mentions: [],
        replies: [],
        resolved: false,
        createdAt: "2026-12-29T00:00:00.000Z",
        updatedAt: "2026-12-29T00:00:00.000Z",
      },
    ],
  };
}

describe("team-comment post-await scope continuity", () => {
  beforeEach(() => {
    resolveErrorMock.mockReset();
    getThreadMock.mockReset();
    reanchorThreadMock.mockReset();
    toLocalThreadMock.mockReset();
  });

  it("keeps matchesScope true after invalidate while scope stays active, unlike isCurrent", () => {
    const registry = new StudioTeamCommentOperationScopeRegistry();
    const ticket = registry.begin("work-1", 3);
    const sameScope: StudioTeamCommentOperationContext = {
      workId: "work-1",
      generation: 3,
      mounted: true,
    };

    expect(registry.isCurrent(ticket, sameScope)).toBe(true);
    expect(registry.matchesScope(ticket, sameScope)).toBe(true);

    expect(registry.invalidate(ticket)).toBe(true);
    expect(registry.isCurrent(ticket, sameScope)).toBe(false);
    expect(registry.matchesScope(ticket, sameScope)).toBe(true);
    expect(registry.matchesScope(ticket, { ...sameScope, mounted: false })).toBe(false);
    expect(registry.matchesScope(ticket, { ...sameScope, workId: "work-2" })).toBe(false);
    expect(registry.matchesScope(ticket, { ...sameScope, generation: 4 })).toBe(false);
  });

  it("surfaces pre-admission mutation errors and rethrows when scope remains active across await", async () => {
    const scope: { workId: string | null; generation: number; mounted: boolean } = {
      workId: "work-1",
      generation: 1,
      mounted: true,
    };
    const registry = new StudioTeamCommentOperationScopeRegistry();
    const flights = new Map<string, StudioTeamCommentMutationFlight>();
    const setSyncError = vi.fn<(message: string | null) => void>();
    const errorDeferred = createDeferred<string | null>();
    resolveErrorMock.mockReturnValue(errorDeferred.promise);

    const apiError = new Error("HTTP 403 Forbidden");
    const createThread = vi.fn().mockRejectedValue(apiError);

    const run = executeStudioTeamCommentMutation({
      plan: {
        kind: "create",
        mutationId: "mut-1",
        anchor: { type: "page", pageId: "page-1" },
        body: "새 댓글",
        mentions: [],
        visibility: "external",
        target: null,
      },
      readScope: () => ({ ...scope }),
      readCapabilities: () => ALL_CAPABILITIES,
      readDocument: () => ({ version: 1, threads: [] }),
      legacyThreadIds: new Set(),
      flights,
      operationRegistry: registry,
      activitySequence: new Map(),
      readSequence: new Map(),
      mergeMutationReceipt: () => ({ stale: false }),
      loadClient: async () => ({
        createStudioTeamCommentThread: createThread,
      }) as unknown as typeof import("./team-comment-client"),
      updateDocument: vi.fn(),
      updateUnreadThreadIds: vi.fn(),
      setSyncError,
    });

    await vi.waitFor(() => expect(resolveErrorMock).toHaveBeenCalledWith(apiError));
    expect(registry.activeCount).toBe(0);

    errorDeferred.resolve("권한이 없어 댓글을 저장할 수 없어요.");
    await expect(run).rejects.toThrow("권한이 없어 댓글을 저장할 수 없어요.");
    expect(setSyncError).toHaveBeenCalledWith("권한이 없어 댓글을 저장할 수 없어요.");
    expect(flights.size).toBe(0);
  });

  it.each([false, true])("suppresses stale mutation error reporting after work switch (admitted=%s)", async (admitted) => {
    const scope: { workId: string | null; generation: number; mounted: boolean } = {
      workId: "work-1",
      generation: 1,
      mounted: true,
    };
    const registry = new StudioTeamCommentOperationScopeRegistry();
    const flights = new Map<string, StudioTeamCommentMutationFlight>();
    const setSyncError = vi.fn<(message: string | null) => void>();
    const errorDeferred = createDeferred<string | null>();
    resolveErrorMock.mockReturnValue(errorDeferred.promise);

    const run = executeStudioTeamCommentMutation({
      plan: {
        kind: "create",
        mutationId: "mut-2",
        anchor: { type: "page", pageId: "page-1" },
        body: "전환 테스트",
        mentions: [],
        visibility: "external",
        target: null,
      },
      readScope: () => ({ ...scope }),
      readCapabilities: () => ALL_CAPABILITIES,
      readDocument: () => ({ version: 1, threads: [] }),
      legacyThreadIds: new Set(),
      flights,
      operationRegistry: registry,
      activitySequence: new Map(),
      readSequence: new Map(),
      mergeMutationReceipt: () => ({ stale: false }),
      loadClient: async () => ({
        createStudioTeamCommentThread: admitted
          ? vi.fn().mockResolvedValue({ id: "thread-1", latestActivitySequence: "5" })
          : vi.fn().mockRejectedValue(new Error("HTTP 500")),
        studioTeamCommentThreadToLocalThread: vi.fn(() => null),
      }) as unknown as typeof import("./team-comment-client"),
      updateDocument: vi.fn(),
      updateUnreadThreadIds: vi.fn(),
      setSyncError,
    });

    await vi.waitFor(() => expect(resolveErrorMock).toHaveBeenCalledTimes(1));
    scope.workId = "work-2";
    errorDeferred.resolve("서버 오류");

    await expect(run).resolves.toBe(false);
    expect(setSyncError).not.toHaveBeenCalled();
    expect(flights.size).toBe(0);
  });

  it("reports live refresh pre-admission errors and clears target when scope stays active", async () => {
    const scopeRef = { current: "work-1" as string | null };
    const generationRef = { current: 1 };
    const mountedRef = { current: true };
    const targets = new Map<string, bigint>();
    const flights = new Map<string, Promise<void>>();
    const setSyncError = vi.fn();
    const errorDeferred = createDeferred<string | null>();
    resolveErrorMock.mockReturnValue(errorDeferred.promise);
    getThreadMock.mockRejectedValue(new Error("HTTP 500"));

    const { queueStudioTeamCommentLiveRefresh } = createStudioTeamCommentLiveRefreshRuntime({
      currentStudioTeamCommentOperationContext: () => ({
        workId: scopeRef.current,
        generation: generationRef.current,
        mounted: mountedRef.current,
      }),
      editorMountedRef: mountedRef,
      setStudioCommentSyncError: setSyncError,
      setStudioTeamCommentsState: vi.fn(),
      setStudioTeamUnreadCommentIds: vi.fn(),
      studioTeamCommentActivitySequenceRef: { current: new Map() },
      studioTeamCommentLiveRefreshFlightRef: { current: flights },
      studioTeamCommentLiveTargetSequenceRef: { current: targets },
      studioTeamCommentOperationScopeRegistryRef: {
        current: new StudioTeamCommentOperationScopeRegistry(),
      },
      studioTeamCommentReadSequenceRef: { current: new Map() },
      studioTeamCommentRefreshSessionRef: { current: null },
      studioTeamCommentsLoadGenerationRef: generationRef,
      studioTeamCommentsScopeRef: scopeRef,
    });

    queueStudioTeamCommentLiveRefresh({
      version: 1,
      workId: "work-1",
      threadId: "thread-1",
      activitySequence: "5",
      kind: "replied",
    });

    await vi.waitFor(() => expect(resolveErrorMock).toHaveBeenCalledTimes(1));
    errorDeferred.resolve("변경된 팀 댓글을 불러오지 못했어요.");
    await vi.waitFor(() => expect(setSyncError).toHaveBeenCalledWith("변경된 팀 댓글을 불러오지 못했어요."));
    expect(targets.has("thread-1")).toBe(false);
    expect(flights.size).toBe(0);
  });

  it.each([false, true])("suppresses stale live refresh errors and retains the target after unmount (admitted=%s)", async (admitted) => {
    const scopeRef = { current: "work-1" as string | null };
    const generationRef = { current: 1 };
    const mountedRef = { current: true };
    const targets = new Map<string, bigint>();
    const flights = new Map<string, Promise<void>>();
    const setSyncError = vi.fn();
    const errorDeferred = createDeferred<string | null>();
    resolveErrorMock.mockReturnValue(errorDeferred.promise);
    if (admitted) {
      getThreadMock.mockResolvedValue({ id: "thread-1", latestActivitySequence: "5", unread: false });
      toLocalThreadMock.mockReturnValue(null);
    } else {
      getThreadMock.mockRejectedValue(new Error("Network failure"));
    }

    const { queueStudioTeamCommentLiveRefresh } = createStudioTeamCommentLiveRefreshRuntime({
      currentStudioTeamCommentOperationContext: () => ({
        workId: scopeRef.current,
        generation: generationRef.current,
        mounted: mountedRef.current,
      }),
      editorMountedRef: mountedRef,
      setStudioCommentSyncError: setSyncError,
      setStudioTeamCommentsState: vi.fn(),
      setStudioTeamUnreadCommentIds: vi.fn(),
      studioTeamCommentActivitySequenceRef: { current: new Map() },
      studioTeamCommentLiveRefreshFlightRef: { current: flights },
      studioTeamCommentLiveTargetSequenceRef: { current: targets },
      studioTeamCommentOperationScopeRegistryRef: {
        current: new StudioTeamCommentOperationScopeRegistry(),
      },
      studioTeamCommentReadSequenceRef: { current: new Map() },
      studioTeamCommentRefreshSessionRef: { current: null },
      studioTeamCommentsLoadGenerationRef: generationRef,
      studioTeamCommentsScopeRef: scopeRef,
    });

    queueStudioTeamCommentLiveRefresh({
      version: 1,
      workId: "work-1",
      threadId: "thread-1",
      activitySequence: "5",
      kind: "replied",
    });

    await vi.waitFor(() => expect(resolveErrorMock).toHaveBeenCalledTimes(1));
    mountedRef.current = false;
    errorDeferred.resolve("지연 오류");
    await vi.waitFor(() => expect(flights.size).toBe(0));
    expect(setSyncError).not.toHaveBeenCalled();
    expect(targets.get("thread-1")).toBe(BigInt(5));
  });

  it.each([false, true])("reports active reanchor errors and suppresses stale errors after generation change (admitted=%s)", async (admitted) => {
    const scopeRef = { current: "work-1" as string | null };
    const generationRef = { current: 1 };
    const mountedRef = { current: true };
    let doc = createPointDocument();
    const docRef = { current: doc };
    const setTeamCommentsState = vi.fn((update: StudioCommentsDocument | ((current: StudioCommentsDocument) => StudioCommentsDocument)) => {
      doc = typeof update === "function" ? update(doc) : update;
      docRef.current = doc;
    });
    const setNotice = vi.fn();
    const setSyncError = vi.fn();

    const reanchor = createStudioCommentPinReanchor({
      announceDrawingShortcut: vi.fn(),
      collaborationDocumentLocked: false,
      currentStudioTeamCommentOperationContext: () => ({
        workId: scopeRef.current,
        generation: generationRef.current,
        mounted: mountedRef.current,
      }),
      editorMountedRef: mountedRef,
      refreshStudioTeamComments: vi.fn(),
      setStudioCommentInteractionNotice: setNotice,
      setStudioCommentSyncError: setSyncError,
      setStudioComments: () => true,
      setStudioTeamCommentsState: setTeamCommentsState,
      setStudioTeamUnreadCommentIds: vi.fn(),
      studioAuthUserId: "user-1",
      studioCommentViewDocumentRef: docRef,
      studioLegacyCommentThreadIdSet: new Set(),
      studioTeamCommentActivitySequenceRef: { current: new Map([["thread-1", BigInt(2)]]) },
      studioTeamCommentCapabilities: ALL_CAPABILITIES,
      studioTeamCommentOperationScopeRegistryRef: {
        current: new StudioTeamCommentOperationScopeRegistry(),
      },
      studioTeamCommentReadSequenceRef: { current: new Map() },
      studioTeamCommentReanchorFlightRef: { current: new Map() },
      studioTeamCommentReanchorQueueRef: { current: new Map() },
      studioTeamCommentsLoadGenerationRef: generationRef,
      studioTeamCommentsScopeRef: scopeRef,
      studioTeamCommentsWorkId: "work-1",
    });

    const firstDeferred = createDeferred<string | null>();
    resolveErrorMock.mockReturnValueOnce(firstDeferred.promise);
    reanchorThreadMock.mockRejectedValueOnce(new Error("HTTP 500"));

    const firstRun = reanchor({
      pinKey: "pin-1",
      threadId: "thread-1",
      anchor: { type: "point", pageId: "page-1", x: 0.7, y: 0.8 },
      source: "pointer",
    });
    await vi.waitFor(() => expect(resolveErrorMock).toHaveBeenCalledTimes(1));
    firstDeferred.resolve("핀 위치를 저장할 수 없어요.");

    await expect(firstRun).rejects.toThrow("핀 위치를 저장할 수 없어요.");
    expect(doc.threads[0]?.anchor).toEqual({ type: "point", pageId: "page-1", x: 0.2, y: 0.3 });
    expect(setNotice).toHaveBeenLastCalledWith("핀 위치를 저장할 수 없어요.");
    expect(setSyncError).toHaveBeenLastCalledWith("핀 위치를 저장할 수 없어요.");

    setNotice.mockClear();
    setSyncError.mockClear();
    const secondDeferred = createDeferred<string | null>();
    resolveErrorMock.mockReturnValueOnce(secondDeferred.promise);
    if (admitted) {
      reanchorThreadMock.mockResolvedValueOnce({ latestActivitySequence: "invalid" });
    } else {
      reanchorThreadMock.mockRejectedValueOnce(new Error("HTTP 500"));
    }

    const secondRun = reanchor({
      pinKey: "pin-1",
      threadId: "thread-1",
      anchor: { type: "point", pageId: "page-1", x: 0.6, y: 0.6 },
      source: "keyboard",
    });
    await vi.waitFor(() => expect(resolveErrorMock).toHaveBeenCalledTimes(2));
    generationRef.current = 2;
    secondDeferred.resolve("만료된 오류");

    await expect(secondRun).resolves.toBe(false);
    expect(setNotice).not.toHaveBeenCalledWith("만료된 오류");
    expect(setSyncError).not.toHaveBeenCalledWith("만료된 오류");
  });
});
