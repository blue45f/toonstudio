import { AlertTriangle, ChevronDown, Compass, Layers, ShieldCheck } from "lucide-react";

import type { MarketComparisonSummary } from "../models/market-comparison";
import { formatMarketByteSize } from "../models/market-kind";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface MarketCompareSummaryDisclosureProps {
  readonly summary: MarketComparisonSummary;
}

/**
 * 소재 비교 화면의 4종 요약 카드를 기본 접힘 <details> 안에 정리해
 * 비교 카드와 manifest 비교표에 집중하게 한다.
 */
export function MarketCompareSummaryDisclosure({
  summary,
}: MarketCompareSummaryDisclosureProps) {
  const t = useBilingual("MarketComparePage");

  return (
    <details className="group mt-5 rounded-[12px] border border-line bg-card [word-break:keep-all]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 py-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <span className="inline-flex items-center gap-2">
          <span>{t("비교 요약 상세 보기", "Comparison summary details")}</span>
          <span className="rounded-md border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent tabular-nums">
            4
          </span>
        </span>
        <ChevronDown
          size={15}
          aria-hidden="true"
          className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <section
        aria-label={t("비교 요약", "Comparison summary")}
        className="grid gap-3 border-t border-line/70 p-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <div className="rounded-[12px] border border-line bg-panel p-4">
          <p className="m-0 flex items-center gap-1.5 text-xs font-medium text-fg">
            <ShieldCheck className="size-3.5 text-good" aria-hidden="true" />
            {t("공통 호환 엔진", "Common compatible engines")}
          </p>
          <p className="mb-0 mt-1 text-xs leading-relaxed text-fg-2">
            {summary.commonEngines.length > 0
              ? summary.commonEngines.join(", ")
              : t("모든 선택 항목에 공통인 엔진이 없어요.", "No engine is common to all selected items.")}
          </p>
        </div>
        <div className="rounded-[12px] border border-line bg-panel p-4">
          <p className="m-0 flex items-center gap-1.5 text-xs font-medium text-fg">
            <Layers className="size-3.5 text-accent" aria-hidden="true" />
            {t("패키지 구성", "Package contents")}
          </p>
          <p className="mb-0 mt-1 text-xs text-fg-2 tabular-nums">
            {t(
              `총 ${summary.totalEntryCount}개 항목 · ${formatMarketByteSize(summary.totalManifestBytes)} manifest`,
              `${summary.totalEntryCount} entries · ${formatMarketByteSize(summary.totalManifestBytes)} manifest`,
            )}
          </p>
        </div>
        <div className="rounded-[12px] border border-line bg-panel p-4">
          <p className="m-0 flex items-center gap-1.5 text-xs font-medium text-fg">
            <Compass className="size-3.5 text-warn" aria-hidden="true" />
            {t("AI 사용 공개", "AI usage disclosure")}
          </p>
          <p className="mb-0 mt-1 text-xs text-fg-2 tabular-nums">
            {t(
              `No-AI ${summary.noAiCount}/${summary.itemCount}개 · AI 포함 ${summary.aiIncludedCount}개 공개`,
              `No-AI ${summary.noAiCount}/${summary.itemCount} · AI-assisted ${summary.aiIncludedCount}`,
            )}
          </p>
        </div>
        <div className="rounded-[12px] border border-line bg-panel p-4">
          <p className="m-0 flex items-center gap-1.5 text-xs font-medium text-fg">
            <AlertTriangle className="size-3.5 text-warn" aria-hidden="true" />
            {t("사용권 확인", "License check")}
          </p>
          <p className="mb-0 mt-1 text-xs leading-relaxed text-fg-2">
            {t(
              `상업 연재 가능 ${summary.commercialReadyCount}/${summary.itemCount}개 · `,
              `Commercial-ready ${summary.commercialReadyCount}/${summary.itemCount} · `,
            )}
            {summary.licenseCount > 1
              ? t(
                  `${summary.licenseCount}개 라이선스 혼재`,
                  `${summary.licenseCount} licenses mixed`,
                )
              : t("동일 라이선스", "Same license")}
          </p>
        </div>
      </section>
    </details>
  );
}
