import { Database, Search, ShieldCheck, X } from "lucide-react";

import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

import { OPEN_DATA_PURPOSE_FILTERS, type OpenDataPurposeId } from "./open-data-purpose-filters";

const bi = (ko: string, en: string): string =>
  translateBilingualValueForActiveLocale("OpenDataPurposeFilterBar", ko, en);

/**
 * 28개 공공·박물관 고증 아카이브 목적별 필터, 권리 안전 필터 및 한·영 44px 검색 바.
 */
export function OpenDataPurposeFilterBar({
  purpose,
  query,
  commercialSafeOnly = false,
  matchCount,
  totalCount,
  onSelectPurpose,
  onToggleCommercialSafe,
  onChangeQuery,
  onReset,
}: {
  readonly purpose: OpenDataPurposeId;
  readonly query: string;
  readonly commercialSafeOnly?: boolean;
  readonly matchCount: number;
  readonly totalCount: number;
  readonly onSelectPurpose: (purpose: OpenDataPurposeId) => void;
  readonly onToggleCommercialSafe?: () => void;
  readonly onChangeQuery: (query: string) => void;
  readonly onReset: () => void;
}) {
  useBilingualI18nRevision();
  const isFiltered = purpose !== "all" || commercialSafeOnly || query.trim().length > 0;

  return (
    <section
      aria-label={bi("창작 목적별 제공처 필터", "Archive provider filter by creative purpose")}
      data-testid="open-data-purpose-filter-bar"
      className="overflow-hidden rounded-xl border border-line bg-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-accent">
          <Database size={14} aria-hidden="true" />
          <span>{bi("공공·박물관 고증 아카이브", "Public & museum archives")}</span>
        </span>
        <span className="tabular-nums inline-flex items-center gap-1.5 rounded-md border border-good/35 bg-good/10 px-2.5 py-0.5 text-xs font-medium text-good">
          <ShieldCheck size={13} aria-hidden="true" />
          <span>
            {bi(
              `활성 아카이브 ${matchCount}/${totalCount}곳 · CC0/레퍼런스 구분`,
              `${matchCount}/${totalCount} active archives · CC0 vs reference`,
            )}
          </span>
        </span>
      </div>

      <div className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {OPEN_DATA_PURPOSE_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={purpose === item.id}
              onClick={() => onSelectPurpose(item.id)}
              className="inline-flex min-h-11 items-center rounded-lg border border-line bg-canvas px-3 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:font-semibold aria-pressed:text-fg"
            >
              {bi(item.label, item.enLabel)}
            </button>
          ))}
          {onToggleCommercialSafe ? (
            <button
              type="button"
              data-testid="open-data-rights-safe-toggle"
              aria-pressed={commercialSafeOnly}
              onClick={onToggleCommercialSafe}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-canvas px-3 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg aria-pressed:border-good/50 aria-pressed:bg-good/15 aria-pressed:font-semibold aria-pressed:text-good"
            >
              <ShieldCheck size={13} aria-hidden="true" />
              {bi("CC0·공공 개방 우선", "CC0 & Open Rights First")}
            </button>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-canvas px-3 focus-within:border-accent lg:w-64">
            <Search size={15} className="shrink-0 text-fg-3" aria-hidden="true" />
            <span className="sr-only">{bi("제공처·고증 키워드 필터", "Filter archives and research keywords")}</span>
            <input
              type="search"
              value={query}
              onChange={(event) => onChangeQuery(event.target.value)}
              placeholder={bi("제공처·용도 빠른 필터", "Filter archives or purpose")}
              className="min-w-0 flex-1 bg-transparent text-xs text-fg outline-none placeholder:text-fg-3"
            />
            {query ? (
              <button
                type="button"
                aria-label={bi("필터 검색어 지우기", "Clear filter query")}
                onClick={() => onChangeQuery("")}
                className="grid size-11 shrink-0 place-items-center rounded-lg text-fg-3 hover:bg-raised hover:text-fg"
              >
                <X size={14} aria-hidden="true" />
              </button>
            ) : null}
          </label>
          {isFiltered ? (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-line bg-canvas px-3 text-xs font-medium text-fg hover:bg-raised tabular-nums"
            >
              {bi(`필터 초기화 (${matchCount}/${totalCount})`, `Reset (${matchCount}/${totalCount})`)}
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
