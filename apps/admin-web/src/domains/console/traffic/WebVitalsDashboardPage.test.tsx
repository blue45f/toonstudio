// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildWebVitalsReportCsv,
  parseWebVitalsDaysParam,
  parseWebVitalsDeviceParam,
  parseWebVitalsStatusParam,
  readWebVitalsUrlState,
  type WebVitalsReport,
} from "../admin-console-model";

import { WebVitalsDashboardPage } from "./WebVitalsDashboardPage";

import type { ReactNode } from "react";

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

vi.mock("../../../platform/http/web-api", () => ({
  useApiResource: (path: string) => {
    api.lastPath = path;
    return { ...api.state, reload: api.reload };
  },
}));

vi.mock("../../../shared/lib/i18n", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  // 상태 문구 사전 모듈이 import 시점에 등록 함수를, 렌더 중에는 번역 해석 함수를 쓴다 — 번역기만 바꾸고 나머지는 실제 모듈을 쓴다.
  useT: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock("../../../shared/ui/section", () => ({
  Container: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("../../../shared/ui/button-utils", () => ({
  buttonClass: () => "",
}));

const clipboardWrite = vi.fn(async (_text: string): Promise<void> => undefined);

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

  it("UTF-8 BOM과 수식 주입 방지 처리가 적용된 Web Vitals 실측 CSV를 생성한다", () => {
    const csv = buildWebVitalsReportCsv(
      REGRESSED_REPORT.paths,
      [{ ...REGRESSED_REPORT.alerts[0]!, message: "=회귀 감지 경고" }],
      7,
    );
    expect(csv.startsWith("\uFEFF구분,경로,경로판정,지표,p75측정값,등급,표본수,회귀메시지,집계기간(일)\r\n")).toBe(true);
    expect(csv).toContain("'=회귀 감지 경고");
    expect(parseWebVitalsDaysParam("7")).toBe(7);
    expect(parseWebVitalsDaysParam("90")).toBe(90);
    expect(parseWebVitalsDaysParam("invalid")).toBe(30);
    expect(parseWebVitalsStatusParam("fail")).toBe("fail");
    expect(parseWebVitalsStatusParam("bad")).toBe("all");
    expect(readWebVitalsUrlState("?wvDays=90&wvStatus=pass&wvPath=/discover")).toEqual({
      days: 90,
      status: "pass",
      query: "/discover",
      deviceType: "all",
    });
  });

  it("window.location.search에서 기간·상태 필터를 복원·갱신하고 링크 복사 및 CSV 다운로드를 실행한다", async () => {
    const clipboardWrite = vi.fn(async (_text: string): Promise<void> => undefined);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), {
      clipboard: { writeText: clipboardWrite },
    }));
    const createUrl = vi.fn(() => "blob:web-vitals-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = vi.fn();
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    window.history.replaceState({}, "", "/admin/traffic?wvDays=7&wvStatus=fail");
    api.state.data = {
      ...REGRESSED_REPORT,
      windowDays: 7,
      paths: [
        { path: "/studio", status: "fail", metrics: [{ metric: "LCP", samples: 84, p75: 3200, rating: "poor", status: "fail" }] },
        { path: "/discover", status: "pass", metrics: [{ metric: "LCP", samples: 150, p75: 1300, rating: "good", status: "pass" }] },
      ],
    };
    render(<WebVitalsDashboardPage />);

    expect(api.lastPath).toBe("/api/admin/traffic/web-vitals?days=7");
    expect(screen.getByLabelText("/studio 성능 실측")).toBeTruthy();
    expect(screen.queryByLabelText("/discover 성능 실측")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "90일" }));
    expect(window.location.search).toContain("wvDays=90");

    fireEvent.click(screen.getByRole("button", { name: "필터 링크 복사" }));
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(clipboardWrite.mock.calls[0]![0]).toContain("wvDays=90");
    expect(await screen.findByRole("button", { name: "링크 복사됨" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "실측 CSV" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "toonstudio-web-vitals-all-7d.csv");
  });

  it("모바일 링크를 복원하고 표본이 없어도 기기를 바꾸며 다른 URL 조건을 보존한다", async () => {
    window.history.replaceState({}, "", "/admin/analytics/traffic?keep=1&wvDays=7&wvStatus=fail&wvPath=%2Fdiscover&wvDevice=mobile#web-vitals");
    api.state.data = { ...REGRESSED_REPORT, deviceType: "mobile", paths: [], alerts: [] };
    render(<WebVitalsDashboardPage />);
    expect(api.lastPath).toBe("/api/admin/traffic/web-vitals?days=7&deviceType=mobile");
    expect(screen.getByRole("combobox", { name: "성능 실측 기기" })).toHaveProperty("value", "mobile");
    expect(screen.getByText(/아직 수집된 실측 데이터가 없어요/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "필터 링크 복사" }));
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(clipboardWrite.mock.calls[0]?.[0]).toContain("wvDevice=mobile#web-vitals");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "desktop" } });
    expect(api.lastPath).toBe("/api/admin/traffic/web-vitals?days=7&deviceType=desktop");
    expect(window.location.search).toContain("wvDevice=desktop");
    expect(window.location.search).toContain("keep=1");
    expect(window.location.search).toContain("wvStatus=fail");
    expect(window.location.hash).toBe("#web-vitals");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "all" } });
    expect(api.lastPath).toBe("/api/admin/traffic/web-vitals?days=7");
    expect(window.location.search).not.toContain("wvDevice");
  });

  it("기기 필터를 확인하지 않은 API 응답을 모바일 실측으로 표시하거나 내보내지 않는다", () => {
    window.history.replaceState({}, "", "/admin/analytics/traffic?wvDevice=mobile");
    api.state.data = REGRESSED_REPORT;
    render(<WebVitalsDashboardPage />);
    expect(screen.getByText(/기기 조건을 확인할 수 없어요/)).toBeTruthy();
    expect(screen.queryByText("4.50초")).toBeNull();
    expect(screen.getByRole("button", { name: "실측 CSV" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "다시 불러오기" })).toBeTruthy();
  });

  it("CSV 모든 행에 서버가 반환한 기기와 집계기준시각을 기록한다", () => {
    const csv = buildWebVitalsReportCsv(REGRESSED_REPORT.paths, REGRESSED_REPORT.alerts, 7, {
      deviceType: "mobile", generatedAt: REGRESSED_REPORT.generatedAt,
    });
    const [header, ...rows] = csv.split("\r\n");
    expect(header).toContain("집계기간(일),기기,집계기준시각");
    expect(rows.length).toBe(4);
    for (const row of rows) expect(row).toMatch(new RegExp(`,7,mobile,${REGRESSED_REPORT.generatedAt}$`));
    expect(parseWebVitalsDeviceParam("mobile")).toBe("mobile");
    expect(parseWebVitalsDeviceParam("tablet")).toBe("tablet");
    expect(parseWebVitalsDeviceParam("unknown")).toBe("all");
  });
});

const EXPORT_SAMPLE_REPORT: WebVitalsReport = {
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

describe("WebVitalsDashboardPage URL 상태 동기화 및 CSV 내보내기", () => {
  it("UTF-8 BOM과 수식 주입 방지 처리가 적용된 Web Vitals 실측 CSV를 생성한다", () => {
    const csv = buildWebVitalsReportCsv(EXPORT_SAMPLE_REPORT.paths, EXPORT_SAMPLE_REPORT.alerts, 7);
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
      deviceType: "all",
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
    api.state.data = EXPORT_SAMPLE_REPORT;
    render(<WebVitalsDashboardPage />);

    expect(api.lastPath).toBe("/api/admin/traffic/web-vitals?days=7");
    expect(screen.getByLabelText("/studio 성능 실측")).toBeTruthy();
    expect(screen.queryByLabelText("/discover 성능 실측")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "90일" }));
    expect(window.location.search).toContain("wvDays=90");

    fireEvent.click(screen.getByRole("button", { name: "필터 링크 복사" }));
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(clipboardWrite.mock.calls[0]![0]).toContain("wvDays=90");
    expect(await screen.findByRole("button", { name: "링크 복사됨" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "실측 CSV" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "toonstudio-web-vitals-all-7d.csv");
  });
});
