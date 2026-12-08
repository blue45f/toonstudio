import type { ReactElement } from "react";

export function ProductionPortfolioVisualBar({
  totalCount,
  blockedOrRiskCount,
  reviewOrActiveCount,
  titleKo = "작업 상태 한눈에 보기",
}: {
  readonly totalCount: number;
  readonly blockedOrRiskCount: number;
  readonly reviewOrActiveCount: number;
  readonly titleKo?: string;
}): ReactElement {
  const safeTotal = Math.max(1, totalCount);
  const riskPct = Math.min(100, Math.round((blockedOrRiskCount / safeTotal) * 100));
  const reviewPct = Math.min(100 - riskPct, Math.round((reviewOrActiveCount / safeTotal) * 100));
  const readyPct = Math.max(0, 100 - riskPct - reviewPct);

  return (
    <div
      data-testid="production-portfolio-visual-bar"
      className="space-y-2 rounded-xl border border-line bg-panel p-3 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-fg">{titleKo}</span>
        <span className="font-mono tabular-nums text-fg-2">
          안정 {readyPct}% · 진행·검수 {reviewPct}% · 주의 {riskPct}%
        </span>
      </div>
      <svg
        viewBox="0 0 360 16"
        className="h-3.5 w-full overflow-hidden rounded-full"
        role="img"
        aria-label={`${titleKo}: 안정 ${readyPct}%, 진행·검수 ${reviewPct}%, 주의 ${riskPct}%`}
      >
        <rect x="0" y="0" width={Math.round((readyPct / 100) * 360)} height="16" fill="var(--color-good)" />
        <rect
          x={Math.round((readyPct / 100) * 360)}
          y="0"
          width={Math.round((reviewPct / 100) * 360)}
          height="16"
          fill="var(--color-accent)"
        />
        <rect
          x={Math.round(((readyPct + reviewPct) / 100) * 360)}
          y="0"
          width={Math.max(0, 360 - Math.round(((readyPct + reviewPct) / 100) * 360))}
          height="16"
          fill="var(--color-warn)"
        />
      </svg>
    </div>
  );
}
