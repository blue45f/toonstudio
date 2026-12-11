// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MotionProductionRuntimeProvider } from "./motion-production-runtime";
import { useMotionProductionRuntime } from "./motion-production-context";
import type { MotionWorkflowJobReference } from "./motion-workflow-execution";

const auth = vi.hoisted(() => ({ owner: "owner", revision: 0, listeners: new Set<() => void>() }));
const store = vi.hoisted(() => ({ listWorkflowReferences: vi.fn(), list: vi.fn(), bindWorkflowReference: vi.fn() }));
const manager = vi.hoisted(() => ({ create: vi.fn(), initialize: vi.fn(), dispose: vi.fn() }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => auth.owner, getAuthSessionRevision: () => auth.revision, listeners: auth.listeners }));
vi.mock("./motion-production-store", () => ({ motionProductionRepository: store }));
vi.mock("./motion-production-manager", () => {
  const snapshot = { ready: true, busy: false, jobs: [], error: "" };
  return { createMotionProductionManager: (options: unknown) => { manager.create(options); return { getSnapshot: () => snapshot, subscribe: () => () => undefined,
    initialize: manager.initialize, dispose: manager.dispose }; } };
});
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (cause: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function ref(nodeId: string): MotionWorkflowJobReference {
  return { workflowId: "flow", nodeId, definitionFingerprint: "a".repeat(64), inputJobs: [], jobId: crypto.randomUUID(), jobFingerprint: "b".repeat(64) };
}
const wrapper = ({ children }: { children: ReactNode }) => <MotionProductionRuntimeProvider ownerId="owner" projectId="project">{children}</MotionProductionRuntimeProvider>;
beforeEach(() => {
  auth.owner = "owner"; auth.revision = 0; auth.listeners.clear();
  vi.clearAllMocks(); store.listWorkflowReferences.mockReset().mockResolvedValue([]); store.list.mockReset().mockResolvedValue([]);
  store.bindWorkflowReference.mockReset().mockResolvedValue(undefined); manager.initialize.mockReset().mockResolvedValue(undefined);
});

describe("제작 탭이 공유하는 실행 범위", () => {
  it("하나의 연결에 실행기 하나만 만들고 키를 브라우저 저장값에 넣지 않는다", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const { result, rerender, unmount } = renderHook(() => useMotionProductionRuntime(), { wrapper });
    expect(manager.create).not.toHaveBeenCalled();
    act(() => result.current.setApiKey("fixture-key-a"));
    await waitFor(() => expect(result.current.referencesReady).toBe(true));
    rerender(); expect(manager.create).toHaveBeenCalledTimes(1); expect(setItem).not.toHaveBeenCalled();
    unmount(); expect(manager.dispose).toHaveBeenCalledTimes(1); setItem.mockRestore();
  });
  it("API 키 A→B→A 뒤 옛 A 조회는 새 A의 실행 참조를 덮어쓰지 않는다", async () => {
    const delayed = deferred<MotionWorkflowJobReference[]>(); const latest = ref("latest");
    store.listWorkflowReferences.mockReturnValueOnce(delayed.promise).mockResolvedValueOnce([]).mockResolvedValueOnce([latest]);
    const { result } = renderHook(() => useMotionProductionRuntime(), { wrapper });
    act(() => result.current.setApiKey("fixture-key-a")); await waitFor(() => expect(store.listWorkflowReferences).toHaveBeenCalledTimes(1));
    const oldCurrent = result.current.current;
    act(() => result.current.setApiKey("fixture-key-b")); await waitFor(() => expect(store.listWorkflowReferences).toHaveBeenCalledTimes(2));
    act(() => result.current.setApiKey("fixture-key-a")); await waitFor(() => expect(result.current.references).toEqual([latest]));
    await act(async () => { delayed.resolve([ref("stale")]); await delayed.promise; });
    expect(oldCurrent()).toBe(false); expect(result.current.references).toEqual([latest]);
  });
  it("계정 A→B→A는 인증 세대로 구분하고 이전 저장·조회 응답을 채택하지 않는다", async () => {
    const delayed = deferred<MotionWorkflowJobReference[]>(); const latest = ref("latest");
    store.listWorkflowReferences.mockReturnValueOnce(delayed.promise).mockResolvedValueOnce([latest]);
    const { result } = renderHook(() => useMotionProductionRuntime(), { wrapper });
    act(() => result.current.setApiKey("fixture-key-a")); await waitFor(() => expect(store.listWorkflowReferences).toHaveBeenCalledTimes(1));
    const oldRuntime = result.current;
    act(() => { auth.owner = "other"; auth.revision += 1; auth.listeners.forEach((listener) => listener()); });
    expect(result.current.apiKey).toBe("");
    act(() => { auth.owner = "owner"; auth.revision += 1; auth.listeners.forEach((listener) => listener()); });
    act(() => result.current.setApiKey("fixture-key-a")); await waitFor(() => expect(result.current.references).toEqual([latest]));
    await act(async () => { delayed.resolve([ref("stale")]); await delayed.promise; });
    expect(oldRuntime.current()).toBe(false); expect(result.current.references).toEqual([latest]);
    await expect(oldRuntime.bindWorkflowReference(ref("blocked"))).rejects.toMatchObject({ name: "AbortError" });
    expect(store.bindWorkflowReference).not.toHaveBeenCalled();
  });
  it.each(["resolve", "reject"] as const)("같은 연결의 이전 조회가 늦게 %s해도 새 바인딩의 참조·오류 상태를 덮지 않는다", async (completion) => {
    const previous = ref("previous"); const latest = ref("latest");
    store.listWorkflowReferences.mockResolvedValue([previous]);
    const { result } = renderHook(() => useMotionProductionRuntime(), { wrapper });
    act(() => result.current.setApiKey("fixture-key-a"));
    await waitFor(() => expect(result.current.references).toEqual([previous]));
    const delayedJobs = deferred<[]>(); store.list.mockReturnValueOnce(delayedJobs.promise);
    const olderRefresh = result.current.refresh();
    await waitFor(() => expect(store.list).toHaveBeenCalledTimes(2));
    store.listWorkflowReferences.mockResolvedValue([previous, latest]);
    await act(async () => result.current.bindWorkflowReference(latest));
    expect(result.current.references).toEqual([previous, latest]);
    await act(async () => {
      if (completion === "resolve") delayedJobs.resolve([]); else delayedJobs.reject(new Error("earlier read failed"));
      await olderRefresh;
    });
    expect(result.current.references).toEqual([previous, latest]);
    expect(result.current.referencesReady).toBe(true);
    expect(result.current.referencesError).toBe("");
  });
  it("참조 인덱스 읽기 실패를 빈 정상 기록으로 표시하지 않고 재조회로 복구한다", async () => {
    store.listWorkflowReferences.mockRejectedValueOnce(new Error("corrupt index"));
    const { result } = renderHook(() => useMotionProductionRuntime(), { wrapper });
    act(() => result.current.setApiKey("fixture-key-a"));
    await waitFor(() => expect(result.current.referencesError).toContain("보존"));
    expect(result.current.referencesReady).toBe(false);
    await act(async () => result.current.refresh());
    expect(result.current.referencesReady).toBe(true); expect(result.current.referencesError).toBe("");
  });
  it("화면이 닫힌 뒤 지연 조회는 현재 범위가 될 수 없다", async () => {
    const delayed = deferred<MotionWorkflowJobReference[]>(); store.listWorkflowReferences.mockReturnValueOnce(delayed.promise);
    const { result, unmount } = renderHook(() => useMotionProductionRuntime(), { wrapper });
    act(() => result.current.setApiKey("fixture-key-a")); await waitFor(() => expect(store.listWorkflowReferences).toHaveBeenCalledTimes(1));
    const previous = result.current; unmount();
    delayed.resolve([ref("stale")]); await delayed.promise;
    expect(previous.current()).toBe(false);
  });
});
