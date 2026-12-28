// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useApiResource } from "./use-api-resource";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/platform/api", () => ({
  api: { get: mocks.get }, publicCatalog: { get: mocks.get }, READ_RETRY: {}, httpStatus: () => 0,
  toAppApiError: (_error: unknown, message: string) => ({ message }),
}));
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("미초기화 검증 Promise"); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
beforeEach(() => mocks.get.mockReset());
afterEach(cleanup);

describe("개인화된 읽기 응답의 식별 범위", () => {
  it("URL이 같아도 계정/차단 키가 바뀌면 이전 결과를 감추고 실패 시 복원하지 않는다", async () => {
    mocks.get.mockResolvedValueOnce({ text: "이전 목록" });
    const { result, rerender } = renderHook(({ identity }) => useApiResource<{ text: string }>("/api/reviews", "읽기 실패", identity), { initialProps: { identity: "account-a:0" } });
    await waitFor(() => expect(result.current.data?.text).toBe("이전 목록"));
    mocks.get.mockRejectedValueOnce(new Error("offline"));
    rerender({ identity: "account-a:1" });
    expect(result.current.data).toBeNull();
    await waitFor(() => expect(result.current.error).toBe("읽기 실패"));
    expect(result.current.data).toBeNull();
    expect(mocks.get.mock.calls.every((call) => call[0] === "/api/reviews")).toBe(true);
  });

  it("abort를 무시한 대역의 이전 응답도 새 계정 결과를 덮지 못한다", async () => {
    const old = deferred<{ text: string }>();
    mocks.get.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ text: "새 계정" });
    const { result, rerender } = renderHook(({ identity }) => useApiResource<{ text: string }>("/api/community/posts", "실패", identity), { initialProps: { identity: "account-a" } });
    rerender({ identity: "account-b" });
    await waitFor(() => expect(result.current.data?.text).toBe("새 계정"));
    await act(async () => old.resolve({ text: "이전 계정" }));
    expect(result.current.data?.text).toBe("새 계정");
    expect(mocks.get.mock.calls[0]?.[1].signal.aborted).toBe(true);
  });

  it("동일 조회 범위의 일반 새로고침 실패는 검증된 기존 결과를 보존한다", async () => {
    mocks.get.mockResolvedValueOnce({ text: "현재 목록" });
    const { result } = renderHook(() => useApiResource<{ text: string }>("/api/reviews", "실패", "account-a"));
    await waitFor(() => expect(result.current.data?.text).toBe("현재 목록"));
    mocks.get.mockRejectedValueOnce(new Error("offline"));
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.stale).toBe(true));
    expect(result.current.data?.text).toBe("현재 목록");
    expect(result.current.staleError).toBe("실패");
  });

  it("창 복귀의 외부 갱신은 현재 결과를 유지하고 오래된 읽기의 완료를 무시한다", async () => {
    mocks.get.mockResolvedValueOnce({ text: "현재 목록" });
    const { result, rerender } = renderHook(({ refresh }) => useApiResource<{ text: string }>("/api/reviews", "실패", "account-a", refresh), { initialProps: { refresh: 0 } });
    await waitFor(() => expect(result.current.data?.text).toBe("현재 목록"));
    const stale = deferred<{ text: string }>();
    const latest = deferred<{ text: string }>();
    mocks.get.mockReturnValueOnce(stale.promise).mockReturnValueOnce(latest.promise);
    rerender({ refresh: 1 });
    expect(result.current.data?.text).toBe("현재 목록");
    rerender({ refresh: 2 });
    await act(async () => latest.resolve({ text: "서버 최신 목록" }));
    await act(async () => stale.resolve({ text: "이전 창 복귀 목록" }));
    expect(result.current.data?.text).toBe("서버 최신 목록");
    expect(mocks.get.mock.calls[1]?.[1].signal.aborted).toBe(true);
  });
});
