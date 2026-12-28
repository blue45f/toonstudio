// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PwaConnectionPulse } from "./PwaConnectionPulse";
import { isPwaOfflinePulseActive } from "./pwa-offline-pulse-state";
import {
  PWA_OUTBOX_SYNC_EVENT,
  PwaOutboxConflictError,
  getBrowserPwaOfflineOutbox,
} from "./pwa-offline-outbox";
import { registerPwaOutboxSyncHandler, registerPwaOutboxSyncHandlerForKind } from "./pwa-sync-handler";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  translateBilingualValueForActiveLocale: (_scope: string, ko: unknown) => ko,
  useBilingualI18nRevision: () => undefined,
}));

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value: online,
  });
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
  setOnline(true);
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("PwaConnectionPulse", () => {
  it("온라인이면 아무것도 렌더링하지 않는다", () => {
    const { container } = render(<PwaConnectionPulse />);
    expect(container.innerHTML).toBe("");
  });

  it("초기 상태가 오프라인이면 pill을 보여주고 오프라인 상태를 구독 채널에 게시한다", () => {
    setOnline(false);
    const { unmount } = render(<PwaConnectionPulse />);
    expect(screen.getByRole("status").textContent).toBe("오프라인");
    expect(isPwaOfflinePulseActive()).toBe(true);
    unmount();
    expect(isPwaOfflinePulseActive()).toBe(false);
  });

  it("offline 이벤트에서 저장 여부를 단정하지 않고 연결 상태만 알린다", () => {
    render(<PwaConnectionPulse />);
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByRole("status").textContent).toBe("오프라인");
  });

  it("online 이벤트에서 pill이 사라진다", () => {
    setOnline(false);
    render(<PwaConnectionPulse />);
    expect(screen.getByRole("status")).toBeTruthy();
    act(() => {
      setOnline(true);
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("알림 열(왼쪽 아래)에 놓이고 점유 높이를 게시해 위의 안내가 가리지 않게 하며, 사라지면 거둔다", () => {
    const property = "--service-status-overlay-clearance";
    setOnline(false);
    render(<PwaConnectionPulse />);
    const pill = screen.getByRole("status");
    expect(pill.getAttribute("data-state")).toBe("offline");

    pill.style.position = "fixed";
    vi.spyOn(pill, "getBoundingClientRect").mockReturnValue(new DOMRect(12, 700, 280, 40));
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(document.documentElement.style.getPropertyValue(property)).toBe(`${window.innerHeight - 700 + 12}px`);

    act(() => {
      setOnline(true);
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.documentElement.style.getPropertyValue(property)).toBe("");
  });

  it("동기화 시작 이벤트에서 진행 상태를 보여준다", () => {
    render(<PwaConnectionPulse />);
    act(() => {
      window.dispatchEvent(
        new CustomEvent(PWA_OUTBOX_SYNC_EVENT, { detail: { phase: "started" } }),
      );
    });
    expect(screen.getByRole("status").textContent).toContain("동기화 중");
  });

  it("충돌이 발생하면 10초 이상 지나도 알림과 충돌 해결 창을 자동으로 닫지 않고, 해결 후 닫히면 4.5초 뒤 숨긴다", async () => {
    const outbox = getBrowserPwaOfflineOutbox();
    outbox.enqueue("note", "에피소드 1 메모", { text: "로컬 버전" });
    const unregister = registerPwaOutboxSyncHandler(async () => {
      throw new PwaOutboxConflictError(Date.now() + 1_000, "원격 메모", { text: "원격 버전" });
    });

    try {
      render(<PwaConnectionPulse />);
      await act(async () => {
        window.dispatchEvent(new Event("online"));
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      const status = screen.getByRole("status");
      expect(status.textContent).toContain("확인 필요");
      const reviewButton = screen.getByRole("button", { name: "확인하기" });

      // 15초 경과해도 미해결 충돌이 남아 있으므로 사라지지 않는다.
      await act(async () => {
        await import("./PwaOutboxConflictPanel");
        await vi.advanceTimersByTimeAsync(15_000);
      });
      expect(screen.getByRole("status").textContent).toContain("확인 필요");

      // 충돌 패널을 연 뒤에도 12초 동안 유지된다.
      await act(async () => {
        fireEvent.click(reviewButton);
        for (let i = 0; i < 6; i += 1) await Promise.resolve();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(12_000);
      });
      expect(screen.getByRole("dialog")).toBeTruthy();

      // 모든 충돌을 해결하고 패널을 닫은 뒤에만 4.5초 토스트 타이머로 숨긴다.
      const [item] = outbox.list();
      expect(item?.status).toBe("conflicted");
      await act(async () => {
        outbox.resolveConflict(item!.id, "mine");
      });
      const closeButtons = screen.getAllByRole("button", { name: "닫기" });
      await act(async () => {
        fireEvent.click(closeButtons[0]!);
      });

      expect(screen.getByRole("status")).toBeTruthy();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4_500);
      });
      expect(screen.queryByRole("status")).toBeNull();
    } finally {
      unregister();
    }
  });

  it("보내지 못한 한 건을 한 번만 세고 다시 시도할 수 있게 남겨 둔다", async () => {
    const unregister = registerPwaOutboxSyncHandlerForKind("note", async () => {
      throw new Error("network");
    });
    try {
      getBrowserPwaOfflineOutbox().enqueue("note", "대기 메모", { text: "초안" });
      render(<PwaConnectionPulse />);
      await act(async () => {
        window.dispatchEvent(new Event("online"));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByRole("status").textContent).toContain("0건 동기화, 1건 남았어요");
    } finally {
      unregister();
    }
  });

  it("동기화 중 예기치 않은 예외가 발생하면 sync-error 상태와 다시 시도 버튼을 표시한다", async () => {
    const outbox = getBrowserPwaOfflineOutbox();
    outbox.enqueue("note", "대기 메모", { text: "초안" });
    const syncSpy = vi.spyOn(outbox, "syncAll")
      .mockRejectedValueOnce(new Error("storage read crash"))
      .mockResolvedValueOnce({ synced: 1, failed: 0, conflicted: 0, remaining: 0 });

    render(<PwaConnectionPulse />);
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await Promise.resolve();
      await Promise.resolve();
    });

    const status = screen.getByRole("status");
    expect(status.getAttribute("data-state")).toBe("sync-error");
    expect(status.textContent).toContain("동기화하지 못했어요");

    const retryButton = screen.getByRole("button", { name: "다시 시도" });
    await act(async () => {
      fireEvent.click(retryButton);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(syncSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status").getAttribute("data-state")).toBe("synced");
  });
});
