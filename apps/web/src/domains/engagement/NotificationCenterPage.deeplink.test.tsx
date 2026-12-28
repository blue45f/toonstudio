// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useEngagement } from "./engagement-store";
import { NotificationCenterPage } from "./NotificationCenterPage";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: () => undefined,
  useMetaRobots: () => undefined,
}));
vi.mock("./use-role-notification-settings", () => ({
  useRoleNotificationSettings: () => ({ settings: null }),
}));

function LocationOut() {
  return <output data-testid="notif-url">{useLocation().search}</output>;
}

beforeEach(() => {
  useEngagement.getState().resetEngagementData();
  useEngagement.getState().upsertNotifications([
    {
      id: "n-unread",
      category: "release",
      title: "별빛 기사 신작 공개",
      body: "1화가 올라왔어요.",
      href: "/",
      createdAt: "2026-11-01T10:00:00.000Z",
      readAt: null,
      archivedAt: null,
      snoozedUntil: null,
      sourceKey: "test:unread",
    },
    {
      id: "n-read",
      category: "market",
      title: "배경 에셋 정산 안내",
      body: "월간 내역이 도착했어요.",
      href: "/",
      createdAt: "2026-11-01T09:00:00.000Z",
      readAt: "2026-11-01T09:30:00.000Z",
      archivedAt: null,
      snoozedUntil: null,
      sourceKey: "test:read",
    },
  ]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function openMore() { fireEvent.keyDown(screen.getAllByRole("button", { name: "더보기" })[0]!, { key: "Enter" }); }
function openFilters() {
  const disclosure = screen.getByTestId("notification-filters-disclosure") as HTMLDetailsElement;
  disclosure.open = true;
  fireEvent.keyDown(screen.getByRole("button", { name: /알림 필터$/u }), { key: "Enter" });
}
function menuItem(name: string | RegExp) { return screen.getByRole("menuitem", { name }); }

describe("NotificationCenterPage URL deep-linking, search & archive-all-read", () => {
  it("hydrates filter from ?filter=unread, searches notifications, archives read items, and preserves all 8 filters", () => {
    render(
      <MemoryRouter initialEntries={["/notifications?filter=unread"]}>
        <NotificationCenterPage />
        <LocationOut />
      </MemoryRouter>,
    );

    openFilters();
    expect(screen.getAllByRole("menuitemcheckbox")).toHaveLength(8);
    expect(screen.getByRole("menuitemcheckbox", { checked: true }).textContent).toMatch(/^안 읽음/);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(screen.getByRole("article", { name: "별빛 기사 신작 공개" })).toBeTruthy();
    expect(screen.queryByRole("article", { name: "배경 에셋 정산 안내" })).toBeNull();

    openFilters();
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /^전체/ }));
    expect(screen.getByTestId("notif-url").textContent).toBe("");
    expect(screen.getByRole("article", { name: "배경 에셋 정산 안내" })).toBeTruthy();

    fireEvent.change(screen.getByTestId("notification-search-input"), {
      target: { value: "배경 에셋" },
    });
    expect(screen.getByTestId("notif-url").textContent).toContain("q=");
    expect(screen.queryByRole("article", { name: "별빛 기사 신작 공개" })).toBeNull();
    expect(screen.getByRole("article", { name: "배경 에셋 정산 안내" })).toBeTruthy();

    fireEvent.click(screen.getByTestId("notification-search-clear"));
    expect(screen.getByRole("article", { name: "별빛 기사 신작 공개" })).toBeTruthy();

    openMore();
    fireEvent.click(menuItem(/읽은 알림 보관/));
    expect(screen.queryByRole("article", { name: "배경 에셋 정산 안내" })).toBeNull();
    expect(screen.getByRole("article", { name: "별빛 기사 신작 공개" })).toBeTruthy();
  });
});
