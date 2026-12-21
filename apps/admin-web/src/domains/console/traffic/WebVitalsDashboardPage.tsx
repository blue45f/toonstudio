import { AlertTriangle, Download, Gauge, Link2, RefreshCw, Search } from "lucide-react";
import { useMemo, useState } from "react";

import { useApiResource } from "../../../platform/http/web-api";
import { useT } from "../../../shared/lib/i18n";
import { copyText } from "../../../shared/lib/utils";
import { buttonClass } from "../../../shared/ui/button-utils";
import { Container } from "../../../shared/ui/section";
import {
  buildWebVitalsReportCsv,
  downloadAdminCsv as downloadWebVitalsCsv,
  formatWebVitalValue,
  parseWebVitalsDeviceParam,
  readWebVitalsUrlState,
  syncWebVitalsUrlState,
  webVitalRatingLabel,
  webVitalRatingTone,
  type WebVitalsAlert,
  type WebVitalsDeviceType,
  type WebVitalsPathSummary,
  type WebVitalsRangeDays,
  type WebVitalsReport,
  type WebVitalsTriageStatus,
} from "../admin-console-model";
import { adminRestStatusText } from "../admin-i18n-loader";
import { AdminConsoleVisualHud } from "../components/AdminConsoleVisualHud";

const RANGE_OPTIONS: readonly WebVitalsRangeDays[] = [7, 30, 90];
const DEVICE_OPTIONS: readonly WebVitalsDeviceType[] = ["all", "mobile", "desktop", "tablet"];
const DEVICE_LABELS: Record<WebVitalsDeviceType, string> = {
  all: "전체 기기", mobile: "모바일", desktop: "PC", tablet: "태블릿",
};

const TRIAGE_STATUS_OPTIONS: readonly {
  readonly id: WebVitalsTriageStatus;
  readonly label: string;
}[] = [
  { id: "all", label: "전체" },
  { id: "fail", label: "기준 미달" },
  { id: "pass", label: "기준 통과" },
  { id: "insufficient", label: "표본 부족" },
];

const TONE_CLASS: Record<"good" | "warn" | "bad" | "muted", string> = {
  good: "border border-good/30 bg-good/15 text-good",
  warn: "border border-warn/30 bg-warn/15 text-warn",
  bad: "border border-bad/30 bg-bad/15 text-bad",
  muted: "border border-line bg-raised text-fg-2",
};

function AlertList({ alerts }: { alerts: WebVitalsAlert[] }) {
  if (alerts.length === 0) return null;
  return (
    <section aria-label="성능 회귀 경보" className="mt-6">
      <h2 className="flex items-center gap-2 text-base font-semibold text-bad">
        <AlertTriangle className="h-5 w-5" aria-hidden />
        회귀 경보 {alerts.length}건
      </h2>
      <ul className="mt-3 space-y-2">
        {alerts.map((alert) => (
          <li
            key={`${alert.path}-${alert.metric}-${alert.kind}`}
            className={
              alert.severity === "critical"
                ? "rounded-xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-fg"
                : "rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-fg"
            }
          >
            <span className="font-semibold">
              {alert.severity === "critical" ? "심각" : "주의"} · {alert.path} {alert.metric}
            </span>
            <span className="ml-2">{alert.message}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const VITAL_LIMITS: Readonly<Record<string, { readonly good: number; readonly poor: number }>> = {
  LCP: { good: 2_500, poor: 4_000 },
  CLS: { good: 0.1, poor: 0.25 },
  INP: { good: 200, poor: 500 },
};

function WebVitalGaugeBar({ metric, p75 }: { readonly metric: string; readonly p75: number | null }) {
  const limits = VITAL_LIMITS[metric.toUpperCase()];
  if (!limits) return null;
  const maxScale = limits.poor * 1.25;
  const goodEnd = Math.round((limits.good / maxScale) * 120);
  const poorStart = Math.round((limits.poor / maxScale) * 120);
  const markerX = p75 === null ? null : Math.min(116, Math.max(4, Math.round((p75 / maxScale) * 120)));
  return (
    <svg viewBox="0 0 120 12" className="mt-2 h-3 w-full text-fg" aria-hidden="true">
      <rect x="0" y="4" width={goodEnd} height="4" rx="2" fill="var(--color-good)" fillOpacity="0.65" />
      <rect x={goodEnd} y="4" width={poorStart - goodEnd} height="4" fill="var(--color-warn)" fillOpacity="0.65" />
      <rect x={poorStart} y="4" width={120 - poorStart} height="4" rx="2" fill="var(--color-bad)" fillOpacity="0.65" />
      {markerX !== null ? <circle cx={markerX} cy="6" r="4" fill="currentColor" stroke="var(--color-card)" strokeWidth="1.5" /> : null}
    </svg>
  );
}

function PathCard({ summary }: { summary: WebVitalsPathSummary }) {
  return (
    <section
      aria-label={`${summary.path} 성능 실측`}
      className="rounded-2xl border border-line bg-card p-5"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{summary.path}</h3>
        <span
          className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${TONE_CLASS[
            summary.status === "pass"
              ? "good"
              : summary.status === "fail"
                ? "bad"
                : "muted"
          ]}`}
        >
          {summary.status === "pass"
            ? "기준 통과"
            : summary.status === "fail"
              ? "기준 미달"
              : "표본 부족"}
        </span>
      </header>
      <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {summary.metrics.map((metric) => (
          <div key={metric.metric} className="rounded-xl bg-panel px-3 py-3">
            <dt className="text-xs font-medium text-fg-3">
              {metric.metric} · p75
            </dt>
            <dd className="mt-1 text-lg font-bold tabular-nums">
              {formatWebVitalValue(metric.metric, metric.p75)}
            </dd>
            <WebVitalGaugeBar metric={metric.metric} p75={metric.p75} />
            <dd className="mt-2 flex flex-wrap items-center gap-1.5">
              <span
                className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${TONE_CLASS[webVitalRatingTone(metric.rating)]}`}
              >
                {webVitalRatingLabel(metric.rating)}
              </span>
              <span className="whitespace-nowrap text-xs text-fg-3">
                표본 {metric.samples}건
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function WebVitalsDashboardPage() {
  const t = useT();
  const initialUrlState = useMemo(
    () => readWebVitalsUrlState(typeof window !== "undefined" ? window.location.search : ""),
    [],
  );
  const [days, setDays] = useState<WebVitalsRangeDays>(initialUrlState.days);
  const [statusFilter, setStatusFilter] = useState<WebVitalsTriageStatus>(initialUrlState.status);
  const [pathQuery, setPathQuery] = useState<string>(initialUrlState.query);
  const [deviceType, setDeviceType] = useState<WebVitalsDeviceType>(initialUrlState.deviceType);
  const [copiedLink, setCopiedLink] = useState(false);

  const { data: response, loading, error, reload } = useApiResource<WebVitalsReport>(
    `/api/admin/traffic/web-vitals?days=${days}${deviceType === "all" ? "" : `&deviceType=${deviceType}`}`,
    t("adminWebVitals.error", "성능 실측을 불러오지 못했어요."),
  );
  const cohortMismatch = Boolean(response && (response.deviceType ?? "all") !== deviceType);
  const data = cohortMismatch ? null : response;

  const applyTriageState = (patch: {
    days?: WebVitalsRangeDays;
    status?: WebVitalsTriageStatus;
    query?: string;
    deviceType?: WebVitalsDeviceType;
  }) => {
    const nextDays = patch.days ?? days;
    const nextStatus = patch.status ?? statusFilter;
    const nextQuery = patch.query ?? pathQuery;
    const nextDeviceType = patch.deviceType ?? deviceType;
    setCopiedLink(false);
    setDays(nextDays);
    setStatusFilter(nextStatus);
    setPathQuery(nextQuery);
    setDeviceType(nextDeviceType);
    syncWebVitalsUrlState({ days: nextDays, status: nextStatus, query: nextQuery, deviceType: nextDeviceType });
  };

  const statusCounts = useMemo(() => {
    const paths = data?.paths ?? [];
    return {
      all: paths.length,
      fail: paths.filter((item) => item.status === "fail").length,
      pass: paths.filter((item) => item.status === "pass").length,
      insufficient: paths.filter((item) => item.status !== "fail" && item.status !== "pass").length,
    };
  }, [data?.paths]);

  const filteredPaths = useMemo(() => {
    const paths = data?.paths ?? [];
    const normalizedQuery = pathQuery.trim().toLowerCase();
    return paths.filter((item) => {
      const matchesStatus =
        statusFilter === "all"
          ? true
          : statusFilter === "insufficient"
            ? item.status !== "fail" && item.status !== "pass"
            : item.status === statusFilter;
      const matchesPath = normalizedQuery ? item.path.toLowerCase().includes(normalizedQuery) : true;
      return matchesStatus && matchesPath;
    });
  }, [data?.paths, pathQuery, statusFilter]);

  const handleCopyTriageLink = async () => {
    const ok = await copyText(window.location.href);
    setCopiedLink(ok);
  };

  const handleExportCsv = () => {
    if (!data) return;
    downloadWebVitalsCsv(
      `toonstudio-web-vitals-${data.deviceType ?? "all"}-${data.windowDays}d.csv`,
      buildWebVitalsReportCsv(filteredPaths, data.alerts, data.windowDays, {
        deviceType: data.deviceType ?? "all", generatedAt: data.generatedAt,
      }),
    );
  };

  return (
    <Container className="max-w-none px-0 sm:px-0 lg:px-0">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xl font-bold [word-break:keep-all]">
          <Gauge className="h-6 w-6" aria-hidden />
          {t("adminWebVitals.title", "성능 실측 (Core Web Vitals)")}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm">
            {t("adminWebVitals.device.label", "기기")}
            <select
              aria-label={t("adminWebVitals.device.filter", "성능 실측 기기")}
              value={deviceType}
              onChange={(event) => applyTriageState({ deviceType: parseWebVitalsDeviceParam(event.currentTarget.value) })}
              className="min-h-11 rounded-xl border border-line bg-panel px-3 text-fg focus-visible:outline-2 focus-visible:outline-accent"
            >
              {DEVICE_OPTIONS.map((option) => (
                <option key={option} value={option}>{t(`adminWebVitals.device.${option}`, DEVICE_LABELS[option])}</option>
              ))}
            </select>
          </label>
          {RANGE_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => applyTriageState({ days: option })}
              aria-pressed={days === option}
              className={`${buttonClass({
                variant: days === option ? "solid" : "outline",
                size: "sm",
              })} min-h-11`}
            >
              {option}일
            </button>
          ))}
          <button
            type="button"
            onClick={() => void handleCopyTriageLink()}
            className={`${buttonClass({ variant: "outline", size: "sm" })} min-h-11`}
          >
            <Link2 className="mr-1 h-4 w-4" aria-hidden />
            {copiedLink ? "링크 복사됨" : "필터 링크 복사"}
          </button>
          <button
            type="button"
            disabled={!data || (filteredPaths.length === 0 && data.alerts.length === 0)}
            onClick={handleExportCsv}
            className={`${buttonClass({ variant: "outline", size: "sm" })} min-h-11`}
          >
            <Download className="mr-1 h-4 w-4" aria-hidden />
            실측 CSV
          </button>
          <button
            type="button"
            onClick={() => reload()}
            className={`${buttonClass({ variant: "outline", size: "sm" })} min-h-11`}
          >
            <RefreshCw className="mr-1 h-4 w-4" aria-hidden />
            새로고침
          </button>
        </div>
      </header>

      {loading && !data ? (
        <div role="status" aria-label={adminRestStatusText("adminRest.status.webVitals.loading", "성능 실측 불러오는 중")} className="mt-6 space-y-4">
          {[0, 1].map((index) => (
            <div key={index} className="skeleton h-36 rounded-2xl" />
          ))}
        </div>
      ) : (error || cohortMismatch) && !data ? (
        <div className="mt-6 rounded-2xl border border-line bg-card p-6 text-center">
          <p role="alert" className="text-sm text-fg-2">
            {cohortMismatch
              ? t("adminWebVitals.device.unverified", "기기 조건을 확인할 수 없어요. 새로고침 후 다시 확인해 주세요.")
              : t("adminWebVitals.loadFailed", "성능 실측을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.")}
          </p>
          <button
            type="button"
            onClick={() => reload()}
            className={`${buttonClass({ variant: "solid", size: "sm" })} mt-4 min-h-11`}
          >
            {adminRestStatusText("adminRest.status.webVitals.retry", "다시 불러오기")}
          </button>
        </div>
      ) : data ? (
        <>
          <AlertList alerts={data.alerts} />
          {data.paths.length === 0 ? (
            <p className="mt-6 rounded-2xl border border-line bg-card p-6 text-center text-sm text-fg-2">
              {t(
                "adminWebVitals.empty",
                "아직 수집된 실측 데이터가 없어요. 공개 페이지 방문이 쌓이면 여기에 표시돼요.",
              )}
            </p>
          ) : (
            <>
              <AdminConsoleVisualHud
                className="mt-6"
                title="경로별 Core Web Vitals 판정 분포"
                alertActive={data.alerts.length > 0}
                segments={[
                  { id: "pass", label: "기준 통과", count: statusCounts.pass, tone: "good" },
                  { id: "insufficient", label: "표본 부족", count: statusCounts.insufficient, tone: "muted" },
                  { id: "fail", label: "기준 미달", count: statusCounts.fail, tone: "bad" },
                ]}
              />
              <section
                data-testid="web-vitals-triage-bar"
                aria-label="경로 상태 필터 및 검색"
                className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card p-4"
              >
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="성능 판정 상태 필터">
                  {TRIAGE_STATUS_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      data-testid={`web-vitals-filter-${option.id}`}
                      aria-pressed={statusFilter === option.id}
                      onClick={() => applyTriageState({ status: option.id })}
                      className={`${buttonClass({
                        variant: statusFilter === option.id ? "solid" : "outline",
                        size: "sm",
                      })} min-h-11 [word-break:keep-all]`}
                    >
                      {`${option.label} (${statusCounts[option.id]})`}
                    </button>
                  ))}
                </div>
                <label className="relative flex min-w-[14rem] flex-1 items-center sm:flex-initial">
                  <Search className="pointer-events-none absolute left-3 h-4 w-4 text-fg-3" aria-hidden />
                  <input
                    type="search"
                    data-testid="web-vitals-path-search"
                    aria-label="성능 실측 경로 검색"
                    value={pathQuery}
                    onChange={(event) => applyTriageState({ query: event.currentTarget.value })}
                    placeholder="경로 검색 (예: /studio, /discover)"
                    className="min-h-11 w-full rounded-xl border border-line bg-panel pl-9 pr-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent sm:w-64"
                  />
                </label>
              </section>
              {filteredPaths.length === 0 ? (
                <div
                  data-testid="web-vitals-filtered-empty"
                  className="mt-4 rounded-2xl border border-line bg-card p-6 text-center"
                >
                  <p className="text-sm text-fg-2 [word-break:keep-all]">
                    선택한 상태나 검색어와 일치하는 경로가 없어요.
                  </p>
                  <button
                    type="button"
                    onClick={() => applyTriageState({ status: "all", query: "" })}
                    className={`${buttonClass({ variant: "outline", size: "sm" })} mt-3 min-h-11`}
                  >
                    필터 초기화
                  </button>
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  {filteredPaths.map((summary) => (
                    <PathCard key={summary.path} summary={summary} />
                  ))}
                </div>
              )}
            </>
          )}
          <p className="mt-4 text-xs text-fg-3">
            {t(`adminWebVitals.device.${data.deviceType ?? "all"}`, DEVICE_LABELS[data.deviceType ?? "all"])} ·
            최근 {data.windowDays}일 실측 · 직전 {data.windowDays}일과 비교해 회귀를 판정해요 ·
            기준 LCP 2.5초 · CLS 0.1 · INP 200ms (p75)
          </p>
          <p className="mt-1 text-xs text-fg-3">
            {t("adminWebVitals.device.samples", "지표별 유효 표본 30건부터 판정해요. 표본 수는 고유 방문자 수와 달라요.")}
          </p>
        </>
      ) : null}
    </Container>
  );
}
