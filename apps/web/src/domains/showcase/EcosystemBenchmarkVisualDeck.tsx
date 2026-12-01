/**
 * 생태계 25개 벤치마킹 사이트 정직 비교 + 4대 인터랙티브 SVG 시각화 데크.
 *
 * - WAI-ARIA 탭 패턴: ArrowLeft/Right/Up/Down + Home/End (수정키 가드 포함)
 * - 숨겨진 탭패널 DOM 마운트 유지 (`hidden={!isActive}`) + 런타임 `initialTab` 클램프
 * - 조용한 `aria-live="polite"` 선택 알림(변경된 항목만 1줄 갱신) + 레이더 전환 시 포커스 복구
 */

import { Compass, Cpu, Grid3X3, Layers, ShieldCheck } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";

import {
  CapabilityRadarChartView,
  EcosystemSiteBoardView,
  P2pGpuComparisonChartView,
  PipelineHeatmapChartView,
  type EcosystemLocale,
} from "./EcosystemBenchmarkCharts";
import {
  ECOSYSTEM_BENCHMARK_SITES,
  ECOSYSTEM_BENCHMARK_VERIFIED_AT,
  ECOSYSTEM_CATEGORIES,
  ECOSYSTEM_RADAR_AXES,
  EPISODE_PIPELINE_STAGES,
  getEcosystemSiteById,
  getEcosystemSiteDisplayName,
  getSitesByCategory,
  type EcosystemSiteCategoryId,
} from "./ecosystem-benchmark-data";

import { cn } from "@/shared/lib/utils";

import "./ecosystem-benchmark-visuals.css";

export type EcosystemVisualTabId = "radar" | "pipeline" | "p2p-gpu" | "site-board";

export interface EcosystemBenchmarkVisualDeckProps {
  readonly locale?: EcosystemLocale;
  readonly initialTab?: EcosystemVisualTabId;
  readonly className?: string;
}

interface TabSpec {
  readonly id: EcosystemVisualTabId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly shortHintKo: string;
  readonly shortHintEn: string;
}

const DECK_TABS: readonly TabSpec[] = [
  { id: "radar", labelKo: "1. 6축 능력 레이더", labelEn: "1. 6-Axis Radar", shortHintKo: "경쟁사 1:1 중첩", shortHintEn: "1:1 Overlay" },
  { id: "pipeline", labelKo: "2. 8단계 파이프라인 히트맵", labelEn: "2. 8-Stage Heatmap", shortHintKo: "단절·파일 왕복 대조", shortHintEn: "Handoff Gaps" },
  { id: "p2p-gpu", labelKo: "3. P2P 개인 GPU 3축 비교", labelEn: "3. P2P Home GPU", shortHintKo: "보안·전송·안전핀", shortHintEn: "E2EE & Cap" },
  { id: "site-board", labelKo: "4. 25개 벤치마킹 사이트 보드", labelEn: "4. 25 Benchmarked Sites", shortHintKo: "공식 도메인·상태 필터", shortHintEn: "Domains & Status" },
];

const COPY = {
  ko: {
    eyebrow: `ECOSYSTEM BENCHMARK VISUAL DECK · 25 SITES (${ECOSYSTEM_BENCHMARK_VERIFIED_AT})`,
    title: "생태계 25개 벤치마킹 사이트 정직 비교 · 4대 인터랙티브 SVG 데크",
    subtitle:
      "드로잉·3D 데스크톱 6종과 웹툰 특화 SaaS·2D 가상 오피스·3D 모델링·P2P 원격 GPU 19종(총 25개 사이트)을 타사 강점·공백·ToonStudio 구현 상태별로 투명하게 대조합니다.",
    tablistAria: "생태계 벤치마킹 4대 SVG 시각화 탭",
    statSites: "비교 대상 사이트",
    statAxes: "레이더 능력 축",
    statStages: "웹툰 1화 공정 단계",
    statCurrent: "현재 구현 대응 사이트",
    honestyLead: "정직성·구현 분리 기준",
    honestyBody:
      "현재 구현(Current), 전환·확장 중(In Progress), 타사 강점(Competitor Strength), 향후 목표(Target)를 섞지 않고 모든 사이트에 공식 도메인과 참조 저장소 코드를 병기합니다.",
  },
  en: {
    eyebrow: `ECOSYSTEM BENCHMARK VISUAL DECK · 25 SITES (${ECOSYSTEM_BENCHMARK_VERIFIED_AT})`,
    title: "25 Benchmarked Ecosystem Sites · 4 Interactive SVG Visuals",
    subtitle:
      "Compare 6 established drawing/3D desktop suites plus 19 specialist sites across webtoon SaaS, 2D virtual offices, 3D/AI modeling and P2P remote GPUs with candid strengths and implementation status.",
    tablistAria: "Four interactive ecosystem benchmark SVG tabs",
    statSites: "Benchmarked sites",
    statAxes: "Radar capability axes",
    statStages: "Episode workflow stages",
    statCurrent: "Sites covered by Current",
    honestyLead: "Honesty & maturity separation",
    honestyBody:
      "Separates Current, In Progress, Competitor Strength and Target clearly with official hostnames and referenced repository paths — zero fabricated surveys or unmeasured speed claims.",
  },
} as const;

type LiveEvent =
  | { readonly kind: "tab"; readonly tabId: EcosystemVisualTabId }
  | { readonly kind: "site"; readonly siteId: string }
  | { readonly kind: "category"; readonly categoryId: EcosystemSiteCategoryId };

function resolveInitialTab(candidate?: string): EcosystemVisualTabId {
  return DECK_TABS.some((tab) => tab.id === candidate) ? (candidate as EcosystemVisualTabId) : "radar";
}

function renderTabIcon(tabId: EcosystemVisualTabId): ReactElement {
  if (tabId === "radar") return <Compass size={15} aria-hidden="true" />;
  if (tabId === "pipeline") return <Layers size={15} aria-hidden="true" />;
  if (tabId === "p2p-gpu") return <Cpu size={15} aria-hidden="true" />;
  return <Grid3X3 size={15} aria-hidden="true" />;
}

export function EcosystemBenchmarkVisualDeck(
  props: EcosystemBenchmarkVisualDeckProps,
): ReactElement {
  const locale: EcosystemLocale = props.locale === "en" ? "en" : "ko";
  const copy = COPY[locale];
  const uid = useId();

  const [activeTab, setActiveTab] = useState<EcosystemVisualTabId>(() => resolveInitialTab(props.initialTab));
  const [selectedSiteId, setSelectedSiteId] = useState<string>("clip-studio-paint");
  const [categoryId, setCategoryId] = useState<EcosystemSiteCategoryId>("all");
  const [lastEvent, setLastEvent] = useState<LiveEvent>(() => ({ kind: "tab", tabId: resolveInitialTab(props.initialTab) }));
  const tabRefs = useRef<Partial<Record<EcosystemVisualTabId, HTMLButtonElement | null>>>({});
  const pendingFocusTabRef = useRef<EcosystemVisualTabId | null>(null);

  useEffect(() => {
    if (pendingFocusTabRef.current === activeTab) {
      pendingFocusTabRef.current = null;
      tabRefs.current[activeTab]?.focus();
    }
  }, [activeTab]);

  const currentCoveredCount = ECOSYSTEM_BENCHMARK_SITES.filter((entry) => entry.toonstudioStatus === "current").length;

  const liveSummary = (() => {
    if (lastEvent.kind === "site") {
      const site = getEcosystemSiteById(lastEvent.siteId);
      const name = getEcosystemSiteDisplayName(site, locale);
      return locale === "en" ? `Radar overlay updated: ${name}.` : `레이더 비교 대상 전환: ${name}.`;
    }
    if (lastEvent.kind === "category") {
      const meta = ECOSYSTEM_CATEGORIES.find((cat) => cat.id === lastEvent.categoryId) ?? ECOSYSTEM_CATEGORIES[0]!;
      const count = getSitesByCategory(lastEvent.categoryId).length;
      return locale === "en"
        ? `Category filter: ${meta.label.en} (${count} sites).`
        : `영역 필터 선택: ${meta.label.ko} (${count}개 사이트).`;
    }
    const spec = DECK_TABS.find((tab) => tab.id === lastEvent.tabId) ?? DECK_TABS[0]!;
    return locale === "en" ? `Active view: ${spec.labelEn}.` : `현재 보기: ${spec.labelKo}.`;
  })();

  const handleSelectTab = (tabId: EcosystemVisualTabId) => {
    setActiveTab(tabId);
    setLastEvent({ kind: "tab", tabId });
  };

  const handleSelectSite = (siteId: string) => {
    setSelectedSiteId(siteId);
    setLastEvent({ kind: "site", siteId });
  };

  const handleSelectCategory = (nextCategory: EcosystemSiteCategoryId) => {
    setCategoryId(nextCategory);
    setLastEvent({ kind: "category", categoryId: nextCategory });
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const count = DECK_TABS.length;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (index + 1) % count;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (index - 1 + count) % count;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = count - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = DECK_TABS[nextIndex];
    if (!nextTab) return;
    handleSelectTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  const handleInspectInRadar = (siteId: string) => {
    setSelectedSiteId(siteId);
    pendingFocusTabRef.current = "radar";
    setActiveTab("radar");
    setLastEvent({ kind: "site", siteId });
  };

  return (
    <section
      data-testid="ecosystem-benchmark-visual-deck"
      aria-labelledby={`${uid}-heading`}
      className={cn("eb-root eb-shell rounded-2xl p-5 sm:p-7 space-y-6", props.className)}
    >
      <header className="space-y-4">
        <div className="space-y-2">
          <p className="eb-eyebrow font-display text-xs font-bold tracking-[0.12em] uppercase">
            {copy.eyebrow}
          </p>
          <h2 id={`${uid}-heading`} className="eb-ink text-xl font-black tracking-tight [text-wrap:balance] sm:text-2xl">
            {copy.title}
          </h2>
          <p className="eb-muted max-w-4xl text-sm leading-6">{copy.subtitle}</p>
        </div>

        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="eb-card flex flex-col-reverse rounded-xl px-4 py-3">
            <dt className="eb-subtle mt-0.5 text-xs font-semibold">{copy.statSites}</dt>
            <dd className="eb-ink font-display text-2xl font-black tabular-nums">{ECOSYSTEM_BENCHMARK_SITES.length}</dd>
          </div>
          <div className="eb-card flex flex-col-reverse rounded-xl px-4 py-3">
            <dt className="eb-subtle mt-0.5 text-xs font-semibold">{copy.statAxes}</dt>
            <dd className="eb-ink font-display text-2xl font-black tabular-nums">{ECOSYSTEM_RADAR_AXES.length}</dd>
          </div>
          <div className="eb-card flex flex-col-reverse rounded-xl px-4 py-3">
            <dt className="eb-subtle mt-0.5 text-xs font-semibold">{copy.statStages}</dt>
            <dd className="eb-ink font-display text-2xl font-black tabular-nums">{EPISODE_PIPELINE_STAGES.length}</dd>
          </div>
          <div className="eb-card flex flex-col-reverse rounded-xl px-4 py-3">
            <dt className="eb-subtle mt-0.5 text-xs font-semibold">{copy.statCurrent}</dt>
            <dd className="eb-eyebrow font-display text-2xl font-black tabular-nums">
              {currentCoveredCount}
              <span className="eb-subtle ml-1 text-xs font-semibold">/ {ECOSYSTEM_BENCHMARK_SITES.length}</span>
            </dd>
          </div>
        </dl>

        <div className="eb-linen flex items-start gap-2.5 rounded-xl px-4 py-3 text-xs leading-5 eb-muted">
          <ShieldCheck size={16} className="eb-eyebrow mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            <strong className="eb-ink font-bold">{copy.honestyLead}: </strong>
            {copy.honestyBody}
          </p>
        </div>
      </header>

      <div
        role="tablist"
        aria-label={copy.tablistAria}
        className="eb-linen grid gap-2 rounded-2xl p-2 sm:grid-cols-2 lg:grid-cols-4"
      >
        {DECK_TABS.map((tab, index) => {
          const isSelected = tab.id === activeTab;
          const tabId = `${uid}-tab-${tab.id}`;
          const panelId = `${uid}-panel-${tab.id}`;
          return (
            <button
              key={tab.id}
              ref={(node) => {
                tabRefs.current[tab.id] = node;
              }}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={panelId}
              tabIndex={isSelected ? 0 : -1}
              data-testid={`ecosystem-deck-tab-${tab.id}`}
              onClick={() => handleSelectTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cn(
                "eb-interactive flex min-h-11 flex-col items-start justify-center rounded-xl px-3.5 py-2.5 text-left motion-safe:enabled:active:scale-[0.98] motion-reduce:active:scale-100",
                isSelected ? "eb-tab-active" : "eb-tab",
              )}
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-bold sm:text-sm">
                {renderTabIcon(tab.id)}
                <span>{locale === "en" ? tab.labelEn : tab.labelKo}</span>
              </span>
              <span className="mt-0.5 text-[11px] opacity-80">
                {locale === "en" ? tab.shortHintEn : tab.shortHintKo}
              </span>
            </button>
          );
        })}
      </div>

      <p
        data-testid="ecosystem-deck-live-summary"
        aria-live="polite"
        aria-atomic="true"
        className="eb-live-bar rounded-xl px-3.5 py-2 text-xs font-medium"
      >
        {liveSummary}
      </p>

      <div className="space-y-4">
        <div id={`${uid}-panel-radar`} role="tabpanel" aria-labelledby={`${uid}-tab-radar`} data-testid="ecosystem-deck-panel-radar" hidden={activeTab !== "radar"}>
          <CapabilityRadarChartView locale={locale} selectedSiteId={selectedSiteId} onSelectSite={handleSelectSite} />
        </div>
        <div id={`${uid}-panel-pipeline`} role="tabpanel" aria-labelledby={`${uid}-tab-pipeline`} data-testid="ecosystem-deck-panel-pipeline" hidden={activeTab !== "pipeline"}>
          <PipelineHeatmapChartView locale={locale} />
        </div>
        <div id={`${uid}-panel-p2p-gpu`} role="tabpanel" aria-labelledby={`${uid}-tab-p2p-gpu`} data-testid="ecosystem-deck-panel-p2p-gpu" hidden={activeTab !== "p2p-gpu"}>
          <P2pGpuComparisonChartView locale={locale} />
        </div>
        <div id={`${uid}-panel-site-board`} role="tabpanel" aria-labelledby={`${uid}-tab-site-board`} data-testid="ecosystem-deck-panel-site-board" hidden={activeTab !== "site-board"}>
          <EcosystemSiteBoardView
            locale={locale}
            categoryId={categoryId}
            onSelectCategory={handleSelectCategory}
            onInspectInRadar={handleInspectInRadar}
          />
        </div>
      </div>
    </section>
  );
}
