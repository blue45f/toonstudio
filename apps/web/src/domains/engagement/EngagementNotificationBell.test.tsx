// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EngagementNotification } from "./engagement-model";
import { useEngagement } from "./engagement-store";
import { EngagementNotificationBell } from "./EngagementNotificationBell";

import {
  CREATOR_ROLE_NOTIFICATION_EVENTS,
  type CreatorRoleNotificationEvent,
} from "@/shared/lib/creator-role-workspace-contract";
import { useI18n } from "@/shared/lib/i18n";

const roleSettingsState = vi.hoisted(() => ({
  settings: null as Readonly<Record<CreatorRoleNotificationEvent, boolean>> | null,
}));

vi.mock("./use-role-notification-settings", () => ({
  useRoleNotificationSettings: () => ({ settings: roleSettingsState.settings }),
}));

function makeNotification(
  overrides: Partial<EngagementNotification> & Pick<EngagementNotification, "id">,
): EngagementNotification {
  return {
    category: "system",
    title: "알림",
    body: "본문",
    href: "/",
    createdAt: "2026-09-29T12:00:00.000Z",
    readAt: null,
    archivedAt: null,
    snoozedUntil: null,
    sourceKey: `test:${overrides.id}`,
    ...overrides,
  };
}

function renderBell() {
  return render(
    <MemoryRouter>
      <EngagementNotificationBell />
    </MemoryRouter>,
  );
}

const initialLang = useI18n.getState().lang;

beforeEach(() => {
  roleSettingsState.settings = null;
  useEngagement.getState().resetEngagementData();
  act(() => useI18n.setState({ lang: "ko" }));
});
afterEach(() => {
  cleanup();
  act(() => useI18n.setState({ lang: initialLang }));
});

describe("EngagementNotificationBell 직군 알림 설정 연동", () => {
  it("꺼진 직군 이벤트의 제작 알림은 뱃지에서 제외한다", () => {
    roleSettingsState.settings = Object.fromEntries(
      CREATOR_ROLE_NOTIFICATION_EVENTS.map((event) => [event, event !== "review-request"]),
    ) as Record<CreatorRoleNotificationEvent, boolean>;
    useEngagement.getState().upsertNotifications([
      makeNotification({ id: "sys-1" }),
      makeNotification({
        id: "production:project-1:task-1:review",
        category: "production",
        sourceKey: "production-inbox:project-1:task-1:review",
      }),
      makeNotification({
        id: "production:project-1:task-2:ready",
        category: "production",
        sourceKey: "production-inbox:project-1:task-2:ready",
      }),
    ]);

    renderBell();

    expect(screen.getByRole("link", { name: "읽지 않은 알림 2개" })).toBeTruthy();
  });

  it("직군 설정이 없으면 모든 안 읽은 알림을 센다", () => {
    useEngagement.getState().upsertNotifications([
      makeNotification({
        id: "production:project-1:task-1:review",
        category: "production",
        sourceKey: "production-inbox:project-1:task-1:review",
      }),
    ]);

    renderBell();

    expect(screen.getByRole("link", { name: "읽지 않은 알림 1개" })).toBeTruthy();
  });
});

describe("EngagementNotificationBell 이름과 초점 표시", () => {
  it("안 읽은 알림이 없으면 한국어로 '알림 센터'라고 부른다", () => {
    renderBell();

    const link = screen.getByRole("link", { name: "알림 센터" });
    expect(link.getAttribute("title")).toBe("알림 센터");
  });

  it("영어 모드에서는 이름과 툴팁을 영어로 부른다", () => {
    act(() => useI18n.setState({ lang: "en" }));
    const { unmount } = renderBell();

    const link = screen.getByRole("link", { name: "Notifications" });
    expect(link.getAttribute("title")).toBe("Notifications");
    unmount();

    useEngagement.getState().upsertNotifications([
      makeNotification({ id: "sys-1" }),
      makeNotification({ id: "sys-2" }),
    ]);
    renderBell();
    expect(screen.getByRole("link", { name: "2 unread notifications" })).toBeTruthy();
  });

  it("영어 모드에서 안 읽은 알림이 하나면 단수형으로 읽는다", () => {
    act(() => useI18n.setState({ lang: "en" }));
    useEngagement.getState().upsertNotifications([makeNotification({ id: "sys-1" })]);
    renderBell();

    expect(screen.getByRole("link", { name: "1 unread notification" })).toBeTruthy();
  });

  it("outline-none 을 쓰면 초점 테두리 모양을 solid 로 되살린다(Tailwind v4)", () => {
    renderBell();

    const classes = screen.getByRole("link").className.split(/\s+/u);
    if (classes.includes("outline-none")) {
      expect(classes).toContain("focus-visible:outline-solid");
    }
  });
});
