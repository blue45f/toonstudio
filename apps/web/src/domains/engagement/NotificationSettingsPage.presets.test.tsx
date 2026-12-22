// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useEngagement } from "./engagement-store";
import { buildNotificationSettingsCsv } from "./notification-settings-csv";
import { NotificationSettingsPage } from "./NotificationSettingsPage";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: () => undefined,
  useMetaRobots: () => undefined,
}));

vi.mock("./use-role-notification-settings", () => ({
  useRoleNotificationSettings: () => ({ settings: null }),
}));

function LocationOut() {
  return <output data-testid="notif-settings-url">{useLocation().search}</output>;
}

beforeEach(() => {
  vi.clearAllMocks();
  useEngagement.getState().resetEngagementData();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function openMenu(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
}

describe("NotificationSettingsPage focus presets, URL search & CSV export", () => {
  it("applies essential-only and mute-all presets, syncs category search, and builds UTF-8 BOM CSV", () => {
    render(
      <MemoryRouter initialEntries={["/settings/notifications"]}>
        <NotificationSettingsPage />
        <LocationOut />
      </MemoryRouter>,
    );

    openMenu("더보기");
    fireEvent.click(screen.getByRole("menuitem", { name: "핵심만 받기" }));
    const afterEssential = useEngagement.getState().notificationCategorySettings;
    expect(afterEssential.release).toBe(true);
    expect(afterEssential.production).toBe(true);
    expect(afterEssential.system).toBe(true);
    expect(afterEssential.community).toBe(false);
    expect(afterEssential.market).toBe(false);
    expect(afterEssential.availability).toBe(false);

    fireEvent.change(screen.getByTestId("notification-category-search"), {
      target: { value: "마감" },
    });
    expect(screen.getByTestId("notif-settings-url").textContent).toContain("q=");
    expect(screen.getAllByRole("switch")).toHaveLength(1);

    openMenu("더보기");
    fireEvent.click(screen.getByRole("menuitem", { name: "모두 끄기" }));
    expect(useEngagement.getState().notificationCategorySettings.production).toBe(false);

    const csv = buildNotificationSettingsCsv(afterEssential);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("production,제작,마감·검수·인수인계,켜짐");
    expect(csv).toContain("community,커뮤니티,팔로우·댓글·리스트 반응,꺼짐");
  });
});
