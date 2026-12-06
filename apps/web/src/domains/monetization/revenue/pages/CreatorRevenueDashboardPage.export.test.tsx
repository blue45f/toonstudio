// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { buildCreatorRevenueCsv } from "../models/creator-revenue-csv";
import { CreatorRevenueDashboardPage } from "./CreatorRevenueDashboardPage";

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({
    data: { user: { id: "creator-1", name: "작가" } },
    ready: true,
    status: "authenticated",
  }),
}));

function PeriodUrl() {
  return <output data-testid="revenue-url">{useLocation().search}</output>;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

const savedClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

afterEach(() => {
  if (savedClipboard) Object.defineProperty(navigator, "clipboard", savedClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  cleanup();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("CreatorRevenueDashboardPage period URL sync & settlement CSV export", () => {
  it("syncs ?period=3m|6m with URL, copies period link, and builds UTF-8 BOM settlement CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/creator/revenue?period=6m"]}>
        <CreatorRevenueDashboardPage />
        <PeriodUrl />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("revenue-period-6m").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("revenue-period-3m"));
    expect(screen.getByTestId("revenue-url").textContent).toBe("?period=3m");

    Object.assign(navigator, { clipboard: undefined });
    fireEvent.click(screen.getByTestId("revenue-copy-link"));
    const copyError = /주소를 복사하지 못했어요|Could not copy the link/u;
    await screen.findByText(copyError);
    Object.assign(navigator, { clipboard: { writeText } });
    fireEvent.click(screen.getByTestId("revenue-copy-link"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText(copyError)).toBeNull());
    const reject = vi.fn().mockRejectedValue(new Error("NotAllowedError"));
    Object.assign(navigator, { clipboard: { writeText: reject } });
    fireEvent.click(screen.getByTestId("revenue-copy-link"));
    await screen.findByText(copyError);
    expect(reject).toHaveBeenCalledOnce();
    expect(String(writeText.mock.calls[0]?.[0])).toContain("?period=3m");

    const csv = buildCreatorRevenueCsv({
      periodKey: "3m",
      totalAmount: 150000,
      netKrw: 138000,
      sources: [{ sourceId: "membership", label: "멤버십", amount: 150000, count: 12 }],
      monthly: [{ month: "2026-11", amount: 150000 }],
      isKo: true,
    });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("기간 합계,3m,150000");
    expect(csv).toContain("정산 예상액,3m,138000");
  });
});
