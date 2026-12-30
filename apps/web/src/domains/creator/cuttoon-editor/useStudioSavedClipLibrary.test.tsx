// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useStudioSavedClipLibrary } from "./useStudioSavedClipLibrary";
import type { StudioClip } from "../workspace/clips";
import { StudioSavedClipSqliteRepositoryError, type StudioSavedClipSqliteRepository } from "../workspace/saved-clip-sqlite-repository";

import { persistSession } from "@/platform/auth-session-bridge";

const login = (id: string, name?: string) => persistSession({ user: { id, name } });
const open = vi.hoisted(() => vi.fn<(owner: string) => StudioSavedClipSqliteRepository>());
vi.mock("../workspace/saved-clip-sqlite-repository", async (importOriginal) => ({
  ...await importOriginal<typeof import("../workspace/saved-clip-sqlite-repository")>(),
  getProductStudioSavedClipSqliteRepository: open,
}));

const oldClip: StudioClip = { id: "shared-id", name: "앞 계정", createdAt: 1, els: [{ id: "a" }] };
const newClip: StudioClip = { ...oldClip, name: "다음 계정" };
const first = { ownerId: "first", ownerScope: "owner-0000000000000001", documentKey: "draft-a", ready: true, open: true, setError: vi.fn() };
const second = { ...first, ownerId: "second", ownerScope: "owner-0000000000000002" };
function repository(items: StudioClip[]) {
  return {
    authority: "sqlite" as const, list: vi.fn(async () => items),
    save: vi.fn(async (clip: StudioClip) => [clip]), delete: vi.fn(async () => []),
    subscribe: vi.fn(() => vi.fn()),
  };
}

function deferred() {
  let release: (items: StudioClip[]) => void = () => { throw new Error("아직 대기 중이 아니에요."); };
  const promise = new Promise<StudioClip[]>((done) => { release = done; });
  return { promise, release };
}

beforeEach(() => {
  login(first.ownerId);
  first.setError.mockClear();
  open.mockReset();
});
afterEach(() => { cleanup(); persistSession(null); });

describe("현재 계정의 재사용 클립", () => {
  it("메뉴를 열 때만 읽고 로그인 전환 중에는 이전 목록과 늦은 응답을 표시하지 않는다", async () => {
    const delayed = deferred();
    const before = repository([]);
    before.list.mockReturnValueOnce(delayed.promise);
    const after = repository([newClip]);
    open.mockImplementation((owner) => owner === first.ownerScope ? before : after);
    const view = renderHook(useStudioSavedClipLibrary, { initialProps: { ...first, open: false } });
    expect(open).not.toHaveBeenCalled();
    view.rerender(first);
    await waitFor(() => expect(before.list).toHaveBeenCalledTimes(1));
    act(() => login(second.ownerId));
    view.rerender({ ...second, ready: false });
    expect(view.result.current.clips).toEqual([]);
    expect(after.list).not.toHaveBeenCalled();
    view.rerender(second);
    await waitFor(() => expect(view.result.current.clips).toEqual([newClip]));
    await act(async () => delayed.release([oldClip]));
    expect(view.result.current.clips).toEqual([newClip]);
    expect(view.result.current.isClipLibraryCurrent(oldClip)).toBe(false);
    expect(first.setError).not.toHaveBeenCalled();
  });

  it("원고가 바뀌면 대기 중인 쓰기와 예전 메뉴의 삭제를 거절하되 같은 계정의 보관함은 다시 읽는다", async () => {
    const delayed = deferred();
    const repo = repository([oldClip]);
    repo.save.mockReturnValueOnce(delayed.promise);
    open.mockReturnValue(repo);
    const view = renderHook(useStudioSavedClipLibrary, { initialProps: first });
    await waitFor(() => expect(view.result.current.clips).toEqual([oldClip]));
    const old = view.result.current;
    const saving = old.commitSavedClipMutation((store) => store.save(newClip), () => [newClip]);
    const remove = old.commitSavedClipMutation((store) => store.delete(oldClip.id), () => []);
    await waitFor(() => expect(repo.save).toHaveBeenCalledTimes(1));
    view.rerender({ ...first, documentKey: "draft-b" });
    expect(view.result.current.clips).toEqual([]);
    await waitFor(() => expect(view.result.current.clips).toEqual([oldClip]));
    delayed.release([newClip]);
    expect(await saving).toBe("rejected");
    expect(await remove).toBe("rejected");
    expect(await old.commitSavedClipMutation((store) => store.delete(oldClip.id), () => [])).toBe("rejected");
    expect(repo.delete).not.toHaveBeenCalled();
    expect(open).toHaveBeenLastCalledWith(first.ownerScope);
    expect(view.result.current.clips).toEqual([oldClip]);
  });

  it("보관함을 열기 전에도 원고에서 선택한 소품을 저장하고 같은 계정에서 다시 읽는다", async () => {
    const repo = repository([newClip]);
    open.mockReturnValue(repo);
    const view = renderHook(useStudioSavedClipLibrary, { initialProps: { ...first, open: false } });
    await act(async () => {
      const result = await view.result.current.commitSavedClipMutation(store => store.save(newClip), () => [newClip]);
      expect(result).toBe("durable");
    });
    expect(repo.list).not.toHaveBeenCalled();
    expect(view.result.current.clips).toEqual([newClip]);
    expect(open).toHaveBeenCalledWith(first.ownerScope);
    view.rerender(first);
    await waitFor(() => expect(repo.list).toHaveBeenCalledTimes(1));
    expect(view.result.current.clips).toEqual([newClip]);
  });

  it("같은 보관함의 늦은 읽기가 이미 저장된 클립을 되돌리지 않는다", async () => {
    const delayed = deferred();
    const repo = repository([]);
    repo.list.mockReturnValueOnce(delayed.promise);
    open.mockReturnValue(repo);
    const view = renderHook(useStudioSavedClipLibrary, { initialProps: first });
    await waitFor(() => expect(repo.list).toHaveBeenCalledOnce());
    await act(async () => {
      expect(await view.result.current.commitSavedClipMutation(store => store.save(newClip), () => [newClip])).toBe("durable");
    });
    await act(async () => delayed.release([oldClip]));
    expect(view.result.current.clips).toEqual([newClip]);
    expect(view.result.current.isClipLibraryCurrent(oldClip)).toBe(false);
  });

  it.each(["invalid", "limit"] as const)("%s 거절 시 메모리 대체본이나 저장 성공을 만들지 않는다", async code => {
    const repo = repository([oldClip]);
    const rejection = new StudioSavedClipSqliteRepositoryError(code, "보관함 검증에서 거절");
    repo.save.mockRejectedValueOnce(rejection);
    open.mockReturnValue(repo);
    const view = renderHook(useStudioSavedClipLibrary, { initialProps: first });
    await waitFor(() => expect(view.result.current.clips).toEqual([oldClip]));
    const memory = vi.fn(() => [newClip]);
    await act(async () => {
      expect(await view.result.current.commitSavedClipMutation(store => store.save(newClip), memory)).toBe("rejected");
    });
    expect(memory).not.toHaveBeenCalled();
    expect(view.result.current.clips).toEqual([oldClip]);
    expect(first.setError).toHaveBeenCalledWith(rejection.message);
    await act(async () => {
      expect(await view.result.current.commitSavedClipMutation(store => store.save(newClip), memory)).toBe("durable");
    });
    expect(repo.save).toHaveBeenCalledTimes(2);
    expect(view.result.current.clips).toEqual([newClip]);
  });

  it("현재 세션에만 남긴 클립을 같은 계정으로 다시 로그인해도 넘기지 않는다", async () => {
    const repo = repository([]);
    repo.save.mockRejectedValueOnce(new StudioSavedClipSqliteRepositoryError("unavailable", "기기 저장 실패"));
    open.mockReturnValue(repo);
    const view = renderHook(useStudioSavedClipLibrary, { initialProps: first });
    await waitFor(() => expect(repo.list).toHaveBeenCalledTimes(1));
    await act(async () => {
      const mode = await view.result.current.commitSavedClipMutation((store) => store.save(oldClip), () => [oldClip]);
      expect(mode).toBe("memory");
    });
    expect(view.result.current.clips).toEqual([oldClip]);
    expect(first.setError).toHaveBeenCalledWith(expect.stringMatching(/메모리.*새로고침|memory.*refresh/iu));
    await act(async () => {
      expect(await view.result.current.commitSavedClipMutation(store => store.save(oldClip), current => [...current])).toBe("memory");
    });
    expect(repo.save).toHaveBeenCalledOnce();
    const old = view.result.current;
    act(() => login(first.ownerId, "이름 변경"));
    expect(view.result.current.clips).toEqual([oldClip]);
    expect(old.isClipLibraryCurrent(oldClip)).toBe(true);
    expect(repo.list).toHaveBeenCalledTimes(1);
    act(() => {
      persistSession(null);
      login(first.ownerId);
      expect(old.isClipLibraryCurrent(oldClip)).toBe(false);
    });
    expect(view.result.current.clips).toEqual([]);
    await waitFor(() => expect(repo.list).toHaveBeenCalledTimes(2));
  });
});
