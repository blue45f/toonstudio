// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getMemberBlockVisibility, runMemberBlockMutation } from "./member-block-visibility";

const auth = vi.hoisted(() => ({ revision: 0, listeners: new Set<() => void>() }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthSessionRevision: () => auth.revision,
  listeners: auth.listeners,
}));

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("미초기화 검증 Promise"); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
beforeEach(() => { auth.revision += 1; });

describe("계정과 회원별 차단 변경 순서", () => {
  it("같은 작성자 차단 완료 뒤 해제를 보내고 최종 상태를 해제로 남긴다", async () => {
    const pending = deferred<{ blocked: boolean; userId: string }>();
    const block = vi.fn(() => pending.promise);
    const unblock = vi.fn(async () => ({ blocked: false, userId: "writer" }));
    const first = runMemberBlockMutation("writer", true, block);
    const second = runMemberBlockMutation("writer", false, unblock);
    await Promise.resolve();
    expect(block).toHaveBeenCalledTimes(1);
    expect(unblock).not.toHaveBeenCalled();
    pending.resolve({ blocked: true, userId: "writer" });
    await Promise.all([first, second]);
    expect(unblock).toHaveBeenCalledTimes(1);
    expect(getMemberBlockVisibility().hiddenUserIds.has("writer")).toBe(false);
    expect(getMemberBlockVisibility().revision).toBe(2);
  });

  it("실패한 변경은 개인화 키를 바꾸지 않고 후속 해제를 막지 않는다", async () => {
    const first = runMemberBlockMutation("writer", true, async () => { throw new Error("연결 실패"); });
    const firstFailure = expect(first).rejects.toThrow("연결 실패");
    const unblock = vi.fn(async () => ({ blocked: false, userId: "writer" }));
    const second = runMemberBlockMutation("writer", false, unblock);
    await firstFailure;
    await second;
    expect(unblock).toHaveBeenCalledTimes(1);
    expect(getMemberBlockVisibility().revision).toBe(1);
  });

  it("대기 중 로그인이 바뀌면 이전 계정의 후속 요청을 보내지 않는다", async () => {
    const pending = deferred<{ blocked: boolean; userId: string }>();
    const first = runMemberBlockMutation("writer", true, () => pending.promise);
    const unblock = vi.fn(async () => ({ blocked: false, userId: "writer" }));
    const second = runMemberBlockMutation("writer", false, unblock);
    const secondFailure = expect(second).rejects.toThrow("로그인이 바뀌었어요");
    await Promise.resolve();
    auth.revision += 1;
    pending.resolve({ blocked: true, userId: "writer" });
    await first;
    await secondFailure;
    expect(unblock).not.toHaveBeenCalled();
    expect(getMemberBlockVisibility().hiddenUserIds.size).toBe(0);
  });

  it("다른 작성자의 변경은 느린 작성자 요청과 독립적으로 끝난다", async () => {
    const pending = deferred<{ blocked: boolean; userId: string }>();
    const first = runMemberBlockMutation("slow", true, () => pending.promise);
    await runMemberBlockMutation("other", true, async () => ({ blocked: true, userId: "other" }));
    expect(getMemberBlockVisibility().hiddenUserIds.has("other")).toBe(true);
    pending.resolve({ blocked: true, userId: "slow" });
    await first;
  });
});
