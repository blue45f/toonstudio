import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  Compass,
  Download,
  HelpCircle,
  Link2,
  RefreshCw,
  Store,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useLocation } from "react-router-dom";

import { IpExchangeQuickPanel } from "../components/IpExchangeQuickPanel";
import { MarketBeginnerStarterBar } from "../components/MarketBeginnerStarterBar";
import { MarketGrandAtelierShowcase } from "../components/MarketGrandAtelierShowcase";
import {
  MarketHomeExploreBand,
  MarketHomeGuideBand,
  MarketHomeSellBand,
} from "../components/MarketHomeExploreShelves";
import { MarketHomePresets } from "../components/MarketHomePresets";
import { MarketHomeOptionalSection } from "../components/MarketHomeOptionalSection";
import { MarketHomeSearch } from "../components/MarketHomeSearch";
import { MarketHomeSectionNavigation } from "../components/MarketHomeSectionNavigation";
import { MarketMaterialPreview } from "../components/MarketMaterialPreview";
import { MarketQuickPreviewDialog } from "../components/MarketQuickPreviewDialog";
import { MarketResourceCard } from "../components/MarketResourceCard";
import { StaleNoticeBar } from "../components/StaleNoticeBar";
import {
  MARKET_HOME_SECTIONS,
  marketHomeSectionFromSearch,
  type MarketHomeSection,
} from "../components/market-home-section";
import { useCommerceConfig } from "../hooks/use-commerce-config";
import { useMarketResources } from "../hooks/use-market-resources";
import {
  loadSavedMarketBeginnerGoal,
  resolveMarketBeginnerGoal,
  saveMarketBeginnerGoal,
  type MarketBeginnerGoal,
  type MarketBeginnerGoalId,
  type MarketBeginnerQuickFilterId,
} from "../models/market-beginner-starter";
import { isMarketPublicKeywordTag } from "../models/market-catalog-public";
import { marketResultHref } from "../models/market-result-navigation";
import { marketHomeJsonLd } from "../models/market-jsonld";
import {
  buildMarketHomeFeedCsv,
  buildMarketHomeShareSearch,
  downloadMarketHomeCsv,
  parseMarketHomePresetParam,
  parseMarketHomeRightsParam,
  type MarketRightsFilterId,
} from "./market-home-csv";

import { SiteShowMoreButton } from "@/domains/legal/public/site-rail";
import { useMobileShowMore } from "@/domains/legal/public/site-show-more";
import { useServiceCapabilityState } from "@/platform/service-capability-state";
import { introItemProps } from "@/shared/components/page-intro/page-intro-utils";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { type MarketEcosystemPresetId } from "@/shared/navigation/webtoon-platform-router-ux-model";
import {
  useDocumentTitle,
  useJsonLd,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";
import { VibrantVisualEmptyState } from "@/shared/ui/vibrant-identity/VibrantVisualEmptyState";
import "./market-home-visual.css";
import "../components/market-sheets.css";

const MOBILE_RECENT_LIMIT = 6;
const POPULAR_TAG_LIMIT = 8;

function normalizeRightsFilter(id: MarketBeginnerQuickFilterId | undefined): MarketRightsFilterId {
  if (id === "free-cc0" || id === "commercial" || id === "no-ai" || id === "team-ready") {
    return id;
  }
  return "all";
}

const MARKET_RIGHTS_FILTERS: readonly {
  readonly id: Exclude<MarketRightsFilterId, "all">;
  readonly ko: string;
  readonly en: string;
  readonly domain: "market" | "3d" | "draw" | "character";
  readonly main: string;
  readonly soft: string;
  readonly border: string;
}[] = [
  {
    id: "free-cc0",
    ko: "무료·CC0",
    en: "Free · CC0",
    domain: "market",
    main: "var(--spectrum-pigment-market)",
    soft: "var(--spectrum-pigment-market-soft)",
    border: "var(--spectrum-pigment-market-border)",
  },
  {
    id: "commercial",
    ko: "상업 허용",
    en: "Commercial OK",
    domain: "3d",
    main: "var(--spectrum-pigment-3d)",
    soft: "var(--spectrum-pigment-3d-soft)",
    border: "var(--spectrum-pigment-3d-border)",
  },
  {
    id: "no-ai",
    ko: "No-AI",
    en: "No-AI",
    domain: "draw",
    main: "var(--spectrum-pigment-draw)",
    soft: "var(--spectrum-pigment-draw-soft)",
    border: "var(--spectrum-pigment-draw-border)",
  },
  {
    id: "team-ready",
    ko: "팀 공유",
    en: "Team share",
    domain: "character",
    main: "var(--spectrum-pigment-character)",
    soft: "var(--spectrum-pigment-character-soft)",
    border: "var(--spectrum-pigment-character-border)",
  },
];

/** 기본 화면은 소재와 검색에 집중하고, 명시적 ?section= 주소는 선택한 목적을 바로 연다. */
export function MarketHomePage() {
  const t = useBilingual("MarketHomePage");
  const lang = useI18n((state) => state.lang);
  const isKo = normalizeLocaleCode(lang) === "ko";
  const location = useLocation();
  const { search } = location;
  const section = marketHomeSectionFromSearch(search);
  const searchParamsSnapshot = new URLSearchParams(search);
  const explicitSectionParam = searchParamsSnapshot.get("section")?.trim().toLowerCase() ?? "";
  const urlPreset = parseMarketHomePresetParam(searchParamsSnapshot.get("preset"));
  const urlRights = parseMarketHomeRightsParam(searchParamsSnapshot.get("rights"));
  const hasUrlFilters = searchParamsSnapshot.has("preset") || searchParamsSnapshot.has("rights");
  const filterQuery = JSON.stringify([searchParamsSnapshot.get("preset"), searchParamsSnapshot.get("rights")]);
  const isUnifiedHub = section === "buy" && explicitSectionParam !== "buy";
  const showBand = (band: MarketHomeSection) => isUnifiedHub || section === band;
  const marketHomeDescription = t(
    "웹툰 템플릿, 2D·3D 소재, 브러시, 팔레트와 필터를 찾고 미리 본 뒤 ToonStudio 프로젝트에 바로 연결하세요.",
    "Find and preview webtoon templates, 2D/3D assets, brushes, palettes, and filters, then connect them straight to your ToonStudio project.",
  );
  const [searchDraft, setSearchDraft] = useState("");
  const [copiedHomeLink, setCopiedHomeLink] = useState(false);
  const latest = useMarketResources({ limit: 12, sort: "newest" });
  const { isPaidMode, loading: checkingPrices } = useCommerceConfig();
  const hasLatestItems = latest.items.length > 0;
  const hasFatalLatestError = Boolean(latest.error) && !hasLatestItems;
  const capability = useServiceCapabilityState();
  const coveredByGlobalNotice = capability.status === "degraded" || capability.warmingUp === true;
  const recoveredAt = capability.recoveredAt;
  const reloadLatest = latest.reload;

  useEffect(() => {
    if (recoveredAt !== null && hasFatalLatestError) reloadLatest();
  }, [recoveredAt, hasFatalLatestError, reloadLatest]);

  const sectionInfo = MARKET_HOME_SECTIONS.find((item) => item.id === section) ?? MARKET_HOME_SECTIONS[0];
  useDocumentTitle(
    section === "buy" ? t("소재 마켓", "Material Market") : t(sectionInfo.title[0], sectionInfo.title[1]),
  );
  useMetaDescription(marketHomeDescription);
  usePageSocialMeta({
    canonicalPath: "/market",
    title: t("소재 마켓 · 툰스튜디오", "Material Market · ToonStudio"),
    description: marketHomeDescription,
  });
  useJsonLd(marketHomeJsonLd(latest.items));

  const tagCounts = new Map<string, number>();
  for (const record of latest.items) {
    for (const tag of record.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }
  const popularTags = [...tagCounts.entries()]
    .filter(([tag]) => isMarketPublicKeywordTag(tag))
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, POPULAR_TAG_LIMIT)
    .map(([tag]) => tag);

  const materials3D = latest.items.filter(
    (item) => item.kind === "3d-asset" || item.kind === "3d-preset",
  );
  const allPresetRef = useRef<HTMLButtonElement>(null);
  // 공유한 조건은 저장된 추천 목표와 섞지 않는다. 생략되거나 잘못된 조건은 전체다.
  const initialStarterGoal = hasUrlFilters ? null : resolveMarketBeginnerGoal(loadSavedMarketBeginnerGoal());
  const [activePresetId, setActivePresetId] = useState<MarketEcosystemPresetId>(
    () => urlPreset ?? initialStarterGoal?.presetId ?? "all",
  );
  const [quickFilterId, setQuickFilterId] = useState<MarketRightsFilterId>(
    () => urlRights ?? normalizeRightsFilter(initialStarterGoal?.quickFilterId),
  );
  const [beginnerGoalId, setBeginnerGoalId] = useState<MarketBeginnerGoalId | null>(
    () => initialStarterGoal?.id ?? null,
  );
  const [previousFilterQuery, setPreviousFilterQuery] = useState(filterQuery);
  const [quickPreviewRecord, setQuickPreviewRecord] =
    useState<CreatorMarketplaceResourceRecord | null>(null);

  // 필터 주소가 바뀐 경우만 복원한다. 구역·해시 이동은 화면에서 고른 조건을 유지한다.
  if (previousFilterQuery !== filterQuery) {
    setPreviousFilterQuery(filterQuery);
    setActivePresetId(urlPreset ?? initialStarterGoal?.presetId ?? "all");
    setQuickFilterId(urlRights ?? normalizeRightsFilter(initialStarterGoal?.quickFilterId));
    setBeginnerGoalId(initialStarterGoal?.id ?? null);
  }

  const handleSelectBeginnerGoal = (goal: MarketBeginnerGoal) => {
    setBeginnerGoalId(goal.id);
    setActivePresetId(goal.presetId);
    setQuickFilterId(normalizeRightsFilter(goal.quickFilterId));
    saveMarketBeginnerGoal(goal.id);
  };

  const handleClearBeginnerGoal = () => {
    setBeginnerGoalId(null);
    setActivePresetId("all");
    setQuickFilterId("all");
    saveMarketBeginnerGoal(null);
  };

  const presetFilteredItems = useMemo(() => {
    const byPreset =
      activePresetId === "all"
        ? latest.items
        : latest.items.filter((item) => {
            if (activePresetId === "brush-2d") return item.kind === "brush";
            if (activePresetId === "bg-3d") return item.kind === "3d-asset";
            if (activePresetId === "char-pose-3d") {
              return item.kind === "3d-preset" || item.kind === "template";
            }
            if (activePresetId === "tone-sfx") {
              return item.kind === "palette" || item.kind === "filter" || item.kind === "asset";
            }
            return true;
          });
    if (quickFilterId === "all") return byPreset;
    return byPreset.filter((item) => {
      if (quickFilterId === "free-cc0") {
        return (
          item.license === "cc0-1.0" ||
          item.license === "cc-by-4.0" ||
          (!isPaidMode && item.license !== "cc-by-nc-4.0" && item.tags?.some((tag) => /^(?:cc0|무료|free)$/iu.test(tag.trim())) === true)
        );
      }
      if (quickFilterId === "commercial") {
        return (
          item.license === "cc0-1.0" ||
          item.license === "cc-by-4.0" ||
          item.license === "toonspectrum-standard" ||
          item.license === "toonstudio-standard"
        );
      }
      if (quickFilterId === "no-ai") {
        return item.containsAi === false;
      }
      if (quickFilterId === "team-ready") {
        return item.license === "cc0-1.0" || item.license === "cc-by-4.0";
      }
      return true;
    });
  }, [activePresetId, isPaidMode, latest.items, quickFilterId]);

  const returnTo = marketResultHref({
    pathname: "/market",
    search: buildMarketHomeShareSearch(search, activePresetId, quickFilterId),
  });
  const recentMore = useMobileShowMore(presetFilteredItems.length, MOBILE_RECENT_LIMIT);

  async function handleCopyHomeShareLink() {
    const nextSearch = buildMarketHomeShareSearch(search, activePresetId, quickFilterId);
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(
        `${window.location.origin}${location.pathname}${nextSearch}${location.hash}`,
      );
      setCopiedHomeLink(true);
      window.setTimeout(() => setCopiedHomeLink(false), 1800);
    } catch {
      setCopiedHomeLink(false);
    }
  }

  function handleExportHomeCsv() {
    if (presetFilteredItems.length === 0) return;
    const csv = buildMarketHomeFeedCsv(
      presetFilteredItems,
      activePresetId,
      quickFilterId,
      isKo,
    );
    downloadMarketHomeCsv("market-recent-curated.csv", csv);
  }

  const featuredPublishers = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; count: number; noAiCount: number }
    >();
    for (const item of latest.items) {
      const pub = item.publisher;
      if (!pub?.id || !pub.name) continue;
      const existing = map.get(pub.id) ?? {
        id: pub.id,
        name: pub.name,
        count: 0,
        noAiCount: 0,
      };
      map.set(pub.id, {
        ...existing,
        count: existing.count + 1,
        noAiCount: existing.noAiCount + (item.containsAi === false ? 1 : 0),
      });
    }
    return [...map.values()].sort((a, b) => b.count - a.count).slice(0, 4);
  }, [latest.items]);

  return (
    <div className="market-home-front" data-spectrum-domain="market">
      <MarketHomeSectionNavigation section={section} />

      {showBand("buy") ? (
        <div data-market-band="buy">
          <section>
            <div className="market-shop-heading">
              <Container size="wide" className="py-4 sm:py-6 lg:py-8">
              <div className="market-shop-spread">
                <div data-ink-enter="rise" style={{ "--ink-i": 0 } as CSSProperties}>
                  <p className="market-shop-section">
                    <span aria-hidden="true">01</span>
                    {t("소재 마켓", "Material market")}
                  </p>
                  <h1>
                    {t("장면에 필요한 소재", "Materials for your scene")}
                  </h1>
                  <p className="market-shop-summary">
                    {t("먼저 원고에 어울리는지 살펴보고, 가격과 이용 조건을 확인하세요.", "Preview materials for your manuscript and check their prices and usage terms.")}
                  </p>

                  <MarketHomeSearch
                    className="mt-3 max-w-xl sm:mt-5"
                    queryValue={searchDraft}
                    onQueryChange={setSearchDraft}
                  />

                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-fg-3 sm:mt-3 sm:gap-x-4">
                    <Link
                      href="/market/browse"
                      className="ink-arrow inline-flex min-h-11 items-center gap-1.5 rounded-[8px] font-medium text-fg-2 transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <Store className="size-3.5 text-fg-3" aria-hidden="true" />
                      <span>{t("전체 소재 보기", "Browse all materials")}</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Link>
                    <span aria-hidden="true" className="text-fg-3/40">
                      ·
                    </span>
                    <span>
                      {checkingPrices ? t("가격 확인 중", "Checking prices") : isPaidMode
                        ? t("현재 유료 운영 모드", "Currently in paid operation mode")
                        : t("현재 무료 운영 모드", "Currently in free operation mode")}
                    </span>
                  </div>
                </div>

                <div
                  data-ink-enter="panel"
                  style={{ "--ink-i": 1, "--ink-radius": "0px" } as CSSProperties}
                  className="market-shop-art"
                >
                  <MarketMaterialPreview />
                </div>
              </div>
              </Container>
            </div>
          </section>

          <Container size="wide" className="market-shop-filters pt-3 sm:pt-6">
            <MarketHomePresets
              activeId={activePresetId}
              onSelect={(next) => {
                setActivePresetId(next);
                setBeginnerGoalId(null);
              }}
              allButtonRef={allPresetRef}
            />

            <div className="mt-3 flex flex-wrap items-center gap-3">
              <label className="inline-flex min-h-11 max-w-full items-center gap-2.5 text-sm text-fg-2" data-testid="market-quick-license-filters">
                <span className="shrink-0 [word-break:keep-all]">{t("이용 조건", "Usage terms")}</span>
                <select
                  value={quickFilterId}
                  onChange={(event) => {
                    setQuickFilterId(parseMarketHomeRightsParam(event.target.value) ?? "all");
                    setBeginnerGoalId(null);
                  }}
                  className="min-h-11 min-w-0 rounded-lg border border-line bg-panel px-3 text-sm font-medium text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <option value="all">{t("전체", "All terms")}</option>
                  {MARKET_RIGHTS_FILTERS.map((filter) => <option key={filter.id} value={filter.id}>{t(filter.ko, filter.en)}</option>)}
                </select>
              </label>
              <div
                role="group"
                aria-label={t("이용 조건 빠른 칩", "Quick license filter chips")}
                data-testid="market-license-visual-chips"
                className="flex flex-wrap items-center gap-2"
              >
                {MARKET_RIGHTS_FILTERS.map((filter) => {
                  const active = quickFilterId === filter.id;
                  return (
                    <button
                      key={filter.id}
                      type="button"
                      aria-pressed={active}
                      data-spectrum-domain={filter.domain}
                      onClick={() => {
                        setQuickFilterId(active ? "all" : filter.id);
                        setBeginnerGoalId(null);
                      }}
                      style={{
                        "--spectrum-domain-pigment": filter.main,
                        "--spectrum-domain-pigment-soft": filter.soft,
                        "--spectrum-domain-pigment-border": filter.border,
                        borderColor: active ? filter.main : filter.border,
                        backgroundColor: active ? filter.soft : undefined,
                      } as CSSProperties}
                      className="atelier-kinetic-pill min-h-11 px-3 text-xs font-semibold text-fg [word-break:keep-all]"
                    >
                      <span
                        aria-hidden="true"
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: filter.main }}
                      />
                      <span>{t(filter.ko, filter.en)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {activePresetId !== "all" || quickFilterId !== "all" ? (
              <button type="button" className="market-shop-reset min-h-11" onClick={() => {
                setActivePresetId("all");
                setQuickFilterId("all");
                setBeginnerGoalId(null);
                allPresetRef.current?.focus({ preventScroll: true });
              }}>
                {t("조건 모두 지우기", "Clear all filters")}
              </button>
            ) : null}
            <MarketBeginnerStarterBar
              activeGoalId={beginnerGoalId}
              matchedCount={presetFilteredItems.length}
              onSelectGoal={handleSelectBeginnerGoal}
              onClearGoal={handleClearBeginnerGoal}
            />
          </Container>

          <Container size="wide" className="market-shop-results pb-10 pt-4 sm:pb-12 sm:pt-8">
            <div className="market-shop-toolbar flex flex-wrap items-baseline justify-between gap-3">
              <div>
                <h2 data-ink="line" className="text-base font-semibold text-fg [word-break:keep-all] sm:text-lg">
                  {t("최근 공유", "Recently shared")}
                </h2>
                <p aria-live="polite" className="market-shop-count">
                  {!latest.loading && !hasFatalLatestError && hasLatestItems
                    ? t(`최근 소재 ${latest.items.length}개 중 ${presetFilteredItems.length}개`, `${presetFilteredItems.length} of ${latest.items.length} recent materials`)
                    : null}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="market-home-copy-link"
                  onClick={() => void handleCopyHomeShareLink()}
                  className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-[8px] border border-line bg-panel px-3 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                >
                  {copiedHomeLink ? (
                    <Check className="size-3.5 text-good" aria-hidden="true" />
                  ) : (
                    <Link2 className="size-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedHomeLink ? t("탐색 주소 복사됨", "Link copied") : t("탐색 주소 복사", "Copy filter link")}</span>
                </button>
                <button
                  type="button"
                  data-testid="market-home-export-csv"
                  disabled={presetFilteredItems.length === 0}
                  onClick={handleExportHomeCsv}
                  className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-[8px] border border-line bg-panel px-3 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  <span>{t("최근 공유 CSV", "Export recent CSV")}</span>
                </button>
                <Link
                  href="/market/browse"
                  className="ink-arrow inline-flex min-h-11 min-w-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-[8px] px-2 text-xs font-medium text-accent hover:text-accent-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                >
                  <span>{t("전체 보기", "View all")}</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </div>

            {hasFatalLatestError && coveredByGlobalNotice ? (
              <div
                role="status"
                className="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-[14px] border border-line bg-panel px-5 py-4"
              >
                <p className="text-sm text-fg-2">
                  {t(
                    "온라인 기능이 복구되면 최근 공유를 자동으로 다시 불러와요",
                    "When online features recover, recently shared resources will reload automatically",
                  )}
                </p>
                <button
                  type="button"
                  onClick={latest.reload}
                  className={buttonClass({
                    variant: "outline",
                    size: "sm",
                    className: "h-11 min-h-11 min-w-11 rounded-[8px]",
                  })}
                >
                  <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
                  {t("지금 다시 시도", "Retry now")}
                </button>
              </div>
            ) : null}

            {hasFatalLatestError && !coveredByGlobalNotice ? (
              <div
                role="alert"
                className="mt-6 rounded-[16px] border border-warn/30 bg-warn/5 p-8 text-center sm:p-10"
              >
                <div className="mx-auto flex size-11 items-center justify-center rounded-[10px] bg-warn/10 text-warn">
                  <AlertTriangle className="size-5" aria-hidden="true" />
                </div>
                <h3 className="mt-3 text-base font-semibold text-fg [word-break:keep-all]">
                  {t("최근 공유 리소스를 불러올 수 없어요", "Recently shared resources could not be loaded")}
                </h3>
                <p className="mx-auto mt-1.5 max-w-sm text-sm text-fg-2 [word-break:keep-all]">
                  {t(
                    "일시적인 네트워크 문제이거나 서버 장애일 수 있어요. 다시 시도해도 다른 작업에는 영향을 주지 않아요.",
                    "This may be a temporary network issue or a server problem. Retrying will not affect your other work.",
                  )}
                </p>
                <button
                  type="button"
                  onClick={latest.reload}
                  className={buttonClass({
                    variant: "outline",
                    size: "sm",
                    className: "mt-4 h-11 min-h-11 min-w-11 rounded-[8px]",
                  })}
                >
                  <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
                  {t("다시 시도", "Try again")}
                </button>
              </div>
            ) : null}

            {latest.stale ? (
              <StaleNoticeBar
                savedAt={latest.staleSavedAt ?? new Date().toISOString()}
                onRetry={latest.reload}
                className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-[10px] border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-fg-2 [&>button]:ml-auto"
              />
            ) : null}

            {hasFatalLatestError ? null : (
              <>
                {latest.loading ? (
                  <p role="status" className="sr-only">
                    {t(
                      "최근 공유된 마켓 리소스를 불러오는 중이에요.",
                      "Loading recently shared market resources.",
                    )}
                  </p>
                ) : null}
                <ul
                  key={`${activePresetId}-${quickFilterId}`}
                  aria-busy={latest.loading || undefined}
                  data-ink-stagger="panel"
                  className="ink-cascade mt-3 grid grid-cols-2 gap-3 sm:mt-5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4"
                >
                  {latest.loading && latest.items.length === 0
                    ? Array.from({ length: 8 }, (_, index) => (
                        <li key={index} aria-hidden="true">
                          <div className="skeleton aspect-[16/10] w-full rounded-t-[14px]" />
                          <div className="space-y-2 rounded-b-[14px] border border-t-0 border-line bg-card p-3.5">
                            <div className="skeleton h-4 w-4/5" />
                            <div className="skeleton h-3 w-2/5" />
                          </div>
                        </li>
                      ))
                    : presetFilteredItems.map((record, index) => (
                        <li
                          key={record.id}
                          {...introItemProps(index)}
                          style={{ "--ink-radius": "0px" } as CSSProperties}
                          className={recentMore.hiddenOnMobile(index) ? "max-sm:hidden" : undefined}
                        >
                          <MarketResourceCard
                            record={record}
                            returnTo={returnTo}
                            onQuickPreview={setQuickPreviewRecord}
                            className="atelier-chromatic-card h-full"
                          />
                        </li>
                      ))}
                </ul>
                <SiteShowMoreButton
                  className="sm:hidden"
                  remaining={recentMore.remaining}
                  onClick={recentMore.expand}
                  label={t(
                    `최근 공유 ${recentMore.remaining}개 더 보기`,
                    `Show ${recentMore.remaining} more`,
                  )}
                />

                {!latest.loading && hasLatestItems && presetFilteredItems.length === 0 ? (
                  <VibrantVisualEmptyState
                    pageId="market"
                    compact
                    role="status"
                    className="mt-6"
                    title={t("선택한 유형의 최근 소재가 없어요", "No recent materials match this type")}
                    description={t(
                      "최근 공개된 소재 안에서 찾은 결과예요. 전체 카탈로그에서 더 찾아보거나 유형을 바꿔 보세요.",
                      "These results cover recently published materials. Browse the full catalog or choose another type.",
                    )}
                    primaryAction={{
                      label: t("최근 소재 전체 보기", "Show all recent materials"),
                      onClick: () => {
                        handleClearBeginnerGoal();
                        allPresetRef.current?.focus({ preventScroll: true });
                      },
                    }}
                    secondaryAction={{
                      label: t("전체 소재 카탈로그", "Full asset catalog"),
                      href: "/market/browse",
                    }}
                  />
                ) : null}

                {!latest.loading && latest.items.length === 0 ? (
                  <VibrantVisualEmptyState
                    pageId="market"
                    role="region"
                    showStepHints
                    className="mt-6"
                    title={t("아직 공유된 리소스가 없어요", "No shared resources yet")}
                    description={t(
                      "공개 마켓 소재와 별개로 기본 무료 제작 소재는 회원가입 없이 사용할 수 있어요. 원본 파일과 사용 조건을 확인한 뒤 내 편집기로 가져오세요.",
                      "Separately from public market materials, the built-in free production materials are available without signing up. Check the source files and terms, then bring them into your editor.",
                    )}
                    primaryAction={{
                      label: t("기본 무료 소재 사용하기", "Use built-in free materials"),
                      href: "/studio/assets?view=essentials",
                    }}
                    secondaryAction={{
                      label: t("Studio에서 첫 리소스 공유하기", "Share your first resource from Studio"),
                      href: "/studio?assetMarket=community&communityView=share",
                    }}
                  />
                ) : null}
              </>
            )}
          </Container>

          <Container size="wide" className="pb-6">
            <details
              data-testid="market-b2b-ip-disclosure"
              className="group rounded-2xl border border-line bg-panel"
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-semibold text-fg outline-none hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 [word-break:keep-all]">
                  {t("기업·IP 제휴 검토 (선택)", "Enterprise & IP licensing review (optional)")}
                </span>
                <ChevronDown
                  size={16}
                  aria-hidden="true"
                  className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <div className="border-t border-line p-3 sm:p-4">
                <IpExchangeQuickPanel />
              </div>
            </details>
          </Container>

          <MarketGrandAtelierShowcase />
        </div>
      ) : null}

      {showBand("explore") ? (
        <MarketHomeOptionalSection id="explore" label={t("더 많은 소재", "More materials")} icon={Compass} collapsed={isUnifiedHub}>
        <MarketHomeExploreBand
          isUnifiedHub={isUnifiedHub}
          materials3D={materials3D}
          featuredPublishers={featuredPublishers}
          popularTags={popularTags}
          onQuickPreview={setQuickPreviewRecord}
        />
        </MarketHomeOptionalSection>
      ) : null}

      {showBand("sell") ? <MarketHomeOptionalSection id="sell" label={t("소재 공유", "Share materials")} icon={Upload} collapsed={isUnifiedHub}><MarketHomeSellBand /></MarketHomeOptionalSection> : null}

      {showBand("guide") ? <MarketHomeOptionalSection id="guide" label={t("이용 안내", "Usage guide")} icon={HelpCircle} collapsed={isUnifiedHub}><MarketHomeGuideBand /></MarketHomeOptionalSection> : null}

      <MarketQuickPreviewDialog
        record={quickPreviewRecord}
        items={presetFilteredItems}
        onPreview={setQuickPreviewRecord}
        returnTo={returnTo}
        onClose={() => setQuickPreviewRecord(null)}
      />
    </div>
  );
}
