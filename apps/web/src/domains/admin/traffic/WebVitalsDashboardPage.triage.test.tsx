// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { WebVitalsDashboardPage } from "./WebVitalsDashboardPage";

vi.mock("@/platform/use-api-resource", () => ({
  useApiResource: () => ({
    loading: false,
    error: null,
    reload: vi.fn(),
    data: {
      windowDays: 30,
      alerts: [],
      paths: [
        { path: "/studio", status: "fail", metrics: [{ metric: "LCP", p75: 3100, rating: "poor", samples: 48 }] },
        { path: "/discover", status: "pass", metrics: [{ metric: "LCP", p75: 1400, rating: "good", samples: 120 }] },
        { path: "/lists/indie", status: "insufficient", metrics: [{ metric: "LCP", p75: null, rating: "insufficient", samples: 2 }] },
      ],
    },
  }),
}));

describe("WebVitalsDashboardPage triage filters and path search", () => {
  it("filters paths by fail/pass/insufficient status and search query with reset recovery", () => {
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
