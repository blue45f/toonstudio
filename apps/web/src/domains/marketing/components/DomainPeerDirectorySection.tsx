/**
 * 도메인 서비스 디렉터리, 카테고리 필터·검색 및 비교함 토글 카드 그리드.
 */

import { Check, ExternalLink, GitCompareArrows, Search } from "lucide-react";
import { useId, type ReactElement } from "react";

import {
  deriveCleanHostname,
  pickDomainText,
  pickServiceName,
  type DomainBenchmarkLocale,
  type DomainServiceCategory,
  type DomainServiceProfile,
} from "./domain-peer-benchmark-types";

import { cn } from "@/shared/lib/utils";

export interface DomainPeerDirectorySectionProps {
  readonly locale: DomainBenchmarkLocale;
  readonly testIdPrefix: string;
  readonly categories: readonly DomainServiceCategory[];
  readonly totalServiceCount: number;
  readonly filteredServices: readonly DomainServiceProfile[];
  readonly selectedIdSet: ReadonlySet<string>;
  readonly categoryId: string;
  readonly query: string;
  readonly onCategoryChange: (categoryId: string) => void;
  readonly onQueryChange: (query: string) => void;
  readonly onResetFilters: () => void;
  readonly onToggleService: (serviceId: string) => void;
}

const COPY = {
  ko: {
    eyebrow: "PEER SERVICE DIRECTORY",
    title: "전체 서비스 디렉터리 & 비교함 담기",
    subtitle:
      "카테고리나 키워드로 서비스를 찾고 원하는 2~4개를 비교함에 담아 위 차트와 표에서 즉시 대조하세요.",
    categoryAll: "전체 보기",
    searchLabel: "서비스 검색",
    searchPlaceholder: "서비스명, 기능, 플랫폼 검색…",
    catalogCount: (shown: number, total: number) => `${shown} / ${total}개 서비스 표시`,
    emptyTitle: "조건에 맞는 서비스가 없습니다",
    emptyReset: "필터 초기화",
    strengthLabel: "강점",
    limitLabel: "한계·유의점",
    pricingLabel: "요금",
    platformLabel: "플랫폼",
    officialSite: "공식 사이트",
    compareAdded: "비교 중",
    compareAdd: "비교에 추가",
    selfPeerBadge: "자체 포지션 · 선택 비교",
  },
  en: {
    eyebrow: "PEER SERVICE DIRECTORY",
    title: "Full Service Directory & Comparison Tray",
    subtitle:
      "Filter by category or keyword and toggle any 2 to 4 services to compare them live in the chart and axis matrix above.",
    categoryAll: "All categories",
    searchLabel: "Search services",
    searchPlaceholder: "Search service name, capability, or platform…",
    catalogCount: (shown: number, total: number) => `Showing ${shown} of ${total} services`,
    emptyTitle: "No services match your filter",
    emptyReset: "Reset filters",
    strengthLabel: "Strengths",
    limitLabel: "Limits & tradeoffs",
    pricingLabel: "Pricing",
    platformLabel: "Platforms",
    officialSite: "Official site",
    compareAdded: "In comparison",
    compareAdd: "Add to compare",
    selfPeerBadge: "Self-position · optional peer",
  },
} as const;

export function DomainPeerDirectorySection(
  props: DomainPeerDirectorySectionProps,
): ReactElement {
  const {
    locale,
    testIdPrefix: prefix,
    categories,
    totalServiceCount,
    filteredServices,
    selectedIdSet,
    categoryId,
    query,
    onCategoryChange,
    onQueryChange,
    onResetFilters,
    onToggleService,
  } = props;
  const copy = COPY[locale];
  const headingId = useId();
  const searchId = useId();

  return (
    <section aria-labelledby={headingId} className="space-y-5">
      <div className="space-y-1.5">
        <p className="dpb-eyebrow text-xs font-bold uppercase">{copy.eyebrow}</p>
        <h2 id={headingId} className="dpb-ink text-xl sm:text-2xl font-bold tracking-tight">
          {copy.title}
        </h2>
        <p className="dpb-muted text-sm max-w-3xl">{copy.subtitle}</p>
      </div>

      <div className="dpb-card rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid={`${prefix}-category-all`}
              aria-pressed={categoryId === "all"}
              onClick={() => onCategoryChange("all")}
              className={cn(
                "dpb-interactive min-h-11 rounded-xl px-3.5 py-2 text-xs font-bold",
                categoryId === "all" ? "dpb-chip-active" : "dpb-chip",
              )}
            >
              {copy.categoryAll}
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                data-testid={`${prefix}-category-${cat.id}`}
                aria-pressed={categoryId === cat.id}
                onClick={() => onCategoryChange(cat.id)}
                className={cn(
                  "dpb-interactive min-h-11 rounded-xl px-3.5 py-2 text-xs font-bold",
                  categoryId === cat.id ? "dpb-chip-active" : "dpb-chip",
                )}
              >
                {pickDomainText(cat.label, locale)}
              </button>
            ))}
          </div>

          <div className="relative min-w-[14rem] flex-1 sm:max-w-xs">
            <label htmlFor={searchId} className="sr-only">
              {copy.searchLabel}
            </label>
            <Search
              size={14}
              className="dpb-subtle pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              id={searchId}
              type="search"
              data-testid={`${prefix}-search-input`}
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder={copy.searchPlaceholder}
              className="dpb-input min-h-11 w-full rounded-xl py-2 pl-9 pr-3 text-xs font-medium"
            />
          </div>
        </div>

        <p data-testid={`${prefix}-catalog-status`} role="status" className="dpb-subtle text-xs font-semibold tabular-nums">
          {copy.catalogCount(filteredServices.length, totalServiceCount)}
        </p>
      </div>

      {filteredServices.length === 0 ? (
        <div data-testid={`${prefix}-empty-state`} className="dpb-card rounded-2xl p-8 text-center space-y-3">
          <p className="dpb-ink text-sm font-bold">{copy.emptyTitle}</p>
          <button
            type="button"
            data-testid={`${prefix}-reset-filters`}
            onClick={onResetFilters}
            className="dpb-interactive dpb-outline-btn min-h-11 rounded-xl px-4 py-2 text-xs font-bold"
          >
            {copy.emptyReset}
          </button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredServices.map((service) => {
            const isSelected = selectedIdSet.has(service.id);
            const host = deriveCleanHostname(service.officialUrl);
            const scoreValues: number[] = Object.values(service.scores);
            const avg = scoreValues.length > 0
              ? scoreValues.reduce((sum, val) => sum + val, 0) / scoreValues.length
              : 0;
            const avgPct = Math.min(100, Math.max(4, Math.round((avg / 5) * 100)));
            return (
              <article
                key={service.id}
                data-testid={`${prefix}-service-card-${service.id}`}
                className="dpb-card dpb-card-lift rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="dpb-ink text-base font-bold leading-snug">
                        {pickServiceName(service, locale)}
                      </h3>
                      <p className="dpb-subtle text-xs font-medium mt-0.5">
                        {pickDomainText(service.roleBadge, locale)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="dpb-badge dpb-badge-neutral tabular-nums">{avg.toFixed(1)}/5</span>
                      {service.isSelfPosition ? (
                        <span className="dpb-badge dpb-badge-forest">{copy.selfPeerBadge}</span>
                      ) : null}
                    </div>
                  </div>

                  <div className="dpb-meter-track" aria-hidden="true">
                    <span className="dpb-meter-fill" style={{ width: `${avgPct}%` }} />
                  </div>

                  <p className="dpb-muted text-xs leading-relaxed">
                    {pickDomainText(service.summary, locale)}
                  </p>

                  <dl className="space-y-2 text-xs">
                    <div className="dpb-linen rounded-lg p-2.5">
                      <dt className="dpb-eyebrow text-[11px] font-bold">{copy.strengthLabel}</dt>
                      <dd className="dpb-ink mt-0.5 leading-relaxed">
                        {pickDomainText(service.strengths, locale)}
                      </dd>
                    </div>
                    <div className="rounded-lg border dpb-divider p-2.5">
                      <dt className="dpb-subtle text-[11px] font-bold">{copy.limitLabel}</dt>
                      <dd className="dpb-muted mt-0.5 leading-relaxed">
                        {pickDomainText(service.limits, locale)}
                      </dd>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-[11px] dpb-subtle">
                      <span>
                        <strong>{copy.pricingLabel}:</strong> {pickDomainText(service.pricing, locale)}
                      </span>
                      <span>
                        <strong>{copy.platformLabel}:</strong> {pickDomainText(service.platform, locale)}
                      </span>
                    </div>
                  </dl>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t dpb-divider pt-3">
                  <a
                    href={service.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid={`${prefix}-official-link-${service.id}`}
                    className="dpb-interactive inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold dpb-subtle hover:underline"
                  >
                    <span>{host || copy.officialSite}</span>
                    <ExternalLink size={12} aria-hidden="true" />
                  </a>

                  <button
                    type="button"
                    data-testid={`${prefix}-toggle-compare-${service.id}`}
                    aria-pressed={isSelected}
                    onClick={() => onToggleService(service.id)}
                    className={cn(
                      "dpb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold enabled:active:scale-[0.98]",
                      isSelected ? "dpb-primary-btn" : "dpb-outline-btn",
                    )}
                  >
                    {isSelected ? <Check size={13} aria-hidden="true" /> : <GitCompareArrows size={13} aria-hidden="true" />}
                    <span>{isSelected ? copy.compareAdded : copy.compareAdd}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
