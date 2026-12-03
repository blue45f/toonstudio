// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_EXPANDED_TOOL_NOTICE_REPEAT_DELAY_MS as DELAY,
  useStudioExpandedToolLiveNotice,
} from "./use-studio-expanded-tool-live-notice";

// 확장 도구 서랍 상태 알림 훅(REA 14회차 검토 반영): 늘 그려 둔 알림 영역의 글자만 바꾼다. 사용자가 다시 누른 같은
// 결과는 비운 뒤 잠시 뒤 다시 넣어 화면 읽기 프로그램이 다시 읽게 하고, 끌기처럼 잦은 변경은 같은 글자를 되풀이하지 않는다.

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useStudioExpandedToolLiveNotice", () => {
  it("처음엔 빈칸이고, 새 알림은 바로 넣는다", () => {
    const { result } = renderHook(() => useStudioExpandedToolLiveNotice());
    expect(result.current.notice).toBe("");
    act(() => result.current.announce("가"));
    expect(result.current.notice).toBe("가");
    act(() => result.current.announce("나"));
    expect(result.current.notice).toBe("나");
  });

  it("같은 알림을 다시 내면 비운 뒤 잠시 뒤 다시 넣고, 기다리는 동안 또 누르면 처음부터 다시 기다린다", () => {
    const { result } = renderHook(() => useStudioExpandedToolLiveNotice());
    act(() => result.current.announce("가"));
    act(() => result.current.announce("가"));
    expect(result.current.notice).toBe("");
    act(() => vi.advanceTimersByTime(DELAY - 1));
    expect(result.current.notice).toBe("");

    act(() => result.current.announce("가"));
    act(() => vi.advanceTimersByTime(DELAY - 1));
    expect(result.current.notice).toBe("");
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.notice).toBe("가");
  });

  it("기다리는 동안 다른 알림이 오면 바로 넣고 기다리던 것은 버린다", () => {
    const { result } = renderHook(() => useStudioExpandedToolLiveNotice());
    act(() => result.current.announce("가"));
    act(() => result.current.announce("가"));
    act(() => result.current.announce("나"));
    expect(result.current.notice).toBe("나");
    act(() => vi.advanceTimersByTime(DELAY * 2));
    expect(result.current.notice).toBe("나");
  });

  it("show는 같은 글자를 비우지 않고 그대로 두며, 기다리던 다시 넣기도 버린다", () => {
    const { result } = renderHook(() => useStudioExpandedToolLiveNotice());
    act(() => result.current.show("비율을 바꿨어요."));
    act(() => result.current.show("비율을 바꿨어요."));
    expect(result.current.notice).toBe("비율을 바꿨어요.");

    act(() => result.current.announce("비율을 바꿨어요."));
    expect(result.current.notice).toBe("");
    act(() => result.current.show("광원 각도를 바꿨어요."));
    act(() => vi.advanceTimersByTime(DELAY * 2));
    expect(result.current.notice).toBe("광원 각도를 바꿨어요.");
  });

  it("화면이 닫히면 기다리던 다시 넣기를 버린다", () => {
    const { result, unmount } = renderHook(() => useStudioExpandedToolLiveNotice());
    act(() => result.current.announce("가"));
    act(() => result.current.announce("가"));
    const pendingTimers = vi.getTimerCount();
    expect(pendingTimers).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(pendingTimers - 1);
  });
});
