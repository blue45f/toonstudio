// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGeneratedVideoWorkAuthority, type GeneratedVideoWorkRef } from "./use-generated-video-work-authority";

const auth = vi.hoisted(() => ({ owner: "owner", revision: 1, listeners: new Set<() => void>() }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => auth.owner, getAuthSessionRevision: () => auth.revision, listeners: auth.listeners }));
beforeEach(() => { auth.owner = "owner"; auth.revision = 1; });
afterEach(() => { cleanup(); auth.listeners.clear(); });

describe("영상 비동기 작업의 계정·프로젝트 권한", () => {
  it("현재 범위만 허용하고 렌더 전 계정 왕복이나 같은 계정 재로그인도 거절한다", () => {
    const controller = new AbortController(); const work: GeneratedVideoWorkRef = { current: controller };
    const { result } = renderHook(() => useGeneratedVideoWorkAuthority({ ownerId: "owner", projectId: "project" }, work, vi.fn()));
    const current = result.current(controller); expect(current()).toBe(true);
    auth.owner = "other"; auth.revision++; expect(current()).toBe(false);
    auth.owner = "owner"; auth.revision++; expect(current()).toBe(false);
    const renewed = result.current(controller); expect(renewed()).toBe(true);
    auth.revision++; expect(renewed()).toBe(false);
  });
  it("계정 알림에서 즉시 실제 controller를 취소하고 새 작업을 이전 finally가 소유하지 못한다", () => {
    const first = new AbortController(); const work: GeneratedVideoWorkRef = { current: first }; const onCancel = vi.fn((controller: AbortController) => { if (work.current === controller) work.current = null; });
    const { result } = renderHook(() => useGeneratedVideoWorkAuthority({ ownerId: "owner", projectId: "project" }, work, onCancel));
    const current = result.current(first);
    act(() => { auth.revision++; for (const listener of auth.listeners) listener(); });
    expect(first.signal.aborted).toBe(true); expect(work.current).toBeNull(); expect(onCancel).toHaveBeenCalledOnce(); expect(current()).toBe(false);
    const next = new AbortController(); work.current = next; const nextCurrent = result.current(next);
    expect(nextCurrent()).toBe(true); expect(current()).toBe(false);
  });
  it("같은 인스턴스의 프로젝트 변경과 unmount가 이전 작업을 취소한다", () => {
    const first = new AbortController(); const work: GeneratedVideoWorkRef = { current: first }; const onCancel = vi.fn();
    const { result, rerender, unmount } = renderHook(({ projectId }) => useGeneratedVideoWorkAuthority({ ownerId: "owner", projectId }, work, onCancel), { initialProps: { projectId: "first" } });
    const current = result.current(first); rerender({ projectId: "second" });
    expect(first.signal.aborted).toBe(true); expect(current()).toBe(false);
    const second = new AbortController(); work.current = second; const nextCurrent = result.current(second); expect(nextCurrent()).toBe(true);
    unmount(); expect(second.signal.aborted).toBe(true); expect(nextCurrent()).toBe(false); expect(auth.listeners.size).toBe(0);
  });
  it("오래된 scope의 새 요청과 교체된 작업을 시작 경계에서 차단한다", () => {
    const first = new AbortController(); const work: GeneratedVideoWorkRef = { current: first };
    const { result } = renderHook(() => useGeneratedVideoWorkAuthority({ ownerId: "different", projectId: "project" }, work, vi.fn()));
    expect(result.current(first)()).toBe(false);
    work.current = new AbortController(); expect(result.current(first)()).toBe(false);
  });
});
