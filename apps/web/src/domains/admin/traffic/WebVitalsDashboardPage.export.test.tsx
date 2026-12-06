// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { WebVitalsReport } from "../admin-console-model";
import {
  buildWebVitalsReportCsv,
  parseWebVitalsDaysParam,
  parseWebVitalsStatusParam,
  readWebVitalsUrlState,
} from "./web-vitals-dashboard-csv";
import { WebVitalsDashboardPage } from "./WebVitalsDashboardPage";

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
  lastPath: "",
}));

vi.mock("@/platform/use-api-resource", () => ({
  useApiResource: (path: string) => {
    api.lastPath = path;
    return { ...api.state, reload: api.reload };
  },
}));

vi.mock("@/shared/lib/i18n", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useT: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/shared/components/ui/button-utils", () => ({
  buttonClass: () => "",
}));

const clipboardWrite = vi.fn(async (_text: string): Promise<void> => undefined);

const SAMPLE_REPORT: WebVitalsReport = {
  generatedAt: "2026-10-14T00:00:00.000Z",
  windowDays: 7,
  status: "regressed",
  paths: [
    {
      path: "/studio",
      status: "fail",
      metrics: [{ metric: "LCP", samples: 84, p75: 3200, rating: "poor", status: "fail" }],
    },
    {
      path: "/discover",
      status: "pass",
      metrics: [{ metric: "LCP", samples: 150, p75: 1300, rating: "good", status: "pass" }],
    },
  ],
  alerts: [
    {
      kind: "rating-regression",
      severity: "critical",
      path: "/studio",
      metric: "LCP",
      currentP75: 3200,
      previousP75: 1900,
      currentRating: "poor",
      previousRating: "good",
      message: "=회귀 감지 경고",
    },
  ],
};

beforeEach(() => {
  window.history.replaceState({}, "", "/admin/traffic");
  clipboardWrite.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), {
    clipboard: { writeText: clipboardWrite },
  }));
});

afterEach(() => {
  cleanup();
  api.state.data = null;
  api.state.error = null;
  api.lastPath = "";
  window.history.replaceState({}, "", "/");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("WebVitalsDashboardPage URL 상태 동기화 및 CSV 내보내기", () => {
  it("UTF-8 BOM과 수식 주입 방지 처리가 적용된 Web Vitals 실측 CSV를 생성한다", () => {
    const csv = buildWebVitalsReportCsv(SAMPLE_REPORT.paths, SAMPLE_REPORT.alerts, 7);
    expect(csv.startsWith("\uFEFF구분,경로,경로판정,지표,p75측정값,등급,표본수,회귀메시지,집계기간(일)\r\n")).toBe(true);
    expect(csv).toContain("'=회귀 감지 경고");
    expect(csv).toContain("/studio");

    expect(parseWebVitalsDaysParam("7")).toBe(7);
    expect(parseWebVitalsDaysParam("90")).toBe(90);
    expect(parseWebVitalsDaysParam("invalid")).toBe(30);
    expect(parseWebVitalsStatusParam("fail")).toBe("fail");
    expect(parseWebVitalsStatusParam("bad")).toBe("all");
    expect(readWebVitalsUrlState("?wvDays=90&wvStatus=pass&wvPath=/discover")).toEqual({
      days: 90,
      status: "pass",
      query: "/discover",
    });
  });

  it("window.location.search에서 기간·상태 필터를 복원·갱신하고 링크 복사 및 CSV 다운로드를 실행한다", async () => {
    const createUrl = vi.fn(() => "blob:web-vitals-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = vi.fn();
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    window.history.replaceState({}, "", "/admin/traffic?wvDays=7&wvStatus=fail");
    api.state.data = SAMPLE_REPORT;
    render(<WebVitalsDashboardPage />);

    expect(api.lastPath).toBe("/api/admin/traffic/web-vitals?days=7");
    expect(screen.getByLabelText("/studio 성능 실측")).toBeTruthy();
    expect(screen.queryByLabelText("/discover 성능 실측")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "90일" }));
    expect(window.location.search).toContain("wvDays=90");

    fireEvent.click(screen.getByRole("button", { name: "필터 링크 복사" }));
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(clipboardWrite.mock.calls[0]![0]).toContain("wvDays=90");
    expect(screen.getByRole("button", { name: "링크 복사됨" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "실측 CSV" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "toonstudio-web-vitals-7d.csv");
  });
});
