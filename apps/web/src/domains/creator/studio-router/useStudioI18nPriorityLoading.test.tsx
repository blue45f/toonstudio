// @vitest-environment jsdom

import { cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStudioI18nPriorityLoading } from "./useStudioI18nPriorityLoading";

const mock = vi.hoisted(() => ({
  locale: "ko",
  preload: vi.fn(async (_options: { locale: string; signal: AbortSignal }) => ({ failedNamespaces: [] })),
  retry: vi.fn(),
  cancel: vi.fn(),
}));
vi.mock("@/shared/lib/i18n-core", () => ({ useI18n: () => mock.locale }));
vi.mock("../localization/studio-i18n-priority-loader", () => ({
  preloadStudioI18nCore: mock.preload,
  retryFailedStudioI18nNamespaces: mock.retry,
  scheduleStudioI18nDeferredLoad: () => mock.cancel,
}));

afterEach(() => {
  cleanup();
  mock.locale = "ko";
  vi.clearAllMocks();
});

describe("원고 편집기 핵심 번역 요청", () => {
  it("즉시 해제된 화면은 요청도 재시도도 시작하지 않는다", async () => {
    const view = renderHook(useStudioI18nPriorityLoading);
    view.unmount();
    await Promise.resolve();
    expect(mock.preload).not.toHaveBeenCalled();
    expect(mock.retry).not.toHaveBeenCalled();
    expect(mock.cancel).toHaveBeenCalledOnce();
  });

  it("개발 모드의 재마운트는 한 번만 요청하고 언어를 전환하면 이전 요청을 중단한다", async () => {
    const view = renderHook(useStudioI18nPriorityLoading, { wrapper: StrictMode });
    await Promise.resolve();
    expect(mock.preload).toHaveBeenCalledOnce();
    const first = mock.preload.mock.calls[0][0];
    expect(first.locale).toBe("ko");
    expect(first.signal.aborted).toBe(false);
    mock.locale = "en";
    view.rerender();
    await Promise.resolve();
    expect(first.signal.aborted).toBe(true);
    expect(mock.preload).toHaveBeenCalledTimes(2);
    const second = mock.preload.mock.calls[1][0];
    expect(second.locale).toBe("en");
    expect(second.signal.aborted).toBe(false);
    view.unmount();
    expect(second.signal.aborted).toBe(true);
  });
});
