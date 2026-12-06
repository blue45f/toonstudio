import {
  formatWebVitalValue,
  webVitalRatingLabel,
  type WebVitalsAlert,
  type WebVitalsPathSummary,
} from "../admin-console-model";

export type WebVitalsRangeDays = 7 | 30 | 90;
export type WebVitalsTriageStatus = "all" | "fail" | "pass" | "insufficient";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeWebVitalsCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = FORMULA_PREFIX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseWebVitalsDaysParam(raw: string | null): WebVitalsRangeDays {
  if (raw === "7") return 7;
  if (raw === "90") return 90;
  return 30;
}

export function parseWebVitalsStatusParam(raw: string | null): WebVitalsTriageStatus {
  if (raw === "fail" || raw === "pass" || raw === "insufficient") {
    return raw;
  }
  return "all";
}

export function readWebVitalsUrlState(search: string): {
  readonly days: WebVitalsRangeDays;
  readonly status: WebVitalsTriageStatus;
  readonly query: string;
} {
  const params = new URLSearchParams(search);
  return {
    days: parseWebVitalsDaysParam(params.get("wvDays")),
    status: parseWebVitalsStatusParam(params.get("wvStatus")),
    query: params.get("wvPath") ?? "",
  };
}

export function syncWebVitalsUrlState(nextState: {
  readonly days: WebVitalsRangeDays;
  readonly status: WebVitalsTriageStatus;
  readonly query: string;
}): void {
  if (typeof window === "undefined" || !window.history?.replaceState) return;
  const params = new URLSearchParams(window.location.search);
  if (nextState.days === 30) params.delete("wvDays");
  else params.set("wvDays", String(nextState.days));
  if (nextState.status === "all") params.delete("wvStatus");
  else params.set("wvStatus", nextState.status);
  if (nextState.query.trim()) params.set("wvPath", nextState.query);
  else params.delete("wvPath");
  const qs = params.toString();
  const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
  window.history.replaceState(window.history.state, "", nextUrl);
}

export function buildWebVitalsReportCsv(
  paths: readonly WebVitalsPathSummary[],
  alerts: readonly WebVitalsAlert[],
  windowDays: number,
): string {
  const header = [
    "구분",
    "경로",
    "경로판정",
    "지표",
    "p75측정값",
    "등급",
    "표본수",
    "회귀메시지",
    "집계기간(일)",
  ];

  const alertRows = alerts.map((alert) => [
    "회귀경보",
    alert.path,
    alert.severity === "critical" ? "심각" : "주의",
    alert.metric,
    formatWebVitalValue(alert.metric, alert.currentP75),
    alert.currentRating ? webVitalRatingLabel(alert.currentRating) : "",
    "",
    alert.message,
    windowDays,
  ]);

  const metricRows: (string | number)[][] = [];
  for (const summary of paths) {
    const pathStatus =
      summary.status === "pass" ? "기준 통과" : summary.status === "fail" ? "기준 미달" : "표본 부족";
    for (const metric of summary.metrics) {
      metricRows.push([
        "경로지표",
        summary.path,
        pathStatus,
        metric.metric,
        formatWebVitalValue(metric.metric, metric.p75),
        webVitalRatingLabel(metric.rating),
        metric.samples,
        "",
        windowDays,
      ]);
    }
  }

  const lines = [header, ...alertRows, ...metricRows].map((cols) =>
    cols.map(escapeWebVitalsCsvCell).join(","),
  );
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadWebVitalsCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
