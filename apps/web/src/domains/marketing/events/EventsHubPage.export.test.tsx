// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { useToastStore } from "@/shared/lib/toast-store";

import { BETA_OPEN_EVENT } from "./event-catalog";
import {
  buildEventsHubCsv,
  filterMarketingEvents,
  parseEventsStatusFilterParam,
} from "./events-hub-csv";
import { EventsHubPage } from "./EventsHubPage";

vi.mock("@/domains/community/public/fan-cafe-panel", () => ({
  FanCafePanel: () => <div data-testid="fan-cafe-panel" />,
}));

vi.mock("@/shared/components/spatial-campus/CampusObjectSource", () => ({
  CampusObjectSource: () => null,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

function openMore() { fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" }); }

describe("EventsHubPage ?status & ?q deep-link filter + schedule CSV export", () => {
  class MockIntersectionObserver implements IntersectionObserver {
    readonly root: Element | Document | null = null;
    readonly rootMargin = "0px";
    readonly scrollMargin = "0px";
    readonly thresholds: readonly number[] = [0];
    disconnect(): void {}
    observe(): void {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
    unobserve(): void {}
  }

  beforeEach(() => {
    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
    act(() => {
      useI18n.getState().setLang("ko");
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("parses status filter, filters events, and escapes formulas in CSV", () => {
    expect(parseEventsStatusFilterParam("active")).toBe("active");
    expect(parseEventsStatusFilterParam("invalid")).toBe("all");

    const now = new Date("2026-12-06T00:00:00+09:00");
    expect(filterMarketingEvents([BETA_OPEN_EVENT], "active", "1년", now)).toHaveLength(1);
    expect(filterMarketingEvents([BETA_OPEN_EVENT], "ended", "", now)).toHaveLength(0);

    const csv = buildEventsHubCsv(
      [{ ...BETA_OPEN_EVENT, title: { ko: "=베타 오픈", en: "=Beta Open" } }],
      true,
      now,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=베타 오픈");
  });

  it("restores ?status=active from URL, copies link, and triggers 44px CSV export", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:events-hub");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/events?status=active"]}>
        <EventsHubPage />
      </MemoryRouter>,
    );

    const activeBtn = screen.getByTestId("events-hub-status-active");
    expect(activeBtn.getAttribute("aria-pressed")).toBe("true");
    expect(activeBtn.className).toContain("min-h-11");

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "이벤트 주소 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("status=active");

    await waitFor(() => expect(useToastStore.getState().toasts.map((item) => item.message)).toContain("주소 복사됨"));

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "공식 일정 CSV" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
