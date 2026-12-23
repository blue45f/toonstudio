/**
 * 서비스 목록. 줄마다 이름과 평균 막대만 보이고, 줄을 열면 장단점·가격·공식 사이트가 나온다.
 */

import { Check, ExternalLink, Plus, Search } from "lucide-react";
import { useId, useRef, type ReactElement, type Ref } from "react";

import {
  computeDomainServiceAverage,
  deriveCleanHostname,
  pickDomainText,
  pickServiceName,
  type DomainBenchmarkAxis,
  type DomainBenchmarkLocale,
  type DomainServiceCategory,
  type DomainServiceProfile,
} from "./domain-peer-benchmark-types";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";

export interface DomainPeerDirectorySectionProps {
  readonly locale: DomainBenchmarkLocale;
  readonly testIdPrefix: string;
  readonly axes: readonly DomainBenchmarkAxis[];
  readonly categories: readonly DomainServiceCategory[];
  readonly totalServiceCount: number;
  readonly filteredServices: readonly DomainServiceProfile[];
  readonly selectedIdSet: ReadonlySet<string>;
  readonly categoryId: string;
  readonly query: string;
  readonly searchRef: Ref<HTMLInputElement>;
  readonly onCategoryChange: (categoryId: string) => void;
  readonly onQueryChange: (query: string) => void;
  readonly onResetFilters: () => void;
  readonly onToggleService: (serviceId: string) => void;
}

const COPY = {
  ko: {
    title: "서비스",
    all: "모든 분류",
    category: "분류",
    search: "서비스 찾기",
    count: (shown: number, total: number) => (shown === total ? `${total}개` : `${total}개 중 ${shown}개`),
    empty: "맞는 서비스가 없어요",
    reset: "조건 지우기",
    strengths: "강점",
    limits: "한계",
    pricing: "가격",
    platform: "환경",
    official: "공식 사이트",
    newTab: "새 탭에서 열림",
    self: "툰스튜디오 자체 평가",
    average: "평균",
    compare: (name: string) => `${name} 비교에 넣기`,
  },
  en: {
    title: "Services",
    all: "All types",
    category: "Type",
    search: "Find a service",
    count: (shown: number, total: number) => (shown === total ? `${total}` : `${shown} of ${total}`),
    empty: "No matching service",
    reset: "Clear filters",
    strengths: "Strengths",
    limits: "Limits",
    pricing: "Pricing",
    platform: "Platforms",
    official: "Official site",
    newTab: "opens in a new tab",
    self: "Our own review",
    average: "average",
    compare: (name: string) => `Compare ${name}`,
  },
} as const;

export function DomainPeerDirectorySection(props: DomainPeerDirectorySectionProps): ReactElement {
  const {
    locale, testIdPrefix: prefix, axes, categories, totalServiceCount, filteredServices, selectedIdSet,
    categoryId, query, searchRef, onCategoryChange, onQueryChange, onResetFilters, onToggleService,
  } = props;
  const copy = COPY[locale];
  const headingId = useId();
  const searchId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const category = categories.find((item) => item.id === categoryId);

  return (
    <section ref={sectionRef} aria-labelledby={headingId} className="grid gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h2 id={headingId} className="text-xl font-bold text-fg">{copy.title}</h2>
        <p role="status" data-testid={`${prefix}-catalog-status`} className="text-sm tabular-nums text-fg-2">
          {copy.count(filteredServices.length, totalServiceCount)}
        </p>
        <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
          <div className="relative min-w-0 flex-1 sm:w-64">
            <label htmlFor={searchId} className="sr-only">{copy.search}</label>
            <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-2" />
            <input
              ref={searchRef}
              id={searchId}
              type="search"
              data-testid={`${prefix}-search-input`}
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder={copy.search}
              className="dpb-input min-h-11 w-full rounded-lg pl-10 pr-3 text-base"
            />
          </div>
          <MoreMenu
            label={copy.category}
            text={category ? pickDomainText(category.label, locale) : copy.all}
            items={[
              { id: "all", label: copy.all, active: categoryId === "all", onSelect: () => onCategoryChange("all") },
              ...categories.map((item) => ({
                id: item.id,
                label: pickDomainText(item.label, locale),
                active: item.id === categoryId,
                onSelect: () => onCategoryChange(item.id),
              })),
            ]}
          />
        </div>
      </div>

      {filteredServices.length === 0 ? (
        <div data-testid={`${prefix}-empty-state`} className="grid justify-items-center gap-3 py-10">
          <p className="font-bold text-fg">{copy.empty}</p>
          <button
            type="button"
            data-testid={`${prefix}-reset-filters`}
            onClick={() => {
              onResetFilters();
              sectionRef.current?.querySelector("input")?.focus();
            }}
            className="dpb-outline-btn min-h-11 rounded-lg px-4 text-sm font-bold"
          >
            {copy.reset}
          </button>
        </div>
      ) : (
        <ul className="grid items-start gap-x-10 lg:grid-cols-2">
          {filteredServices.map((service) => {
            const selected = selectedIdSet.has(service.id);
            const average = computeDomainServiceAverage(service, axes);
            const name = pickServiceName(service, locale);
            const facts = [
              { label: copy.strengths, value: service.strengths },
              { label: copy.limits, value: service.limits },
              { label: copy.pricing, value: service.pricing },
              { label: copy.platform, value: service.platform },
            ];
            return (
              <li key={service.id} data-testid={`${prefix}-service-card-${service.id}`} className="flex items-start gap-2 border-b border-line">
                <details className="group min-w-0 flex-1">
                  <summary className="grid min-h-14 cursor-pointer list-none grid-cols-[minmax(0,1fr)_5rem] items-center gap-4 py-2 focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                    <h3 className="truncate text-base font-bold text-fg group-open:whitespace-normal">{name}</h3>
                    <span className="dpb-meter-track" role="img" aria-label={`${copy.average} ${average.toFixed(1)}/5`}>
                      <span className="dpb-meter-fill" style={{ width: `${(average / 5) * 100}%` }} />
                    </span>
                  </summary>
                  <div className="grid gap-3 pb-4 text-sm leading-6 text-fg-2">
                    <p className="font-semibold text-fg">
                      {pickDomainText(service.roleBadge, locale)} · <span className="tabular-nums">{average.toFixed(1)}/5</span>
                      {service.isSelfPosition ? ` · ${copy.self}` : null}
                    </p>
                    <p>{pickDomainText(service.summary, locale)}</p>
                    <dl className="grid gap-2">
                      {facts.map((fact) => (
                        <div key={fact.label}>
                          <dt className="font-bold text-fg">{fact.label}</dt>
                          <dd>{pickDomainText(fact.value, locale)}</dd>
                        </div>
                      ))}
                    </dl>
                    <a
                      href={service.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid={`${prefix}-official-link-${service.id}`}
                      className="inline-flex min-h-11 items-center gap-1.5 justify-self-start font-semibold text-fg underline underline-offset-4"
                    >
                      {deriveCleanHostname(service.officialUrl) || copy.official}
                      <ExternalLink size={14} aria-hidden="true" />
                      <span className="sr-only">{copy.newTab}</span>
                    </a>
                  </div>
                </details>
                <button
                  type="button"
                  data-testid={`${prefix}-toggle-compare-${service.id}`}
                  aria-pressed={selected}
                  aria-label={copy.compare(name)}
                  onClick={() => onToggleService(service.id)}
                  className="dpb-compare-toggle mt-1.5 grid size-11 shrink-0 place-items-center rounded-full"
                >
                  {selected ? <Check size={20} aria-hidden="true" /> : <Plus size={20} aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
