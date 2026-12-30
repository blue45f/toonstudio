// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import type { EngagementNotification } from "./engagement-model";
import { useEngagement } from "./engagement-store";
import { NotificationCenterPage } from "./NotificationCenterPage";

import {
  CREATOR_ROLE_NOTIFICATION_EVENTS,
  type CreatorRoleNotificationEvent,
} from "@/shared/lib/creator-role-workspace-contract";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: () => undefined,
  useMetaRobots: () => undefined,
}));

const roleSettingsState = vi.hoisted(() => ({
  settings: null as Readonly<Record<CreatorRoleNotificationEvent, boolean>> | null,
}));

vi.mock("./use-role-notification-settings", () => ({
  useRoleNotificationSettings: () => ({ settings: roleSettingsState.settings }),
}));

function makeNotification(index: number): EngagementNotification {
  return {
    id: `notice-${index}`,
    category: "system",
    title: `알림 ${index}`,
    body: `본문 ${index}`,
    href: "/",
    createdAt: new Date(Date.UTC(2026, 8, 29, 12, 0, index % 60, index)).toISOString(),
    readAt: null,
    archivedAt: null,
    snoozedUntil: null,
    sourceKey: `test:${index}`,
  };
}

function seedNotifications(count: number): void {
  useEngagement
    .getState()
    .upsertNotifications(Array.from({ length: count }, (_, index) => makeNotification(index)));
}

function cardCount(container: HTMLElement): number {
  return container.querySelectorAll("article[aria-label]").length;
}

function renderPage(initialPath = "/notifications") {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <NotificationCenterPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useEngagement.getState().resetEngagementData();
});
afterEach(cleanup);

function openMore() { fireEvent.keyDown(screen.getAllByRole("button", { name: "더보기" })[0]!, { key: "Enter" }); }
function menuItem(name: string | RegExp) { return screen.getByRole("menuitem", { name }); }

describe("NotificationCenterPage PAGE_SIZE 페이지네이션", () => {
  it("처음에는 50개만 렌더하고 나머지는 더 보기로 남긴다", () => {
    seedNotifications(120);

    const { container } = renderPage();

    expect(cardCount(container)).toBe(50);
    const moreButton = screen.getByRole("button", { name: /더 보기/ });
    expect(moreButton.textContent).toContain("남은 70개");
  });

  it("더 보기를 누르면 50개씩 추가로 렌더한다", () => {
    seedNotifications(120);

    const { container } = renderPage();

    fireEvent.click(screen.getByRole("button", { name: /더 보기/ }));
    expect(cardCount(container)).toBe(100);
    expect(screen.getByRole("button", { name: /더 보기/ }).textContent).toContain("남은 20개");

    fireEvent.click(screen.getByRole("button", { name: /더 보기/ }));
    expect(cardCount(container)).toBe(120);
    expect(screen.queryByRole("button", { name: /더 보기/ })).toBeNull();
  });

  it("50개 이하면 더 보기 버튼을 렌더하지 않는다", () => {
    seedNotifications(50);

    const { container } = renderPage();

    expect(cardCount(container)).toBe(50);
    expect(screen.queryByRole("button", { name: /더 보기/ })).toBeNull();
  });

  it("종류별 수신 설정은 인라인 섹션이 아니라 설정 페이지 링크로 제공한다", () => {
    seedNotifications(3);

    renderPage();

    openMore();
    expect(menuItem(/알림 설정/).getAttribute("href")).toBe("/settings/notifications");
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
    expect(screen.queryByText("종류별 알림 받기")).toBeNull();
  });
});

function settingsHiding(
  ...events: CreatorRoleNotificationEvent[]
): Readonly<Record<CreatorRoleNotificationEvent, boolean>> {
  return Object.fromEntries(
    CREATOR_ROLE_NOTIFICATION_EVENTS.map((event) => [event, !events.includes(event)]),
  ) as Record<CreatorRoleNotificationEvent, boolean>;
}

function makeProductionNotification(
  bucket: string,
  overrides: Partial<EngagementNotification> = {},
): EngagementNotification {
  return {
    id: `production:project-1:task-${bucket}:${bucket}`,
    category: "production",
    title: `제작 알림 ${bucket}`,
    body: "본문",
    href: "/production/projects/project-1/overview",
    createdAt: "2026-09-29T12:00:00.000Z",
    readAt: null,
    archivedAt: null,
    snoozedUntil: null,
    sourceKey: `production-inbox:project-1:task-${bucket}:${bucket}`,
    ...overrides,
  };
}

describe("NotificationCenterPage 직군 알림 설정 연동", () => {
  beforeEach(() => {
    roleSettingsState.settings = null;
  });

  it("꺼진 직군 이벤트에 대응하는 제작 알림을 기본 목록에서 숨기고 안내한다", () => {
    roleSettingsState.settings = settingsHiding("review-request");
    useEngagement.getState().upsertNotifications([
      makeProductionNotification("review"),
      makeProductionNotification("ready"),
    ]);

    const { container } = renderPage();

    expect(screen.queryByText("제작 알림 review")).toBeNull();
    expect(screen.getByText("제작 알림 ready")).toBeTruthy();
    expect(screen.getByText(/직군 알림 설정으로 제작 알림 1건이 숨겨져 있어요/)).toBeTruthy();
    expect(cardCount(container)).toBe(1);
  });

  it("모두 보기를 누르면 숨긴 알림이 다시 보이고 토글로 되돌릴 수 있다", () => {
    roleSettingsState.settings = settingsHiding("review-request");
    useEngagement.getState().upsertNotifications([
      makeProductionNotification("review"),
      makeProductionNotification("ready"),
    ]);

    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "모두 보기" }));

    expect(screen.getByText("제작 알림 review")).toBeTruthy();
    expect(screen.getByText("제작 알림 ready")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "직군 설정 적용" }));
    expect(screen.queryByText("제작 알림 review")).toBeNull();
  });

  it("보관한 알림은 직군 설정과 무관하게 보관함에서 보인다", () => {
    roleSettingsState.settings = settingsHiding("review-request");
    const item = makeProductionNotification("review");
    useEngagement.getState().upsertNotifications([item]);
    useEngagement.getState().archiveNotification(item.id);

    renderPage();
    const filterDisclosure = screen.getByTestId("notification-filters-disclosure") as HTMLDetailsElement;
    expect(filterDisclosure.open).toBe(false);
    filterDisclosure.open = true;
    fireEvent.keyDown(screen.getByRole("button", { name: /알림 필터$/u }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /^보관/ }));

    expect(screen.getByText("제작 알림 review")).toBeTruthy();
  });

  it("모두 읽음 단일 주 CTA와 닫힌 단일 깊이 세부 필터를 제공한다", () => {
    seedNotifications(2);
    renderPage();

    const markAllBtn = screen.getByRole("button", { name: "모두 읽음" });
    expect(markAllBtn).toHaveProperty("disabled", false);
    const filterDisclosure = screen.getByTestId("notification-filters-disclosure") as HTMLDetailsElement;
    expect(filterDisclosure.open).toBe(false);
    expect(filterDisclosure.querySelector("details")).toBeNull();

    fireEvent.click(markAllBtn);
    expect(screen.getByRole("button", { name: "모두 읽음" })).toHaveProperty("disabled", true);
  });

  it("직군 설정이 없으면 제작 알림을 숨기지 않고 안내도 없다", () => {
    useEngagement.getState().upsertNotifications([
      makeProductionNotification("review"),
      makeProductionNotification("ready"),
    ]);

    renderPage();

    expect(screen.getByText("제작 알림 review")).toBeTruthy();
    expect(screen.queryByText(/직군 알림 설정으로/)).toBeNull();
  });
});

describe("저장된 연재 예정 알림의 언어", () => {
  it("네트워크 없이 영어에서 한국어로 바꾸고 기존 상태를 보존한다", () => {
    const previous = useI18n.getState().lang;
    try {
      useI18n.setState({ lang: "en" });
      const notice: EngagementNotification = {
        ...makeNotification(1), category: "release", sourceKey: "catalog-release:title:2026-11-05",
        title: "My title is scheduled for today", body: "Based on the listed serialization schedule.",
        readAt: "2026-11-05T00:00:00Z", archivedAt: null, snoozedUntil: null,
      };
      useEngagement.getState().upsertNotifications([notice]);
      renderPage();
      expect(screen.getByRole("article", { name: notice.title })).toBeTruthy();
      const stored = useEngagement.getState().notifications;
      act(() => useI18n.setState({ lang: "ko" }));
      expect(screen.getByRole("article", { name: "My title 오늘 연재 예정" })).toBeTruthy();
      expect(screen.getByText("등록된 연재 요일 메타데이터 기준이에요. 새 회차 공개 여부는 제공 플랫폼에서 확인해 주세요.")).toBeTruthy();
      expect(useEngagement.getState().notifications).toBe(stored);
    } finally { act(() => useI18n.setState({ lang: previous })); }
  });
  it("언어를 바꾸면 현재 검색어로 연재 예정 알림을 다시 거른다", () => {
    const previous = useI18n.getState().lang;
    try {
      useI18n.setState({ lang: "en" });
      const notice: EngagementNotification = {
        ...makeNotification(1), category: "release", sourceKey: "catalog-release:title:2026-11-05",
        scheduledTitleName: "My title", title: "My title is scheduled for today",
        body: "Based on the listed serialization schedule.",
      };
      useEngagement.getState().upsertNotifications([notice]);
      renderPage("/notifications?q=scheduled+for+today");
      expect(screen.getByRole("article", { name: notice.title })).toBeTruthy();
      const stored = useEngagement.getState().notifications;

      act(() => useI18n.setState({ lang: "ko" }));
      expect(screen.queryByRole("article", { name: "My title 오늘 연재 예정" })).toBeNull();
      expect(screen.getByTestId("notification-search-empty")).toBeTruthy();
      expect(useEngagement.getState().notifications).toBe(stored);

      act(() => useI18n.setState({ lang: "en" }));
      expect(screen.getByRole("article", { name: notice.title })).toBeTruthy();
      expect(screen.queryByTestId("notification-search-empty")).toBeNull();
      expect(useEngagement.getState().notifications).toBe(stored);
    } finally { act(() => useI18n.setState({ lang: previous })); }
  });
});

describe("NotificationCenterPage 따뜻한 빈 상태 삽화", () => {
  it("빈 알림 화면에서 고요한 화실 책상 삽화와 안심 안내·단일 CTA·텔레메트리·히어로 계약을 유지한다", () => {
    renderPage();
    const empty = screen.getByTestId("notification-empty-state");
    const image = empty.querySelector("img");
    expect(image?.getAttribute("src")).toBe("/brand/atelier-editorial/atelier-spot-empty-notifications.webp");
    expect(image?.getAttribute("width")).toBe("1280");
    expect(image?.getAttribute("height")).toBe("720");
    expect(empty.textContent).toContain("모든 소식을 챙겨 보셨어요");
    expect(screen.getByRole("link", { name: "연재 알림 설정하기" }).getAttribute("href")).toBe("/library?tab=alerts");
    expect(screen.getByRole("button", { name: "모두 읽음" })).toHaveProperty("disabled", true);
    expect(screen.getByTestId("notification-center-atelier-hero")).toBeTruthy();
    expect(screen.getByTestId("notification-center-telemetry-hud")).toBeTruthy();
    const disclosure = screen.getByTestId("notification-filters-disclosure") as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    expect(disclosure.querySelector("details")).toBeNull();
  });

  it("영어 빈 알림 화면에는 한글이 섞이지 않고 이미지 오류 시 아이콘 폴백으로 복구한다", () => {
    const previous = useI18n.getState().lang;
    try {
      useI18n.setState({ lang: "en" });
      renderPage();
      const empty = screen.getByTestId("notification-empty-state");
      expect(empty.textContent ?? "").not.toMatch(/[가-힣]/u);
      const image = empty.querySelector("img");
      if (!image) throw new Error("알림 빈 상태 그림이 없습니다.");
      fireEvent.error(image);
      expect(empty.querySelector("img")).toBeNull();
      expect(screen.getByRole("link", { name: "Set up release alerts" })).toBeTruthy();
    } finally {
      act(() => useI18n.setState({ lang: previous }));
    }
  });
});
