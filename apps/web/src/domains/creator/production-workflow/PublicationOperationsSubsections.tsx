import { useEffect, useState, type ChangeEvent } from "react";

import { PublicationAnalyticsChartVisual } from "../review/export/PublishAndReviewVisualCards";

import {
  ANALYTICS_DESTINATION_LABELS,
  FIELD_CLASS,
  TIMELINE_DISPLAY_LIMIT,
  decimalFormatter,
  formatCount,
  formatDelta,
  formatRate,
  formatRevenue,
} from "./publication-operations-helpers";

import type { StudioPublicationAnalyticsInsights } from "../workspace/publication-analytics";

export interface CommittingTextFieldProps {
  value: string;
  onCommit: (value: string) => void;
  label: string;
  maxLength: number;
  describedBy?: string;
  invalid?: boolean;
  multiline?: boolean;
  placeholder?: string;
  list?: string;
}

export function PublicationOperationsCommittingField({
  value,
  onCommit,
  label,
  maxLength,
  describedBy,
  invalid = false,
  multiline = false,
  placeholder,
  list,
}: CommittingTextFieldProps) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const shared = {
    "aria-label": label,
    "aria-describedby": describedBy,
    "aria-invalid": invalid,
    className: FIELD_CLASS,
    maxLength,
    onBlur: () => onCommit(draft),
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(event.target.value),
    placeholder,
    value: draft,
  };
  return multiline ? <textarea {...shared} rows={2} /> : <input {...shared} list={list} />;
}

export function PublicationOperationsAnalyticsInsights({
  insights,
}: {
  readonly insights: StudioPublicationAnalyticsInsights;
}) {
  const visibleTimeline = insights.timeline.slice(-TIMELINE_DISPLAY_LIMIT);

  return (
    <>
      <section aria-labelledby="analytics-summary-title">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 id="analytics-summary-title" className="text-sm font-bold text-fg">성과 요약</h3>
            <p className="mt-0.5 text-xs text-fg-3">각 행을 직접 기록한 관측값 하나로 보고 합산해요.</p>
          </div>
          <span className="rounded-full border border-line bg-card px-2 py-1 text-xs font-semibold text-fg-2">
            {insights.summary.dateRange ? `${insights.summary.dateRange.from} — ${insights.summary.dateRange.to}` : "기록 없음"}
          </span>
        </div>
        <dl className="mt-3 grid grid-cols-2 divide-x divide-y divide-line overflow-hidden rounded-xl border border-line bg-card/30 sm:grid-cols-3 lg:grid-cols-6">
          {([
            ["기록", insights.summary.recordCount],
            ["회차", insights.summary.episodeCount],
            ["조회", insights.summary.totals.views],
            ["좋아요", insights.summary.totals.likes],
            ["댓글", insights.summary.totals.comments],
            ["구독 증가", insights.summary.totals.subscribersGained],
          ] as const).map(([label, value]) => (
            <div key={label} className="min-w-0 px-3 py-3">
              <dt className="text-xs text-fg-3">{label}</dt>
              <dd className="mt-1 font-display text-lg font-bold tabular-nums text-fg">{formatCount(value)}</dd>
            </div>
          ))}
        </dl>
        <dl className="mt-3 flex flex-wrap divide-x divide-line rounded-xl border border-line bg-card/20 py-2.5 text-xs">
          <div className="min-w-[9rem] flex-1 px-3"><dt className="text-fg-3">좋아요율</dt><dd className="mt-0.5 font-display font-bold tabular-nums text-fg">{formatRate(insights.summary.rates.likeRatePercent)}</dd></div>
          <div className="min-w-[9rem] flex-1 px-3"><dt className="text-fg-3">댓글률</dt><dd className="mt-0.5 font-display font-bold tabular-nums text-fg">{formatRate(insights.summary.rates.commentRatePercent)}</dd></div>
          <div className="min-w-[9rem] flex-1 px-3"><dt className="text-fg-3">상호작용률</dt><dd className="mt-0.5 font-display font-bold tabular-nums text-fg">{formatRate(insights.summary.rates.interactionRatePercent)}</dd></div>
          <div className="min-w-[9rem] flex-1 px-3"><dt className="text-fg-3">조회 1천당 구독</dt><dd className="mt-0.5 font-display font-bold tabular-nums text-fg">{decimalFormatter.format(insights.summary.rates.subscribersPerThousandViews)}</dd></div>
        </dl>
        {insights.summary.revenue.length > 0 && (
          <p className="mt-2 text-xs text-fg-2">
            통화별 수익 · {insights.summary.revenue.map(({ currency, total }) => formatRevenue(currency, total)).join(" · ")}
          </p>
        )}
      </section>

      <div className="my-5 border-t border-line" />

      <section aria-labelledby="destination-summary-title">
        <h3 id="destination-summary-title" className="text-sm font-bold text-fg">게시처 비교</h3>
        {insights.byDestination.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-line bg-card/20 px-3 py-6 text-center text-xs text-fg-3">
            기록을 가져오면 게시처별 합계가 나타나요.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-line">
            <table className="min-w-[46rem] w-full text-left text-xs">
              <caption className="sr-only">게시처별 성과 합계와 반응률</caption>
              <thead className="bg-raised/70 text-xs text-fg-3">
                <tr>
                  <th className="px-3 py-2 font-semibold">게시처</th>
                  <th className="px-3 py-2 text-right font-semibold">기록</th>
                  <th className="px-3 py-2 text-right font-semibold">조회</th>
                  <th className="px-3 py-2 text-right font-semibold">좋아요</th>
                  <th className="px-3 py-2 text-right font-semibold">댓글</th>
                  <th className="px-3 py-2 text-right font-semibold">구독 증가</th>
                  <th className="px-3 py-2 text-right font-semibold">상호작용률</th>
                  <th className="px-3 py-2 font-semibold">수익</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-card/25">
                {insights.byDestination.map((summary) => (
                  <tr key={summary.destination}>
                    <th className="px-3 py-2.5 font-semibold text-fg">{ANALYTICS_DESTINATION_LABELS[summary.destination]}</th>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg-2">{formatCount(summary.recordCount)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg">{formatCount(summary.totals.views)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg-2">{formatCount(summary.totals.likes)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg-2">{formatCount(summary.totals.comments)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg-2">{formatCount(summary.totals.subscribersGained)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg">{formatRate(summary.rates.interactionRatePercent)}</td>
                    <td className="px-3 py-2.5 text-fg-2">{summary.revenue.map(({ currency, total }) => formatRevenue(currency, total)).join(" · ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="my-5 border-t border-line" />

      <section aria-labelledby="analytics-trend-title">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 id="analytics-trend-title" className="text-sm font-bold text-fg">날짜별 흐름</h3>
            <p className="mt-0.5 text-xs text-fg-3">첫 관측일과 마지막 관측일의 단순한 차이예요. 원인이나 성장률은 추론하지 않아요.</p>
          </div>
          {insights.timeline.length > TIMELINE_DISPLAY_LIMIT && (
            <span className="text-xs text-fg-3">최근 {TIMELINE_DISPLAY_LIMIT}/{formatCount(insights.timeline.length)}일 표시</span>
          )}
        </div>
        {insights.trend && (
          <dl className="mt-3 grid gap-2 rounded-xl border border-line bg-card/25 p-3 sm:grid-cols-2 lg:grid-cols-4">
            {([
              ["조회", insights.trend.metrics.views],
              ["좋아요", insights.trend.metrics.likes],
              ["댓글", insights.trend.metrics.comments],
              ["구독 증가", insights.trend.metrics.subscribersGained],
            ] as const).map(([label, delta]) => (
              <div key={label}>
                <dt className="text-xs text-fg-3">{label} · {insights.trend?.fromDate} → {insights.trend?.toDate}</dt>
                <dd className={`mt-0.5 text-xs font-semibold ${delta.direction === "down" ? "text-bad" : delta.direction === "flat" ? "text-fg-2" : "text-good"}`}>{formatDelta(delta)}</dd>
              </div>
            ))}
          </dl>
        )}
        <PublicationAnalyticsChartVisual timeline={visibleTimeline} byDestination={insights.byDestination} />
        {visibleTimeline.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-line bg-card/20 px-3 py-6 text-center text-xs text-fg-3">
            두 날짜 이상의 기록이 쌓이면 변화도 함께 보여 줘요.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-line">
            <table className="min-w-[42rem] w-full text-left text-xs">
              <caption className="sr-only">날짜별 분석 지표 합계</caption>
              <thead className="bg-raised/70 text-xs text-fg-3">
                <tr>
                  <th className="px-3 py-2 font-semibold">날짜</th>
                  <th className="px-3 py-2 text-right font-semibold">기록</th>
                  <th className="px-3 py-2 text-right font-semibold">조회</th>
                  <th className="px-3 py-2 text-right font-semibold">좋아요</th>
                  <th className="px-3 py-2 text-right font-semibold">댓글</th>
                  <th className="px-3 py-2 text-right font-semibold">구독 증가</th>
                  <th className="px-3 py-2 font-semibold">수익</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-card/25">
                {visibleTimeline.map((point) => (
                  <tr key={point.date}>
                    <th className="px-3 py-2.5 font-display font-semibold tabular-nums text-fg">{point.date}</th>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg-2">{formatCount(point.recordCount)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg">{formatCount(point.totals.views)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg-2">{formatCount(point.totals.likes)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg-2">{formatCount(point.totals.comments)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg-2">{formatCount(point.totals.subscribersGained)}</td>
                    <td className="px-3 py-2.5 text-fg-2">{point.revenue.map(({ currency, total }) => formatRevenue(currency, total)).join(" · ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
