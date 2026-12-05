// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildAnalyticsCsv } from "./creator-analytics-csv";
import { CreatorAnalyticsPage } from "./CreatorAnalyticsPage";
import { buildClientMockAnalytics } from "./mock-analytics";

const api = vi.hoisted(() => ({
  state: {
    data: null as unknown,
    loading: false,
    error: null as string | null,
    notFound: false,
    appError: null,
    stale: false,
  },
  reload: vi.fn(),
}));

vi.mock("@/platform/use-api-resource", () => ({
  useApiResource: () => ({ ...api.state, reload: api.reload }),
}));

vi.mock("@/shared/lib/i18n", () => ({
  useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "ko" }),
  useT: () => (key: string, fallback?: string | Record<string, string | number>) =>
    typeof fallback === "string" ? fallback : key,
  registerI18nLocaleEntries: () => undefined,
  registerI18nEnglishSourceEntries: () => undefined,
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="analytics-url">{loc.pathname}{loc.search}</output>;
}

beforeEach(() => {
  api.state = {
    data: { ...buildClientMockAnalytics("90d"), mock: false },
    loading: false,
    error: null,
    notFound: false,
    appError: null,
    stale: false,
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("CreatorAnalyticsPage URL 쿼리 동기화 및 CSV·요약 복사", () => {
  it("?period=90d 진입 시 90일 구간을 복원하고 44px(min-h-11) 지표 요약 복사와 CSV 직렬화를 수행한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/creator/analytics?period=90d"]}>
        <CreatorAnalyticsPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(screen.getByRole("radio", { name: "90일" }).getAttribute("aria-checked")).toBe("true");

    const csvBtn = screen.getByTestId("creator-analytics-export-csv");
    const copyBtn = screen.getByTestId("creator-analytics-copy-summary");
    expect(csvBtn.className).toContain("min-h-11");
    expect(copyBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(String(writeText.mock.calls[0]?.[0])).toContain("[ToonStudio Analytics]");
    expect(copyBtn.textContent).toContain("지표 요약 복사됨");

    fireEvent.click(screen.getByRole("radio", { name: "7일" }));
    expect(screen.getByTestId("analytics-url").textContent).toContain("period=7d");

    const csv = buildAnalyticsCsv(buildClientMockAnalytics("30d"));
    expect(csv.startsWith("\uFEFFsection,episode_or_key")).toBe(true);
    expect(csv).toContain("kpi,views");
    expect(csv).toContain("episode,1,");
  });
});
