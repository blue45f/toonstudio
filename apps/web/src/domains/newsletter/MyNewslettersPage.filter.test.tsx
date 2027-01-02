// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { MyNewslettersPage } from "./MyNewslettersPage";
import { buildMyNewslettersCsv } from "./my-newsletters-csv";
import type { NewsletterSubscription } from "./newsletter-types";

const storeMocks = vi.hoisted(() => ({
  actorId: "reader-1" as string | null,
  setCadence: vi.fn(),
  unsubscribe: vi.fn(),
  subscriptions: [] as NewsletterSubscription[],
}));

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({
  useAuthActorId: () => storeMocks.actorId,
}));

vi.mock("./newsletter-subscription-client", () => ({
  fetchMyNewsletterSubscriptions: async () => [],
  unsubscribeFromAuthorNewsletter: async () => true,
  updateAuthorNewsletterCadence: async () => {
    throw new Error("unused");
  },
}));

vi.mock("./newsletter-store", () => ({
  useNewsletterHydrated: () => true,
  useNewsletterStore: (selector: (state: {
    subscriptions: NewsletterSubscription[];
    unsubscribe: typeof storeMocks.unsubscribe;
    setCadence: typeof storeMocks.setCadence;
  }) => unknown) =>
    selector({
      subscriptions: storeMocks.subscriptions,
      unsubscribe: storeMocks.unsubscribe,
      setCadence: storeMocks.setCadence,
    }),
}));

function LocationOut() {
  return <output data-testid="newsletter-url">{useLocation().search}</output>;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  storeMocks.actorId = "reader-1";
  storeMocks.setCadence.mockReset();
  storeMocks.unsubscribe.mockReset();
  storeMocks.subscriptions = [
    { readerId: "reader-1", authorName: "달빛작가", cadence: "weekly", subscribedAt: "2026-10-01T00:00:00.000Z" },
    { readerId: "reader-1", authorName: "불꽃화백", cadence: "instant", subscribedAt: "2026-10-05T00:00:00.000Z" },
  ];
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("MyNewslettersPage URL cadence filter, batch calm mode & CSV export", () => {
  it("filters by cadence and author search in URL, converts instant subscriptions to weekly, and builds CSV", () => {
    render(
      <MemoryRouter initialEntries={["/newsletter"]}>
        <MyNewslettersPage />
        <LocationOut />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("newsletter-summary").textContent).toContain("2 / 2");

    fireEvent.click(screen.getByTestId("newsletter-filter-instant"));
    expect(screen.getByTestId("newsletter-url").textContent).toBe("?cadence=instant");
    expect(screen.queryByTestId("newsletter-item-달빛작가")).toBeNull();
    expect(screen.getByTestId("newsletter-item-불꽃화백")).toBeTruthy();

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "구독 목록 CSV 저장" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "전체 주 1회 묶음으로 전환" }));
    expect(storeMocks.setCadence).toHaveBeenCalledWith("불꽃화백", "reader-1", "weekly");

    fireEvent.click(screen.getByTestId("newsletter-filter-all"));
    fireEvent.change(screen.getByTestId("newsletter-author-search"), {
      target: { value: "달빛" },
    });
    expect(screen.getByTestId("newsletter-item-달빛작가")).toBeTruthy();
    expect(screen.queryByTestId("newsletter-item-불꽃화백")).toBeNull();

    const csv = buildMyNewslettersCsv(storeMocks.subscriptions, true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("달빛작가,주 1회 묶음");
    expect(csv).toContain("불꽃화백,새 화마다 바로");
  });
});
