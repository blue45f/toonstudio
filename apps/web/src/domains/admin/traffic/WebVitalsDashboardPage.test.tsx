// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WebVitalsDashboardPage } from "./WebVitalsDashboardPage";
import type { WebVitalsReport } from "../admin-console-model";

const api = vi.hoisted(() => ({
  state: {
    data: null as WebVitalsReport | null,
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

vi.mock("@/shared/lib/i18n", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  // 상태 문구 사전 모듈이 import 시점에 등록 함수를, 렌더 중에는 번역 해석 함수를 쓴다 — 번역기만 바꾸고 나머지는 실제 모듈을 쓴다.
  useT: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/shared/components/ui/button-utils", () => ({
  buttonClass: () => "",
}));

afterEach(() => {
  cleanup();
  api.state.data = null;
  api.state.error = null;
});

const REGRESSED_REPORT: WebVitalsReport = {
  generatedAt: "2026-10-14T00:00:00.000Z",
  windowDays: 30,
  status: "regressed",
  paths: [
    {
      path: "/",
      status: "fail",
      metrics: [
        { metric: "LCP", samples: 120, p75: 4_500, rating: "poor", status: "fail" },
        { metric: "CLS", samples: 120, p75: 0.05, rating: "good", status: "pass" },
        { metric: "INP", samples: 4, p75: null, rating: null, status: "insufficient-data" },
      ],
    },
  ],
  alerts: [
    {
      kind: "rating-regression",
      severity: "critical",
      path: "/",
      metric: "LCP",
      currentP75: 4_500,
      previousP75: 2_000,
      currentRating: "poor",
      previousRating: "good",
      message: "/ LCP p75가 2000ms에서 4500ms로 나빠졌어요.",
    },
  ],
};

describe("WebVitalsDashboardPage (G6)", () => {
  it("shows regression alerts first, then per-path p75 with ratings", () => {
    api.state.data = REGRESSED_REPORT;
    render(<WebVitalsDashboardPage />);

    expect(screen.getByText("회귀 경보 1건")).toBeTruthy();
    expect(screen.getByText(/LCP p75가 2000ms에서 4500ms로 나빠졌어요/)).toBeTruthy();
    expect(screen.getByText("4.50초")).toBeTruthy();
    expect(screen.getByText("나쁨")).toBeTruthy();
    expect(screen.getByText("기준 미달")).toBeTruthy();
  });

  it("renders insufficient-data metrics without inventing numbers", () => {
    api.state.data = REGRESSED_REPORT;
    render(<WebVitalsDashboardPage />);

    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "성능 실측 (Core Web Vitals)",
      }),
    ).toBeTruthy();
    const insufficientBadge = screen.getByText("표본 부족");
    expect(insufficientBadge.className).toContain("bg-raised");
    expect(insufficientBadge.className).toContain("text-fg-2");
    expect(screen.getByText("표본 4건")).toBeTruthy();
  });

  it("shows an honest empty state before any field data exists", () => {
    api.state.data = {
      generatedAt: "2026-10-14T00:00:00.000Z",
      windowDays: 30,
      status: "insufficient-data",
      paths: [],
      alerts: [],
    };
    render(<WebVitalsDashboardPage />);

    expect(
      screen.getByText(/아직 수집된 실측 데이터가 없어요/),
    ).toBeTruthy();
    expect(screen.queryByText(/회귀 경보/)).toBeNull();
  });

  it("offers a retry when the report fails to load", () => {
    api.state.error = "network";
    render(<WebVitalsDashboardPage />);

    expect(screen.getByText(/성능 실측을 불러오지 못했어요/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "다시 불러오기" })).toBeTruthy();
  });

  it("filters paths by fail/pass/insufficient status and search query with reset recovery", () => {
    api.state.data = {
      generatedAt: "2026-10-14T00:00:00.000Z",
      windowDays: 30,
      status: "regressed",
      alerts: [],
      paths: [
        { path: "/studio", status: "fail", metrics: [{ metric: "LCP", p75: 3100, rating: "poor", samples: 48, status: "fail" }] },
        { path: "/discover", status: "pass", metrics: [{ metric: "LCP", p75: 1400, rating: "good", samples: 120, status: "pass" }] },
        { path: "/lists/indie", status: "insufficient-data", metrics: [{ metric: "LCP", p75: null, rating: null, samples: 2, status: "insufficient-data" }] },
      ],
    };
    render(<WebVitalsDashboardPage />);

    expect(screen.getByTestId("web-vitals-filter-all").textContent).toContain("3");
    expect(screen.getByTestId("web-vitals-filter-fail").textContent).toContain("1");

    fireEvent.click(screen.getByTestId("web-vitals-filter-fail"));
    expect(screen.getByLabelText("/studio 성능 실측")).toBeTruthy();
    expect(screen.queryByLabelText("/discover 성능 실측")).toBeNull();

    fireEvent.change(screen.getByTestId("web-vitals-path-search"), { target: { value: "/nonexistent" } });
    expect(screen.getByTestId("web-vitals-filtered-empty")).toBeTruthy();

    fireEvent.click(screen.getByText("필터 초기화"));
    expect(screen.getByLabelText("/discover 성능 실측")).toBeTruthy();
    expect(screen.getByLabelText("/lists/indie 성능 실측")).toBeTruthy();
  });
});
