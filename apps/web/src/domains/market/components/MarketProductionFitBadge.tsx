import { CheckCircle2, CircleAlert, ShieldX } from "lucide-react";

import { useMarketProductionProfile } from "../hooks/use-market-production-profile";
import { evaluateMarketProductionFit } from "../models/market-production-fit";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

interface MarketProductionFitBadgeProps {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly className?: string;
  readonly showCounts?: boolean;
}

const STATUS_META = {
  ready: {
    labelKo: "제작 조건 일치",
    labelEn: "Matches setup",
    icon: CheckCircle2,
    className: "border-good/35 bg-good/10 text-good",
  },
  review: {
    labelKo: "적용 전 확인",
    labelEn: "Check before use",
    icon: CircleAlert,
    className: "border-warn/40 bg-warn/10 text-warn",
  },
  blocked: {
    labelKo: "현재 조건 차단",
    labelEn: "Blocked for setup",
    icon: ShieldX,
    className: "border-danger/35 bg-danger/10 text-danger",
  },
} as const;

export function MarketProductionFitBadge({
  record,
  className,
  showCounts = false,
}: MarketProductionFitBadgeProps) {
  const { profile } = useMarketProductionProfile();
  const t = useT();
  const bt = useBilingual("MarketProductionFitBadge");
  const fitTranslate = (
    key: string,
    fallback: string,
    values?: Readonly<Record<string, string | number>>,
  ) => (values ? t(key, values, fallback) : t(key, fallback));
  const evaluation = evaluateMarketProductionFit(record, profile, fitTranslate);
  const meta = STATUS_META[evaluation.status];
  const label = bt(meta.labelKo, meta.labelEn);
  const Icon = meta.icon;
  const issueSummary = evaluation.checks
    .filter((check) => check.status !== "pass")
    .map((check) => `${check.label}: ${check.summary}`)
    .join(" · ");
  const title = issueSummary || bt("선택한 제작 조건을 출고 기준으로 통과했어요.", "Passes your selected production requirements.");

  return (
    <span
      title={title}
      aria-label={bt(
        `${label}. 충족 ${evaluation.passCount}개, 확인 ${evaluation.reviewCount}개, 차단 ${evaluation.blockCount}개`,
        `${label}. ${evaluation.passCount} passed, ${evaluation.reviewCount} to review, ${evaluation.blockCount} blocked`,
      )}
      className={cn(
        "inline-flex min-h-6 max-w-full items-center gap-1 rounded-[6px] border px-2 py-0.5 text-xs font-medium",
        meta.className,
        className,
      )}
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{label}</span>
      {showCounts ? (
        <span className="numeral tnum shrink-0 opacity-85 tabular-nums">
          {evaluation.passCount}/{evaluation.checks.length}
        </span>
      ) : null}
    </span>
  );
}
