export function MarketFitVisualSummaryBar({
  counts,
  isKo,
}: {
  readonly counts: {
    readonly all: number;
    readonly ready: number;
    readonly review: number;
    readonly blocked: number;
  };
  readonly isKo: boolean;
}) {
  const total = Math.max(1, counts.all);
  const readyPct = Math.round((counts.ready / total) * 100);
  const reviewPct = Math.round((counts.review / total) * 100);
  const blockedPct = Math.max(0, 100 - readyPct - reviewPct);

  const steps = isKo
    ? ["1. 환경·권한 지정", "2. 실제 컷 합성", "3. 검증 소재 도입"]
    : ["1. Rules & License", "2. Cut Layer Preview", "3. Safe Studio Import"];

  return (
    <section
      aria-label={isKo ? "제작 적합성 3단계 점검 가이드" : "3-step production fit check guide"}
      data-testid="market-fit-lab-guide"
      className="mb-5 flex flex-col gap-3 rounded-[14px] border border-line bg-panel p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-fg">
          <svg viewBox="0 0 88 24" fill="none" aria-hidden="true" className="h-5 w-20 shrink-0 text-fg">
            <rect x="2" y="4" width="18" height="16" rx="3" stroke="var(--color-accent)" strokeWidth="1.3" />
            <path d="M 24 12 H 32" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.2" />
            <rect x="35" y="3" width="18" height="18" rx="3" fill="var(--color-accent)" fillOpacity="0.16" stroke="var(--color-accent)" strokeWidth="1.3" />
            <path d="M 57 12 H 65" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.2" />
            <circle cx="76" cy="12" r="8" fill="var(--color-good)" fillOpacity="0.18" stroke="var(--color-good)" strokeWidth="1.3" />
            <path d="M 72.5 12 L 75 14.5 L 80 9.5" stroke="var(--color-good)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {steps.map((step, idx) => (
            <span key={step} className="inline-flex items-center gap-1.5">
              {idx > 0 ? <span className="text-fg-3">→</span> : null}
              <span className="rounded-[7px] border border-line bg-card px-2.5 py-1">{step}</span>
            </span>
          ))}
        </div>

        <div className="flex items-center gap-3 text-xs tabular-nums text-fg-2">
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-good" aria-hidden="true" />
            {isKo ? `일치 ${counts.ready}` : `Match ${counts.ready}`}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-warn" aria-hidden="true" />
            {isKo ? `검토 ${counts.review}` : `Review ${counts.review}`}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-danger" aria-hidden="true" />
            {isKo ? `차단 ${counts.blocked}` : `Blocked ${counts.blocked}`}
          </span>
        </div>
      </div>

      {counts.all > 0 ? (
        <div
          data-testid="market-fit-proportion-meter"
          aria-hidden="true"
          className="flex h-2 w-full overflow-hidden rounded-full bg-card"
        >
          {counts.ready > 0 ? <span style={{ width: `${readyPct}%` }} className="h-full bg-good" /> : null}
          {counts.review > 0 ? <span style={{ width: `${reviewPct}%` }} className="h-full bg-warn" /> : null}
          {counts.blocked > 0 ? <span style={{ width: `${blockedPct}%` }} className="h-full bg-danger" /> : null}
        </div>
      ) : null}
    </section>
  );
}
