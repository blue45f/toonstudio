// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastHost } from "./toast-host";

import { useI18n } from "@/shared/lib/i18n";
import { toast, useToastStore } from "@/shared/lib/toast-store";

beforeEach(() => {
  useI18n.getState().setLang("ko");
});

afterEach(() => {
  cleanup();
  for (const { id } of useToastStore.getState().toasts) useToastStore.getState().dismiss(id);
  useI18n.getState().setLang("ko");
});

describe("ToastHost", () => {
  it("토스트가 없으면 말풍선은 없고, 첫 알림부터 읽히도록 빈 알림 영역만 미리 둔다", () => {
    const { container } = render(<ToastHost />);
    const region = screen.getByRole("status");
    expect(container.children).toHaveLength(1);
    expect(container.firstElementChild).toBe(region);
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.className).toContain("pointer-events-none");
    expect(region.innerHTML).toBe("");

    act(() => { toast("저장했어요", { durationMs: 60_000 }); });
    expect(screen.getByRole("status")).toBe(region);
    expect(region.textContent).toContain("저장했어요");
  });

  it("알림 닫기 버튼 이름을 현재 언어로 알리고, 누르면 토스트를 거둔다", async () => {
    render(<ToastHost />);
    act(() => { toast("링크를 복사했어요", { durationMs: 60_000 }); });

    fireEvent.click(screen.getByRole("button", { name: "알림 닫기" }));
    await waitFor(() => expect(screen.queryByText("링크를 복사했어요")).toBeNull());

    useI18n.getState().setLang("en");
    act(() => { toast("Link copied", { durationMs: 60_000 }); });
    expect(screen.getByRole("button", { name: "Dismiss notification" })).toBeTruthy();
  });

  it("휴대폰에서는 하단 탭 위(5rem)에 가운데로 쌓이고 조작 열과 별개로 눌러 닫을 수 있다", () => {
    render(<ToastHost />);
    act(() => { toast("저장했어요", { durationMs: 60_000 }); });

    const host = screen.getByRole("status");
    expect(host.className).toContain("max-md:bottom-[max(5rem,var(--immersive-dock-clearance,0px))]");
    expect(host.className).toContain("pointer-events-none");
    expect(screen.getByRole("button", { name: "알림 닫기" }).closest(".pointer-events-auto")).not.toBeNull();
  });
  it("행동 버튼을 누르면 실행하고 토스트를 닫으며, 오류는 즉시 공지한다", async () => {
    const onAction = vi.fn();
    render(<ToastHost />);
    act(() => { toast("담았어요", { durationMs: 60_000, action: { label: "되돌리기", onAction } }); });
    const action = screen.getByRole("button", { name: "되돌리기" });
    expect(action.className).toContain("min-h-11");
    fireEvent.click(action);
    expect(onAction).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText("담았어요")).toBeNull());

    act(() => { toast("저장하지 못했어요", { tone: "error", durationMs: 60_000 }); });
    expect(screen.getByRole("alert").textContent).toContain("저장하지 못했어요");
  });

  it("140ms 안에 다른 토스트가 이어서 닫히거나 추가되어도 앞서 물러난 토스트가 영구히 남지 않는다", () => {
    vi.useFakeTimers();
    try {
      const { container } = render(<ToastHost />);
      act(() => {
        toast("첫 번째 알림", { durationMs: 60_000 });
        toast("두 번째 알림", { durationMs: 60_000 });
      });

      const firstId = useToastStore.getState().toasts.find((item) => item.message === "첫 번째 알림")?.id;
      const secondId = useToastStore.getState().toasts.find((item) => item.message === "두 번째 알림")?.id;
      expect(firstId).toBeDefined();
      expect(secondId).toBeDefined();

      act(() => { useToastStore.getState().dismiss(firstId!); });
      expect(container.querySelectorAll('[data-toast-state="leaving"]')).toHaveLength(1);

      act(() => { vi.advanceTimersByTime(60); });
      act(() => {
        useToastStore.getState().dismiss(secondId!);
        toast("세 번째 알림", { durationMs: 60_000 });
      });
      expect(container.querySelectorAll('[data-toast-state="leaving"]')).toHaveLength(2);

      act(() => { vi.advanceTimersByTime(90); });
      expect(screen.queryByText("첫 번째 알림")).toBeNull();
      expect(screen.queryByText("두 번째 알림")).not.toBeNull();
      expect(container.querySelectorAll('[data-toast-state="leaving"]')).toHaveLength(1);

      act(() => { vi.advanceTimersByTime(60); });
      expect(screen.queryByText("두 번째 알림")).toBeNull();
      expect(container.querySelectorAll('[data-toast-state="leaving"]')).toHaveLength(0);
      expect(screen.getByText("세 번째 알림")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});
