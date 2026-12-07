import { Activity, Layers, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";

import { buildOverallUxComplexityReport, type AuditedSurfaceId } from "./guide-ux-complexity-scorecard";

export interface GuideUxComplexityScorecardCardProps {
  readonly isKo: boolean;
}

export function GuideUxComplexityScorecardCard({ isKo }: GuideUxComplexityScorecardCardProps) {
  const report = useMemo(() => buildOverallUxComplexityReport(), []);
  const [selectedId, setSelectedId] = useState<AuditedSurfaceId | "all">("all");
  const pick = (ko: string, en: string) => (isKo ? ko : en);
  const visibleRows = selectedId === "all" ? report.surfaces : report.surfaces.filter((row) => row.id === selectedId);

  const axisCards = [
    { key: "intuitiveness", label: pick("직관성", "Intuitiveness"), score: report.intuitivenessScore, hint: pick("첫 화면 청크 ≤3 · 용어 0건", "≤3 chunks · 0 jargon") },
    { key: "usability", label: pick("사용성", "Usability"), score: report.usabilityScore, hint: pick(`접이율 ${report.overallFoldRatePct}% · 어절 유지`, `${report.overallFoldRatePct}% folded · clear copy`) },
    { key: "operability", label: pick("조작성", "Operability"), score: report.operabilityScore, hint: pick(`터치 ${report.overallTouchCompliancePct}% · 모션 감소 안전`, `${report.overallTouchCompliancePct}% ≥44px · reduced motion`) },
  ] as const;

  const summaryMetrics = [
    { id: "controls", testId: "guide-ux-controls-delta", label: pick("첫 화면 조작 수", "Initial controls"), value: `${report.totalBeforeFirstScreenControls} → ${report.totalAfterFirstScreenControls}`, tone: "text-fg" },
    { id: "fold", testId: "guide-ux-fold-rate", label: pick("<details> 접이율", "Disclosure fold"), value: `${report.overallFoldRatePct}% (${report.totalDetailsSections}${pick("구역", " panels")})`, tone: "text-fg" },
    { id: "touch", testId: "guide-ux-touch-rate", label: pick("44×44px 터치 준수", "≥44px touch targets"), value: `${report.overallTouchCompliancePct}%`, tone: "text-good" },
    { id: "complexity", testId: "guide-ux-complexity-delta", label: pick("복잡도 지수 감소", "Complexity delta"), value: `${report.avgBeforeComplexityIndex} → ${report.avgAfterComplexityIndex} (-${report.overallComplexityReductionPct}%)`, tone: "text-accent" },
  ] as const;

  return (
    <div data-testid="guide-ux-complexity-scorecard" className="flex min-w-0 flex-col gap-4 pt-3 text-fg [word-break:keep-all]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
            <Activity size={14} aria-hidden="true" />
            <span>{pick("실측 기반 화면 직관성·복잡도 진단", "Source-audited UX & complexity scorecard")}</span>
          </p>
          <p className="text-xs leading-relaxed text-fg-2">
            {pick(
              `실제 장르 ${report.catalogBackingCounts.genresCount}종·랭킹 ${report.catalogBackingCounts.rankAxesCount}축·플랫폼 ${report.catalogBackingCounts.reachPlatformsCount}개 화면 구성을 측정해 복잡도를 낮췄어요.`,
              `Measured across ${report.catalogBackingCounts.genresCount} genres, ${report.catalogBackingCounts.rankAxesCount} ranking axes, and ${report.catalogBackingCounts.reachPlatformsCount} platform profiles.`,
            )}
          </p>
        </div>
        <div className="rounded-xl border border-accent/40 bg-accent-soft px-3 py-2 text-right">
          <div className="text-xs font-medium text-fg-2">{pick("종합 UX 점수", "Overall UX score")}</div>
          <div data-testid="guide-ux-overall-score" className="font-mono text-xl font-bold tabular-nums text-accent">
            {report.overallScore} / 100
          </div>
        </div>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-3">
        {axisCards.map((axis) => (
          <div key={axis.key} className="min-w-0 rounded-xl border border-line bg-panel/60 p-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-fg-2">{axis.label}</span>
              <span className="font-mono text-lg font-bold tabular-nums text-fg">{axis.score}</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line/60">
              <div className="h-full rounded-full bg-accent" style={{ width: `${axis.score}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-fg-3">{axis.hint}</p>
          </div>
        ))}
      </div>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {summaryMetrics.map((metric) => (
          <div key={metric.id} className="min-w-0 rounded-xl border border-line bg-card p-2.5">
            <dt className="text-xs text-fg-3">{metric.label}</dt>
            <dd data-testid={metric.testId} className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${metric.tone}`}>
              {metric.value}
            </dd>
          </div>
        ))}
      </dl>

      <figure className="m-0 rounded-xl border border-line bg-card p-3">
        <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-fg-2">
          <span className="inline-flex items-center gap-1.5">
            <Layers size={13} className="text-accent" aria-hidden="true" />
            <span>{pick("화면별 인지 복잡도 Before → After (낮을수록 단순)", "Per-screen cognitive complexity Before → After (lower is simpler)")}</span>
          </span>
          <span className="inline-flex items-center gap-1 text-xs text-fg-3">
            <ShieldCheck size={13} className="text-good" aria-hidden="true" />
            {pick(`전문용어 노출 ${report.totalJargonExposureCount}건`, `${report.totalJargonExposureCount} jargon leaks`)}
          </span>
        </figcaption>
        <svg
          viewBox="0 0 360 156"
          role="img"
          aria-label={pick("화면별 Before 대비 After 인지 복잡도 감소 막대 차트", "Bar chart comparing cognitive complexity before and after simplification")}
          className="block h-auto w-full"
        >
          {report.surfaces.map((row, index) => {
            const y = 12 + index * 28;
            const beforeW = Math.round((row.beforeComplexityIndex / 100) * 185);
            const afterW = Math.round((row.afterComplexityIndex / 100) * 185);
            return (
              <g key={row.id}>
                <text x="2" y={y + 13} fontSize="11" fill="var(--color-fg-2)">
                  {isKo ? row.labelKo : row.labelEn}
                </text>
                <rect x="120" y={y + 2} width={beforeW} height="6" rx="3" fill="var(--color-fg-3)" opacity="0.45" />
                <rect x="120" y={y + 11} width={afterW} height="6" rx="3" fill="var(--color-accent)" />
                <text x="356" y={y + 13} textAnchor="end" fontSize="11" fontWeight="700" className="tabular-nums" fill="var(--color-fg)">
                  -{row.complexityReductionPct}%
                </text>
              </g>
            );
          })}
        </svg>
      </figure>

      <div role="group" aria-label={pick("진단 화면 선택", "Filter audited screens")} className="flex flex-wrap gap-1.5">
        <button
          type="button"
          aria-pressed={selectedId === "all"}
          onClick={() => setSelectedId("all")}
          className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-3 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none ${
            selectedId === "all" ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg"
          }`}
        >
          <SlidersHorizontal size={13} aria-hidden="true" />
          <span>{pick("전체 5개 화면", "All 5 screens")}</span>
        </button>
        {report.surfaces.map((row) => {
          const active = selectedId === row.id;
          return (
            <button
              key={row.id}
              type="button"
              aria-pressed={active}
              onClick={() => setSelectedId(row.id)}
              className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none ${
                active ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg"
              }`}
            >
              {isKo ? row.labelKo : row.labelEn}
            </button>
          );
        })}
      </div>

      <ul className="grid gap-2.5 sm:grid-cols-2">
        {visibleRows.map((row) => (
          <li key={row.id} data-testid={`guide-ux-row-${row.id}`} className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-line bg-card p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <strong className="text-xs font-bold text-fg">{isKo ? row.labelKo : row.labelEn}</strong>
              <span className="font-mono text-xs font-semibold tabular-nums text-accent">
                {row.beforeComplexityIndex} → {row.afterComplexityIndex} (-{row.complexityReductionPct}%)
              </span>
            </div>
            <p className="text-xs leading-relaxed text-fg-2">{isKo ? row.summaryKo : row.summaryEn}</p>
            <div className="mt-auto flex flex-wrap gap-x-3 gap-y-1 pt-1 font-mono text-xs tabular-nums text-fg-3">
              <span>{pick("노출", "Visible")} {row.beforeFirstScreenControls}→{row.afterFirstScreenControls}</span>
              <span>{pick("접이", "Fold")} {row.disclosureFoldRatePct}%</span>
              <span>{pick("터치", "Touch")} {row.touchCompliancePct}%</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
