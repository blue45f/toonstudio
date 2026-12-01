/**
 * 생태계 25개 벤치마킹 사이트 정직 비교 + 4대 인터랙티브 SVG 시각화 데크.
 *
 * - WAI-ARIA 탭 패턴: ArrowLeft / ArrowRight / Home / End 포커스 이동
 * - 숨겨진 탭패널도 DOM에 마운트 유지 (`hidden={!isActive}`)
 * - `aria-live="polite"` 선택 요약 라이브 리전
 * - Calm Atelier 토큰 (`ecosystem-benchmark-visuals.css`) 기반, `min-h-11` 터치 타깃
 */

import { Compass, Cpu, Grid3X3, Layers, ShieldCheck } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type ReactElement } from "react";

import {
  CapabilityRadarChartView,
  EcosystemSiteBoardView,
  P2pGpuComparisonChartView,
  PipelineHeatmapChartView,
  type EcosystemLocale,
} from "./EcosystemBenchmarkCharts";
import {
  ECOSYSTEM_BENCHMARK_SITES,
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
  {
    id: "radar",
    labelKo: "1. 6축 능력 레이더",
    labelEn: "1. 6-Axis Radar",
    shortHintKo: "경쟁사 1:1 중첩",
    shortHintEn: "1:1 Overlay",
  },
  {
    id: "pipeline",
    labelKo: "2. 8단계 파이프라인 히트맵",
    labelEn: "2. 8-Stage Heatmap",
    shortHintKo: "단절·파일 왕복 대조",
    shortHintEn: "Handoff Gaps",
  },
  {
    id: "p2p-gpu",
    labelKo: "3. P2P 개인 GPU 3축 비교",
    labelEn: "3. P2P Home GPU",
    shortHintKo: "보안·전송·안전핀",
    shortHintEn: "E2EE & Cap",
  },
  {
    id: "site-board",
    labelKo: "4. 25개 검증 사이트 보드",
    labelEn: "4. 25 Verified Sites",
    shortHintKo: "공식 URL·상태 필터",
    shortHintEn: "URLs & Status",
  },
];

const COPY = {
  ko: {
    eyebrow: "ECOSYSTEM BENCHMARK VISUAL DECK · 25 VERIFIED SITES",
    title: "생태계 25개 벤치마킹 사이트 정직 비교 · 4대 인터랙티브 SVG 데크",
    subtitle:
      "드로잉·3D 데스크톱 6종과 웹툰 특화 SaaS·2D 가상 오피스·3D 모델링·P2P 원격 GPU 19종(총 25개 공식 사이트)을 타사 강점·공백·ToonStudio 구현 상태별로 투명하게 대조합니다.",
    tablistAria: "생태계 벤치마킹 4대 SVG 시각화 탭",
    statSites: "검증 벤치마킹 사이트",
    statAxes: "레이더 능력 축",
    statStages: "웹툰 1화 공정 단계",
    statCurrent: "현재 구현 대응 사이트",
    honestyLead: "정직성·구현 분리 기준",
    honestyBody:
      "현재 구현(Current), 전환·확장 중(In Progress), 타사 강점(Competitor Strength), 향후 목표(Target)를 섞지 않고 모든 사이트에 검증된 공식 도메인과 저장소 코드 근거를 병기합니다.",
    livePrefix: "현재 선택 요약",
  },
  en: {
    eyebrow: "ECOSYSTEM BENCHMARK VISUAL DECK · 25 VERIFIED SITES",
    title: "25 Verified Ecosystem Competitors · 4 Interactive SVG Visuals",
    subtitle:
      "Compare 6 established drawing/3D desktop suites plus 19 specialist sites across webtoon SaaS, 2D virtual offices, 3D/AI modeling and P2P remote GPUs with candid strengths and implementation status.",
    tablistAria: "Four interactive ecosystem benchmark SVG tabs",
    statSites: "Verified benchmark sites",
    statAxes: "Radar capability axes",
    statStages: "Episode workflow stages",
    statCurrent: "Sites covered by Current",
    honestyLead: "Honesty & maturity separation",
    honestyBody:
      "Separates Current, In Progress, Competitor Strength and Target clearly with verified official domains and real repository paths — zero fabricated surveys or unmeasured speed claims.",
    livePrefix: "Active selection summary",
  },
} as const;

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

  const [activeTab, setActiveTab] = useState<EcosystemVisualTabId>(props.initialTab ?? "radar");
  const [selectedSiteId, setSelectedSiteId] = useState<string>("clip-studio-paint");
  const [categoryId, setCategoryId] = useState<EcosystemSiteCategoryId>("all");
  const tabRefs = useRef<Partial<Record<EcosystemVisualTabId, HTMLButtonElement | null>>>({});

  const selectedSite = getEcosystemSiteById(selectedSiteId);
  const currentCoveredCount = ECOSYSTEM_BENCHMARK_SITES.filter(
    (entry) => entry.toonstudioStatus === "current",
  ).length;
  const activeTabSpec = DECK_TABS.find((tab) => tab.id === activeTab) ?? DECK_TABS[0]!;
  const activeCategoryMeta =
    ECOSYSTEM_CATEGORIES.find((cat) => cat.id === categoryId) ?? ECOSYSTEM_CATEGORIES[0]!;
  const activeCategoryCount = getSitesByCategory(categoryId).length;

  const liveSummary =
    locale === "en"
      ? `${copy.livePrefix}: ${activeTabSpec.labelEn} — Radar comparing ${getEcosystemSiteDisplayName(selectedSite, locale)}, Board category ${activeCategoryMeta.label.en} (${activeCategoryCount} sites).`
      : `${copy.livePrefix}: ${activeTabSpec.labelKo} — 레이더 비교 대상 ${getEcosystemSiteDisplayName(selectedSite, locale)}, 보드 영역 ${activeCategoryMeta.label.ko}(${activeCategoryCount}개 사이트).`;

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = DECK_TABS.length;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % count;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + count) % count;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = count - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = DECK_TABS[nextIndex];
    if (!nextTab) return;
    setActiveTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  const handleInspectInRadar = (siteId: string) => {
    setSelectedSiteId(siteId);
    setActiveTab("radar");
  };

  return (
    <section
      data-testid="ecosystem-benchmark-visual-deck"
      aria-labelledby={`${uid}-heading`}
      className={cn("eb-root eb-shell rounded-2xl p-5 sm:p-7 space-y-6", props.className)}
    >
      {/* 헤더 + 핵심 지표 */}
      <header className="space-y-4">
        <div className="space-y-2">
          <p className="eb-eyebrow font-display text-xs font-bold tracking-[0.12em] uppercase">
            {copy.eyebrow}
          </p>
          <h2
            id={`${uid}-heading`}
            className="eb-ink text-xl font-black tracking-tight [text-wrap:balance] sm:text-2xl"
          >
            {copy.title}
          </h2>
          <p className="eb-muted max-w-4xl text-sm leading-6">{copy.subtitle}</p>
        </div>

        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="eb-card rounded-xl px-4 py-3">
            <dd className="eb-ink font-display text-2xl font-black tabular-nums">
              {ECOSYSTEM_BENCHMARK_SITES.length}
            </dd>
            <dt className="eb-subtle mt-0.5 text-xs font-semibold">{copy.statSites}</dt>
          </div>
          <div className="eb-card rounded-xl px-4 py-3">
            <dd className="eb-ink font-display text-2xl font-black tabular-nums">
              {ECOSYSTEM_RADAR_AXES.length}
            </dd>
            <dt className="eb-subtle mt-0.5 text-xs font-semibold">{copy.statAxes}</dt>
          </div>
          <div className="eb-card rounded-xl px-4 py-3">
            <dd className="eb-ink font-display text-2xl font-black tabular-nums">
              {EPISODE_PIPELINE_STAGES.length}
            </dd>
            <dt className="eb-subtle mt-0.5 text-xs font-semibold">{copy.statStages}</dt>
          </div>
          <div className="eb-card rounded-xl px-4 py-3">
            <dd className="eb-eyebrow font-display text-2xl font-black tabular-nums">
              {currentCoveredCount}
              <span className="eb-subtle ml-1 text-xs font-semibold">
                / {ECOSYSTEM_BENCHMARK_SITES.length}
              </span>
            </dd>
            <dt className="eb-subtle mt-0.5 text-xs font-semibold">{copy.statCurrent}</dt>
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

      {/* WAI-ARIA 4대 시각화 탭바 */}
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
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cn(
                "eb-interactive flex min-h-11 flex-col items-start justify-center rounded-xl px-3.5 py-2.5 text-left enabled:active:scale-[0.98] motion-reduce:transform-none",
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

      {/* aria-live="polite" 선택 상태 라이브 요약 */}
      <p
        data-testid="ecosystem-deck-live-summary"
        role="status"
        aria-live="polite"
        className="eb-live-bar rounded-xl px-3.5 py-2 text-xs font-medium"
      >
        {liveSummary}
      </p>

      {/* 4개 탭 패널 (숨겨진 패널도 DOM 마운트 유지) */}
      <div className="space-y-4">
        <div
          id={`${uid}-panel-radar`}
          role="tabpanel"
          aria-labelledby={`${uid}-tab-radar`}
          data-testid="ecosystem-deck-panel-radar"
          hidden={activeTab !== "radar"}
        >
          <CapabilityRadarChartView
            locale={locale}
            selectedSiteId={selectedSiteId}
            onSelectSite={setSelectedSiteId}
          />
        </div>

        <div
          id={`${uid}-panel-pipeline`}
          role="tabpanel"
          aria-labelledby={`${uid}-tab-pipeline`}
          data-testid="ecosystem-deck-panel-pipeline"
          hidden={activeTab !== "pipeline"}
        >
          <PipelineHeatmapChartView locale={locale} />
        </div>

        <div
          id={`${uid}-panel-p2p-gpu`}
          role="tabpanel"
          aria-labelledby={`${uid}-tab-p2p-gpu`}
          data-testid="ecosystem-deck-panel-p2p-gpu"
          hidden={activeTab !== "p2p-gpu"}
        >
          <P2pGpuComparisonChartView locale={locale} />
        </div>

        <div
          id={`${uid}-panel-site-board`}
          role="tabpanel"
          aria-labelledby={`${uid}-tab-site-board`}
          data-testid="ecosystem-deck-panel-site-board"
          hidden={activeTab !== "site-board"}
        >
          <EcosystemSiteBoardView
            locale={locale}
            categoryId={categoryId}
            onSelectCategory={setCategoryId}
            onInspectInRadar={handleInspectInRadar}
          />
        </div>
      </div>
    </section>
  );
}
