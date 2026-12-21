/**
 * 3D 전용 서비스 간 상호 비교(Peer-to-Peer) 벤치마크 메인 데크.
 *
 * - SketchUp 같은 무거운 건축 전용 CAD보다 웹툰·창작 3D 보조 도구(Tooning Plus,
 *   CSP 3D 4.x, 3D Shaper, VRoid Studio, ABLER, Snaptoon, Toonit, Magic Poser,
 *   EasyPoser, Poseit, DesignDoll)를 전면에 배치하고 서비스 간 1:1~1:4 상호 비교를 제공한다.
 * - Tripo Studio / Meshy MCP·CLI는 사용자 런타임 실시간 외부 호출이 아닌
 *   내부 3D 에셋 공장·오프라인 배치 파이프라인 전용임을 투명하게 명시한다.
 */

import {
  ArrowRight,
  Box,
  CheckCircle2,
  ChevronDown,
  Compass,
  ExternalLink,
  Factory,
  FileCode2,
  Layers,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactElement } from "react";

import { CompetitorTrademarkDisclaimer } from "./CompetitorTrademarkDisclaimer";
import { PeerBenchmarkVisualBriefHud } from "./PeerBenchmarkVisualBriefHud";
import { ThreeDCompetitorChartSection } from "./ThreeDCompetitorChartSection";
import {
  THREE_D_BENCHMARK_AXES,
  THREE_D_BENCHMARK_HUB_LINKS,
  THREE_D_BENCHMARK_SNAPSHOT_DATE,
  THREE_D_COMPARE_PRESETS,
  THREE_D_INTERNALIZATION_TAKEAWAYS,
  THREE_D_SERVICE_CATEGORIES,
  THREE_D_TIER_LABELS,
  computeServiceAverageScore,
  filterThreeDServices,
  pickThreeDText,
  toggleServiceSelection,
  type ThreeDBenchmarkLocale,
  type ThreeDServiceCategoryId,
} from "./three-d-competitor-benchmark-data";
import {
  THREE_D_BENCHMARK_SERVICES,
  THREE_D_VALID_SERVICE_IDS,
  getThreeDServiceById,
  resolveSelectedThreeDServices,
} from "./three-d-competitor-profiles-data";

import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import "./three-d-competitor-benchmark.css";

export interface ThreeDCompetitorBenchmarkDeckProps {
  readonly locale?: ThreeDBenchmarkLocale;
  readonly currentPath?: string;
}

const DEFAULT_PRESET = THREE_D_COMPARE_PRESETS[0];

const COPY = {
  ko: {
    hubNavAria: "기술 벤치마크 영역 바로가기",
    hubNavLabel: "기술 벤치마크 허브",
    eyebrow: `3D-ONLY PEER-TO-PEER BENCHMARK · ${THREE_D_BENCHMARK_SNAPSHOT_DATE}`,
    title: "웹툰·창작 3D 보조 서비스 19종 상호 비교 벤치마크",
    subtitle:
      "특정 도구 홍보가 아니라 실제 웹툰 창작자가 3D 캐릭터·포징·배경·LT 선화 보조로 함께 쓰는 Tooning Plus, CSP 3D (4.x), 3D Shaper, VRoid Studio, ABLER, Snaptoon, Toonit, Magic Poser, EasyPoser, Poseit, DesignDoll 등 19개 3D 서비스를 서로 대조합니다.",
    statServices: "비교 3D 서비스",
    statWebtoonCore: "웹툰 3D 보조 핵심",
    statAxes: "3D 정밀 비교 축",
    statTakeaways: "내재화 핵심 인사이트",
    honestyTitle: "객관 비교 기준 및 내부 3D 에셋 공장 운영 원칙",
    honestyBody:
      "모든 0~5 지수는 공개 기능 스펙 기반 자체 편집 평가이며 미실측 FPS나 가공 설문이 아닙니다. 또한 Tripo Studio·Meshy MCP/CLI는 사용자 라이브 런타임에서 외부 호출하는 구조가 아니라 내부 3D 에셋 공장·오프라인 배치 생성/변환 파이프라인 전용이며, OpenAPI 지갑 크레딧 0원 상태에서는 로컬 배치·오프라인 GLB/Rights BOM 검증을 우선합니다.",
    catalogEyebrow: "19-SERVICE 3D DIRECTORY",
    catalogTitle: "19개 3D 서비스 전체 탐색 및 비교함 담기",
    catalogSubtitle:
      "웹툰 3D 보조 핵심 11종을 앞쪽에 배치했고, 실사 캐릭터·AI 3D 공장·전문 DCC/CAD 참고군과 ToonStudio 선택 비교 카드를 영역별로 걸러 볼 수 있습니다.",
    categoryFilterAria: "3D 서비스 카테고리 필터",
    searchLabel: "3D 서비스·기능 검색",
    searchPlaceholder: "서비스명, .skp, VRM, 강원근, 가닥 헤어 등으로 검색…",
    platformLabel: "실행 환경",
    pricingLabel: "과금 구조",
    strengthLabel: "핵심 강점",
    tradeoffLabel: "정직한 한계",
    pairingLabel: "권장 조합",
    avgBadgePrefix: "10축 평균",
    addCompare: "비교함에 담기",
    inCompare: "비교 중 (해제)",
    newTabHint: " (새 탭에서 열림)",
    emptyText: "검색어와 선택한 카테고리에 맞는 3D 서비스가 없습니다.",
    resetBtn: "필터 초기화",
    positionEyebrow: "SELF POSITION · CURRENT VS TARGET · OFFLINE FACTORY",
    positionTitle: "ToonStudio 3D 자체 포지션 — 현재 구현과 고도화 목표 분리",
    currentHeading: "현재 구현 (Current)",
    targetHeading: "고도화 목표 (Target)",
    factoryHeading: "내부 오프라인 3D 에셋 공장 원칙 (Tripo · Meshy MCP/CLI)",
    evidenceHeading: "검증된 저장소 구현 경로",
    insightsEyebrow: "TOP 6 INTERNALIZATION INSIGHTS",
    insightsTitle: "19개 3D 서비스 상호 비교에서 도출한 내재화 핵심 인사이트 6선",
    insightsSubtitle:
      "각 3D 전문 도구가 현업에서 사랑받는 지점을 정리하고, ToonStudio가 현재 구현한 범위와 단계적으로 고도화할 대상을 구분해 기록합니다.",
    sourcePeersLabel: "참고 서비스",
    mechanismLabel: "배울 핵심 메커니즘",
    footerTitle: "종합 벤치마크와 실제 3D 스튜디오로 이어 보기",
    footerBenchmarks: "5대 기술 벤치마크 허브",
    footerCode3d: "3D·CAD 15항목 코드 실측",
    footerExclusive: "독자 기술 · 신기능",
    footerBg3d: "3D 배경 도구 열기",
    footerPoser: "3D 포즈 도구 열기",
    pipelineImgAlt: "ToonStudio 3단계 3D-LT-웹툰 변환 파이프라인 일러스트",
    pipelineCaption: "3D 원형 배치 → LT 선화·음영 분리 → 웹툰 컷 마무리",
    lobbyImgAlt: "ToonStudio 통합 창작 스튜디오 로비 작업 화면",
    lobbyCaption: "통합 스튜디오에서 3D 배경·포즈·컷 편집을 한 흐름으로 연결",
    initialLive:
      "기본 추천 프리셋(Tooning Plus · CSP 3D (4.x) · 3D Shaper · VRoid Studio) 4종을 비교하고 있습니다.",
  },
  en: {
    hubNavAria: "Technology benchmark hub navigation",
    hubNavLabel: "Tech Benchmark Hub",
    eyebrow: `3D-ONLY PEER-TO-PEER BENCHMARK · ${THREE_D_BENCHMARK_SNAPSHOT_DATE}`,
    title: "19 Webtoon & Creative 3D Assist Services — Peer-to-Peer Benchmark",
    subtitle:
      "True peer-to-peer benchmark across 19 real 3D services — leading with webtoon 3D assist tools (Tooning Plus, CSP 3D 4.x, 3D Shaper, VRoid Studio, ABLER, Snaptoon, Toonit, Magic Poser, EasyPoser, Poseit, DesignDoll) alongside AI 3D factories and reference DCC/CAD suites.",
    statServices: "3D services compared",
    statWebtoonCore: "Webtoon 3D assist core",
    statAxes: "3D comparison axes",
    statTakeaways: "Internalization takeaways",
    honestyTitle: "Candid Rubric & Internal Offline 3D Asset Factory Principle",
    honestyBody:
      "All 0–5 scores are editorial estimates from public specifications, never fabricated FPS or survey claims. Tripo Studio and Meshy MCP/CLI are NOT called live from end-user runtime sessions — they operate strictly as our internal offline 3D asset factory and batch refinement pipeline, prioritizing local batch plans and offline GLB/Rights BOM validation whenever OpenAPI wallet credits are zero.",
    catalogEyebrow: "19-SERVICE 3D DIRECTORY",
    catalogTitle: "Explore All 19 3D Services & Pick Peers to Compare",
    catalogSubtitle:
      "The 11 webtoon 3D assist core tools appear first, followed by photoreal character suites, AI 3D factories, reference DCC/CAD peers and ToonStudio's optional self-position card.",
    categoryFilterAria: "Filter 3D services by category",
    searchLabel: "Search 3D services and features",
    searchPlaceholder: "Search by tool name, .skp, VRM, foreshortening, strand hair…",
    platformLabel: "Platforms",
    pricingLabel: "Billing model",
    strengthLabel: "Core strength",
    tradeoffLabel: "Candid tradeoff",
    pairingLabel: "Best paired with",
    avgBadgePrefix: "10-axis avg",
    addCompare: "Add to compare",
    inCompare: "Comparing (remove)",
    newTabHint: " (opens in a new tab)",
    emptyText: "No 3D service matches the selected category and search query.",
    resetBtn: "Reset filters",
    positionEyebrow: "SELF POSITION · CURRENT VS TARGET · OFFLINE FACTORY",
    positionTitle: "ToonStudio 3D Self Position — Candid Current vs Target Split",
    currentHeading: "Current (Live)",
    targetHeading: "Target (Upgrade Roadmap)",
    factoryHeading: "Internal Offline 3D Asset Factory Rule (Tripo · Meshy MCP/CLI)",
    evidenceHeading: "Verified repository evidence paths",
    insightsEyebrow: "TOP 6 INTERNALIZATION INSIGHTS",
    insightsTitle: "Top 6 Internalization Takeaways from Peer 3D Benchmarks",
    insightsSubtitle:
      "Captures the concrete mechanics that make each peer stand out and maps ToonStudio's Current baseline against Target upgrades.",
    sourcePeersLabel: "Reference peers",
    mechanismLabel: "Peer mechanism",
    footerTitle: "Continue to Full Benchmarks & Live 3D Workspaces",
    footerBenchmarks: "5-Domain Benchmark Hub",
    footerCode3d: "3D/CAD 15-Item Code Audit",
    footerExclusive: "Exclusive Capabilities",
    footerBg3d: "Open 3D Background Tool",
    footerPoser: "Open 3D Poser",
    pipelineImgAlt: "ToonStudio three-stage 3D-to-LT webtoon pipeline illustration",
    pipelineCaption: "3D scene staging -> LT line & tone split -> webtoon finish",
    lobbyImgAlt: "ToonStudio integrated studio workspace lobby preview",
    lobbyCaption: "Unified studio workspace linking 3D staging, poses, and panel editing",
    initialLive:
      "Comparing default peer preset: Tooning Plus, CSP 3D (4.x), 3D Shaper and VRoid Studio.",
  },
} as const;

export function ThreeDCompetitorBenchmarkDeck(
  props: ThreeDCompetitorBenchmarkDeckProps = {},
): ReactElement {
  const locale: ThreeDBenchmarkLocale = props.locale === "en" ? "en" : "ko";
  const currentPath = props.currentPath ?? "/about/technology/3d-benchmarks";
  const copy = COPY[locale];
  const searchInputId = useId();

  const [selectedIds, setSelectedIds] = useState<readonly string[]>(() => [...DEFAULT_PRESET.serviceIds]);
  const [activePresetId, setActivePresetId] = useState<string | null>(DEFAULT_PRESET.id);
  const [categoryId, setCategoryId] = useState<ThreeDServiceCategoryId>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [liveMessage, setLiveMessage] = useState<string>(copy.initialLive);

  const firstCategoryBtnRef = useRef<HTMLButtonElement | null>(null);
  const pendingResetFocusRef = useRef(false);

  useEffect(() => {
    setLiveMessage(copy.initialLive);
  }, [copy.initialLive]);

  useEffect(() => {
    if (pendingResetFocusRef.current) {
      pendingResetFocusRef.current = false;
      firstCategoryBtnRef.current?.focus();
    }
  }, [categoryId, searchQuery]);

  const selectedServices = resolveSelectedThreeDServices(selectedIds);
  const filteredServices = filterThreeDServices(THREE_D_BENCHMARK_SERVICES, categoryId, searchQuery);
  const webtoonCoreCount = THREE_D_BENCHMARK_SERVICES.filter((s) => s.tier === "webtoon-core").length;
  const toonStudioService = getThreeDServiceById("toonstudio");

  const handleSelectPreset = (presetId: string) => {
    const preset = THREE_D_COMPARE_PRESETS.find((candidate) => candidate.id === presetId);
    if (!preset) return;
    setSelectedIds([...preset.serviceIds]);
    setActivePresetId(preset.id);
    const label = pickThreeDText(preset.label, locale);
    setLiveMessage(
      locale === "en"
        ? `Loaded preset: ${label}.`
        : `추천 프리셋(${label})으로 비교 구성을 전환했습니다.`,
    );
  };

  const handleToggleService = (serviceId: string) => {
    const target = getThreeDServiceById(serviceId);
    if (!target) return;
    const outcome = toggleServiceSelection(selectedIds, serviceId, THREE_D_VALID_SERVICE_IDS);
    setSelectedIds(outcome.nextIds);

    const matchedPreset = THREE_D_COMPARE_PRESETS.find(
      (preset) =>
        preset.serviceIds.length === outcome.nextIds.length
        && preset.serviceIds.every((id, idx) => id === outcome.nextIds[idx]),
    );
    setActivePresetId(matchedPreset?.id ?? null);

    if (outcome.event === "min-locked") {
      setLiveMessage(
        locale === "en"
          ? `Keep at least 2 services selected to compare side by side (${target.shortName} stays active).`
          : `상호 비교를 위해 최소 2개 서비스를 유지해야 합니다 (${target.shortName} 유지).`,
      );
      return;
    }
    if (outcome.event === "removed") {
      setLiveMessage(
        locale === "en"
          ? `Removed ${target.shortName} from comparison (${outcome.nextIds.length} active).`
          : `${target.shortName}을(를) 비교함에서 제외했습니다 (${outcome.nextIds.length}개 비교 중).`,
      );
      return;
    }
    if (outcome.event === "replaced-oldest") {
      const replaced = outcome.replacedId ? getThreeDServiceById(outcome.replacedId)?.shortName ?? outcome.replacedId : "";
      setLiveMessage(
        locale === "en"
          ? `Max 4 services reached — replaced ${replaced} with ${target.shortName}.`
          : `최대 4개 비교 슬롯이 가득 차 ${replaced} 대신 ${target.shortName}을(를) 비교함에 담았습니다.`,
      );
      return;
    }
    setLiveMessage(
      locale === "en"
        ? `Added ${target.shortName} to comparison (${outcome.nextIds.length} active).`
        : `${target.shortName}을(를) 비교함에 추가했습니다 (${outcome.nextIds.length}개 비교 중).`,
    );
  };

  const handleResetFilters = () => {
    pendingResetFocusRef.current = true;
    setCategoryId("all");
    setSearchQuery("");
  };

  const resultStatusText =
    locale === "en"
      ? `Showing ${filteredServices.length} of ${THREE_D_BENCHMARK_SERVICES.length} 3D services.`
      : `총 ${THREE_D_BENCHMARK_SERVICES.length}개 3D 서비스 중 ${filteredServices.length}개 항목을 표시합니다.`;

  return (
    <div
      data-testid="three-d-competitor-benchmark-deck"
      className="tdb-root space-y-8 py-4 sm:py-6"
    >
      {/* 상단 기술 벤치마크 허브 내비게이션 스트립 (데스크톱 스티키 · 모바일 가로 스크롤) */}
      <nav
        aria-label={copy.hubNavAria}
        data-testid="three-d-benchmark-hub-nav"
        className="tdb-sticky-nav flex items-center gap-2 rounded-2xl p-2.5 sm:p-3"
      >
        <span className="tdb-eyebrow inline-flex shrink-0 items-center gap-1.5 px-2 text-xs font-bold">
          <Compass size={14} aria-hidden="true" />
          <span>{copy.hubNavLabel}</span>
        </span>
        <div className="flex flex-nowrap items-center gap-2 lg:flex-wrap">
          {THREE_D_BENCHMARK_HUB_LINKS.map((item) => {
            const isCurrent = item.href === currentPath;
            return (
              <Link
                key={item.id}
                href={item.href}
                aria-current={isCurrent ? "page" : undefined}
                data-testid={`three-d-hub-link-${item.id}`}
                className={cn(
                  "tdb-interactive inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-bold motion-safe:active:scale-[0.98] motion-reduce:active:scale-100",
                  isCurrent ? "tdb-nav-pill-active" : "tdb-nav-pill",
                )}
              >
                <span>{pickThreeDText(item.label, locale)}</span>
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-bold", isCurrent ? "tdb-nav-pill-active-badge" : "bg-raised text-fg-2")}>
                  {pickThreeDText(item.badge, locale)}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* 히어로 헤더 */}
      <header className="tdb-shell rounded-2xl p-5 sm:p-7 space-y-5">
        <div className="space-y-2.5">
          <p className="tdb-eyebrow inline-flex items-center gap-2 font-display text-xs font-bold">
            <Box size={15} aria-hidden="true" />
            <span>{copy.eyebrow}</span>
          </p>
          <h1 className="tdb-ink max-w-4xl text-2xl font-bold tracking-tight [text-wrap:balance] sm:text-4xl">
            {copy.title}
          </h1>
          <p className="tdb-muted max-w-4xl text-sm leading-7 sm:text-base">{copy.subtitle}</p>
        </div>

        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="tdb-kpi-card tdb-card-lift flex flex-col-reverse rounded-xl px-4 py-3.5">
            <dt className="tdb-subtle mt-1 text-xs font-semibold">{copy.statServices}</dt>
            <dd className="tdb-eyebrow font-display text-2xl font-bold tabular-nums">
              {THREE_D_BENCHMARK_SERVICES.length}
            </dd>
          </div>
          <div className="tdb-kpi-card tdb-card-lift flex flex-col-reverse rounded-xl px-4 py-3.5">
            <dt className="tdb-subtle mt-1 text-xs font-semibold">{copy.statWebtoonCore}</dt>
            <dd className="tdb-ink font-display text-2xl font-bold tabular-nums">
              {webtoonCoreCount}
            </dd>
          </div>
          <div className="tdb-kpi-card tdb-card-lift flex flex-col-reverse rounded-xl px-4 py-3.5">
            <dt className="tdb-subtle mt-1 text-xs font-semibold">{copy.statAxes}</dt>
            <dd className="tdb-ink font-display text-2xl font-bold tabular-nums">
              {THREE_D_BENCHMARK_AXES.length}
            </dd>
          </div>
          <div className="tdb-kpi-card tdb-card-lift flex flex-col-reverse rounded-xl px-4 py-3.5">
            <dt className="tdb-subtle mt-1 text-xs font-semibold">{copy.statTakeaways}</dt>
            <dd className="tdb-ink font-display text-2xl font-bold tabular-nums">
              {THREE_D_INTERNALIZATION_TAKEAWAYS.length}
            </dd>
          </div>
        </dl>

        <PeerBenchmarkVisualBriefHud
          locale={locale}
          testId="three-d-visual-brief-hud"
          buttonTestId="three-d-visual-brief-btn"
          title={locale === "ko" ? `선택 피어 ${selectedServices.length}종 · 3D 구현 성숙도` : `${selectedServices.length} active 3D peers · Implementation balance`}
          segments={[
            { id: "core", label: locale === "ko" ? "웹툰 3D 핵심" : "Webtoon 3D core", count: webtoonCoreCount, tone: "accent" },
            { id: "current", label: locale === "ko" ? "현재 구현" : "Current", count: toonStudioService?.currentVsTarget?.current.length ?? 0, tone: "good" },
            { id: "target", label: locale === "ko" ? "고도화 목표" : "Target", count: toonStudioService?.currentVsTarget?.target.length ?? 0, tone: "warn" },
            { id: "insights", label: locale === "ko" ? "내재화 인사이트" : "Takeaways", count: THREE_D_INTERNALIZATION_TAKEAWAYS.length, tone: "muted" },
          ]}
        />

        <details data-testid="three-d-factory-honesty-banner" className="tdb-disclosure tdb-linen rounded-xl">
          <summary className="flex min-h-11 items-center justify-between gap-3 px-4 py-3">
            <span className="tdb-ink inline-flex items-center gap-2 text-xs font-bold sm:text-sm">
              <Factory size={15} className="tdb-eyebrow shrink-0" aria-hidden="true" />
              <span>{copy.honestyTitle}</span>
            </span>
            <ChevronDown size={15} className="tdb-disclosure-chevron tdb-subtle shrink-0" aria-hidden="true" />
          </summary>
          <p className="tdb-muted border-t tdb-divider px-4 py-3 text-xs leading-6">{copy.honestyBody}</p>
        </details>
      </header>

      {/* 인터랙티브 1:1~1:4 상호 비교 차트 & 10축 매트릭스 */}
      <ThreeDCompetitorChartSection
        locale={locale}
        allServices={THREE_D_BENCHMARK_SERVICES}
        selectedServices={selectedServices}
        activePresetId={activePresetId}
        liveMessage={liveMessage}
        onSelectPreset={handleSelectPreset}
        onToggleService={handleToggleService}
      />

      {/* 19종 3D 서비스 탐색 디렉터리 */}
      <section aria-labelledby="three-d-catalog-heading" className="space-y-5">
        <div className="space-y-1.5">
          <p className="tdb-eyebrow font-display text-xs font-bold">{copy.catalogEyebrow}</p>
          <h2 id="three-d-catalog-heading" className="tdb-ink text-xl font-bold tracking-tight sm:text-2xl">
            {copy.catalogTitle}
          </h2>
          <p className="tdb-muted max-w-3xl text-xs leading-6 sm:text-sm">{copy.catalogSubtitle}</p>
        </div>

        <div className="tdb-linen rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label={copy.categoryFilterAria}>
            {THREE_D_SERVICE_CATEGORIES.map((category, index) => {
              const isSelected = category.id === categoryId;
              return (
                <button
                  key={category.id}
                  ref={index === 0 ? firstCategoryBtnRef : undefined}
                  type="button"
                  data-testid={`three-d-category-${category.id}`}
                  aria-pressed={isSelected}
                  onClick={() => setCategoryId(category.id)}
                  className={cn(
                    "tdb-interactive min-h-11 rounded-lg px-3.5 py-2 text-xs font-bold motion-safe:enabled:active:scale-[0.98] motion-reduce:active:scale-100",
                    isSelected ? "tdb-nav-pill-active" : "tdb-chip",
                  )}
                >
                  {pickThreeDText(category.label, locale)}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t tdb-divider pt-3">
            <div className="flex flex-1 flex-wrap items-center gap-2 min-w-[16rem]">
              <label htmlFor={searchInputId} className="tdb-subtle inline-flex items-center gap-1.5 text-xs font-bold">
                <Search size={14} aria-hidden="true" />
                <span>{copy.searchLabel}</span>
              </label>
              <input
                id={searchInputId}
                type="search"
                data-testid="three-d-search-input"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={copy.searchPlaceholder}
                className="tdb-input min-h-11 flex-1 rounded-lg px-3 py-2 text-xs font-semibold"
              />
            </div>
            <p data-testid="three-d-catalog-status" role="status" className="tdb-subtle text-xs font-semibold tabular-nums">
              {resultStatusText}
            </p>
          </div>
        </div>

        {filteredServices.length === 0 ? (
          <div data-testid="three-d-empty-state" className="tdb-card rounded-2xl p-8 text-center space-y-3">
            <p className="tdb-muted text-sm font-semibold">{copy.emptyText}</p>
            <button
              type="button"
              data-testid="three-d-reset-filters"
              onClick={handleResetFilters}
              className="tdb-outline-btn tdb-interactive inline-flex min-h-11 items-center rounded-lg px-4 py-2 text-xs font-bold"
            >
              {copy.resetBtn}
            </button>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredServices.map((service) => {
              const isCompared = selectedIds.includes(service.id);
              const tierMeta = THREE_D_TIER_LABELS[service.tier];
              const avgScore = computeServiceAverageScore(service);
              const avgPct = Math.min(100, Math.max(4, Math.round((avgScore / 5) * 100)));

              return (
                <article
                  key={service.id}
                  data-testid={`three-d-service-card-${service.id}`}
                  className="tdb-card tdb-card-lift flex flex-col justify-between gap-4 rounded-2xl p-5 text-xs"
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={tierMeta.badgeClass}>
                        {pickThreeDText(tierMeta.label, locale)}
                      </span>
                      <span className="tdb-badge tdb-badge-neutral tabular-nums">
                        {copy.avgBadgePrefix} {avgScore.toFixed(1)}/5
                      </span>
                    </div>
                    <div className="tdb-meter-track" aria-hidden="true">
                      <span className="tdb-meter-fill" style={{ width: `${avgPct}%` }} />
                    </div>

                    <div>
                      <h3 className="tdb-ink text-base font-bold tracking-tight">
                        {service.name}
                        {locale === "ko" ? (
                          <span className="tdb-subtle ml-1.5 text-xs font-semibold">({service.koSubtitle})</span>
                        ) : null}
                      </h3>
                      <p className="tdb-muted mt-1 leading-5">{pickThreeDText(service.role, locale)}</p>
                    </div>

                    <div className="tdb-linen rounded-xl px-3 py-2.5 space-y-1">
                      <p className="tdb-muted">
                        <strong className="tdb-ink">{copy.platformLabel}: </strong>
                        {pickThreeDText(service.platforms, locale)}
                      </p>
                      <p className="tdb-muted">
                        <strong className="tdb-ink">{copy.pricingLabel}: </strong>
                        {pickThreeDText(service.pricingModel, locale)}
                      </p>
                    </div>

                    <div className="space-y-2 leading-5">
                      <p className="tdb-muted">
                        <strong className="tdb-eyebrow">{copy.strengthLabel}: </strong>
                        {pickThreeDText(service.keyStrengths, locale)}
                      </p>
                      <p className="tdb-muted">
                        <strong className="tdb-ink">{copy.tradeoffLabel}: </strong>
                        {pickThreeDText(service.honestTradeoffs, locale)}
                      </p>
                      <p className="tdb-subtle">
                        <strong className="tdb-ink">{copy.pairingLabel}: </strong>
                        {pickThreeDText(service.bestPairedWith, locale)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t tdb-divider pt-3">
                    <a
                      href={service.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid={`three-d-official-link-${service.id}`}
                      className="tdb-outline-btn tdb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold"
                    >
                      <span>{service.officialDomain}</span>
                      <ExternalLink size={12} aria-hidden="true" />
                      <span className="sr-only">{copy.newTabHint}</span>
                    </a>

                    <button
                      type="button"
                      data-testid={`three-d-toggle-compare-${service.id}`}
                      aria-pressed={isCompared}
                      onClick={() => handleToggleService(service.id)}
                      className={cn(
                        "tdb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold motion-safe:enabled:active:scale-[0.98] motion-reduce:active:scale-100",
                        isCompared ? "tdb-primary-btn" : "tdb-outline-btn",
                      )}
                    >
                      {isCompared ? <CheckCircle2 size={14} aria-hidden="true" /> : null}
                      <span>{isCompared ? copy.inCompare : copy.addCompare}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* ToonStudio 자체 포지션 — 현재 구현 vs 고도화 목표 & 오프라인 공장 경계 */}
      {toonStudioService?.currentVsTarget ? (
        <section
          aria-labelledby="three-d-self-position-heading"
          data-testid="three-d-self-position-section"
          className="tdb-shell rounded-2xl p-5 sm:p-7 space-y-5"
        >
          <div className="space-y-1.5">
            <p className="tdb-eyebrow font-display text-xs font-bold">{copy.positionEyebrow}</p>
            <h2 id="three-d-self-position-heading" className="tdb-ink text-xl font-bold tracking-tight sm:text-2xl">
              {copy.positionTitle}
            </h2>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <figure className="tdb-card overflow-hidden rounded-xl p-2.5 space-y-2">
              <img
                src="/brand/atelier-editorial/pipeline-three-stage-transform.webp"
                alt={copy.pipelineImgAlt}
                loading="lazy" decoding="async"
                className="h-36 w-full rounded-lg object-cover"
              />
              <figcaption className="tdb-muted px-1 text-xs font-semibold">{copy.pipelineCaption}</figcaption>
            </figure>
            <figure className="tdb-card overflow-hidden rounded-xl p-2.5 space-y-2">
              <img
                src="/images/section-studio-lobby.webp"
                alt={copy.lobbyImgAlt}
                loading="lazy" decoding="async"
                className="h-36 w-full rounded-lg object-cover"
              />
              <figcaption className="tdb-muted px-1 text-xs font-semibold">{copy.lobbyCaption}</figcaption>
            </figure>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="tdb-card rounded-xl p-4 sm:p-5 space-y-2.5">
              <p className="tdb-badge tdb-badge-forest">{copy.currentHeading}</p>
              <ul className="space-y-2 text-xs leading-6 tdb-muted">
                {toonStudioService.currentVsTarget.current.map((item) => (
                  <li key={item.ko} className="flex items-start gap-2">
                    <span className="tdb-eyebrow font-bold" aria-hidden="true">●</span>
                    <span>{pickThreeDText(item, locale)}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="tdb-card rounded-xl p-4 sm:p-5 space-y-2.5">
              <p className="tdb-badge tdb-badge-terracotta">{copy.targetHeading}</p>
              <ul className="space-y-2 text-xs leading-6 tdb-muted">
                {toonStudioService.currentVsTarget.target.map((item) => (
                  <li key={item.ko} className="flex items-start gap-2">
                    <span className="font-bold" style={{ color: "var(--tdb-terracotta)" }} aria-hidden="true">◎</span>
                    <span>{pickThreeDText(item, locale)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <details className="tdb-disclosure tdb-linen rounded-xl">
            <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-4 py-3">
              <span className="tdb-ink inline-flex items-center gap-1.5 text-xs font-bold">
                <Factory size={14} className="tdb-eyebrow shrink-0" aria-hidden="true" />
                <span>{copy.factoryHeading}</span>
              </span>
              <ChevronDown size={15} className="tdb-disclosure-chevron tdb-subtle shrink-0" aria-hidden="true" />
            </summary>
            <div className="border-t tdb-divider px-4 py-3 space-y-2">
              <p className="tdb-muted text-xs leading-6">
                {pickThreeDText(toonStudioService.currentVsTarget.internalFactoryPrinciple, locale)}
              </p>
              <p className="tdb-subtle inline-flex items-center gap-1.5 text-xs font-bold">
                <FileCode2 size={12} aria-hidden="true" />
                <span>{copy.evidenceHeading}</span>
              </p>
              <ul className="flex flex-wrap gap-2 font-mono text-xs tdb-muted">
                {toonStudioService.currentVsTarget.evidencePaths.map((repoPath) => (
                  <li key={repoPath} className="tdb-card rounded-md px-2 py-1">{repoPath}</li>
                ))}
              </ul>
            </div>
          </details>
        </section>
      ) : null}

      <section aria-labelledby="three-d-insights-heading" data-testid="three-d-internalization-insights" className="space-y-5">
        <div className="space-y-1.5">
          <p className="tdb-eyebrow inline-flex items-center gap-1.5 font-display text-xs font-bold">
            <Layers size={14} aria-hidden="true" /><span>{copy.insightsEyebrow}</span>
          </p>
          <h2 id="three-d-insights-heading" className="tdb-ink text-xl font-bold tracking-tight sm:text-2xl">{copy.insightsTitle}</h2>
          <p className="tdb-muted max-w-3xl text-xs leading-6 sm:text-sm">{copy.insightsSubtitle}</p>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {THREE_D_INTERNALIZATION_TAKEAWAYS.map((insight) => (
            <article key={insight.id} data-testid={`three-d-insight-${insight.id}`} className="tdb-card tdb-card-lift flex flex-col justify-between gap-3 rounded-2xl p-5 text-xs">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="tdb-badge tdb-badge-forest tabular-nums">TOP {insight.rank}</span>
                  <span className="tdb-badge tdb-badge-slate">{copy.sourcePeersLabel}: {insight.sourcePeers}</span>
                </div>
                <h3 className="tdb-ink text-base font-bold tracking-tight">{pickThreeDText(insight.title, locale)}</h3>
                <p className="tdb-muted leading-6"><strong className="tdb-ink">{copy.mechanismLabel}: </strong>{pickThreeDText(insight.peerMechanism, locale)}</p>
                <div className="tdb-linen rounded-xl p-3 space-y-1.5 leading-5">
                  <p className="tdb-muted">{pickThreeDText(insight.currentStatus, locale)}</p>
                  <p className="tdb-muted">{pickThreeDText(insight.targetUpgrade, locale)}</p>
                </div>
              </div>
              <ul className="flex flex-wrap gap-1.5 border-t tdb-divider pt-2.5 font-mono text-xs tdb-subtle">
                {insight.evidencePaths.map((repoPath) => (<li key={repoPath} className="truncate" title={repoPath}>{repoPath}</li>))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <CompetitorTrademarkDisclaimer locale={locale} snapshotDate={THREE_D_BENCHMARK_SNAPSHOT_DATE} />

      <nav aria-label={copy.footerTitle} className="tdb-shell flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5">
        <div className="flex items-center gap-2 text-sm font-bold tdb-ink">
          <ShieldCheck size={18} className="tdb-eyebrow shrink-0" aria-hidden="true" /><span>{copy.footerTitle}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/about/technology/benchmarks" className="tdb-outline-btn tdb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold"><span>{copy.footerBenchmarks}</span><ArrowRight size={13} aria-hidden="true" /></Link>
          <Link href="/about/technology/benchmarks/3d-studio" className="tdb-outline-btn tdb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold"><span>{copy.footerCode3d}</span><ArrowRight size={13} aria-hidden="true" /></Link>
          <Link href="/about/technology/exclusive-capabilities" className="tdb-outline-btn tdb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold"><span>{copy.footerExclusive}</span><ArrowRight size={13} aria-hidden="true" /></Link>
          <Link href="/studio/bg3d" className="tdb-primary-btn tdb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold"><span>{copy.footerBg3d}</span><ArrowRight size={13} aria-hidden="true" /></Link>
          <Link href="/studio/poser" className="tdb-outline-btn tdb-interactive inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold"><span>{copy.footerPoser}</span><ArrowRight size={13} aria-hidden="true" /></Link>
        </div>
      </nav>
    </div>
  );
}
