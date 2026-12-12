import { RotateCcw, X } from "lucide-react";

import { MARKET_LICENSES, marketKindMeta } from "../models/market-kind";
import { serializeExcludeTerms } from "../models/market-search-operators";

import type { MarketBrowseQueryValues } from "../models/market-query";
import type {
  CreatorMarketplaceResourceKind,
  CreatorMarketplaceResourceLicense,
} from "@/shared/lib/creator-marketplace-resource-contract";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface MarketBrowseAppliedFilterChipsProps {
  readonly activeKind?: CreatorMarketplaceResourceKind;
  readonly activeLicense?: CreatorMarketplaceResourceLicense;
  readonly activePublisherLabel: string | null;
  readonly query: MarketBrowseQueryValues;
  readonly onPatchParams: (patch: Record<string, string | null>) => void;
  readonly onClearSearch: () => void;
  readonly onResetFilters: () => void;
}

export function MarketBrowseAppliedFilterChips({
  activeKind,
  activeLicense,
  activePublisherLabel,
  query,
  onPatchParams,
  onClearSearch,
  onResetFilters,
}: MarketBrowseAppliedFilterChipsProps) {
  const t = useBilingual("MarketBrowsePage");
  return (
    <div role="group" className="market-applied-filters mt-3 flex flex-wrap items-center gap-1.5 text-xs" aria-label={t("적용된 조건", "Applied filters")}>
      {activeKind ? (
        <button type="button" aria-label={t(`종류: ${marketKindMeta(activeKind).label} 필터 제거`, `Remove kind filter: ${marketKindMeta(activeKind).label}`)} onClick={() => onPatchParams({ kind: null })} className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-raised px-2.5 text-fg-2 hover:text-fg">
          {marketKindMeta(activeKind).label}<X className="size-3" aria-hidden="true" />
        </button>
      ) : null}
      {query.search ? (
        <button type="button" aria-label={t(`검색: “${query.search}” 필터 제거`, `Remove search filter: “${query.search}”`)} onClick={onClearSearch} className="inline-flex min-h-12 items-center gap-1 rounded-lg bg-raised px-2.5 text-fg-2 hover:text-fg">
          {t("검색", "Search")}: “{query.search}” <X className="size-3" aria-hidden="true" />
        </button>
      ) : null}
      {query.tag ? (
        <button type="button" aria-label={t(`#${query.tag} 태그 필터 제거`, `Remove #${query.tag} tag filter`)} onClick={() => onPatchParams({ tag: null })} className="inline-flex min-h-12 items-center gap-1 rounded-lg bg-raised px-2.5 text-fg-2 hover:text-fg">
          #{query.tag} <X className="size-3" aria-hidden="true" />
        </button>
      ) : null}
      {activeLicense ? (
        <button type="button" aria-label={t(`${MARKET_LICENSES.find((meta) => meta.license === activeLicense)?.label ?? activeLicense} 필터 제거`, `Remove license filter: ${MARKET_LICENSES.find((meta) => meta.license === activeLicense)?.label ?? activeLicense}`)} onClick={() => onPatchParams({ license: null })} className="inline-flex min-h-12 items-center gap-1 rounded-lg bg-raised px-2.5 text-fg-2 hover:text-fg">
          {MARKET_LICENSES.find((meta) => meta.license === activeLicense)?.label} <X className="size-3" aria-hidden="true" />
        </button>
      ) : null}
      {query.containsAi !== undefined ? (
        <button type="button" aria-label={t(`${query.containsAi ? "AI 포함 공개" : "AI 미포함만"} 필터 제거`, "Remove AI disclosure filter")} onClick={() => onPatchParams({ containsAi: null })} className="inline-flex min-h-12 items-center gap-1 rounded-lg bg-raised px-2.5 text-fg-2 hover:text-fg">
          {query.containsAi ? t("AI 포함 공개", "AI included") : t("AI 미포함만", "No-AI only")} <X className="size-3" aria-hidden="true" />
        </button>
      ) : null}
      {query.commercial !== undefined ? (
        <button type="button" aria-label={t(`${query.commercial ? "상업 연재 허용" : "비상업 전용"} 필터 제거`, "Remove commercial filter")} onClick={() => onPatchParams({ commercial: null })} className="inline-flex min-h-12 items-center gap-1 rounded-lg bg-raised px-2.5 text-fg-2 hover:text-fg">
          {query.commercial ? t("상업 연재 허용", "Commercial OK") : t("비상업 전용", "Non-commercial")} <X className="size-3" aria-hidden="true" />
        </button>
      ) : null}
      {query.hideAcquired ? (
        <button type="button" aria-label={t("보유 소재 숨기기 필터 제거", "Remove hide acquired filter")} onClick={() => onPatchParams({ hideAcquired: null })} className="inline-flex min-h-12 items-center gap-1 rounded-lg bg-raised px-2.5 text-fg-2 hover:text-fg">
          {t("보유 소재 숨기기", "Hide acquired")} <X className="size-3" aria-hidden="true" />
        </button>
      ) : null}
      {query.excludeTerms?.map((term) => (
        <button
          key={`exclude-${term}`}
          type="button"
          aria-label={t(`제외: -${term} 필터 제거`, `Remove excluded keyword: -${term}`)}
          onClick={() =>
            onPatchParams({
              exclude: serializeExcludeTerms((query.excludeTerms ?? []).filter((item) => item !== term)),
            })
          }
          className="inline-flex min-h-12 items-center gap-1 rounded-lg bg-raised px-2.5 text-fg-2 hover:text-fg"
        >
          -{term} <X className="size-3" aria-hidden="true" />
        </button>
      ))}
      {query.engine ? (
        <button type="button" aria-label={t(`렌더러: ${query.engine} 필터 제거`, `Remove engine filter: ${query.engine}`)} onClick={() => onPatchParams({ engine: null })} className="inline-flex min-h-12 items-center gap-1 rounded-lg bg-raised px-2.5 text-fg-2 hover:text-fg">
          {t("렌더러", "Engine")}: {query.engine} <X className="size-3" aria-hidden="true" />
        </button>
      ) : null}
      {query.origin ? (
        <button type="button" aria-label={t(`출처: ${query.origin} 필터 제거`, `Remove origin filter: ${query.origin}`)} onClick={() => onPatchParams({ origin: null })} className="inline-flex min-h-12 items-center gap-1 rounded-lg bg-raised px-2.5 text-fg-2 hover:text-fg">
          {t("출처", "Origin")}: {query.origin} <X className="size-3" aria-hidden="true" />
        </button>
      ) : null}
      {query.publisher ? (
        <button type="button" aria-label={t(`배급자: ${activePublisherLabel} 필터 제거`, `Remove publisher filter: ${activePublisherLabel}`)} onClick={() => onPatchParams({ publisher: null })} className="inline-flex min-h-12 max-w-full items-center gap-1 rounded-lg bg-raised px-2.5 text-fg-2 hover:text-fg">
          <span className="max-w-64 truncate">{t("배급자", "Publisher")}: {activePublisherLabel}</span><X className="size-3 shrink-0" aria-hidden="true" />
        </button>
      ) : null}
      <button type="button" onClick={onResetFilters} className="inline-flex min-h-12 items-center gap-1 rounded-lg bg-bad/10 px-2.5 text-bad hover:bg-bad/20">
        <RotateCcw className="size-3" aria-hidden="true" />{t("조건 초기화", "Reset filters")}
      </button>
    </div>
  );
}
