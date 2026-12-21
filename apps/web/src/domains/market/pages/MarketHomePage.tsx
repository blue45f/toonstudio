import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Check,
  Compass,
  Download,
  HelpCircle,
  Library,
  Link2,
  RefreshCw,
  Store,
  Upload,
  Wrench,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { IpExchangeQuickPanel } from "../components/IpExchangeQuickPanel";
import { MarketGrandAtelierShowcase } from "../components/MarketGrandAtelierShowcase";
import {
  MarketHomeExploreBand,
  MarketHomeGuideBand,
  MarketHomeSellBand,
} from "../components/MarketHomeExploreShelves";
import { MarketHomeHead } from "../components/MarketHomeHead";
import { MarketHomeSectionNavigation } from "../components/MarketHomeSectionNavigation";
import { MarketKindTiles } from "../components/MarketKindTiles";
import { MarketMaterialPreview } from "../components/MarketMaterialPreview";
import { MarketQuickPreviewDialog } from "../components/MarketQuickPreviewDialog";
import { MarketResourceCard } from "../components/MarketResourceCard";
import { StaleNoticeBar } from "../components/StaleNoticeBar";
import {
  MARKET_HOME_SECTIONS,
  marketHomeSectionFromSearch,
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
import { marketHomeJsonLd } from "../models/market-jsonld";
import { marketResultHref } from "../models/market-result-navigation";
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
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { SceneAction } from "@/shared/components/scene/SceneAction";
import { Container } from "@/shared/components/section";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import {
  MARKET_ECOSYSTEM_PRESETS,
  type MarketEcosystemPresetId,
} from "@/shared/navigation/webtoon-platform-router-ux-model";
import {
  useDocumentTitle,
  useJsonLd,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";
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

function sectionHref(search: string, hash: string, target: "explore" | "sell" | "guide"): string {
  const params = new URLSearchParams(search);
  params.set("section", target);
  return `/market?${params.toString()}${hash}`;
}

/** 첫 화면은 종류 그림 여섯 장과 돋보기. 둘째 줄 이하의 일은 모두 더보기에 있다. */
export function MarketHomePage() {
  const t = useBilingual("MarketHomePage");
  const lang = useI18n((state) => state.lang);
  const isKo = normalizeLocaleCode(lang) === "ko";
  const location = useLocation();
  const navigate = useNavigate();
  const { search } = location;
  const section = marketHomeSectionFromSearch(search);
  const searchParamsSnapshot = new URLSearchParams(search);
  const urlPreset = parseMarketHomePresetParam(searchParamsSnapshot.get("preset"));
  const urlRights = parseMarketHomeRightsParam(searchParamsSnapshot.get("rights"));
  const hasUrlFilters = searchParamsSnapshot.has("preset") || searchParamsSnapshot.has("rights");
  const filterQuery = JSON.stringify([searchParamsSnapshot.get("preset"), searchParamsSnapshot.get("rights")]);
  const marketHomeDescription = t(
    "웹툰 템플릿, 2D·3D 소재, 브러시, 팔레트와 필터를 찾고 미리 본 뒤 ToonStudio 프로젝트에 바로 연결하세요.",
    "Find and preview webtoon templates, 2D/3D assets, brushes, palettes, and filters, then connect them straight to your ToonStudio project.",
  );
  const [searchDraft, setSearchDraft] = useState("");
  const [copiedHomeLink, setCopiedHomeLink] = useState(false);
  const latest = useMarketResources({ limit: 12, sort: "newest" });
  const { isPaidMode } = useCommerceConfig();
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
  const headRef = useRef<HTMLDivElement>(null);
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

  const handleClearAll = () => {
    handleClearBeginnerGoal();
    headRef.current?.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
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

  const activePreset = MARKET_ECOSYSTEM_PRESETS.find((preset) => preset.id === activePresetId);
  // 목적 화면 이동은 기존 쿼리·해시·이동 상태를 그대로 싣는다.
  const goSection = (target: "explore" | "sell" | "guide") =>
    navigate(sectionHref(search, location.hash, target), { state: location.state as unknown });
  const moreItems: MoreItem[] = [
    { label: t("둘러보기", "Explore"), icon: Compass, onSelect: () => goSection("explore") },
    { label: t("소재 공유", "Share materials"), icon: Upload, onSelect: () => goSection("sell") },
    { label: t("이용 안내", "Usage guide"), icon: HelpCircle, onSelect: () => goSection("guide") },
    { label: t("내 소재", "My materials"), icon: Library, to: "/market/library" },
    { label: t("판매자 센터", "Seller center"), icon: Store, to: "/market/seller" },
    ...(activePreset && activePreset.id !== "all"
      ? [{ label: t("스튜디오에 장착", "Mount in Studio"), icon: Wrench, to: activePreset.studioMountRoute }]
      : [{ label: t("스튜디오 보관함", "Studio library"), icon: Wrench, to: "/studio/assets" }]),
    { label: copiedHomeLink ? t("복사됨", "Copied") : t("주소 복사", "Copy link"), icon: copiedHomeLink ? Check : Link2, onSelect: () => void handleCopyHomeShareLink() },
    { label: t("CSV 받기", "Download CSV"), icon: Download, onSelect: handleExportHomeCsv, disabled: presetFilteredItems.length === 0 },
    { label: t("기업·IP 제휴", "IP licensing"), icon: Briefcase, onSelect: () => goSection("guide") },
  ];

  return (
    <div className="market-home-front" data-spectrum-domain="market">
      <MarketHomeSectionNavigation section={section} />

      {section === "buy" ? (
        <div data-market-band="buy">
          <Container size="wide">
            <div ref={headRef}>
              <MarketHomeHead
                searchDraft={searchDraft}
                onSearchDraft={setSearchDraft}
                rights={quickFilterId}
                onRights={(next) => {
                  setQuickFilterId(next);
                  setBeginnerGoalId(null);
                }}
                presetId={activePresetId}
                onPreset={(next) => {
                  setActivePresetId(next);
                  setBeginnerGoalId(null);
                }}
                onClearPreset={() => {
                  setActivePresetId("all");
                  setBeginnerGoalId(null);
                }}
                goalId={beginnerGoalId}
                onGoal={handleSelectBeginnerGoal}
                onClearGoal={handleClearAll}
                onClearAll={handleClearAll}
                more={moreItems}
              />
            </div>
            <MarketKindTiles rights={quickFilterId} />
          </Container>

          <Container size="wide" className="market-shop-results pb-10 pt-6 sm:pb-12 sm:pt-10">
            <div className="market-home-recent__bar">
              <h2 className="market-home-recent__title">
                {t("최근", "Recent")}
                {!latest.loading && !hasFatalLatestError && hasLatestItems ? (
                  <span aria-live="polite" className="market-home-recent__count">
                    {presetFilteredItems.length}
                    <span className="sr-only">{t(`/${latest.items.length}개`, ` of ${latest.items.length}`)}</span>
                  </span>
                ) : null}
              </h2>
              <Link href="/market/browse" className="market-home-recent__all">
                <span>{t("모두", "All")}</span>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </div>

            {hasFatalLatestError && coveredByGlobalNotice ? (
              <div role="status" className="market-home-recent__notice">
                <p>{t("온라인 기능이 돌아오면 다시 불러와요", "Reloads when online features recover")}</p>
                <button type="button" onClick={latest.reload} className="market-home-recent__retry">
                  <RefreshCw size={16} aria-hidden="true" />
                  {t("지금 다시 시도", "Retry now")}
                </button>
              </div>
            ) : null}

            {hasFatalLatestError && !coveredByGlobalNotice ? (
              <div role="alert" className="market-home-recent__empty">
                <ScenePanel scene="lost" ratio="wide" decorative />
                <h3 className="market-home-recent__empty-title">
                  <AlertTriangle size={18} aria-hidden="true" />
                  {t("최근 공유 리소스를 불러올 수 없어요", "Recently shared resources could not be loaded")}
                </h3>
                <p className="market-home-recent__empty-note">
                  {t("네트워크 문제일 수 있어요. 다시 해도 다른 작업은 그대로예요.", "Possibly a network issue. Retrying won't touch your other work.")}
                </p>
                <button type="button" onClick={latest.reload} className="market-home-recent__retry">
                  <RefreshCw size={16} aria-hidden="true" />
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
                  className="market-home-recent__grid"
                >
                  {latest.loading && latest.items.length === 0
                    ? Array.from({ length: 8 }, (_, index) => (
                        <li key={index} aria-hidden="true">
                          <div className="skeleton aspect-[4/5] w-full rounded-[10px]" />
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
                            className="h-full"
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
                  <div role="status" className="market-home-recent__empty">
                    <ScenePanel scene="shelf" ratio="wide" decorative />
                    <p className="market-home-recent__empty-title">{t("맞는 소재가 없어요", "Nothing matches")}</p>
                    <SceneAction tone="line" label={t("조건 지우기", "Clear filters")} onSelect={handleClearAll} />
                  </div>
                ) : null}

                {!latest.loading && latest.items.length === 0 ? (
                  <div className="market-home-recent__empty" data-testid="market-home-empty">
                    <ScenePanel scene="drawer" ratio="wide" decorative />
                    <SceneAction
                      label={t("무료 소재 쓰기", "Use free materials")}
                      to="/studio/assets?view=essentials"
                    />
                  </div>
                ) : null}
              </>
            )}
          </Container>
        </div>
      ) : null}

      {section === "explore" ? (
        <>
          <Container size="wide" className="pt-4">
            <SurfaceTelemetryAudioHud
              testId="market-home-explore-telemetry-hud"
              audioButtonTestId="market-home-explore-audio-btn"
              locale={isKo ? "ko" : "en"}
              className="mb-4"
              title={t("소재 탐색 카탈로그 분포", "Material catalog explore pulse")}
              summaryBadge={t(`최근 ${latest.items.length}종`, `${latest.items.length} recent`)}
              segments={[
                { id: "3d", label: t("3D 에셋", "3D assets"), value: materials3D.length, tone: "accent" },
                { id: "noai", label: t("No-AI 소재", "No-AI assets"), value: latest.items.filter((i) => i.containsAi === false).length, tone: "good" },
                { id: "pubs", label: t("주요 제작사", "Top creators"), value: featuredPublishers.length, tone: "cool" },
                { id: "tags", label: t("인기 태그", "Popular tags"), value: popularTags.length, tone: "muted" },
              ]}
            />
            <MarketMaterialPreview />
          </Container>
          <MarketHomeExploreBand
            isUnifiedHub={false}
            materials3D={materials3D}
            featuredPublishers={featuredPublishers}
            popularTags={popularTags}
            onQuickPreview={setQuickPreviewRecord}
          />
          <MarketGrandAtelierShowcase />
        </>
      ) : null}

      {section === "sell" ? <MarketHomeSellBand /> : null}

      {section === "guide" ? (
        <>
          <MarketHomeGuideBand />
          <Container size="wide" className="pb-8">
            <details data-testid="market-b2b-ip-disclosure" className="market-home-ip">
              <summary>{t("기업·IP 제휴", "IP licensing")}</summary>
              <div className="market-home-ip__body">
                <IpExchangeQuickPanel />
              </div>
            </details>
          </Container>
        </>
      ) : null}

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
