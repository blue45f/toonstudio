// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStoryWorkspaceDocument, storyWorkspaceStorageKey } from "../story-workspace-document";
import { STORY_WORKSPACE_NAMESPACE } from "../story-workspace-storage";
import { createStoryWorkspaceController, useStoryWorkspace, type StoryWorkspaceState } from "../useStoryWorkspace";

const sqlite = vi.hoisted(() => ({ rows: new Map<string, string>(), read: vi.fn(), cas: vi.fn(), open: vi.fn(), retry: vi.fn() }));
vi.mock("../../studio-local-database-runtime", () => ({ acquireStudioLocalDatabase: sqlite.open, retryFailedStudioLocalDatabaseOpen: sqlite.retry }));
const address = (namespace: string, key: string) => namespace + "\u0000" + key;
function compareAndSet(namespace: string, key: string, expected: string | null, next: string | null): boolean {
  const name = address(namespace, key);
  if ((sqlite.rows.get(name) ?? null) !== expected) return false;
  if (next === null) sqlite.rows.delete(name); else sqlite.rows.set(name, next);
  return true;
}
function raw(text: string, revision = 1): string {
  return JSON.stringify({ version: 1, revision, document: createStoryWorkspaceDocument(text) });
}
function key(scope: string): string {
  const result = storyWorkspaceStorageKey(scope);
  if (!result) throw new Error("테스트 저장 범위 없음");
  return result;
}
function seed(scope: string, value: string) { sqlite.rows.set(address(STORY_WORKSPACE_NAMESPACE, key(scope)), value); }
function stored(scope: string) { return sqlite.rows.get(address(STORY_WORKSPACE_NAMESPACE, key(scope))); }
function deferred<T>() {
  let finish: ((value: T) => void) | undefined;
  const promise = new Promise<T>(resolve => { finish = resolve; });
  return { promise, resolve(value: T) { if (!finish) throw new Error("대기 요청 없음"); finish(value); } };
}
function controller(scope: string, isCurrent = () => true, restored?: StoryWorkspaceState) {
  const instance = createStoryWorkspaceController({ workspaceId: scope, initialText: "초기 원고", isCurrent, restored });
  instance.activate();
  return instance;
}

beforeEach(() => {
  sqlite.rows.clear();
  sqlite.read.mockReset().mockImplementation(async (namespace: string, key: string) => sqlite.rows.get(address(namespace, key)) ?? null);
  sqlite.cas.mockReset().mockImplementation(async (namespace: string, key: string, expected: string | null, next: string | null) => compareAndSet(namespace, key, expected, next));
  sqlite.open.mockReset().mockResolvedValue({ kvGet: sqlite.read, kvCompareAndSet: sqlite.cas });
  sqlite.retry.mockReset().mockResolvedValue(false);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("스토리 비동기 저장과 문서 수명", () => {
  it("읽은 문서의 revision을 사용하고 확인된 저장만 dirty를 해제한다", async () => {
    seed("normal", raw("이전 원고", 4));
    const session = controller("normal");
    await session.load();
    expect(session.getSnapshot()).toMatchObject({ document: { canvasText: "이전 원고" }, dirty: false, loading: false });
    session.update({ canvasText: "수정 원고", title: "새 제목" });
    expect(await session.saveNow()).toBe(true);
    expect(session.getSnapshot()).toMatchObject({ dirty: false, saving: false, persisted: { revision: 5 } });
    expect(JSON.parse(stored("normal") ?? "{}").document.title).toBe("새 제목");
    session.dispose();
  });

  it("저장 중 뒤따른 입력은 다음 버전으로 기록하고 첫 응답이 새 입력을 확정하지 않는다", async () => {
    const ack = deferred<boolean>();
    const session = controller("editing");
    await session.load();
    sqlite.cas.mockImplementationOnce(async (namespace: string, key: string, expected: string | null, next: string | null) => {
      compareAndSet(namespace, key, expected, next);
      return ack.promise;
    });
    session.update({ canvasText: "먼저 보낸 입력" });
    const saving = session.saveNow();
    await vi.waitFor(() => expect(sqlite.cas).toHaveBeenCalledTimes(1));
    session.update({ canvasText: "저장 중 추가한 입력" });
    expect(session.getSnapshot().dirty).toBe(true);
    ack.resolve(true);
    expect(await saving).toBe(true);
    expect(sqlite.cas).toHaveBeenCalledTimes(2);
    expect(JSON.parse(stored("editing") ?? "{}")).toMatchObject({ revision: 2, document: { canvasText: "저장 중 추가한 입력" } });
    expect(session.getSnapshot().dirty).toBe(false);
    session.dispose();
  });

  it("저장 원본을 읽는 동안 편집했다면 두 원고를 보존하고 자동 덮어쓰기를 막는다", async () => {
    const read = deferred<string | null>();
    const original = raw("불러오는 저장 원본");
    sqlite.read.mockReturnValueOnce(read.promise);
    const session = controller("load-edit");
    const loading = session.load();
    session.update({ canvasText: "읽기 중 작성한 원고" });
    read.resolve(original);
    expect(await loading).toBe(false);
    expect(session.getSnapshot()).toMatchObject({ dirty: true, blocked: true, code: "conflict", recoveryRaw: original,
      document: { canvasText: "읽기 중 작성한 원고" } });
    expect(await session.saveNow()).toBe(false);
    expect(sqlite.cas).not.toHaveBeenCalled();
    session.dispose();
  });

  it("문서 전환 뒤 끝난 이전 읽기는 새 문서나 이전 세션 상태를 바꾸지 않는다", async () => {
    const oldRead = deferred<string | null>();
    sqlite.read.mockReturnValueOnce(oldRead.promise);
    const old = controller("read-old");
    const loading = old.load();
    await vi.waitFor(() => expect(sqlite.read).toHaveBeenCalledTimes(1));
    old.dispose();
    const next = controller("read-new");
    await next.load();
    next.update({ canvasText: "현재 문서 입력" });
    oldRead.resolve(raw("이전 계정의 원고"));
    expect(await loading).toBe(false);
    expect(next.getSnapshot()).toMatchObject({ document: { canvasText: "현재 문서 입력" }, dirty: true });
    expect(old.getSnapshot().document.canvasText).toBe("초기 원고");
    next.dispose();
  });

  it("첫 읽기가 끝나기 전에 편집 없이 닫았다 다시 열어도 placeholder를 충돌 원고로 취급하지 않는다", async () => {
    const firstRead = deferred<string | null>();
    const original = raw("이미 보관된 실제 원고", 7);
    seed("untouched-reopen", original);
    sqlite.read.mockReturnValueOnce(firstRead.promise);
    const old = controller("untouched-reopen");
    const loading = old.load();
    await vi.waitFor(() => expect(sqlite.read).toHaveBeenCalledTimes(1));
    expect(old.getSnapshot()).toMatchObject({ loading: true, dirty: true, hasLocalEdits: false });
    old.dispose();
    const reopened = controller("untouched-reopen", () => true, old.getSnapshot());
    expect(await reopened.load()).toBe(true);
    expect(reopened.getSnapshot()).toMatchObject({ dirty: false, blocked: false, hasLocalEdits: false,
      document: { canvasText: "이미 보관된 실제 원고" }, persisted: { revision: 7 } });
    firstRead.resolve(original);
    expect(await loading).toBe(false);
    expect(reopened.getSnapshot().document.canvasText).toBe("이미 보관된 실제 원고");
    expect(stored("untouched-reopen")).toBe(original);
    expect(sqlite.cas).not.toHaveBeenCalled();
    reopened.dispose();
  });

  it("unmount 뒤 도착한 저장 응답은 현재 scope를 saved로 바꾸거나 추가 저장을 시작하지 않는다", async () => {
    const ack = deferred<boolean>();
    const old = controller("save-old");
    await old.load();
    old.update({ canvasText: "이전 문서 입력" });
    sqlite.cas.mockImplementationOnce(async (namespace: string, key: string, expected: string | null, next: string | null) => {
      compareAndSet(namespace, key, expected, next); return ack.promise;
    });
    const saving = old.saveNow();
    await vi.waitFor(() => expect(sqlite.cas).toHaveBeenCalledTimes(1));
    old.dispose();
    const next = controller("save-new");
    await next.load();
    next.update({ canvasText: "새 scope의 미저장 원고" });
    const reads = sqlite.read.mock.calls.length;
    ack.resolve(true);
    expect(await saving).toBe(false);
    expect(next.getSnapshot()).toMatchObject({ dirty: true, saving: false, document: { canvasText: "새 scope의 미저장 원고" } });
    expect(old.getSnapshot().dirty).toBe(true);
    expect(sqlite.cas).toHaveBeenCalledTimes(1);
    expect(sqlite.read).toHaveBeenCalledTimes(reads);
    next.dispose();
  });

  it("동일 문서라도 인증 세대가 바뀌면 이전 저장 결과와 추가 편집을 받지 않는다", async () => {
    const ack = deferred<boolean>();
    let allowed = true;
    const session = controller("auth", () => allowed);
    await session.load();
    session.update({ canvasText: "이전 인증의 원고" });
    sqlite.cas.mockImplementationOnce(async (namespace: string, key: string, expected: string | null, next: string | null) => {
      compareAndSet(namespace, key, expected, next); return ack.promise;
    });
    const saving = session.saveNow();
    await vi.waitFor(() => expect(sqlite.cas).toHaveBeenCalledTimes(1));
    allowed = false;
    session.update({ canvasText: "다른 인증에서 온 변경" });
    ack.resolve(true);
    expect(await saving).toBe(false);
    expect(session.getSnapshot()).toMatchObject({ dirty: true, document: { canvasText: "이전 인증의 원고" } });
    session.dispose();
  });

  it("ack와 readback이 모두 유실된 저장은 다시 읽어 확인하며 같은 입력을 재전송하지 않는다", async () => {
    const session = controller("uncertain");
    await session.load();
    session.update({ canvasText: "확인할 원고" });
    sqlite.cas.mockImplementationOnce(async (namespace: string, key: string, expected: string | null, next: string | null) => {
      compareAndSet(namespace, key, expected, next); throw new Error("ack 유실");
    });
    sqlite.read.mockRejectedValueOnce(new Error("readback 유실"));
    expect(await session.saveNow()).toBe(false);
    expect(session.getSnapshot()).toMatchObject({ dirty: true, blocked: true, code: "unverified", attempted: { revision: 1 } });
    expect(await session.retryStorage()).toBe(true);
    expect(session.getSnapshot()).toMatchObject({ dirty: false, blocked: false, persisted: { revision: 1 } });
    expect(sqlite.cas).toHaveBeenCalledTimes(1);
    session.dispose();
  });

  it("충돌을 복구·재시도로 강제 덮지 않으며 명시적 다시 열기만 최신 원고를 선택한다", async () => {
    const first = raw("이전 원고");
    seed("conflict", first);
    const session = controller("conflict");
    await session.load();
    session.update({ canvasText: "현재 편집" });
    const other = raw("다른 탭의 최신 원고", 2);
    seed("conflict", other);
    expect(await session.saveNow()).toBe(false);
    expect(await session.retryStorage()).toBe(false);
    expect(await session.repairStorage()).toBe(false);
    expect(stored("conflict")).toBe(other);
    expect(session.getSnapshot()).toMatchObject({ dirty: true, code: "conflict", recoveryRaw: other, document: { canvasText: "현재 편집" } });
    expect(sqlite.cas).toHaveBeenCalledTimes(1);
    expect(await session.reloadStoredDocument()).toBe(true);
    expect(session.getSnapshot()).toMatchObject({ dirty: false, document: { canvasText: "다른 탭의 최신 원고" } });
    session.dispose();
  });

  it("캐시된 개방 실패는 자동으로 반복 해제하지 않고 명시적 재시도에서만 새 개방 세대를 사용한다", async () => {
    const rejectedOpening = Promise.reject(new Error("저장소 개방 실패"));
    void rejectedOpening.catch(() => undefined);
    let opening: Promise<{ kvGet: typeof sqlite.read; kvCompareAndSet: typeof sqlite.cas }> = rejectedOpening;
    sqlite.open.mockImplementation(() => opening);
    sqlite.retry.mockImplementation(async () => {
      opening = Promise.resolve({ kvGet: sqlite.read, kvCompareAndSet: sqlite.cas });
      return true;
    });
    const session = controller("unavailable");
    expect(await session.load()).toBe(false);
    expect(await session.load()).toBe(false);
    expect(opening).toBe(rejectedOpening);
    expect(sqlite.retry).not.toHaveBeenCalled();
    session.update({ canvasText: "실패 중에도 보존할 원고" });
    expect(await session.retryStorage()).toBe(true);
    expect(opening).not.toBe(rejectedOpening);
    expect(sqlite.retry).toHaveBeenCalledTimes(1);
    expect(JSON.parse(stored("unavailable") ?? "{}").document.canvasText).toBe("실패 중에도 보존할 원고");
    session.dispose();
  });

  it("실패 세대를 해제하는 동안 인증이 바뀌면 새 저장소를 열거나 원고를 쓰지 않는다", async () => {
    let allowed = true;
    sqlite.open.mockRejectedValue(new Error("개방 실패"));
    const session = controller("retry-auth", () => allowed);
    await session.load();
    sqlite.retry.mockImplementationOnce(async () => { allowed = false; return true; });
    expect(await session.retryStorage()).toBe(false);
    expect(sqlite.open).toHaveBeenCalledTimes(1);
    expect(sqlite.cas).not.toHaveBeenCalled();
    session.dispose();
  });

  it("화면 종료 직전 기록된 동일 원고를 다시 읽으면 불필요한 충돌이나 재전송 없이 확인한다", async () => {
    const ack = deferred<boolean>();
    const old = controller("late-ack-reopen");
    await old.load();
    old.update({ canvasText: "실제로 기록된 원고" });
    sqlite.cas.mockImplementationOnce(async (namespace: string, key: string, expected: string | null, next: string | null) => {
      compareAndSet(namespace, key, expected, next); return ack.promise;
    });
    const saving = old.saveNow();
    await vi.waitFor(() => expect(sqlite.cas).toHaveBeenCalledTimes(1));
    old.dispose();
    const reopened = controller("late-ack-reopen", () => true, old.getSnapshot());
    expect(await reopened.load()).toBe(true);
    expect(reopened.getSnapshot()).toMatchObject({ dirty: false, blocked: false, persisted: { revision: 1 } });
    ack.resolve(true);
    expect(await saving).toBe(false);
    expect(sqlite.cas).toHaveBeenCalledTimes(1);
    reopened.dispose();
  });

  it("손상 원본이 다른 탭에서 삭제된 뒤 재진입해도 미저장 편집을 자동으로 다시 쓰지 않는다", async () => {
    seed("corrupt-deleted", "{손상 원본");
    const old = controller("corrupt-deleted");
    await old.load();
    old.update({ canvasText: "보관해야 할 현재 편집" });
    old.dispose();
    sqlite.rows.delete(address(STORY_WORKSPACE_NAMESPACE, key("corrupt-deleted")));
    const reopened = controller("corrupt-deleted", () => true, old.getSnapshot());
    expect(await reopened.load()).toBe(false);
    expect(reopened.getSnapshot()).toMatchObject({ dirty: true, code: "conflict", document: { canvasText: "보관해야 할 현재 편집" } });
    expect(await reopened.saveNow()).toBe(false);
    expect(sqlite.cas).not.toHaveBeenCalled();
    reopened.dispose();
  });

  it("종료 시 미저장 초안과 경고를 남기고 같은 scope를 다시 열어 확인 저장할 수 있다", async () => {
    const first = renderHook(() => useStoryWorkspace("guard-and-resume", "시작"));
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    act(() => { first.result.current.update({ canvasText: "닫기 직전 미저장 원고" }); });
    first.unmount();
    const warning = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(warning);
    expect(warning.defaultPrevented).toBe(true);
    expect(sqlite.cas).not.toHaveBeenCalled();
    const reopened = renderHook(() => useStoryWorkspace("guard-and-resume", "외부 새 대본"));
    await waitFor(() => expect(reopened.result.current.loading).toBe(false));
    expect(reopened.result.current.document.canvasText).toBe("닫기 직전 미저장 원고");
    expect(reopened.result.current.dirty).toBe(true);
    await act(async () => { expect(await reopened.result.current.saveNow()).toBe(true); });
    const confirmed = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(confirmed);
    expect(confirmed.defaultPrevented).toBe(false);
  });
});
