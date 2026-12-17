import { MEMBERSHIP_PLAN_POLICIES, type MembershipPlanId } from "@toonstudio/contracts/membership-wallet";
import { useReducedMotion } from "motion/react";

import { formatPolicyNumber, formatPolicyStorage } from "@/domains/marketing/pricing-workstyle-matcher";
import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { cx } from "@/shared/lib/cx";
import { defineBilingualText, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";

export type PricingSpectrumDomain = "draw" | "character" | "3d" | "market" | "collab";

const PRICING_PLAN_ORDER = ["free", "creator", "pro", "team"] as const satisfies readonly MembershipPlanId[];
const PLAN_SPECTRUM_DOMAIN: Readonly<Record<MembershipPlanId, PricingSpectrumDomain>> = {
  free: "draw", creator: "character", pro: "3d", team: "collab",
};

const COPY = {
  artworkAlt: defineBilingualText("pricingVisualHero", "artworkAlt", "작업 규모에 따라 확장되는 아틀리에 책상과 4단계 멤버십 구성 일러스트", "Atelier desk illustration depicting four workspace membership tiers"),
  chartHeading: defineBilingualText("pricingVisualHero", "chartHeading", "4등급 저장공간 · AI 월 토큰 (로그 스케일)", "4-tier storage & monthly AI tokens (log scale)"),
  storageLegend: defineBilingualText("pricingVisualHero", "storageLegend", "저장공간", "Storage"),
  aiLegend: defineBilingualText("pricingVisualHero", "aiLegend", "AI 토큰", "AI tokens"),
  matchedTag: defineBilingualText("pricingVisualHero", "matchedTag", "선택 중", "Selected"),
  capacityRatio: defineBilingualText("pricingVisualHero", "capacityRatio", "용량 스케일", "Capacity scale"),
  chartAria: defineBilingualText("pricingVisualHero", "chartAria", "4등급 저장공간과 AI 월 토큰 로그 스케일 비교 막대", "Log-scale comparison bars of storage and monthly AI tokens across four tiers"),
} as const;

function computeLogScalePercent(value: number, maxValue: number): number {
  const safeVal = Math.max(0, value);
  const safeMax = Math.max(1, maxValue);
  if (safeVal === 0) return 0;
  const ratio = Math.log10(safeVal + 1) / Math.log10(safeMax + 1);
  return Math.round(Math.min(100, Math.max(18, ratio * 100)));
}

export function PricingPlanCapacityBar({
  planId,
  storageBytes,
  maxStorageBytes,
}: {
  readonly planId: MembershipPlanId;
  readonly storageBytes: number;
  readonly maxStorageBytes: number;
}) {
  useBilingualI18nRevision();
  const t = useT();
  const pct = computeLogScalePercent(storageBytes, maxStorageBytes);
  return (
    <div data-testid={`pricing-plan-capacity-bar-${planId}`} data-spectrum-domain={PLAN_SPECTRUM_DOMAIN[planId]} className="mt-3 space-y-1.5 border-t border-line/60 pt-3">
      <div className="flex items-center justify-between gap-2 text-[0.6875rem] font-semibold text-fg-3">
        <span className="[word-break:keep-all]">{t(COPY.capacityRatio)}</span>
        <span className="font-display tabular-nums text-fg-2">{pct}%</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised" aria-hidden="true">
        <div className="h-full rounded-full bg-[var(--spectrum-domain-pigment,var(--color-accent))] transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export interface PricingVisualHeroStageProps {
  readonly matchedPlanId: MembershipPlanId;
}

/**
 * 요금제 히어로 우측 비주얼 스테이지 — 3D 틸트 아틀리에 무대 + 엠블럼 +
 * 4등급 저장공간/AI 월 토큰 로그 스케일 막대 비교 도식 (`<article>` 미사용).
 */
export function PricingVisualHeroStage({ matchedPlanId }: PricingVisualHeroStageProps) {
  useBilingualI18nRevision();
  const t = useT();
  const reduceMotion = useReducedMotion();
  const activeDomain = PLAN_SPECTRUM_DOMAIN[matchedPlanId];
  const activePlan = MEMBERSHIP_PLAN_POLICIES[matchedPlanId];
  const stageTilt = usePointerTilt<HTMLElement>({ maxTilt: 4.5, disabled: Boolean(reduceMotion), perspectivePx: 920, enableSpecularRim: !reduceMotion });

  const rows = PRICING_PLAN_ORDER.map((id) => {
    const plan = MEMBERSHIP_PLAN_POLICIES[id];
    return {
      id,
      label: plan.label,
      storageBytes: Number(plan.entitlements["storage.bytes"]),
      aiTokens: Number(plan.entitlements["ai.monthlyTokens"]),
      domain: PLAN_SPECTRUM_DOMAIN[id],
    };
  });
  const maxStorage = Math.max(...rows.map((row) => row.storageBytes), 1);
  const maxAiTokens = Math.max(...rows.map((row) => row.aiTokens), 1);

  return (
    <div data-testid="pricing-visual-hero-stage" className="min-w-0">
      <figure
        ref={stageTilt.ref}
        {...(reduceMotion ? {} : stageTilt.handlers)}
        data-spectrum-domain={activeDomain}
        data-tilt={reduceMotion ? "static" : "interactive"}
        className={cx("atelier-chromatic-card relative overflow-hidden rounded-2xl", !reduceMotion && "atelier-stage-3d")}
      >
        <div className="relative aspect-[16/9] w-full overflow-hidden bg-panel">
          <img
            src="/brand/pricing-hero-atelier.webp"
            alt={t(COPY.artworkAlt)}
            width={1600}
            height={900}
            decoding="async"
            fetchPriority="high"
            className={cx("size-full object-cover", !reduceMotion && "atelier-depth-back")}
          />
          <span
            aria-hidden="true"
            data-spectrum-domain={activeDomain}
            className={cx("atelier-emblem-stage absolute bottom-3 left-3 size-14 p-1.5 sm:size-18", !reduceMotion && "atelier-depth-front")}
          >
            <img src="/assets/studio/vibrant-sprites/emblem-pricing.webp" alt="" width={256} height={256} decoding="async" fetchPriority="low" loading="lazy" className="size-full object-contain" />
          </span>
          <span
            data-testid="pricing-hero-active-pill"
            className="absolute bottom-3 right-3 inline-flex items-center gap-2 rounded-full border border-line-strong bg-card px-3 py-1.5 text-xs font-bold text-fg tabular-nums [word-break:keep-all]"
          >
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--spectrum-domain-pigment,var(--color-accent))]" />
            <span>{activePlan.label}</span>
            <span className="text-fg-2">{formatPolicyStorage(Number(activePlan.entitlements["storage.bytes"]))}</span>
          </span>
        </div>

        <figcaption className="border-t border-line/70 bg-panel px-4 py-3.5 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-fg [word-break:keep-all]">{t(COPY.chartHeading)}</span>
            <span className="inline-flex items-center gap-3 text-[0.6875rem] font-semibold text-fg-2">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-2.5 rounded-full bg-[var(--spectrum-domain-pigment,var(--color-accent))]" />
                {t(COPY.storageLegend)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-1.5 w-2.5 rounded-full bg-cool" />
                {t(COPY.aiLegend)}
              </span>
            </span>
          </div>

          <ul aria-label={t(COPY.chartAria)} data-testid="pricing-hero-log-bars" className="mt-3 space-y-2">
            {rows.map((row) => {
              const storagePct = computeLogScalePercent(row.storageBytes, maxStorage);
              const aiPct = computeLogScalePercent(row.aiTokens, maxAiTokens);
              const isMatched = row.id === matchedPlanId;
              return (
                <li
                  key={row.id}
                  data-spectrum-domain={row.domain}
                  data-plan-bar={row.id}
                  data-matched={isMatched ? "true" : "false"}
                  className={cx(
                    "grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors duration-150 motion-reduce:transition-none",
                    isMatched ? "bg-raised" : "bg-transparent",
                  )}
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-bold text-fg">
                    <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--spectrum-domain-pigment,var(--color-accent))]" />
                    <span className="truncate">{row.label}</span>
                  </span>
                  <div className="min-w-0 space-y-1" aria-hidden="true">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-card">
                      <div className="h-full rounded-full bg-[var(--spectrum-domain-pigment,var(--color-accent))] transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${storagePct}%` }} />
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-card">
                      <div className="h-full rounded-full bg-cool transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${aiPct}%` }} />
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1.5 font-display text-[0.75rem] font-semibold tabular-nums text-fg-2">
                    <span>{formatPolicyStorage(row.storageBytes)}</span>
                    <span className="text-fg-3">·</span>
                    <span>{formatPolicyNumber(row.aiTokens)}</span>
                    {isMatched ? <span className="sr-only">{t(COPY.matchedTag)}</span> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </figcaption>
      </figure>
    </div>
  );
}
