import { BarChart3, Check, Copy, Download, FileSpreadsheet, LogIn, RefreshCw, Send } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";

import { useI18n, useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import type { SceneActionSpec } from "@/shared/components/scene/SceneAction";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useApiResource } from "@/platform/use-api-resource";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";

import "./analytics.css";
// creatorAnalytics.* 사전은 셸 번들에서 분리돼 이 모듈 평가 시점에 동기 등록된다.
import "./creator-analytics-i18n";
import { buildAnalyticsCsv } from "./creator-analytics-csv";
import { AnalyticsPanel } from "./AnalyticsPanel";
import { AnalyticsVisualOverviewStrip } from "./AnalyticsVisualOverviewStrip";
import { AnalyticsNextActions, AnalyticsSampleBanner, type AnalyticsSampleReason } from "./AnalyticsGuides";
import type {
  CreatorAnalyticsPeriod,
  CreatorAnalyticsResponse,
} from "./types";
import { analyticsPeriodDays, analyticsPeriodRange } from "./analytics-math";
import { buildClientMockAnalytics } from "./mock-analytics";
import { PeriodSelector } from "./PeriodSelector";
import { KpiCard } from "./KpiCard";
import { RetentionCurve } from "./RetentionCurve";
import { DropOffInsight } from "./DropOffInsight";
import { TrafficSources } from "./TrafficSources";
import { EpisodeTable } from "./EpisodeTable";

interface DisplayedAnalytics {
  readonly payload: CreatorAnalyticsResponse;
  readonly sampleReason: AnalyticsSampleReason | null;
}

const VALID_PERIODS: ReadonlySet<CreatorAnalyticsPeriod> = new Set(["7d", "30d", "90d"]);

function parseAnalyticsPeriod(raw: string | null): CreatorAnalyticsPeriod {
  return raw && VALID_PERIODS.has(raw as CreatorAnalyticsPeriod)
    ? (raw as CreatorAnalyticsPeriod)
    : "30d";
}

function AnalyticsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label}>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton h-40 rounded-2xl" />
        ))}
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="skeleton h-64 rounded-2xl lg:col-span-2" />
        <div className="skeleton h-64 rounded-2xl" />
      </div>
    </div>
  );
}

/** 보여 줄 수치가 없을 때: 한 줄과 단추 하나. 가짜 숫자를 채우지 않는다. */
function AnalyticsQuietState({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <div className="grid justify-items-center gap-4 py-8 text-center">
      <p className="m-0 text-lg font-bold text-fg">{title}</p>
      {children}
    </div>
  );
}

/**
 * 창작자 애널리틱스 대시보드 — PUBLISH T3 [P0].
 * 시리즈별 KPI(조회·좋아요·댓글·구독 전환), 회차별 리텐션 곡선(이탈 지점 표시), 유입 경로, 기간 비교(7/30/90일).
 */
export function CreatorAnalyticsPage() {
  const t = useT();
  const bt = useBilingual("CreatorAnalyticsPage");
  const lang = useI18n((state) => state.lang);
  const seriesSelectId = useId();
  const [searchParams, setSearchParams] = useSearchParams();
  const period = parseAnalyticsPeriod(searchParams.get("period"));
  const seriesId = searchParams.get("seriesId")?.trim() || undefined;
  const [sampleOptIn, setSampleOptIn] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const updatePeriod = (nextPeriod: CreatorAnalyticsPeriod) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextPeriod === "30d") next.delete("period");
        else next.set("period", nextPeriod);
        return next;
      },
      { replace: true },
    );
  };

  const updateSeriesId = (nextSeriesId: string | undefined) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (!nextSeriesId) next.delete("seriesId");
        else next.set("seriesId", nextSeriesId);
        return next;
      },
      { replace: true },
    );
  };

  const url =
    `/api/creator/analytics?period=${period}` +
    (seriesId ? `&seriesId=${encodeURIComponent(seriesId)}` : "");
  const { data, loading, error, notFound, appError, stale, reload } =
    useApiResource<CreatorAnalyticsResponse>(
      url,
      t("creatorAnalytics.error", "애널리틱스를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.")
    );

  const liveData = data && !data.mock ? data : null;
  const serverSample = data?.mock ? data : null;
  const notConnected = !liveData && (notFound || serverSample !== null);
  const sampleRequested = !liveData && sampleOptIn && !serverSample;
  const clientSample = useMemo(
    () => (sampleRequested ? buildClientMockAnalytics(period, seriesId) : null),
    [period, sampleRequested, seriesId]
  );
  const current: DisplayedAnalytics | null = liveData
    ? { payload: liveData, sampleReason: null }
    : sampleOptIn && serverSample
      ? { payload: serverSample, sampleReason: "server-sample" }
      : clientSample
        ? { payload: clientSample, sampleReason: notFound ? "api-missing" : "opted-in" }
        : null;

  const [lastShown, setLastShown] = useState<DisplayedAnalytics | null>(null);
  if (current && (lastShown === null || current.payload !== lastShown.payload || current.sampleReason !== lastShown.sampleReason)) {
    setLastShown(current);
  }
  const displayed = current ?? (loading ? lastShown : null);
  const refreshing = !current && loading && displayed !== null;
  const payload = displayed?.payload ?? null;
  const sample = displayed?.sampleReason != null;

  const locale = lang === "ko" ? "ko-KR" : "en-US";
  const range = payload ? analyticsPeriodRange(payload.period, payload.generatedAt) : null;
  const dateFormat = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });
  const periodDays = analyticsPeriodDays(payload?.period ?? period);
  const comparisonLabel = formatI18nTemplate(bt("직전 {days}일 대비", "vs. previous {days} days"), { days: periodDays });
  const seriesOptions = payload?.series ?? [];
  const selectedSeries = seriesId ?? payload?.seriesId ?? "";
  const needsLogin = appError?.kind === "unauthorized" || appError?.kind === "forbidden";

  const handleExportCsv = () => {
    if (!payload) return;
    const csv = buildAnalyticsCsv(payload, { sample });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = `toonstudio-analytics-${payload.seriesId || "series"}-${payload.period}${sample ? "-sample" : ""}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(objectUrl);
  };

  const handleCopySummary = async () => {
    if (!payload) return;
    const activeSeriesTitle =
      seriesOptions.find((item) => item.id === selectedSeries)?.title ?? payload.seriesId;
    const kpiSummary = payload.kpis.map((item) => `${item.key}: ${item.value}`).join(" · ");
    const text = `${sample ? bt("[예시 데이터] ", "[Sample data] ") : ""}[ToonStudio Analytics] ${activeSeriesTitle} (${payload.period}, ${payload.generatedAt}) — ${kpiSummary}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSummary(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedSummary(false), 2200);
    } catch {
      setCopiedSummary(false);
    }
  };

  const sampleBadge = sample ? (
    <span className="shrink-0 rounded-full border border-line-strong/70 px-2 py-0.5 text-xs font-semibold text-fg-2">
      {bt("예시", "Sample")}
    </span>
  ) : undefined;

  const headAction: SceneActionSpec = !payload && needsLogin
    ? { label: bt("로그인", "Log in"), icon: LogIn, onSelect: () => requestAuthModalOpen({ reason: "protected-action", source: "creator-analytics", mode: "login" }) }
    : !payload && !loading
      ? { label: bt("다시 불러오기", "Reload"), icon: RefreshCw, onSelect: () => { reload(); } }
      : { label: bt("연재 허브", "Publish hub"), icon: Send, to: "/publish" };
  const headMore: readonly MoreItem[] = [
    ...(headAction.to === "/publish" ? [] : [{ id: "publish", label: bt("연재 허브", "Publish hub"), icon: Send, to: "/publish" }]),
    { id: "export", label: bt("원고 출고", "Studio export"), icon: Download, to: "/studio/export" },
    ...(payload ? [
      { id: "csv", label: bt("성과 CSV 저장", "Export CSV"), icon: FileSpreadsheet, onSelect: handleExportCsv },
      { id: "copy", label: copiedSummary ? bt("지표 요약 복사됨", "Summary copied") : bt("지표 요약 복사", "Copy summary"), icon: copiedSummary ? Check : Copy, onSelect: () => { void handleCopySummary(); } },
    ] : []),
  ];
  const sampleButton = (
    <button type="button" onClick={() => setSampleOptIn(true)} className={buttonClass({ size: "md", variant: "outline", className: "min-h-11 gap-1.5" })}>
      <BarChart3 size={16} aria-hidden />
      {bt("예시 보기", "See a sample")}
    </button>
  );

  return (
    <div className="creator-analytics">
      <Container size="wide" className="grid gap-5 py-4 sm:gap-6 sm:py-6">
        <SceneHead
          scene="bars"
          size="strip"
          title={bt("내 통계", "My stats")}
          titleId="creator-analytics-title"
          action={headAction}
          moreLabel={bt("더보기", "More")}
          more={headMore}
        />
        <PageExtra>
          <p className="m-0 text-sm leading-6 text-fg-2">
            {t("creatorAnalytics.subtitle", "시리즈별 조회수, 좋아요, 댓글, 구독 전환과 회차별 리텐션을 함께 봐요.")}
          </p>
        </PageExtra>
        <AnalyticsVisualOverviewStrip />

        {payload || loading ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={seriesSelectId} className="sr-only">
                {t("creatorAnalytics.seriesLabel", "시리즈")}
              </label>
              <select
                id={seriesSelectId}
                value={selectedSeries}
                disabled={seriesOptions.length === 0}
                onChange={(event) => updateSeriesId(event.target.value || undefined)}
                className="min-h-11 min-w-48 rounded-full border border-line-strong/75 bg-card px-4 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
              >
                {seriesOptions.length === 0 ? (
                  <option value="">{loading ? bt("시리즈 불러오는 중…", "Loading series…") : bt("선택할 시리즈 없음", "No series")}</option>
                ) : (
                  seriesOptions.map((series) => (
                    <option key={series.id} value={series.id}>
                      {formatI18nTemplate(bt("{title} · {count}화", "{title} · {count} episodes"), { title: series.title, count: series.episodeCount })}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <PeriodSelector value={period} onChange={updatePeriod} />
            </div>
            {range ? (
              <p className="pb-2.5 text-xs text-fg-2" aria-live="polite">
                {formatI18nTemplate(bt("최근 {days}일 · {start} – {end} · {comparison}", "Last {days} days · {start} – {end} · {comparison}"), {
                  days: range.days,
                  start: dateFormat.format(range.start),
                  end: dateFormat.format(range.end),
                  comparison: comparisonLabel,
                })}
              </p>
            ) : null}
          </div>
        ) : null}

        {!displayed && loading ? (
          <AnalyticsSkeleton label={t("creatorAnalytics.loading", "애널리틱스를 불러오는 중…")} />
        ) : null}

        {!displayed && !loading && notConnected ? (
          <AnalyticsQuietState title={bt("아직 집계가 없어요", "No live metrics yet")}>
            {sampleButton}
          </AnalyticsQuietState>
        ) : null}

        {!displayed && !loading && error ? (
          <AnalyticsQuietState title={needsLogin
            ? bt("로그인하면 내 작품이 보여요", "Log in to see your work")
            : bt("지금은 불러올 수 없어요", "Unavailable right now")}>
            {sampleButton}
          </AnalyticsQuietState>
        ) : null}

        {payload && displayed ? (
          <div className="flex flex-col gap-4" data-refreshing={refreshing ? "true" : undefined} aria-busy={refreshing || undefined}>
            {displayed.sampleReason ? (
              <AnalyticsSampleBanner
                reason={displayed.sampleReason}
                onRetryLive={() => { setSampleOptIn(false); reload(); }}
              />
            ) : null}
            {stale ? (
              <p role="status" className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-xs text-fg">
                {bt("연결이 불안정해 마지막으로 불러온 지표를 보여 주고 있어요.", "The connection is unstable, so the last loaded metrics are shown.")}
              </p>
            ) : null}

            <PageExtra>
              <SurfaceTelemetryAudioHud
                testId="creator-analytics-telemetry-hud"
                audioButtonTestId="creator-analytics-telemetry-audio-btn"
                locale={lang.startsWith("ko") ? "ko" : "en"}
                title={bt("시리즈 성과 데이터 커버리지", "Series analytics coverage")}
                summaryBadge={sample ? bt("예시 모드", "Sample mode") : payload.period.toUpperCase()}
                segments={[
                  { id: "episodes", label: bt("집계 회차", "Episodes"), value: payload.episodes?.length ?? 0, tone: "good" },
                  { id: "retention", label: bt("리텐션 구간", "Retention points"), value: payload.retention?.length ?? 0, tone: "accent" },
                  { id: "traffic", label: bt("유입 채널", "Traffic channels"), value: payload.trafficSources?.length ?? 0, tone: "cool" },
                ]}
              />
            </PageExtra>

            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" aria-live="polite">
              {payload.kpis.map((kpi) => (
                <KpiCard key={kpi.key} kpi={kpi} comparisonLabel={comparisonLabel} sample={sample} />
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <AnalyticsPanel
                className="lg:col-span-2"
                eyebrow={t("creatorAnalytics.retention.eyebrow", "RETENTION CURVE")}
                title={t("creatorAnalytics.retention.title", "회차별 리텐션 곡선")}
                badge={sampleBadge}
                insight={t(
                  "creatorAnalytics.retention.insight",
                  "빨간 지점이 독자가 크게 떨어진 회차예요. 그 회차의 도입부·전개를 먼저 점검하세요."
                )}
              >
                <RetentionCurve points={payload.retention} />
              </AnalyticsPanel>
              <DropOffInsight points={payload.retention} />
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <AnalyticsPanel
                eyebrow={t("creatorAnalytics.traffic.eyebrow", "ACQUISITION")}
                title={t("creatorAnalytics.traffic.title", "유입 경로")}
                badge={sampleBadge}
                insight={t(
                  "creatorAnalytics.traffic.insight",
                  "독자가 어디서 들어오는지 알면 홍보와 연재 전략을 세우기 쉬워요."
                )}
              >
                <TrafficSources sources={payload.trafficSources} />
              </AnalyticsPanel>

              <AnalyticsPanel
                eyebrow={t("creatorAnalytics.episodes.eyebrow", "EPISODES")}
                title={t("creatorAnalytics.episodes.title", "회차별 성과")}
                badge={sampleBadge}
              >
                <EpisodeTable
                  episodes={payload.episodes}
                  retention={payload.retention}
                />
              </AnalyticsPanel>
            </div>

            <AnalyticsNextActions />
          </div>
        ) : null}

        {!displayed && !loading && !error && !notConnected ? (
          <p className="py-16 text-center text-sm text-fg-3">
            {t("creatorAnalytics.empty", "표시할 데이터가 없어요.")}
          </p>
        ) : null}
      </Container>
    </div>
  );
}
