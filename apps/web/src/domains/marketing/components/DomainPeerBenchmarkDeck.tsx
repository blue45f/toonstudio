/**
 * 5대 영역 서비스 간 상호 비교(Peer-to-Peer) 벤치마크 공용 덱 컴포넌트.
 *
 * - 상단 교차 내비게이션으로 5개 전용 상호 비교 페이지(3D·AI·협업·마켓·가상오피스)와
 *   종합 벤치마크 허브를 한 번에 오갈 수 있다.
 * - 기본 비교 슬롯은 실제 경쟁 서비스끼리 직접 대조하며, ToonStudio는 선택 피어와
 *   별도의 `Current vs Target` 정직성 섹션으로 분리해 제공한다.
 * - 하단에 확장 엔진·인프라 6대 기술 지표 모듈을 통합한다.
 */

import { ChevronDown, Compass, FileCode2, Scale, ShieldCheck } from "lucide-react";
import { useId, useMemo, useState, type ReactElement } from "react";

import { CompetitorTrademarkDisclaimer } from "./CompetitorTrademarkDisclaimer";
import { DomainPeerChartSection } from "./DomainPeerChartSection";
import { PeerBenchmarkVisualBriefHud } from "./PeerBenchmarkVisualBriefHud";
import { DomainPeerDirectorySection } from "./DomainPeerDirectorySection";
import {
  DOMAIN_BENCHMARK_NAV_ITEMS,
  DOMAIN_BENCHMARK_SNAPSHOT_DATE,
  DOMAIN_MAX_COMPARE_SLOTS,
  DOMAIN_MIN_COMPARE_SLOTS,
  filterDomainServices,
  pickDomainText,
  pickServiceName,
  resolveDomainNavPath,
  resolveSelectedDomainServices,
  type DomainBenchmarkDataset,
  type DomainBenchmarkLocale,
} from "./domain-peer-benchmark-types";
import { ExtendedEngineMetricsSection } from "./ExtendedEngineMetricsSection";
import "./domain-peer-benchmark.css";

import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

export interface DomainPeerBenchmarkDeckProps {
  readonly dataset: DomainBenchmarkDataset;
  readonly locale: DomainBenchmarkLocale;
  readonly currentPath: string;
}

const COPY = {
  ko: {
    crossNavAria: "11대 영역 서비스 상호 비교 내비게이션",
    statServices: "비교 대상 서비스",
    statAxes: "공통 평가 축",
    statPresets: "추천 피어 프리셋",
    statSnapshot: "스냅샷 기준일",
    currentBadge: "현재 구현 (Current)",
    targetBadge: "향후 목표 (Target)",
    insightsEyebrow: "INTERNALIZATION INSIGHTS",
    insightsSubtitle:
      "각 영역 대표 서비스의 강점을 참고해 ToonStudio 코드베이스에 내재화한 설계 결정과 실제 근거 파일입니다.",
    livePresetSelected: (name: string) => `프리셋 적용됨: ${name}`,
    liveAdded: (name: string, count: number) => `${name}을(를) 비교함에 추가했습니다 (${count}/${DOMAIN_MAX_COMPARE_SLOTS}).`,
    liveRemoved: (name: string, count: number) => `${name}을(를) 비교함에서 제거했습니다 (${count}/${DOMAIN_MAX_COMPARE_SLOTS}).`,
    liveMaxReached: `최대 ${DOMAIN_MAX_COMPARE_SLOTS}개까지 비교할 수 있습니다. 먼저 하나를 제거한 뒤 추가하세요.`,
    liveMinLocked: `상호 비교를 위해 최소 ${DOMAIN_MIN_COMPARE_SLOTS}개 서비스가 필요합니다.`,
  },
  en: {
    crossNavAria: "Eleven-domain peer benchmark navigation",
    statServices: "Compared services",
    statAxes: "Shared rubric axes",
    statPresets: "Curated peer presets",
    statSnapshot: "Snapshot date",
    currentBadge: "Current",
    targetBadge: "Target",
    insightsEyebrow: "INTERNALIZATION INSIGHTS",
    insightsSubtitle:
      "Architectural takeaways distilled from peer leaders and anchored to real ToonStudio codebase files.",
    livePresetSelected: (name: string) => `Preset applied: ${name}`,
    liveAdded: (name: string, count: number) => `Added ${name} to comparison (${count}/${DOMAIN_MAX_COMPARE_SLOTS}).`,
    liveRemoved: (name: string, count: number) => `Removed ${name} from comparison (${count}/${DOMAIN_MAX_COMPARE_SLOTS}).`,
    liveMaxReached: `Up to ${DOMAIN_MAX_COMPARE_SLOTS} services can be compared at once. Remove one first.`,
    liveMinLocked: `Keep at least ${DOMAIN_MIN_COMPARE_SLOTS} services selected for peer comparison.`,
  },
} as const;

export function DomainPeerBenchmarkDeck(props: DomainPeerBenchmarkDeckProps): ReactElement {
  const { dataset, locale, currentPath } = props;
  const copy = COPY[locale];
  const prefix = dataset.testIdPrefix;
  const selfHeadingId = useId();
  const insightsHeadingId = useId();

  const defaultPreset =
    dataset.presets.find((item) => item.id === dataset.defaultPresetId) ?? dataset.presets[0];

  const [selectedIds, setSelectedIds] = useState<readonly string[]>(
    () => defaultPreset?.serviceIds ?? dataset.services.slice(0, 4).map((s) => s.id),
  );
  const [activePresetId, setActivePresetId] = useState<string | null>(defaultPreset?.id ?? null);
  const [categoryId, setCategoryId] = useState<string>("all");
  const [query, setQuery] = useState<string>("");
  const [liveMessage, setLiveMessage] = useState<string>("");

  const selectedServices = useMemo(
    () => resolveSelectedDomainServices(dataset.services, selectedIds),
    [dataset.services, selectedIds],
  );
  const selectedIdSet = useMemo(() => new Set(selectedServices.map((s) => s.id)), [selectedServices]);
  const filteredServices = useMemo(
    () => filterDomainServices(dataset.services, { categoryId, query, locale }),
    [dataset.services, categoryId, query, locale],
  );

  const handleSelectPreset = (presetId: string): void => {
    const found = dataset.presets.find((item) => item.id === presetId);
    if (!found) return;
    setSelectedIds(found.serviceIds);
    setActivePresetId(found.id);
    setLiveMessage(copy.livePresetSelected(pickDomainText(found.label, locale)));
  };

  const handleToggleService = (serviceId: string): void => {
    const target = dataset.services.find((s) => s.id === serviceId);
    if (!target) return;
    const displayName = pickServiceName(target, locale);

    if (selectedIdSet.has(serviceId)) {
      if (selectedServices.length <= DOMAIN_MIN_COMPARE_SLOTS) {
        setLiveMessage(copy.liveMinLocked);
        return;
      }
      const next = selectedIds.filter((id) => id !== serviceId);
      setSelectedIds(next);
      setActivePresetId(null);
      setLiveMessage(copy.liveRemoved(displayName, next.length));
      return;
    }

    if (selectedServices.length >= DOMAIN_MAX_COMPARE_SLOTS) {
      setLiveMessage(copy.liveMaxReached);
      return;
    }
    const next = [...selectedIds, serviceId];
    setSelectedIds(next);
    setActivePresetId(null);
    setLiveMessage(copy.liveAdded(displayName, next.length));
  };

  return (
    <div
      data-testid={`${prefix}-benchmark-deck`}
      className="dpb-root mx-auto max-w-6xl space-y-8 px-4 py-6 sm:px-6 sm:py-8"
    >
      <nav
        aria-label={copy.crossNavAria}
        data-testid="domain-benchmark-cross-nav"
        className="dpb-sticky-nav rounded-2xl p-2.5 sm:p-3"
      >
        <ul className="flex flex-wrap gap-2">
          {DOMAIN_BENCHMARK_NAV_ITEMS.map((item) => {
            const href = resolveDomainNavPath(item.slug);
            const isCurrent = currentPath === href;
            return (
              <li key={item.id} className="shrink-0">
                <Link
                  href={href}
                  data-testid={`domain-cross-nav-${item.id}`}
                  aria-current={isCurrent ? "page" : undefined}
                  className={cn(
                    "dpb-interactive inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold",
                    isCurrent ? "dpb-nav-pill-active" : "dpb-nav-pill",
                  )}
                >
                  <Compass size={13} aria-hidden="true" />
                  <span>{pickDomainText(item.label, locale)}</span>
                  <span className="text-xs opacity-80">{pickDomainText(item.badge, locale)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <header className="dpb-shell rounded-2xl p-5 sm:p-7 space-y-5">
        <div className="space-y-2.5">
          <p className="dpb-eyebrow text-xs font-bold flex items-center gap-1.5">
            <Scale size={14} aria-hidden="true" />
            <span>{pickDomainText(dataset.eyebrow, locale)}</span>
          </p>
          <h1 className="dpb-ink text-2xl sm:text-4xl font-extrabold tracking-tight [text-wrap:balance]">
            {pickDomainText(dataset.title, locale)}
          </h1>
          <p className="dpb-muted text-sm sm:text-base leading-relaxed max-w-3xl">
            {pickDomainText(dataset.subtitle, locale)}
          </p>
        </div>

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="dpb-kpi-card dpb-card-lift rounded-xl px-4 py-3">
            <dd className="dpb-ink text-xl font-extrabold tabular-nums">{dataset.services.length}</dd>
            <dt className="dpb-subtle mt-0.5 text-xs font-semibold">{copy.statServices}</dt>
          </div>
          <div className="dpb-kpi-card dpb-card-lift rounded-xl px-4 py-3">
            <dd className="dpb-ink text-xl font-extrabold tabular-nums">{dataset.axes.length}</dd>
            <dt className="dpb-subtle mt-0.5 text-xs font-semibold">{copy.statAxes}</dt>
          </div>
          <div className="dpb-kpi-card dpb-card-lift rounded-xl px-4 py-3">
            <dd className="dpb-ink text-xl font-extrabold tabular-nums">{dataset.presets.length}</dd>
            <dt className="dpb-subtle mt-0.5 text-xs font-semibold">{copy.statPresets}</dt>
          </div>
          <div className="dpb-kpi-card dpb-card-lift rounded-xl px-4 py-3">
            <dd className="dpb-eyebrow text-lg font-extrabold tabular-nums">{DOMAIN_BENCHMARK_SNAPSHOT_DATE}</dd>
            <dt className="dpb-subtle mt-0.5 text-xs font-semibold">{copy.statSnapshot}</dt>
          </div>
        </dl>

        <PeerBenchmarkVisualBriefHud
          locale={locale}
          testId={`${prefix}-visual-brief-hud`}
          buttonTestId={`${prefix}-visual-brief-btn`}
          title={
            locale === "ko"
              ? `비교 슬롯 ${selectedServices.length}종 · 내재화 성숙도 분포`
              : `${selectedServices.length} active peers · Self-position balance`
          }
          segments={[
            { id: "selected", label: locale === "ko" ? "비교 중 서비스" : "Active peers", count: selectedServices.length, tone: "accent" },
            { id: "current", label: locale === "ko" ? "현재 구현" : "Current", count: dataset.selfPositionPoints.filter((p) => p.maturity === "current").length, tone: "good" },
            { id: "target", label: locale === "ko" ? "향후 목표" : "Target", count: dataset.selfPositionPoints.filter((p) => p.maturity !== "current").length, tone: "warn" },
            { id: "insights", label: locale === "ko" ? "내재화 근거" : "Code takeaways", count: dataset.insights.length, tone: "muted" },
          ]}
        />

        <details data-testid={`${prefix}-honesty-banner`} className="dpb-disclosure dpb-linen rounded-xl">
          <summary className="flex min-h-11 items-center justify-between gap-3 px-4 py-3">
            <span className="dpb-ink text-xs font-bold flex items-center gap-1.5">
              <ShieldCheck size={15} className="dpb-eyebrow shrink-0" aria-hidden="true" />
              <span>{pickDomainText(dataset.honestyBannerTitle, locale)}</span>
            </span>
            <ChevronDown size={15} className="dpb-disclosure-chevron dpb-subtle shrink-0" aria-hidden="true" />
          </summary>
          <div className="border-t dpb-divider px-4 py-3 space-y-1.5">
            <p className="dpb-muted text-xs leading-relaxed">
              {pickDomainText(dataset.honestyBannerBody, locale)}
            </p>
            <p className="dpb-subtle text-xs">{pickDomainText(dataset.snapshotNote, locale)}</p>
          </div>
        </details>
      </header>

      <DomainPeerChartSection
        locale={locale}
        testIdPrefix={prefix}
        axes={dataset.axes}
        allServices={dataset.services}
        selectedServices={selectedServices}
        presets={dataset.presets}
        activePresetId={activePresetId}
        liveMessage={liveMessage}
        onSelectPreset={handleSelectPreset}
        onToggleService={handleToggleService}
      />

      <DomainPeerDirectorySection
        locale={locale}
        testIdPrefix={prefix}
        categories={dataset.categories}
        totalServiceCount={dataset.services.length}
        filteredServices={filteredServices}
        selectedIdSet={selectedIdSet}
        categoryId={categoryId}
        query={query}
        onCategoryChange={setCategoryId}
        onQueryChange={setQuery}
        onResetFilters={() => {
          setCategoryId("all");
          setQuery("");
        }}
        onToggleService={handleToggleService}
      />

      <section
        aria-labelledby={selfHeadingId}
        data-testid={`${prefix}-self-position-section`}
        className="dpb-shell rounded-2xl p-5 sm:p-7 space-y-5"
      >
        <div className="space-y-1.5">
          <p className="dpb-eyebrow text-xs font-bold">CURRENT VS TARGET BOUNDARY</p>
          <h2 id={selfHeadingId} className="dpb-ink text-xl sm:text-2xl font-bold tracking-tight">
            {pickDomainText(dataset.selfPositionHeading, locale)}
          </h2>
          <p className="dpb-muted text-sm leading-relaxed max-w-3xl">
            {pickDomainText(dataset.selfPositionIntro, locale)}
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          {dataset.selfPositionPoints.map((point) => (
            <article key={point.id} className="dpb-card dpb-card-lift rounded-xl p-4 space-y-2">
              <span
                className={
                  point.maturity === "current"
                    ? "dpb-badge dpb-badge-forest"
                    : "dpb-badge dpb-badge-amber"
                }
              >
                {point.maturity === "current" ? copy.currentBadge : copy.targetBadge}
              </span>
              <h3 className="dpb-ink text-sm font-bold">{pickDomainText(point.title, locale)}</h3>
              <p className="dpb-muted text-xs leading-relaxed">
                {pickDomainText(point.detail, locale)}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section
        aria-labelledby={insightsHeadingId}
        data-testid={`${prefix}-internalization-insights`}
        className="space-y-4"
      >
        <div className="space-y-1.5">
          <p className="dpb-eyebrow text-xs font-bold">{copy.insightsEyebrow}</p>
          <h2 id={insightsHeadingId} className="dpb-ink text-xl sm:text-2xl font-bold tracking-tight">
            {pickDomainText(dataset.insightsHeading, locale)}
          </h2>
          <p className="dpb-muted text-sm max-w-3xl">{copy.insightsSubtitle}</p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {dataset.insights.map((insight) => (
            <article
              key={insight.id}
              data-testid={`${prefix}-insight-${insight.id}`}
              className="dpb-card dpb-card-lift rounded-2xl p-5 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <span className="dpb-badge dpb-badge-slate">{insight.sourceService}</span>
                <h3 className="dpb-ink text-sm font-bold">{pickDomainText(insight.title, locale)}</h3>
                <p className="dpb-muted text-xs leading-relaxed">
                  {pickDomainText(insight.takeaway, locale)}
                </p>
              </div>
              <details className="dpb-disclosure border-t dpb-divider pt-1">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-xs font-bold dpb-subtle">
                  <span>
                    {locale === "ko"
                      ? `구현 근거 경로 (${insight.evidencePaths.length})`
                      : `Evidence paths (${insight.evidencePaths.length})`}
                  </span>
                  <ChevronDown size={13} className="dpb-disclosure-chevron shrink-0" aria-hidden="true" />
                </summary>
                <div className="space-y-1 pb-1.5">
                  {insight.evidencePaths.map((repoPath) => (
                    <p key={repoPath} className="flex items-center gap-1.5 text-xs dpb-subtle">
                      <FileCode2 size={12} className="shrink-0" aria-hidden="true" />
                      <code className="truncate">{repoPath}</code>
                    </p>
                  ))}
                </div>
              </details>
            </article>
          ))}
        </div>
      </section>

      <ExtendedEngineMetricsSection locale={locale} />

      <CompetitorTrademarkDisclaimer locale={locale} snapshotDate={DOMAIN_BENCHMARK_SNAPSHOT_DATE} />
    </div>
  );
}
