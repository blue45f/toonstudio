// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { MessagingThreadSummary } from "@/platform/messaging-client";
import { useI18n } from "@/shared/lib/i18n";

import { MessagesInboxVisualHud } from "./MessagesInboxVisualHud";

function makeThread(overrides: Partial<MessagingThreadSummary>): MessagingThreadSummary {
  return {
    id: overrides.id ?? "t-1",
    state: overrides.state ?? "active",
    category: overrides.category ?? "feedback",
    context: overrides.context ?? { type: "work", id: "w-1", label: "달빛 소녀", href: null },
    otherUser: overrides.otherUser ?? { id: "u-2", name: "작가", image: null, avatar: null },
    createdByMe: overrides.createdByMe ?? false,
    incomingRequest: overrides.incomingRequest ?? false,
    canReply: overrides.canReply ?? true,
    blocked: overrides.blocked ?? false,
    archivedAt: overrides.archivedAt ?? null,
    mutedUntil: overrides.mutedUntil ?? null,
    unreadCount: overrides.unreadCount ?? 0,
    lastMessage: overrides.lastMessage ?? null,
    createdAt: overrides.createdAt ?? "2026-12-01T00:00:00Z",
    updatedAt: overrides.updatedAt ?? "2026-12-01T00:00:00Z",
    lastMessageAt: overrides.lastMessageAt ?? "2026-12-01T00:00:00Z",
  };
}

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("MessagesInboxVisualHud", () => {
  it("안 읽음·수락 대기·확인 완료·차단 분포 막대와 수신함 오디오 브리핑을 렌더링한다", () => {
    const threads = [
      makeThread({ id: "t-1", unreadCount: 3 }),
      makeThread({ id: "t-2", state: "pending", incomingRequest: true }),
      makeThread({ id: "t-3", unreadCount: 0 }),
      makeThread({ id: "t-4", blocked: true }),
    ];

    const { container } = render(<MessagesInboxVisualHud threads={threads} tab="active" />);
    expect(screen.getByTestId("messages-inbox-visual-hud")).toBeTruthy();
    expect(screen.getByText("미열람 3건 · 대화 4개")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 10'] rect")).toHaveLength(4);

    const btn = screen.getByTestId("messages-inbox-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 수신함 지표를 표시한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <MessagesInboxVisualHud threads={[makeThread({ id: "t-en", unreadCount: 1 })]} tab="active" />,
    );
    expect(screen.getByText("1 unread · 1 threads")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
