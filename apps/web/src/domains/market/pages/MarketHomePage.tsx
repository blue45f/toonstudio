import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Check,
  Compass,
  Download,
  Film,
  GitCompareArrows,
  Headphones,
  Heart,
  HelpCircle,
  Library,
  Link2,
  Music2,
  Plus,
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
import {
  MarketDrawerNotice,
  MarketHomeDecisionBar,
  MarketHomeSecondaryDisclosures,
  MarketHomeStarterCards,
} from "../components/MarketHomeFeaturedSection";
import { MarketHomeHead } from "../components/MarketHomeHead";
import { MarketHomeSectionNavigation } from "../components/MarketHomeSectionNavigation";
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
import { copyWithNotice } from "../models/market-copy-notice";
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

import { useServiceCapabilityState } from "@/platform/service-capability-state";
import {
  ATELIER_DOMAIN_PAGE_HEROES_24,
  FLOW_ATELIER_BGM_6,
  FLOW_ATELIER_VIDEO_CLIPS_10,
  NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3,
} from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { introItemProps } from "@/shared/components/page-intro/page-intro-utils";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { Container } from "@/shared/components/section";
import {
  CREATOR_MARKETPLACE_RESOURCE_MAX_PAGE_SIZE,
  type CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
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

const FEATURED_RECENT_LIMIT = 3;
const POPULAR_TAG_LIMIT = 8;
const MARKET_HOME_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["market-home"];
const MARKET_HOME_BGM = FLOW_ATELIER_BGM_6[1];
const MARKET_HOME_GUIDE = NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3[1];
const MARKET_HOME_REEL = FLOW_ATELIER_VIDEO_CLIPS_10[1];
const EMPTY_CAPTIONS_VTT = "data:text/vtt;charset=utf-8,WEBVTT";
const HERO_MEDIA_BTN_CLASS =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const EXPERT_ACTION_CLASS =
  "inline-flex min-h-11 items-center rounded-lg bg-raised px-3 font-semibold text-fg no-underline transition-[background-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none";

function normalizeRightsFilter(id: MarketBeginnerQuickFilterId | undefined): MarketRightsFilterId {
  if (id === "free-cc0" || id === "commercial" || id === "no-ai" || id === "team-ready") {
    return id;
  }
  return "all";
}

function resolveUrlRightsParam(params: URLSearchParams): MarketRightsFilterId | null {
  if (params.has("rights")) return parseMarketHomeRightsParam(params.get("rights"));
  return params.get("commercial") === "true" ? "commercial" : null;
}

function sectionHref(search: string, hash: string, target: "explore" | "sell" | "guide"): string {
  const params = new URLSearchParams(search);
  params.set("section", target);
  return `/market?${params.toString()}${hash}`;
}

/** 첫 화면은 종류 그림 여섯 장과 돋보기. 둘째 줄 이하의 일은 모두 더보기에 있다. */
export function MarketHomePage() {
  const t = useBilingual("MarketHomePage");
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
  const lang = useI18n((state) => state.lang);
  const isKo = normalizeLocaleCode(lang) === "ko";
  const location = useLocation();
  const navigate = useNavigate();
  const { search } = location;
  const section = marketHomeSectionFromSearch(search);
  const searchParamsSnapshot = new URLSearchParams(search);
  const urlPreset = parseMarketHomePresetParam(searchParamsSnapshot.get("preset"));
  const urlRights = resolveUrlRightsParam(searchParamsSnapshot);
  const hasUrlFilters =
    searchParamsSnapshot.has("preset") ||
    searchParamsSnapshot.has("rights") ||
    searchParamsSnapshot.has("commercial");
  const filterQuery = JSON.stringify([
    searchParamsSnapshot.get("preset"),
    searchParamsSnapshot.get("rights"),
    searchParamsSnapshot.get("commercial"),
  ]);
  const marketHomeDescription = t(
    "웹툰 템플릿, 2D·3D 소재, 브러시, 팔레트와 필터를 찾고 미리 본 뒤 ToonStudio 프로젝트에 바로 연결하세요.",
    "Find and preview webtoon templates, 2D/3D assets, brushes, palettes, and filters, then connect them straight to your ToonStudio project.",
  );
  const [searchDraft, setSearchDraft] = useState("");
  const [copiedHomeLink, setCopiedHomeLink] = useState(false);
  const [activeHeroMedia, setActiveHeroMedia] = useState<"bgm" | "guide" | "reel" | null>(null);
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
  const lastFilterQueryRef = useRef(filterQuery);
  const [quickPreviewRecord, setQuickPreviewRecord] =
    useState<CreatorMarketplaceResourceRecord | null>(null);

  // 필터 주소(popstate 포함)가 바뀐 경우만 복원한다. 구역·해시 이동은 화면에서 고른 조건을 유지한다.
  useEffect(() => {
    if (lastFilterQueryRef.current === filterQuery) return;
    lastFilterQueryRef.current = filterQuery;
    const nextParams = new URLSearchParams(search);
    const nextHasUrlFilters = nextParams.has("preset") || nextParams.has("rights") || nextParams.has("commercial");
    const nextStarterGoal = nextHasUrlFilters ? null : resolveMarketBeginnerGoal(loadSavedMarketBeginnerGoal());
    setActivePresetId(parseMarketHomePresetParam(nextParams.get("preset")) ?? nextStarterGoal?.presetId ?? "all");
    setQuickFilterId(resolveUrlRightsParam(nextParams) ?? normalizeRightsFilter(nextStarterGoal?.quickFilterId));
    setBeginnerGoalId(nextStarterGoal?.id ?? null);
  }, [filterQuery, search]);

  const syncFilterUrl = (
    nextPreset: MarketEcosystemPresetId,
    nextRights: MarketRightsFilterId,
  ) => {
    const params = new URLSearchParams(search);
    if (nextPreset === "all") params.delete("preset");
    else params.set("preset", nextPreset);
    params.delete("commercial");
    if (nextRights === "all") params.delete("rights");
    else params.set("rights", nextRights);
    lastFilterQueryRef.current = JSON.stringify([params.get("preset"), params.get("rights"), params.get("commercial")]);
    const qs = params.toString();
    navigate(`${location.pathname}${qs ? `?${qs}` : ""}${location.hash}`, {
      replace: true,
      state: location.state as unknown,
    });
  };

  const latestQuery = useMemo(() => {
    if (section !== "buy") {
      return { limit: CREATOR_MARKETPLACE_RESOURCE_MAX_PAGE_SIZE, sort: "newest" as const };
    }
    return {
      limit: CREATOR_MARKETPLACE_RESOURCE_MAX_PAGE_SIZE,
      sort: "newest" as const,
      ...(activePresetId === "brush-2d" ? { kind: "brush" as const } : {}),
      ...(activePresetId === "bg-3d" ? { kind: "3d-asset" as const } : {}),
      ...(activePresetId === "char-pose-3d" ? { kind: "3d-preset" as const } : {}),
      ...(quickFilterId === "commercial" || quickFilterId === "free-cc0" || quickFilterId === "team-ready"
        ? { commercial: true }
        : {}),
      ...(quickFilterId === "no-ai" ? { containsAi: false } : {}),
    };
  }, [activePresetId, quickFilterId, section]);
  const latest = useMarketResources(latestQuery);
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
  const displayedExploreMaterials3D = materials3D.slice(0, 4);

  const handleSelectBeginnerGoal = (goal: MarketBeginnerGoal) => {
    const nextRights = normalizeRightsFilter(goal.quickFilterId);
    setBeginnerGoalId(goal.id);
    setActivePresetId(goal.presetId);
    setQuickFilterId(nextRights);
    saveMarketBeginnerGoal(goal.id);
    syncFilterUrl(goal.presetId, nextRights);
  };

  const handleClearBeginnerGoal = () => {
    setBeginnerGoalId(null);
    setActivePresetId("all");
    setQuickFilterId("all");
    saveMarketBeginnerGoal(null);
    syncFilterUrl("all", "all");
  };

  const handleRightsChange = (next: MarketRightsFilterId) => {
    setQuickFilterId(next);
    setBeginnerGoalId(null);
    syncFilterUrl(activePresetId, next);
  };

  const handlePresetChange = (next: MarketEcosystemPresetId) => {
    setActivePresetId(next);
    setBeginnerGoalId(null);
    syncFilterUrl(next, quickFilterId);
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
            if (activePresetId === "char-pose-3d") return item.kind === "3d-preset";
            if (activePresetId === "tone-sfx") {
              return item.kind === "palette" || item.kind === "filter";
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
  const featuredItems = presetFilteredItems.slice(0, FEATURED_RECENT_LIMIT);
  const remainingItems = presetFilteredItems.slice(FEATURED_RECENT_LIMIT);

  async function handleCopyHomeShareLink() {
    const nextSearch = buildMarketHomeShareSearch(search, activePresetId, quickFilterId);
    const copied = await copyWithNotice(
      `${window.location.origin}${location.pathname}${nextSearch}${location.hash}`,
      t("주소를 복사했어요", "Link copied"),
      t("복사하지 못했어요. 주소창에서 직접 복사해 주세요.", "Could not copy. Copy the link from the address bar."),
    );
    setCopiedHomeLink(copied);
    if (copied) window.setTimeout(() => setCopiedHomeLink(false), 1800);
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

  const browseFilteredHref = useMemo(() => {
    const params = new URLSearchParams();
    if (activePresetId === "brush-2d") params.set("kind", "brush");
    else if (activePresetId === "bg-3d") params.set("kind", "3d-asset");
    else if (activePresetId === "char-pose-3d") params.set("kind", "3d-preset");
    else if (activePresetId === "tone-sfx") params.set("family", "look");
    if (quickFilterId === "commercial" || quickFilterId === "free-cc0" || quickFilterId === "team-ready") {
      params.set("commercial", "true");
    } else if (quickFilterId === "no-ai") {
      params.set("containsAi", "false");
    }
    const qs = params.toString();
    return qs ? `/market/browse?${qs}` : "/market/browse";
  }, [activePresetId, quickFilterId]);

  const activePreset = MARKET_ECOSYSTEM_PRESETS.find((preset) => preset.id === activePresetId);
  // 목적 화면 이동은 기존 쿼리·해시·이동 상태를 그대로 싣는다.
  const goSection = (target: "explore" | "sell" | "guide") =>
    navigate(sectionHref(search, location.hash, target), { state: location.state as unknown });
  const moreItems: MoreItem[] = [
    { label: t("둘러보기", "Explore"), icon: Compass, onSelect: () => goSection("explore") },
    { label: t("소재 공유", "Share materials"), icon: Upload, onSelect: () => goSection("sell") },
    { label: t("이용 안내", "Usage guide"), icon: HelpCircle, onSelect: () => goSection("guide") },
    { label: t("내 소재", "My materials"), icon: Library, to: "/market/library" },
    { label: t("찜한 소재", "Wishlist"), icon: Heart, to: "/market/wishlist" },
    { label: t("소재 비교", "Compare"), icon: GitCompareArrows, to: "/market/compare" },
    { label: t("판매자 센터", "Seller center"), icon: Store, to: "/market/seller" },
    { label: t("소재 등록", "Register asset"), icon: Plus, to: "/market/publish" },
    ...(activePreset && activePreset.id !== "all"
      ? [{ label: t("스튜디오에 장착", "Mount in Studio"), icon: Wrench, to: activePreset.studioMountRoute }]
      : [{ label: t("스튜디오 보관함", "Studio library"), icon: Wrench, to: "/studio/assets" }]),
    { label: copiedHomeLink ? t("복사됨", "Copied") : t("주소 복사", "Copy link"), icon: copiedHomeLink ? Check : Link2, onSelect: () => void handleCopyHomeShareLink() },
    { label: t("CSV 받기", "Download CSV"), icon: Download, onSelect: handleExportHomeCsv, disabled: presetFilteredItems.length === 0 },
    { label: t("기업·IP 제휴", "IP licensing"), icon: Briefcase, onSelect: () => goSection("guide") },
  ];

  const nonAiCount = latest.items.filter((item) => item.containsAi === false).length;
  const commercialCount = latest.items.filter(
    (item) =>
      item.license === "cc0-1.0" ||
      item.license === "cc-by-4.0" ||
      item.license === "toonspectrum-standard" ||
      item.license === "toonstudio-standard",
  ).length;

  return (
    <div className="market-home-front" data-spectrum-domain="market" data-ui-experience={experienceLevel}>
      <MarketHomeSectionNavigation section={section} />

      {section === "buy" ? (
        <div data-market-band="buy">
          <Container size="wide">
            <div ref={headRef}>
              <MarketHomeHead
                searchDraft={searchDraft}
                onSearchDraft={setSearchDraft}
                rights={quickFilterId}
                onRights={handleRightsChange}
                presetId={activePresetId}
                onPreset={handlePresetChange}
                onClearPreset={() => handlePresetChange("all")}
                goalId={beginnerGoalId}
                onGoal={handleSelectBeginnerGoal}
                onClearGoal={handleClearAll}
                onClearAll={handleClearAll}
                more={moreItems}
              />
            </div>
            <MarketHomeDecisionBar
              browseHref={browseFilteredHref}
              commercialOnly={quickFilterId === "commercial"}
              onToggleCommercialOnly={() => handleRightsChange(quickFilterId === "commercial" ? "all" : "commercial")}
            />
            <div className="mt-2">
              <AtelierPageVisualHero
                testId="market-home-visual-hero"
                imageSrc={MARKET_HOME_HERO.src}
                imageAlt={t(MARKET_HOME_HERO.altKo, MARKET_HOME_HERO.altEn)}
                eyebrow={t(MARKET_HOME_HERO.eyebrowKo, MARKET_HOME_HERO.eyebrowEn)}
                title={t(MARKET_HOME_HERO.titleKo, MARKET_HOME_HERO.titleEn)}
                subtitle={t(MARKET_HOME_HERO.subtitleKo, MARKET_HOME_HERO.subtitleEn)}
                chips={MARKET_HOME_HERO.chips.map((chip) => ({
                  label: t(chip.labelKo, chip.labelEn),
                  value: t(chip.valueKo, chip.valueEn),
                }))}
                disclosureLabel={t("공방 사운드 · 마켓 브리핑 · 모션 릴", "Studio sound · market briefing · motion reel")}
                disclosureCount={3}
              >
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    aria-pressed={activeHeroMedia === "bgm"}
                    onClick={() => setActiveHeroMedia((prev) => (prev === "bgm" ? null : "bgm"))}
                    className={`${HERO_MEDIA_BTN_CLASS} ${activeHeroMedia === "bgm" ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}
                  >
                    <Music2 size={14} aria-hidden="true" />
                    <span>{t(`${MARKET_HOME_BGM.titleKo} (${MARKET_HOME_BGM.durationLabel})`, `${MARKET_HOME_BGM.titleEn} (${MARKET_HOME_BGM.durationLabel})`)}</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeHeroMedia === "guide"}
                    onClick={() => setActiveHeroMedia((prev) => (prev === "guide" ? null : "guide"))}
                    className={`${HERO_MEDIA_BTN_CLASS} ${activeHeroMedia === "guide" ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}
                  >
                    <Headphones size={14} aria-hidden="true" />
                    <span>{t(`${MARKET_HOME_GUIDE.titleKo} (2:00)`, `${MARKET_HOME_GUIDE.titleEn} (2:00)`)}</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeHeroMedia === "reel"}
                    onClick={() => setActiveHeroMedia((prev) => (prev === "reel" ? null : "reel"))}
                    className={`${HERO_MEDIA_BTN_CLASS} ${activeHeroMedia === "reel" ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}
                  >
                    <Film size={14} aria-hidden="true" />
                    <span>{t(`${MARKET_HOME_REEL.titleKo} (${MARKET_HOME_REEL.durationLabel})`, `${MARKET_HOME_REEL.titleEn} (${MARKET_HOME_REEL.durationLabel})`)}</span>
                  </button>
                </div>
                {activeHeroMedia === "bgm" ? (
                  <div className="rounded-xl border border-line bg-card p-2.5">
                    <p className="m-0 mb-1.5 text-xs font-semibold text-fg">
                      {t(MARKET_HOME_BGM.titleKo, MARKET_HOME_BGM.titleEn)} · {t(MARKET_HOME_BGM.moodKo, MARKET_HOME_BGM.moodEn)}
                    </p>
                    <audio controls preload="none" src={MARKET_HOME_BGM.src} aria-label={t(MARKET_HOME_BGM.titleKo, MARKET_HOME_BGM.titleEn)} className="w-full">
                      <track kind="captions" src={EMPTY_CAPTIONS_VTT} srcLang={isKo ? "ko" : "en"} label={t("자막", "Captions")} />
                    </audio>
                  </div>
                ) : null}
                {activeHeroMedia === "guide" ? (
                  <div className="rounded-xl border border-line bg-card p-2.5">
                    <p className="m-0 mb-1.5 text-xs font-semibold text-fg">
                      {t(MARKET_HOME_GUIDE.titleKo, MARKET_HOME_GUIDE.titleEn)} · {MARKET_HOME_GUIDE.lufsTarget} LUFS
                    </p>
                    <audio controls preload="none" src={MARKET_HOME_GUIDE.src} aria-label={t(MARKET_HOME_GUIDE.titleKo, MARKET_HOME_GUIDE.titleEn)} className="w-full">
                      <track kind="captions" src={MARKET_HOME_GUIDE.captionsSrc} srcLang={isKo ? "ko" : "en"} label={t("한국어 자막", "Korean captions")} default />
                    </audio>
                  </div>
                ) : null}
                {activeHeroMedia === "reel" ? (
                  <div className="rounded-xl border border-line bg-card p-2.5">
                    <p className="m-0 mb-1.5 text-xs font-semibold text-fg">
                      {t(MARKET_HOME_REEL.titleKo, MARKET_HOME_REEL.titleEn)} · {t(MARKET_HOME_REEL.badgeKo, MARKET_HOME_REEL.badgeEn)}
                    </p>
                    <video controls muted={MARKET_HOME_REEL.mutedDefault} playsInline preload="none" poster={MARKET_HOME_REEL.posterSrc} src={MARKET_HOME_REEL.videoSrc} aria-label={t(MARKET_HOME_REEL.titleKo, MARKET_HOME_REEL.titleEn)} className="aspect-video w-full rounded-lg bg-panel object-cover">
                      <track kind="captions" src={EMPTY_CAPTIONS_VTT} srcLang={isKo ? "ko" : "en"} label={t("자막", "Captions")} />
                    </video>
                  </div>
                ) : null}
              </AtelierPageVisualHero>
            </div>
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
            {isExpert ? (
              <div
                data-testid="market-expert-meta-bar"
                className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-3 text-xs text-fg-2 [word-break:keep-all]"
              >
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
                  <span>{t(`불러온 소재 ${latest.items.length}`, `Loaded ${latest.items.length}`)}</span>
                  <span>{t(`3D ${materials3D.length}`, `3D ${materials3D.length}`)}</span>
                  <span>{t(`상업 허용 ${commercialCount}`, `Commercial ${commercialCount}`)}</span>
                  <span>{t(`No-AI ${nonAiCount}`, `No-AI ${nonAiCount}`)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Link href="/market/compare" className={`${EXPERT_ACTION_CLASS} hover:bg-accent-soft hover:text-accent`}>{t("비교", "Compare")}</Link>
                  <Link href="/market/seller" className={`${EXPERT_ACTION_CLASS} hover:bg-accent-soft hover:text-accent`}>{t("판매자", "Seller")}</Link>
                  <Link href="/market/publish" className={`${EXPERT_ACTION_CLASS} hover:bg-accent-soft hover:text-accent`}>{t("등록", "Publish")}</Link>
                  <button type="button" onClick={handleExportHomeCsv} disabled={presetFilteredItems.length === 0} className={`${EXPERT_ACTION_CLASS} enabled:hover:bg-accent-soft enabled:hover:text-accent disabled:opacity-50`}>{t("CSV 받기", "Export CSV")}</button>
                  <button type="button" onClick={() => void handleCopyHomeShareLink()} className={`${EXPERT_ACTION_CLASS} hover:bg-accent-soft hover:text-accent`}>{copiedHomeLink ? t("복사됨", "Copied") : t("주소 복사", "Copy link")}</button>
                </div>
              </div>
            ) : null}

            {hasFatalLatestError && coveredByGlobalNotice ? (
              <MarketDrawerNotice
                role="status"
                testId="market-home-offline-state"
                icon={RefreshCw}
                title={t("온라인 기능이 돌아오면 다시 불러와요", "Reloads when online features recover")}
                description={t(
                  "잠시 연결을 기다리는 중이에요. 저장해 둔 작업과 기본 소재는 그대로 쓸 수 있어요.",
                  "Waiting for connection. Your saved work and built-in materials stay ready.",
                )}
                primary={(
                  <button
                    type="button"
                    onClick={latest.reload}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-4 text-sm font-semibold text-fg transition-colors duration-150 hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
                  >
                    <RefreshCw size={16} aria-hidden="true" />
                    {t("지금 다시 시도", "Retry now")}
                  </button>
                )}
              />
            ) : null}

            {hasFatalLatestError && !coveredByGlobalNotice ? (
              <MarketDrawerNotice
                role="alert"
                testId="market-home-error-state"
                icon={AlertTriangle}
                title={t("최근 공유 리소스를 불러올 수 없어요", "Recently shared resources could not be loaded")}
                description={t(
                  "네트워크 문제일 수 있어요. 다시 해도 다른 작업은 그대로예요.",
                  "Possibly a network issue. Retrying won't touch your other work.",
                )}
                primary={(
                  <button
                    type="button"
                    onClick={latest.reload}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line-strong bg-card px-4 text-sm font-semibold text-fg transition-colors duration-150 hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
                  >
                    <RefreshCw size={16} aria-hidden="true" />
                    {t("다시 시도", "Try again")}
                  </button>
                )}
              />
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
                {latest.loading && latest.items.length === 0 ? (
                  <MarketDrawerNotice
                    role="status"
                    busy
                    testId="market-featured-cards"
                    icon={Store}
                    title={t(
                      "최근 공유된 마켓 리소스를 불러오는 중이에요.",
                      "Loading recently shared market resources.",
                    )}
                    description={t(
                      "소재 서랍을 정리하는 동안 기본 무료 소재를 먼저 쓸 수 있어요.",
                      "Built-in free materials are ready while the drawer refreshes.",
                    )}
                    primary={{
                      href: "/studio/assets?view=essentials",
                      label: t("무료 소재 쓰기", "Use free materials"),
                    }}
                  />
                ) : featuredItems.length > 0 ? (
                  <ul
                    key={`${activePresetId}-${quickFilterId}`}
                    aria-busy={latest.loading || undefined}
                    data-testid="market-featured-cards"
                    data-ink-stagger="panel"
                    className="mt-3 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-3"
                  >
                    {featuredItems.map((record, index) => (
                      <li
                        key={record.id}
                        {...introItemProps(index)}
                        style={{ "--ink-radius": "0px" } as CSSProperties}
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
                ) : !latest.loading && latest.items.length === 0 ? (
                  <>
                    <MarketDrawerNotice
                      role="status"
                      testId="market-home-empty"
                      icon={Store}
                      title={t("아직 공개된 소재가 없어요", "No public materials yet")}
                      description={t(
                        "소재 서랍이 채워지는 동안 기본 무료 소재와 상업 조건 안내를 먼저 쓸 수 있어요.",
                        "Built-in free materials and license guidance are ready while the drawer fills up.",
                      )}
                      primary={{
                        href: "/studio/assets?view=essentials",
                        label: t("무료 소재 쓰기", "Use free materials"),
                      }}
                    />
                    <MarketHomeStarterCards rights={quickFilterId} />
                  </>
                ) : null}

                {!latest.loading && hasLatestItems && presetFilteredItems.length > 0 && latest.hasMore && (activePresetId !== "all" || quickFilterId !== "all") ? (
                  <div className="mt-5 flex justify-center">
                    <Link
                      href={browseFilteredHref}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-4 text-xs font-semibold text-fg transition-colors duration-150 hover:border-accent hover:text-accent motion-reduce:transition-none [word-break:keep-all]"
                    >
                      <span>{t("전체 목록에서 계속 보기", "View all matching in browse")}</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  </div>
                ) : null}

                {!latest.loading && hasLatestItems && presetFilteredItems.length === 0 ? (
                  <MarketDrawerNotice
                    role="status"
                    icon={Store}
                    title={t("맞는 소재가 없어요", "Nothing matches")}
                    description={t(
                      "조건을 풀면 최근 공유된 소재 서랍을 다시 볼 수 있어요.",
                      "Clear filters to return to the recently shared materials drawer.",
                    )}
                    primary={(
                      <button
                        type="button"
                        onClick={handleClearAll}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-4 text-sm font-semibold text-fg transition-colors duration-150 hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
                      >
                        {t("조건 지우기", "Clear filters")}
                      </button>
                    )}
                  />
                ) : null}

                <MarketHomeSecondaryDisclosures
                  remainingItems={remainingItems}
                  returnTo={returnTo}
                  onQuickPreview={setQuickPreviewRecord}
                  rights={quickFilterId}
                  onRights={handleRightsChange}
                  presetId={activePresetId}
                  onPreset={handlePresetChange}
                  onClearAll={handleClearAll}
                  exploreHref={sectionHref(search, location.hash, "explore")}
                  sellHref={sectionHref(search, location.hash, "sell")}
                  guideHref={sectionHref(search, location.hash, "guide")}
                />
              </>
            )}
          </Container>
        </div>
      ) : null}

      {section === "explore" ? (
        <>
          <Container size="wide" className="pt-4">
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
        items={section === "explore" ? displayedExploreMaterials3D : presetFilteredItems}
        onPreview={setQuickPreviewRecord}
        returnTo={returnTo}
        onClose={() => setQuickPreviewRecord(null)}
      />
    </div>
  );
}
